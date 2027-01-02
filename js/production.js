/* Groovy Operations — production.js
   Plain global JS (NO modules). Loaded via <script src> AFTER fabric.js and
   BEFORE the bootstrap module. Shares the one global lexical scope with the
   other /js/*.js files (uses window-bridged Firebase globals db/doc/updateDoc/…
   and pos.js helpers poStatusOf/poCutBySize/etc).

   The new production spine (see PO_PRODUCTION_FLOW_PLAN.md):
     Phase 3 (this file, initial): Packing — Faizan receives finished pieces
     against a PO in batches (per size, dated, signed), reconciled against
     Uzaib's actual cut. A PO cannot complete until every size is fully
     received. Later phases add QC disposition, B-stock and stock transfers. */

// ── Packing (Faizan) ──────────────────────────────────────────────────────
let _packTab='receiving'; // 'receiving' | 'barcode'
let _packSel=null;   // fbKey of the PO being received into, or null for the list
let _packQ='';       // search query on the receiving list
let _bcSel=null;     // fbKey of the PO being barcoded/transferred, or null
let _bcQ='';         // search query on the ready-to-barcode list

// QC Department phase 2 (16 Dec 2026): the classic Packing / QC Disposition / B-Stock screens are HOSTED inside the QC Department page
// (js/qc-dept.js). They paint themselves with "main-content + currentPage===<their page>"; _qcdSlot answers the element a screen should
// paint into: #main-content on its own page, #qcd-host while the department hosts it, else null (a stray async repaint writes nothing).
// _qcdMain is the lenient form for handlers that always painted main-content (open / back / tab). Fails closed: no qc-dept module = old behaviour.
function _qcdHosting(page){return currentPage==='qc-dept'&&typeof qcdHostsPage==='function'&&qcdHostsPage(page)===true;}
function _qcdSlot(page){
  if(currentPage===page)return document.getElementById('main-content');
  return _qcdHosting(page)?document.getElementById('qcd-host'):null;
}
function _qcdMain(page){return _qcdHosting(page)?document.getElementById('qcd-host'):document.getElementById('main-content');}
// ── QC M0: safe QC writers (17 Dec 2026) ────────────────────────────────────
// Every classic QC save used to build its new array from the PAGE's copy of the PO and overwrite the whole field (a plain updateDoc), so
// two people saving on one PO lost one of the entries, and the availability checks ran on a copy that could be minutes old. Now each
// writer is ONE transaction that READS THE LIVE PO and judges conservation on the live numbers; a refusal names the live figure and who
// saved last. Nothing is queued offline (a transaction cannot be): offline is refused out loud. A second press while one save runs does
// nothing. The page's own copy of the PO is patched from the committed result (no loadData()). Rows keep today's exact keys; a NEW-STYLE
// (flow:2) PO's rows also carry `u` (username) and `at` (client ms), additive only.
const _qcBusy={};
function _qcBusyStart(key){if(_qcBusy[key])return false;_qcBusy[key]=true;return true;}
function _qcBusyEnd(key){delete _qcBusy[key];}
function _qcRefusal(msg){const e=new Error(msg);e.qcRefuse=true;return e;}
function _qcPinRefusal(msg){const e=_qcRefusal(msg);e.qcPin=true;return e;}   // a refusal because the PIN is missing, wrong or cancelled (bstockAssign answers code 'pin')
function _qcRand4(){const a='0123456789abcdefghijklmnopqrstuvwxyz';let r=a.charAt(Math.floor(Math.random()*10));for(let i=0;i<3;i++)r+=a.charAt(Math.floor(Math.random()*a.length));return r;}   // always holds a digit
// The time of a QC save: with the QC flow v1 switch on, the server-synced time (js/qc-v1-write.js qcv1Now, read after qcv1ClockReady); else Date.now() exactly as before.
function _qcNowMs(){const w=typeof qcv1Now==='function'&&typeof session!=='undefined'&&session?qcv1Now(session.u):null;return w===null||w===undefined?Date.now():w;}
function _qcNewId(prefix){return prefix+'-'+Date.now()+'-'+_qcRand4();}
// ONE id per button press (its first-press time and a random part), kept while the press ended in an error that may have saved (a dropped connection), so pressing
// the button again, or the SDK running the transaction again, finds the first save instead of writing a second. Cleared when the save succeeded or was refused.
// UNCONDITIONAL (PR 359, Jan 2027): it applies with the QC switch off and to every PO, old or new. The time is the server-synced one when QC v1 is on, else Date.now().
const _qcIdem={};
function _qcIdemTake(key){if(!_qcIdem[key])_qcIdem[key]={now:_qcNowMs(),rnd:_qcRand4()};return _qcIdem[key];}
function _qcIdemDone(key){delete _qcIdem[key];}
// A screen (QC flow v1) that made and KEPT the id of its press before the write passes it as opts.press ({now:13 digits, rnd:4 letters or digits}): the writer then uses THAT id, so a lost answer is
// found by it after a reload or in another tab, and never by person + pieces + time. Without a valid press nothing changes (the old screens, the switch off).
function _qcIdemSeed(key,press){if(key&&press&&/^\d{13}$/.test(String(press.now))&&/^[A-Za-z0-9]{4}$/.test(String(press.rnd)))_qcIdem[key]={now:Number(press.now),rnd:String(press.rnd)};}
function _qcOfflineRefused(){
  if(typeof navigator!=='undefined'&&navigator&&navigator.onLine===false){showToast('No connection. Nothing was saved; your numbers are kept. Try again when you are back online.',true);return true;}
  return false;
}
function _qcLastBy(arr){
  const e=(Array.isArray(arr)?arr:[]).filter(x=>x&&x.by).slice(-1)[0];
  if(!e)return '';
  // ts is an ISO UTC string; show Karachi time (PKT = UTC+5, no DST).
  const ms=typeof e.ts==='string'&&e.ts.length>=16?Date.parse(e.ts):NaN;
  const t=isFinite(ms)?new Date(ms+5*3600000).toISOString().slice(11,16):'';
  return ' Last entry: '+e.by+(t?' at '+t+' PKT':'')+'.';
}
// u + at on the rows of a new-style PO only (legacy rows keep today's exact keys).
function _qcRowStamp(live,now){return live&&live.flow===2?{u:(typeof session!=='undefined'&&session&&session.u)||'',at:now}:{};}
function _qcLocalPo(fbKey){return (typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).find(p=>p&&p.fbKey===fbKey)||null;}
// QC M1: while the live listeners hold this PO (js/qc-live.js) the committed state arrives from them; patching the page copy here with the
// array this transaction merged could overwrite a NEWER entry another person's save delivered a moment earlier. Not live: patch as before.
function _qcPatchPo(fbKey,patch){
  if(typeof qclIsLive==='function'&&qclIsLive()&&typeof qclSeen==='function'&&qclSeen(fbKey)>0)return;
  const p=_qcLocalPo(fbKey);if(p)Object.assign(p,patch);
}
// One transaction, retried a few times when the SDK gives up on contention; a refusal (qcRefuse) is never retried.
async function _qcTx(fn){
  for(let n=0;;n++){
    try{await runTransaction(db,fn);return;}
    catch(e){if(e&&e.qcRefuse)throw e;if(!_qcAgain(e,n))throw e;await new Promise(r=>setTimeout(r,Math.floor(Math.random()*40)));}
  }
}
// createWithNextId (its own runTransaction) retried like _qcTx when the SDK gives up on contention; a refusal is never retried.
// QC flow v1 (switch on): an id that the counter said was free but already exists (createWithNextId: e.mintCollision) is another PC's save landing between the two reads of this
// transaction, so it is retried like contention (up to 5 times) instead of ending as "already exists ... reload". Switch off: not retried, exactly as before.
// Is this failure worth another try? 'aborted' (contention): up to 3 more, as always. QC flow v1 (switch on): also 'permission-denied', up to 5 more. The rules (po_qc_entries: getAfter(pos).qcEntryCount == get(pos).qcEntryCount + 1)
// judge a commit against the document AS IT IS NOW, and the emulator judges the rules BEFORE the contention check, so a save computed from a read that another PC's commit has just outdated comes back
// permission-denied instead of aborted (tests/rules-emulator-qc-v1-stress.js). A second try reads the live PO again and passes; a real refusal is refused again and ends as before, a moment later.
function _qcAgain(e,n){return !!e&&((e.code==='aborted'&&n<3)||(e.code==='permission-denied'&&n<5&&_qcSwitchOn()));}
function _qcSwitchOn(){return typeof qcv1On==='function'&&typeof session!=='undefined'&&!!session&&qcv1On(session.u);}
async function _qcMint(fn){
  for(let n=0;;n++){
    try{return await fn();}
    catch(e){if(e&&e.qcRefuse)throw e;if(!_qcAgain(e,n)&&!(e&&e.mintCollision===true&&n<5&&_qcSwitchOn()))throw e;await new Promise(r=>setTimeout(r,Math.floor(Math.random()*40)));}
  }
}
function _qcFailToast(e){
  if(e&&e.qcRefuse){showToast(e.message,true);if(typeof qclConflict==='function')qclConflict(e);return;}   // QC M1: the refusal (live figure, who saved last) also stays on the screen
  if(e&&e.code==='permission-denied'){showToast('Not allowed: your account cannot save this. Nothing was saved. If you are allowed to, check that this phone\'s clock is right (more than 5 minutes off is refused).',true);return;}
  if(e&&(e.code==='aborted'||e.code==='unavailable'||e.code==='deadline-exceeded')&&_qcSwitchOn()){showToast('The connection dropped or the server was busy, so it is not certain this was saved. Check the list, then press Save again if it is not there.',true);return;}   // QC flow v1 (switch on)
  showToast('Error: '+(e&&e.message||e),true);
}
// The live PO inside a transaction (never the page copy).
async function _qcLivePo(tx,poRef,label){
  const snap=await tx.get(poRef);
  if(!snap||typeof snap.exists!=='function'||!snap.exists())throw _qcRefusal((label||'This PO')+' no longer exists, so nothing was saved. Reload the page.');
  return snap.data()||{};
}

window._packSetTab=function(t){_packTab=t==='barcode'?'barcode':'receiving';_packSel=null;_bcSel=null;};

// Reusable cut / transferred / balance bar (shared with Umair's pickup view).
function poTransferBar(po){
  const cut=poCutTotal(po),tr=poTransferredTotal(po),bal=Math.max(0,cut-tr);
  const pct=cut?Math.min(100,Math.round(tr/cut*100)):0;
  return`<div style="margin-top:8px">
    <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--muted);margin-bottom:3px">
      <span>cut <b style="color:var(--text)">${cut}</b> · transferred <b style="color:#2563eb">${tr}</b></span>
      <span>${bal?`<b style="color:var(--accent-warning)">${bal}</b> balance`:'<b style="color:var(--accent-success)">complete</b>'}</span>
    </div>
    <div style="height:6px;background:var(--soft);border-radius:4px;overflow:hidden"><div style="height:100%;width:${pct}%;background:${bal?'#2563eb':'#16a34a'};border-radius:4px"></div></div>
  </div>`;
}

// POs eligible for packing: released to production, actually cut, and not yet
// fully received. Tolerates legacy in-production POs that carry a cut breakdown.
function _packOpenPOs(){
  return (typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).filter(p=>
    poStatusOf(p)===PO_STATUS.IN_PRODUCTION && poCutTotal(p)>0 && !poFullyReceived(p)
    && !(typeof poFlow2NotLive==='function'&&poFlow2NotLive(p))   // Phase 6: a flow:2 PO that is not live has no cut to pack
    && p.flow!==2   // QC Department Phase 1: a new-style PO is received by QC (po_qc_lots), never by classic packing
  );
}

// Reusable cut / received / pending bar (shared by QC + managers in later phases).
function poReceiveBar(po){
  const cut=poCutTotal(po),rec=poReceivedTotal(po),pend=Math.max(0,cut-rec);
  const pct=cut?Math.min(100,Math.round(rec/cut*100)):0;
  return`<div style="margin-top:8px">
    <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--muted);margin-bottom:3px">
      <span>cut <b style="color:var(--text)">${cut}</b> · received <b style="color:#2563eb">${rec}</b></span>
      <span>${pend?`<b style="color:var(--accent-warning)">${pend}</b> to receive`:'<b style="color:var(--accent-success)">complete</b>'}</span>
    </div>
    <div style="height:6px;background:var(--soft);border-radius:4px;overflow:hidden"><div style="height:100%;width:${pct}%;background:${pend?'#2563eb':'#16a34a'};border-radius:4px;transition:width .2s"></div></div>
  </div>`;
}

function renderPacking(){
  if(_packSel){const po=(typeof allPOs!=='undefined'?allPOs:[]).find(p=>p.fbKey===_packSel);if(po)return _renderPackDetail(po);_packSel=null;}
  if(_bcSel){const po=(typeof allPOs!=='undefined'?allPOs:[]).find(p=>p.fbKey===_bcSel);if(po)return _renderBarcodeDetail(po);_bcSel=null;}
  const recCount=_packOpenPOs().length;
  const bcCount=_bcOpenPOs().length;
  if(_qcdHosting('packing'))return`<div id="pack-tab-content">${_packTab==='barcode'?_barcodeListHTML():_receivingListHTML()}</div>`;   // QC Department: its own tab picks the list
  return`<div class="page-head"><div class="page-title">Packing</div><div class="page-sub">Receive finished pieces &amp; book stock transfers</div></div>
  <div class="gp-tabs">
    <button class="gp-tab${_packTab==='receiving'?' active':''}" onclick="window.packTab('receiving')">Receiving${recCount?` (${recCount})`:''}</button>
    <button class="gp-tab${_packTab==='barcode'?' active':''}" onclick="window.packTab('barcode')">Ready to Barcode${bcCount?` (${bcCount})`:''}</button>
  </div>
  <div id="pack-tab-content">${_packTab==='barcode'?_barcodeListHTML():_receivingListHTML()}</div>`;
}
window.packTab=function(tab){_packTab=tab;const m=_qcdSlot('packing');if(m)m.innerHTML=renderPacking();};

function _receivingListHTML(){
  if(typeof phqcPackPointerHTML==='function'){const qp=phqcPackPointerHTML();if(qp)return qp;}   // QC6: QC Ops receives in the QC Department (js/qc-dept.js)
  const all=_packOpenPOs();
  const q=_packQ.trim().toLowerCase();
  const list=q?all.filter(p=>[p.id,p.name,p.code,p.fabric].some(v=>(v||'').toLowerCase().includes(q))):all;
  const totalPend=all.reduce((a,p)=>a+Math.max(0,poCutTotal(p)-poReceivedTotal(p)),0);
  return`<div style="font-size:13px;color:var(--muted);margin-bottom:10px">${all.length} PO${all.length!==1?'s':''} awaiting receipt · ${totalPend} pcs to receive</div>
  <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap">
    <input id="pack-search" placeholder="Search PO number, article, fabric…" value="${_gpEsc(_packQ)}" oninput="window.packSetSearch(this.value)" style="flex:1;min-width:180px;padding:10px 12px;border:1px solid var(--border);border-radius:8px;font-size:15px;background:var(--surface);outline:none">
  </div>
  ${list.length?list.map(p=>_packListCard(p)).join(''):`<div class="empty" style="padding:28px;text-align:center">${all.length?'No POs match your search.':'Nothing to receive right now. Cut lots appear here once a PO is released and cut.'}</div>`}
  <div style="height:80px"></div>`;
}

function _packListCard(p){
  return`<div class="po-row" onclick="window.packOpen('${p.fbKey}')" style="align-items:stretch">
    <div class="po-img">${p.imgFront?`<img src="${p.imgFront}" style="width:100%;height:100%;object-fit:cover;border-radius:6px">`:'<span style="font-size:11px;color:var(--muted)">No img</span>'}</div>
    <div class="po-info" style="flex:1">
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><span class="po-num">${p.id}</span><span style="font-size:12px;color:var(--muted)">${_gpEsc(p.code||'')}</span></div>
      <div class="po-name">${_gpEsc(p.name||'—')}</div>
      ${poReceiveBar(p)}
    </div>
    <div class="po-arrow">›</div>
  </div>`;
}

// Detail: per-size receive table + append-only batch history.
// Batch-history wording. A QC lot void (js/ph-qc-write.js phQcVoidLot) appends NEGATIVE counter entries
// (id 'QV-…', qty<0, src:'qc', voidOf=<lot id>) so the signed sums stay true; they read as a void, not as "S×-10".
function _packIsVoid(e){return !!e&&(!!e.voidOf||(e.src==='qc'&&(Number(e.qty)||0)<0));}
function _packSigned(n){n=Number(n)||0;return n<0?'\u2212'+(-n):String(n);}   // real minus sign
function _packEntryText(e){return _packIsVoid(e)?`${_gpEsc(e.size)} ${_packSigned(e.qty)}`:`${_gpEsc(e.size)}×${e.qty}`;}
function _packGroupText(items){
  const txt=items.map(_packEntryText).join(' · ');
  return items.length&&items.every(_packIsVoid)?'Voided QC lot — '+txt:txt;
}

function _renderPackDetail(po){
  const cut=poCutBySize(po),rec=poReceivedBySize(po);
  const sizes=PO_FLOW_SIZES.filter(sz=>(cut[sz]||0)>0||(rec[sz]||0)>0);
  const rows=sizes.map(sz=>{
    const c=cut[sz]||0,r=rec[sz]||0,pend=Math.max(0,c-r);
    return`<tr style="border-bottom:1px solid var(--border)">
      <td style="padding:9px 8px;font-weight:700">${sz}</td>
      <td style="padding:9px 8px;text-align:center">${c}</td>
      <td style="padding:9px 8px;text-align:center;color:#2563eb;font-weight:600">${r}</td>
      <td style="padding:9px 8px;text-align:center;font-weight:700;color:${pend?'#b45309':'#16a34a'}">${pend||'✓'}</td>
      <td style="padding:9px 8px;text-align:center"><input id="pack-in-${sz}" type="number" min="0" ${pend?`max="${pend}"`:''} placeholder="0" ${pend?'':'disabled'} style="width:72px;padding:7px 8px;border:1px solid var(--border);border-radius:7px;font-size:15px;text-align:center;font-family:inherit"></td>
    </tr>`;
  }).join('');
  const receipts=(po.packingReceipts||[]).slice();
  const groups={};
  receipts.forEach(e=>{(groups[e.receiptId]=groups[e.receiptId]||{ts:e.ts,by:e.by,items:[]}).items.push(e);});
  const history=Object.keys(groups).sort((a,b)=>(groups[b].ts||'').localeCompare(groups[a].ts||'')).map(rid=>{
    const g=groups[rid];const tot=g.items.reduce((a,e)=>a+(Number(e.qty)||0),0);
    const when=g.ts?new Date(g.ts).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'';
    return`<div style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;margin-bottom:6px;background:var(--surface-2)">
      <div style="display:flex;justify-content:space-between;font-size:13px"><span style="font-weight:700">${tot<0?_packSigned(tot):tot} pcs</span><span style="color:var(--muted)">${when} · ${_gpEsc(g.by||'')}</span></div>
      <div style="font-size:13px;color:var(--muted);margin-top:3px">${_packGroupText(g.items)}</div>
    </div>`;
  }).join('');
  const fully=poFullyReceived(po);
  return`<button class="back-btn" onclick="window.packBack()">← Back to receiving</button>
  <div class="page-head"><div class="page-title">${po.id} — Receive</div><div class="page-sub">${_gpEsc(po.name||'—')} · ${_gpEsc(po.code||'')}</div></div>
  <div class="card">${poReceiveBar(po)}</div>
  <div class="card"><div class="card-title">Received quantity by size ${fully?'<span style="color:var(--accent-success);font-weight:700;font-size:13px">· fully received</span>':''}</div>
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:14px">
      <thead><tr style="background:var(--surface-2)">
        <th style="padding:8px;text-align:left;font-size:12px;text-transform:uppercase;color:var(--muted)">Size</th>
        <th style="padding:8px;text-align:center;font-size:12px;text-transform:uppercase;color:var(--muted)">Cut</th>
        <th style="padding:8px;text-align:center;font-size:12px;text-transform:uppercase;color:var(--muted)">Received</th>
        <th style="padding:8px;text-align:center;font-size:12px;text-transform:uppercase;color:var(--muted)">Pending</th>
        <th style="padding:8px;text-align:center;font-size:12px;text-transform:uppercase;color:var(--muted)">Receive now</th>
      </tr></thead><tbody>${rows||'<tr><td colspan="5" style="padding:14px;text-align:center;color:var(--muted)">No cut data on this PO.</td></tr>'}</tbody>
    </table></div>
    ${(fully||_qcQaView())?'':`<button class="mark-done-btn" id="pack-record-btn" style="margin-top:12px" onclick="window.packRecord('${po.fbKey}')">Record receipt ✓</button>`}
  </div>
  <div class="card"><div class="card-title">Batch history <span style="font-weight:400;color:var(--muted);font-size:12px">${receipts.length} entr${receipts.length===1?'y':'ies'}</span></div>
    ${history||'<div class="empty" style="padding:14px;text-align:center">No receipts yet.</div>'}
  </div>
  <div style="height:80px"></div>`;
}

// ── Handlers ──
window.packSetSearch=function(v){
  _packQ=v||'';
  clearTimeout(window._packSearchTo);
  window._packSearchTo=setTimeout(()=>{
    const m=_qcdSlot('packing');
    if(m){m.innerHTML=renderPacking();const i=document.getElementById('pack-search');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length);}}
  },160);
};
window.packOpen=function(fbKey){_packSel=fbKey;const m=_qcdMain('packing');if(m)m.innerHTML=renderPacking();};
window.packBack=function(){_packSel=null;const m=_qcdMain('packing');if(m)m.innerHTML=renderPacking();};

// Append a received batch (one entry per non-zero size, sharing a receiptId,
// stamped with time + who). QC M0: ONE transaction that appends to the PO's
// receipts as they are NOW (never to this page's older copy, which used to
// overwrite a colleague's receipt). A new-style (flow:2) PO is refused here.
window.packRecord=async function(fbKey){
  if(_qcQaRefused())return;
  if(_qcRoleRefused(true))return;
  const opts=arguments[1]||{};   // QC flow v1 (switch off: nothing here is read): opts.pin = {employeeId, stamp} (qc-pin); the Older POs screen passes it once it asks for the PIN
  {const cr=typeof qcv1ClockReady==='function'&&typeof session!=='undefined'&&session?qcv1ClockReady(session.u):null;if(cr)await cr;}   // QC flow v1 (switch on): the server-synced clock is read first (js/qc-v1-write.js)
  const po=(typeof allPOs!=='undefined'?allPOs:[]).find(p=>p.fbKey===fbKey);
  if(!po){showToast('PO not found.',true);return;}
  if(po.flow===2){showToast(po.id+' is a new-style PO: QC receives it in the QC Department, not here. Nothing was saved.',true);return;}   // QC Department Phase 1
  const pw=typeof qcv1PackWho==='function'?qcv1PackWho(po,session.u,opts.pin,_qcNowMs(),'older'):null;
  if(pw&&pw.error){showToast(pw.error,true);return;}
  const cut=poCutBySize(po),rec=poReceivedBySize(po);
  const entries=[];let over=false;
  PO_FLOW_SIZES.forEach(sz=>{
    const el=document.getElementById('pack-in-'+sz);if(!el)return;
    const q=parseInt(el.value)||0;if(q<=0)return;
    if(q>Math.max(0,(cut[sz]||0)-(rec[sz]||0)))over=true;
    entries.push({size:sz,qty:q});
  });
  if(!entries.length){showToast('Enter at least one received quantity.',true);return;}
  if(over&&!confirm('One or more sizes exceed the pending quantity. Record anyway?'))return;
  if(_qcOfflineRefused())return;
  const bkey='pack:'+fbKey;if(!_qcBusyStart(bkey))return;
  const btn=document.getElementById('pack-record-btn');if(btn){btn.disabled=true;btn.textContent='Saving…';}
  let idemKey=null;
  try{
    const poRef=doc(db,'pos',fbKey),now=_qcNowMs(),ts=new Date(now).toISOString();
    // QC flow v1 (switch on, older PO: pw is set): this press has ONE id, kept while it ends in an error that may have saved, so Save again (or the SDK re-running the save after a lost answer)
    // finds the first save instead of recording the receipt twice. Switch off: no idem, the id is new every time, exactly as before.
    idemKey=pw?'older:'+fbKey+':'+JSON.stringify(entries):null;_qcIdemSeed(idemKey,opts.press);const idem=idemKey?_qcIdemTake(idemKey):null;
    const receiptId='RCV-'+(idem?idem.now:now)+'-'+(idem?idem.rnd:_qcRand4());
    let merged=null,already=false;
    await _qcTx(async tx=>{
      merged=null;already=false;
      const live=await _qcLivePo(tx,poRef,po.id);
      if(live.flow===2)throw _qcRefusal(po.id+' is a new-style PO: QC receives it in the QC Department, not here. Nothing was saved.');
      if(idem&&(Array.isArray(live.packingReceipts)?live.packingReceipts:[]).some(e=>e&&e.receiptId===receiptId)){already=true;return;}   // this press is already on the PO
      const newEntries=entries.map(e=>Object.assign({id:receiptId+'-'+e.size,receiptId,size:e.size,qty:e.qty,ts,by:pw&&pw.byName?pw.byName:session.name},pw&&pw.employeeId?{emp:pw.employeeId}:{}));
      merged=(Array.isArray(live.packingReceipts)?live.packingReceipts:[]).concat(newEntries);
      tx.update(poRef,{packingReceipts:merged});
    });
    if(idemKey)_qcIdemDone(idemKey);
    if(already)showToast('Already saved: this receipt was recorded.');
    else{
    _qcPatchPo(fbKey,{packingReceipts:merged});
    await logActivity('Packing receipt',`${po.id} — ${entries.map(e=>e.size+'×'+e.qty).join(', ')} received by ${session.name}`).catch(()=>{});
    showToast(`Receipt recorded ✓ — ${entries.reduce((a,e)=>a+e.qty,0)} pcs`);
    }
    {const m=_qcdSlot('packing');if(m)m.innerHTML=renderPacking();}
  }catch(e){if(idemKey&&e&&e.qcRefuse)_qcIdemDone(idemKey);_qcFailToast(e);if(btn){btn.disabled=false;btn.textContent='Record receipt ✓';}}
  finally{_qcBusyEnd(bkey);}
};

// ── Ready to Barcode / Stock Transfer (Faizan) ────────────────────────────
// QC-passed (barcode-ready) pieces are scanned/counted and booked into a Stock
// Transfer receipt (PDF). transferred is tracked per size on the PO so the
// cut→transferred balance closes out. See PO_PRODUCTION_FLOW_PLAN.md §4.7.
function poToBarcodeBySize(po){
  const ready=qcBarcodeReadyBySize(po),tr=poTransferredBySize(po),out={};
  PO_FLOW_SIZES.forEach(sz=>{const v=Math.max(0,(ready[sz]||0)-(tr[sz]||0));if(v)out[sz]=v;});
  return out;
}
function _bcOpenPOs(){
  return (typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).filter(p=>_mapTotal(poToBarcodeBySize(p))>0);
}
function _barcodeListHTML(){
  const all=_bcOpenPOs();
  const q=_bcQ.trim().toLowerCase();
  const list=q?all.filter(p=>[p.id,p.name,p.code,p.fabric].some(v=>(v||'').toLowerCase().includes(q))):all;
  const totalRdy=all.reduce((a,p)=>a+_mapTotal(poToBarcodeBySize(p)),0);
  return`<div style="font-size:13px;color:var(--muted);margin-bottom:10px">${all.length} PO${all.length!==1?'s':''} · ${totalRdy} pcs ready to barcode &amp; transfer</div>
  <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap">
    <input id="bc-search" placeholder="Search PO number, article…" value="${_gpEsc(_bcQ)}" oninput="window.bcSetSearch(this.value)" style="flex:1;min-width:180px;padding:10px 12px;border:1px solid var(--border);border-radius:8px;font-size:15px;background:var(--surface);outline:none">
  </div>
  ${list.length?list.map(p=>_barcodeListCard(p)).join(''):`<div class="empty" style="padding:28px;text-align:center">${all.length?'No POs match your search.':'Nothing ready to transfer. QC-passed pieces appear here.'}</div>`}
  <div style="height:80px"></div>`;
}
function _barcodeListCard(p){
  const rdy=_mapTotal(poToBarcodeBySize(p));
  return`<div class="po-row" onclick="window.bcOpen('${p.fbKey}')" style="align-items:stretch">
    <div class="po-img">${p.imgFront?`<img src="${p.imgFront}" style="width:100%;height:100%;object-fit:cover;border-radius:6px">`:'<span style="font-size:11px;color:var(--muted)">No img</span>'}</div>
    <div class="po-info" style="flex:1">
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><span class="po-num">${p.id}</span><span style="font-size:12px;color:var(--muted)">${_gpEsc(p.code||'')}</span></div>
      <div class="po-name">${_gpEsc(p.name||'—')}</div>
      <div style="margin-top:6px"><span style="font-size:12px;font-weight:700;color:var(--accent-success);background:var(--accent-success-soft);padding:2px 8px;border-radius:6px">${rdy} ready</span></div>
    </div>
    <div class="po-arrow">›</div>
  </div>`;
}
function _renderBarcodeDetail(po){
  const ready=qcBarcodeReadyBySize(po),tr=poTransferredBySize(po),avail=poToBarcodeBySize(po);
  const sizes=PO_FLOW_SIZES.filter(sz=>(ready[sz]||0)>0||(tr[sz]||0)>0);
  const rows=sizes.map(sz=>{
    const rd=ready[sz]||0,t=tr[sz]||0,a=avail[sz]||0;
    return`<tr style="border-bottom:1px solid var(--border)">
      <td style="padding:9px 8px;font-weight:700">${sz}</td>
      <td style="padding:9px 8px;text-align:center">${rd}</td>
      <td style="padding:9px 8px;text-align:center;color:#2563eb;font-weight:600">${t}</td>
      <td style="padding:9px 8px;text-align:center;font-weight:700;color:${a?'#16a34a':'var(--muted)'}">${a||'✓'}</td>
      <td style="padding:9px 8px;text-align:center"><input id="bc-in-${sz}" type="number" min="0" ${a?`max="${a}"`:''} placeholder="0" ${a?'':'disabled'} style="width:72px;padding:7px 8px;border:1px solid var(--border);border-radius:7px;font-size:15px;text-align:center;font-family:inherit"></td>
    </tr>`;
  }).join('');
  const totalAvail=_mapTotal(avail);
  const transfers=(po.stockTransfers||[]);
  const tGroups={};
  transfers.forEach(e=>{(tGroups[e.transferId]=tGroups[e.transferId]||{ts:e.ts,by:e.by,items:[]}).items.push(e);});
  const history=Object.keys(tGroups).sort((a,b)=>(tGroups[b].ts||'').localeCompare(tGroups[a].ts||'')).map(tid=>{
    const g=tGroups[tid];const tot=g.items.reduce((a,e)=>a+(Number(e.qty)||0),0);
    const when=g.ts?new Date(g.ts).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'';
    return`<div style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;margin-bottom:6px;background:var(--surface-2)">
      <div style="display:flex;justify-content:space-between;font-size:13px"><span style="font-weight:700">${_gpEsc(tid)} · ${tot} pcs</span><span style="color:var(--muted)">${when} · ${_gpEsc(g.by||'')}</span></div>
      <div style="font-size:13px;color:var(--muted);margin-top:3px">${g.items.map(e=>`${_gpEsc(e.size)}×${e.qty}`).join(' · ')}</div>
    </div>`;
  }).join('');
  return`<button class="back-btn" onclick="window.bcBack()">← Back to Ready to Barcode</button>
  <div class="page-head"><div class="page-title">${po.id} — Transfer</div><div class="page-sub">${_gpEsc(po.name||'—')} · ${_gpEsc(po.code||'')}</div></div>
  <div class="card">${poTransferBar(po)}</div>
  <div class="card"><div style="font-size:13px;color:var(--muted)">Scan the already-barcoded pieces (ERP / SKU) and enter the counted quantity per size, then book the stock transfer.</div></div>
  <div class="card"><div class="card-title">Ready to barcode ${totalAvail?'':'<span style="color:var(--accent-success);font-weight:700;font-size:13px">· all transferred</span>'}</div>
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:14px">
      <thead><tr style="background:var(--surface-2)">
        <th style="padding:8px;text-align:left;font-size:12px;text-transform:uppercase;color:var(--muted)">Size</th>
        <th style="padding:8px;text-align:center;font-size:12px;text-transform:uppercase;color:var(--muted)">Ready</th>
        <th style="padding:8px;text-align:center;font-size:12px;text-transform:uppercase;color:var(--muted)">Transferred</th>
        <th style="padding:8px;text-align:center;font-size:12px;text-transform:uppercase;color:var(--muted)">To transfer</th>
        <th style="padding:8px;text-align:center;font-size:12px;text-transform:uppercase;color:var(--muted)">Scan qty</th>
      </tr></thead><tbody>${rows||'<tr><td colspan="5" style="padding:14px;text-align:center;color:var(--muted)">Nothing to transfer.</td></tr>'}</tbody>
    </table></div>
    ${(totalAvail&&!_qcQaView())?`<button class="mark-done-btn" id="bc-book-btn" style="margin-top:12px" onclick="window.bookTransfer('${po.fbKey}')">Book stock transfer &amp; print ✓</button>`:''}
  </div>
  <div class="card"><div class="card-title">Transfer history <span style="font-weight:400;color:var(--muted);font-size:12px">${Object.keys(tGroups).length} transfer(s)</span></div>
    ${history||'<div class="empty" style="padding:14px;text-align:center">No transfers booked yet.</div>'}
  </div>
  <div style="height:80px"></div>`;
}
window.bcSetSearch=function(v){
  _bcQ=v||'';
  clearTimeout(window._bcSearchTo);
  window._bcSearchTo=setTimeout(()=>{
    const m=_qcdSlot('packing');
    if(m){m.innerHTML=renderPacking();const i=document.getElementById('bc-search');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length);}}
  },160);
};
window.bcOpen=function(fbKey){_bcSel=fbKey;const m=_qcdMain('packing');if(m)m.innerHTML=renderPacking();};
window.bcBack=function(){_bcSel=null;const m=_qcdMain('packing');if(m)m.innerHTML=renderPacking();};
// ── Stock transfer numbers ('STN-012' <-> 12) ──────────────────────────────
// Booked transfers live on the PO (po.stockTransfers[].transferId) and as one
// stock_transfers document each; the floor is the highest of what the loaded
// POs hold, else the highest stock_transfers id on the server.
function _stnIdFor(n){return'STN-'+String(n).padStart(3,'0');}
function _stnNumberOf(id){const m=/^STN-0*(\d+)$/i.exec(String(id==null?'':id).trim());return m?parseInt(m[1],10):null;}
async function _stnFloorNow(){
  const loaded=[];
  (typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).forEach(p=>{((p&&p.stockTransfers)||[]).forEach(e=>{if(e&&e.transferId)loaded.push(e.transferId);});});
  return numberFloorNow({collection:'stock_transfers',loaded,numberOf:_stnNumberOf,what:'stock transfer'});
}
window.bookTransfer=async function(fbKey){
  if(_qcQaRefused())return;
  if(_qcRoleRefused())return;
  const opts=arguments[1]||{};   // QC flow v1 (switch off: nothing here is read): opts.pin = {employeeId, stamp} (qc-pin) for a new-style PO
  {const cr=typeof qcv1ClockReady==='function'&&typeof session!=='undefined'&&session?qcv1ClockReady(session.u):null;if(cr)await cr;}   // QC flow v1 (switch on): the server-synced clock is read first (js/qc-v1-write.js)
  const po=(typeof allPOs!=='undefined'?allPOs:[]).find(p=>p.fbKey===fbKey);
  if(!po){showToast('PO not found.',true);return;}
  const pw=typeof qcv1PackWho==='function'?qcv1PackWho(po,session.u,opts.pin,_qcNowMs(),'stn'):null;   // checked BEFORE a transfer number is used
  if(pw&&pw.error){showToast(pw.error,true);return;}
  const entries=[];
  PO_FLOW_SIZES.forEach(sz=>{const el=document.getElementById('bc-in-'+sz);if(!el)return;const q=parseInt(el.value)||0;if(q<=0)return;entries.push({size:sz,qty:q});});
  if(!entries.length){showToast('Enter at least one quantity.',true);return;}
  if(_qcOfflineRefused())return;
  const bkey='transfer:'+fbKey;if(!_qcBusyStart(bkey))return;
  const btn=document.getElementById('bc-book-btn');if(btn){btn.disabled=true;btn.textContent='Booking…';}
  const idemKey='transfer:'+fbKey+':'+JSON.stringify(entries);_qcIdemSeed(idemKey,opts.press);   // this booking's own id: the same on every retry and on a second press after an error (unconditional: switch off and old POs too)
  try{
    // The STN number is minted INSIDE the transaction that writes the transfer
    // document AND appends it to the PO (createWithNextId, js/shared.js). QC M0:
    // the availability check is made INSIDE it too, on the PO as it is NOW (it
    // used to run on this page's copy, outside the transaction, so two people
    // could book the same ready pieces twice, or book pieces whose disposition
    // had been lost). A refusal spends no STN number.
    const floor=await _stnFloorNow();
    const poRef=doc(db,'pos',fbKey);
    const now=_qcNowMs(),ts=new Date(_qcIdemTake(idemKey).now).toISOString();   // the time of the FIRST press of this booking is its id: ts is on the document and on every row (no new field)
    const total=entries.reduce((a,e)=>a+e.qty,0);
    let mergedT=null,dupId='';   // dupId: the transfer this very press already saved (the answer was lost)
    const made=await _qcMint(()=>createWithNextId({field:'stock_transfer',collection:'stock_transfers',floor,idFor:_stnIdFor,
      build:(n,transferId)=>Object.assign({id:transferId,poId:po.id,poName:po.name||'',productCode:po.code||'',items:entries,total,by:pw&&pw.byName?pw.byName:session.name,ts,status:'booked'},pw&&pw.employeeId?{emp:pw.employeeId}:{}),
      reads:async tx=>{
        const live=await _qcLivePo(tx,poRef,po.id);
        {const hit=(Array.isArray(live.stockTransfers)?live.stockTransfers:[]).find(e=>e&&e.ts===ts&&e.size===entries[0].size&&e.qty===entries[0].qty);   // this very press is already saved: book nothing, spend no number
         if(hit){const dup=_qcRefusal('Already booked.');dup.qcDup={transferId:hit.transferId};throw dup;}}
        const avail=poToBarcodeBySize(live);
        const over=entries.find(e=>e.qty>(avail[e.size]||0));
        if(over)throw _qcRefusal(`Only ${avail[over.size]||0} pcs of size ${over.size} are ready to transfer now (you entered ${over.qty}).${_qcLastBy(live.stockTransfers)} Nothing was booked and no transfer number was used.`);
        return {data:()=>live};
      },
      writes:(tx,m)=>{
        const live=(typeof m.pre.data==='function'?(m.pre.data()||{}):{});
        const stamp=_qcRowStamp(live,now);
        const newEntries=entries.map(e=>Object.assign({id:m.id+'-'+e.size,transferId:m.id,size:e.size,qty:e.qty,ts,by:pw&&pw.byName?pw.byName:session.name},stamp,pw&&pw.employeeId?{emp:pw.employeeId}:{}));
        mergedT=(Array.isArray(live.stockTransfers)?live.stockTransfers:[]).concat(newEntries);
        tx.update(poRef,{stockTransfers:mergedT});
      }
    })).catch(e=>{if(e&&e.qcDup){dupId=e.qcDup.transferId;return null;}throw e;});
    _qcIdemDone(idemKey);
    if(dupId){
      showToast(`${dupId} was already booked ✓ — nothing more was booked and no new transfer number was used.`);
    }else{
    const transferId=made.id;
    if(mergedT)_qcPatchPo(fbKey,{stockTransfers:mergedT});
    await logActivity('Stock transfer',`${transferId} — ${po.id} ${entries.map(e=>e.size+'×'+e.qty).join(', ')} by ${session.name}`).catch(()=>{});
    if(typeof printDocument==='function'){
      try{printDocument({type:'stock-transfer',data:{id:transferId,documentNumber:transferId,poId:po.id,poName:po.name||'',productCode:po.code||'',items:entries,total,fromLabel:'Packing (Faizan)',toLabel:'Warehouse',issuedBy:pw&&pw.byName?pw.byName:session.name},filename:`stock-transfer-${transferId}.pdf`});}catch(_pe){console.warn('[production] transfer print failed',_pe);}
    }
    // Umair notification is wired in Phase 7.
    showToast(`${transferId} booked ✓ — ${total} pcs`);
    }
    {const m=_qcdSlot('packing');if(m)m.innerHTML=renderPacking();}
  }catch(e){
    if(e&&e.qcRefuse)_qcIdemDone(idemKey);   // nothing was saved (a refusal) or it was saved before (qcDup): the next press is a new booking
    _qcFailToast(e);if(btn){btn.disabled=false;btn.textContent='Book stock transfer & print ✓';}
  }
  finally{_qcBusyEnd(bkey);}
};

// ── QC Disposition (Haris) ────────────────────────────────────────────────
// Every received piece is accounted for. Initial disposition splits pending
// pieces into passed / rafu / washing / alteration / bstock (conservation:
// the split can never exceed what's still pending QC). rafu/washing/alteration
// are rework buckets that later resolve to Barcode (fixed) or B-stock (fails).
// Two terminal pools per size: barcode-ready (= passed + rework→barcode) and
// bstock (= bstock + rework→bstock). See PO_PRODUCTION_FLOW_PLAN.md §4.5.
const QC_BUCKETS=[
  {key:'passed',    label:'QC Passed', color:'#16a34a'},
  {key:'rafu',      label:'Rafu',      color:'#d97706'},
  {key:'washing',   label:'Washing',   color:'#0891b2'},
  {key:'alteration',label:'Alteration',color:'#7c3aed'},
  {key:'bstock',    label:'B-stock',   color:'#dc2626'},
];
let _qcSel=null;   // fbKey of the PO being dispositioned, or null for the list
let _qcQ='';       // search on the QC list
let _qcSize='';    // selected size for the disposition form
let _qcRwSize='';  // selected size for the rework-resolution form

function _qcSum(po){
  const m={};
  ((po&&po.qcDispositions)||[]).forEach(e=>{
    if(!e||!e.size||!e.kind)return;
    (m[e.size]=m[e.size]||{})[e.kind]=(m[e.size][e.kind]||0)+(Number(e.qty)||0);
  });
  return m;
}
function _qz(m,size,kind){return (m[size]&&m[size][kind])||0;}
// QC'd (initial disposition) per size = passed+rafu+washing+alteration+bstock.
function qcDoneBySize(po){
  const m=_qcSum(po),out={};
  PO_FLOW_SIZES.forEach(sz=>{const v=_qz(m,sz,'passed')+_qz(m,sz,'rafu')+_qz(m,sz,'washing')+_qz(m,sz,'alteration')+_qz(m,sz,'bstock');if(v)out[sz]=v;});
  return out;
}
function qcPendingBySize(po){
  const rec=poReceivedBySize(po),done=qcDoneBySize(po),out={};
  PO_FLOW_SIZES.forEach(sz=>{const v=Math.max(0,(rec[sz]||0)-(done[sz]||0));if(v)out[sz]=v;});
  return out;
}
function qcInReworkBySize(po){
  const m=_qcSum(po),out={};
  PO_FLOW_SIZES.forEach(sz=>{const init=_qz(m,sz,'rafu')+_qz(m,sz,'washing')+_qz(m,sz,'alteration');const res=_qz(m,sz,'rework_to_barcode')+_qz(m,sz,'rework_to_bstock');const v=Math.max(0,init-res);if(v)out[sz]=v;});
  return out;
}
// Barcode-ready pool per size = passed + rework→barcode (Phase 6 nets off transfers).
function qcBarcodeReadyBySize(po){
  const m=_qcSum(po),out={};
  PO_FLOW_SIZES.forEach(sz=>{const v=_qz(m,sz,'passed')+_qz(m,sz,'rework_to_barcode');if(v)out[sz]=v;});
  return out;
}
// B-stock generated per size = bstock + rework→bstock (Phase 5 assigns cartons).
function qcBstockBySize(po){
  const m=_qcSum(po),out={};
  PO_FLOW_SIZES.forEach(sz=>{const v=_qz(m,sz,'bstock')+_qz(m,sz,'rework_to_bstock');if(v)out[sz]=v;});
  return out;
}
function _mapTotal(m){return Object.values(m||{}).reduce((a,n)=>a+(Number(n)||0),0);}

function _qcOpenPOs(){
  return (typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).filter(p=>
    poStatusOf(p)===PO_STATUS.IN_PRODUCTION && poReceivedTotal(p)>0 &&
    (_mapTotal(qcPendingBySize(p))>0 || _mapTotal(qcInReworkBySize(p))>0)
  );
}

function renderQCDisposition(){
  if(_qcSel){const po=(typeof allPOs!=='undefined'?allPOs:[]).find(p=>p.fbKey===_qcSel);if(po)return _renderQCDetail(po);_qcSel=null;}
  return _renderQCList();
}
function _renderQCList(){
  const all=_qcOpenPOs();
  const q=_qcQ.trim().toLowerCase();
  const list=q?all.filter(p=>[p.id,p.name,p.code,p.fabric].some(v=>(v||'').toLowerCase().includes(q))):all;
  const totalPend=all.reduce((a,p)=>a+_mapTotal(qcPendingBySize(p)),0);
  const totalRw=all.reduce((a,p)=>a+_mapTotal(qcInReworkBySize(p)),0);
  return`<div class="page-head"><div class="page-title">QC — Disposition</div><div class="page-sub">${all.length} PO${all.length!==1?'s':''} · ${totalPend} pending QC${totalRw?` · ${totalRw} in rework`:''}</div></div>
  <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap">
    <input id="qc-search" placeholder="Search PO number, article, fabric…" value="${_gpEsc(_qcQ)}" oninput="window.qcSetSearch(this.value)" style="flex:1;min-width:180px;padding:10px 12px;border:1px solid var(--border);border-radius:8px;font-size:15px;background:var(--surface);outline:none">
  </div>
  ${list.length?list.map(p=>_qcListCard(p)).join(''):`<div class="empty" style="padding:28px;text-align:center">${all.length?'No POs match your search.':'Nothing awaiting QC. Received pieces from Packing appear here.'}</div>`}
  <div style="height:80px"></div>`;
}
function _qcListCard(p){
  const pend=_mapTotal(qcPendingBySize(p)),rw=_mapTotal(qcInReworkBySize(p));
  return`<div class="po-row" onclick="window.qcOpen('${p.fbKey}')" style="align-items:stretch">
    <div class="po-img">${p.imgFront?`<img src="${p.imgFront}" style="width:100%;height:100%;object-fit:cover;border-radius:6px">`:'<span style="font-size:11px;color:var(--muted)">No img</span>'}</div>
    <div class="po-info" style="flex:1">
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><span class="po-num">${p.id}</span><span style="font-size:12px;color:var(--muted)">${_gpEsc(p.code||'')}</span></div>
      <div class="po-name">${_gpEsc(p.name||'—')}</div>
      <div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap">
        ${pend?`<span style="font-size:12px;font-weight:700;color:var(--accent-warning);background:var(--accent-warning-soft);padding:2px 8px;border-radius:6px">${pend} to QC</span>`:''}
        ${rw?`<span style="font-size:12px;font-weight:700;color:var(--cat-chat);background:var(--soft);padding:2px 8px;border-radius:6px">${rw} in rework</span>`:''}
      </div>
    </div>
    <div class="po-arrow">›</div>
  </div>`;
}
// The QA harness (claude@groovy.op) READS every QC screen and writes nothing (QC QA read-only, 23 Dec 2026): every classic writer below refuses it
// and its write buttons are not drawn. isQaSession (js/auth.js) is the one test; the Firestore rules refuse its writes as well.
function _qcQaView(){return typeof isQaSession==='function'&&isQaSession()===true;}
function _qcQaRefused(){if(!_qcQaView())return false;showToast('View only — the QA account cannot write.',true);return true;}
// Who may write Packing / B-Stock / stock transfers (24 Dec 2026, client side of the rules tightening drafted for bstock_items, bstock_cartons, stock_transfers):
// owners and managers (afnan, ammar, mustafa, arfat: Arfat's access is exactly as before), the packing role (Faizan), and the QC Department people who
// record (qcdCan 'disposition-record': afnan, ammar, mustafa, faizan, haris; Haris is the one of them who is neither manager nor packing).
// The screens draw their buttons with (isPacking || owner/manager); this is that test plus Haris, so no screen a person can use today loses a writer.
// Everyone else (Sami csr_lead, other workers, viewers, store, fulfilment, designers, partners, signed-out) is refused with nothing written.
function _qcStockWriter(posOnly){
  // a station login whose QC flow switch is off (js/auth.js authStationOff) has no role here: the same test as isPacking()
  const r=typeof session!=='undefined'&&session?(session.role==='packing'&&typeof isPacking==='function'&&isPacking()!==true?'':session.role):'';
  // the shared QC Team station login (role qc_station) has NO access to stock_transfers / bstock_items / bstock_cartons in the database rules (2 Jan 2027): refused here, nothing is attempted
  if(posOnly!==true&&_qcIsQcStn())return false;   // packRecord (posOnly) writes only the PO: the rules keep that for qcteam
  if(r==='owner'||r==='manager'||r==='packing')return true;
  return typeof qcdCan==='function'&&qcdCan('disposition-record')===true;
}
function _qcIsQcStn(){return typeof session!=='undefined'&&!!session&&typeof qcfHasRole==='function'&&qcfHasRole(session.u,'qc_station');}   // the QC Team station by role (js/qc-flow.js), not by name
function _qcRoleMsg(){return _qcIsQcStn()?'The QC Team login cannot record this. Packing and B-Stock are saved on the Packing login or by the QC manager. Nothing was saved.':'Your account cannot record this. Packing and B-Stock are for the QC team and managers. Nothing was saved.';}
function _qcRoleRefused(posOnly){
  if(_qcStockWriter(posOnly))return false;
  showToast(_qcRoleMsg(),true);return true;
}
// Everyone who can reach the page may record, except the view-only CSR role and the QA harness.
function _qcCanRecord(){
  if(_qcQaView())return false;
  if(typeof isCsrLead==='function'&&isCsrLead())return false;
  // QC Department: inside the department only the people who RECORD dispositions may (qcdCan: afnan, ammar, mustafa, faizan and haris, all equal since M2). Fails closed.
  if(currentPage==='qc-dept')return typeof qcdCan==='function'&&qcdCan('disposition-record')===true;
  return true;
}
const _QC_VIEW_ONLY='<div class="empty" style="padding:12px;text-align:center">View only — QC dispositions are recorded by the QC team.</div>';
function _renderQCDetail(po){
  const rec=poReceivedBySize(po),pend=qcPendingBySize(po),rw=qcInReworkBySize(po);
  const bc=qcBarcodeReadyBySize(po),bs=qcBstockBySize(po);
  const sizes=PO_FLOW_SIZES.filter(sz=>(rec[sz]||0)>0);
  // Reconciliation table
  const recRows=sizes.map(sz=>`<tr style="border-bottom:1px solid var(--border)">
    <td style="padding:8px;font-weight:700">${sz}</td>
    <td style="padding:8px;text-align:center">${rec[sz]||0}</td>
    <td style="padding:8px;text-align:center;font-weight:700;color:${(pend[sz]||0)?'#b45309':'#16a34a'}">${pend[sz]||'✓'}</td>
    <td style="padding:8px;text-align:center;color:var(--cat-chat)">${(rw[sz]||0)||'—'}</td>
    <td style="padding:8px;text-align:center;color:var(--accent-success);font-weight:600">${bc[sz]||0}</td>
    <td style="padding:8px;text-align:center;color:var(--accent-urgent);font-weight:600">${bs[sz]||0}</td>
  </tr>`).join('');
  // Disposition form (selected size)
  const pendSizes=PO_FLOW_SIZES.filter(sz=>(pend[sz]||0)>0);
  if(_qcSize&&!pendSizes.includes(_qcSize))_qcSize='';
  if(!_qcSize&&pendSizes.length)_qcSize=pendSizes[0];
  const dispPend=_qcSize?(pend[_qcSize]||0):0;
  const dispForm=!_qcCanRecord()?_QC_VIEW_ONLY:pendSizes.length?`
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap">
      <label style="font-size:13px;color:var(--muted)">Size</label>
      <select id="qc-size" onchange="window.qcPickSize(this.value)" style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:15px">
        ${pendSizes.map(sz=>`<option value="${sz}"${sz===_qcSize?' selected':''}>${sz} — ${pend[sz]} pending</option>`).join('')}
      </select>
      <span style="font-size:13px;color:var(--muted)">Pending: <b style="color:var(--accent-warning)">${dispPend}</b></span>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-bottom:10px">
      ${QC_BUCKETS.map(b=>`<div>
        <label style="font-size:12px;font-weight:600;color:${b.color};display:block;margin-bottom:3px">${b.label}</label>
        <input id="qc-in-${b.key}" type="number" min="0" max="${dispPend}" placeholder="0" oninput="window.qcCalcRemain(${dispPend})" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:7px;font-size:15px;text-align:center;font-family:inherit;box-sizing:border-box">
      </div>`).join('')}
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <span style="font-size:13px;color:var(--muted)">Unassigned: <b id="qc-remain" style="color:var(--accent-warning)">${dispPend}</b></span>
      <button class="mark-done-btn" id="qc-record-btn" style="width:auto;padding:9px 18px" onclick="window.qcRecord('${po.fbKey}')">Record disposition ✓</button>
    </div>`:'<div class="empty" style="padding:12px;text-align:center">All received pieces have been QC-dispositioned.</div>';
  // Rework-resolution form
  const rwSizes=PO_FLOW_SIZES.filter(sz=>(rw[sz]||0)>0);
  if(_qcRwSize&&!rwSizes.includes(_qcRwSize))_qcRwSize='';
  if(!_qcRwSize&&rwSizes.length)_qcRwSize=rwSizes[0];
  const rwPend=_qcRwSize?(rw[_qcRwSize]||0):0;
  const rwForm=!_qcCanRecord()?_QC_VIEW_ONLY:rwSizes.length?`
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <label style="font-size:13px;color:var(--muted)">Size</label>
      <select id="qc-rw-size" onchange="window.qcPickRwSize(this.value)" style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:15px">
        ${rwSizes.map(sz=>`<option value="${sz}"${sz===_qcRwSize?' selected':''}>${sz} — ${rw[sz]} in rework</option>`).join('')}
      </select>
      <input id="qc-rw-qty" type="number" min="0" max="${rwPend}" placeholder="qty" style="width:80px;padding:8px;border:1px solid var(--border);border-radius:7px;font-size:15px;text-align:center;font-family:inherit">
      <button class="btn-outline" style="width:auto;padding:8px 14px;margin:0;color:var(--accent-success);border-color:var(--accent-success)" onclick="window.qcResolveRework('${po.fbKey}','barcode')">→ Barcode (fixed)</button>
      <button class="btn-outline" style="width:auto;padding:8px 14px;margin:0;color:var(--accent-urgent);border-color:var(--accent-urgent)" onclick="window.qcResolveRework('${po.fbKey}','bstock')">→ B-stock</button>
    </div>`:'<div class="empty" style="padding:12px;text-align:center">No pieces in rework.</div>';

  return`<button class="back-btn" onclick="window.qcBack()">← Back to QC list</button>
  <div class="page-head"><div class="page-title">${po.id} — QC</div><div class="page-sub">${_gpEsc(po.name||'—')} · ${_gpEsc(po.code||'')}</div></div>
  <div class="card">${poReceiveBar(po)}</div>
  <div class="card"><div class="card-title">Reconciliation by size</div>
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13.5px">
      <thead><tr style="background:var(--surface-2)">
        <th style="padding:8px;text-align:left;font-size:11px;text-transform:uppercase;color:var(--muted)">Size</th>
        <th style="padding:8px;text-align:center;font-size:11px;text-transform:uppercase;color:var(--muted)">Recv</th>
        <th style="padding:8px;text-align:center;font-size:11px;text-transform:uppercase;color:var(--muted)">Pend QC</th>
        <th style="padding:8px;text-align:center;font-size:11px;text-transform:uppercase;color:var(--muted)">Rework</th>
        <th style="padding:8px;text-align:center;font-size:11px;text-transform:uppercase;color:var(--muted)">Barcode</th>
        <th style="padding:8px;text-align:center;font-size:11px;text-transform:uppercase;color:var(--muted)">B-stock</th>
      </tr></thead><tbody>${recRows}</tbody>
    </table></div>
  </div>
  <div class="card"><div class="card-title">Disposition <span style="font-weight:400;color:var(--muted);font-size:12px">split pending pieces — total can't exceed pending</span></div>${dispForm}</div>
  <div class="card"><div class="card-title">Resolve rework <span style="font-weight:400;color:var(--muted);font-size:12px">rafu / washing / alteration → fixed or B-stock</span></div>${rwForm}</div>
  <div style="height:80px"></div>`;
}

// ── QC handlers ──
window.qcSetSearch=function(v){
  _qcQ=v||'';
  clearTimeout(window._qcSearchTo);
  window._qcSearchTo=setTimeout(()=>{
    const m=_qcdSlot('qc-disposition');
    if(m){m.innerHTML=renderQCDisposition();const i=document.getElementById('qc-search');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length);}}
  },160);
};
window.qcOpen=function(fbKey){_qcSel=fbKey;_qcSize='';_qcRwSize='';const m=_qcdMain('qc-disposition');if(m)m.innerHTML=renderQCDisposition();};
window.qcBack=function(){_qcSel=null;const m=_qcdMain('qc-disposition');if(m)m.innerHTML=renderQCDisposition();};
window.qcPickSize=function(sz){_qcSize=sz;const m=_qcdMain('qc-disposition');if(m)m.innerHTML=renderQCDisposition();};
window.qcPickRwSize=function(sz){_qcRwSize=sz;const m=_qcdMain('qc-disposition');if(m)m.innerHTML=renderQCDisposition();};
window.qcCalcRemain=function(pending){
  let sum=0;QC_BUCKETS.forEach(b=>{sum+=parseInt(document.getElementById('qc-in-'+b.key)?.value)||0;});
  const el=document.getElementById('qc-remain');const btn=document.getElementById('qc-record-btn');
  const rem=pending-sum;
  if(el){el.textContent=rem;el.style.color=rem<0?'#dc2626':rem===0?'#16a34a':'#b45309';}
  if(btn){btn.disabled=(sum<=0||rem<0);btn.style.opacity=(sum<=0||rem<0)?'.5':'1';}
};
// The random part of the id of the i-th size of ONE sort press: the press id's own for the first size, then the last character moved on (the first character, a digit, stays).
function _qcSortRnd(rnd,i){if(!i)return rnd;const a='0123456789abcdefghijklmnopqrstuvwxyz';return rnd.slice(0,3)+a.charAt((a.indexOf(rnd.charAt(3))+i)%36);}
window.qcRecord=async function(fbKey,opts){
  opts=opts||{};   // QC flow v1 (switch off: nothing here is read): opts.pin = {employeeId, stamp} from netlify/functions/qc-pin.js; the screen passes it once it asks for the PIN
  // QC flow v1 (switch on): a screen that is not the old form passes its numbers as ARGUMENTS and gets a RESULT back ({ok:true,dispId,entryId,total,already?,sizes,press} | {ok:false,code,error}); the old form
  // (switch off, or neither opts.buckets nor opts.sizes) reads the size and the fields from the page and answers nothing, exactly as before.
  //   one size:   opts.size, opts.buckets {passed,rafu,washing,alteration,bstock}, opts.fault
  //   ALL SIZES AT ONCE: opts.sizes = {S:{buckets,fault}, M:{...}} (or a list [{size,buckets,fault}]): ONE PIN stamp, ONE press id, ONE transaction: every size is saved or none is.
  //   opts.press = {now, rnd} (13 digits, 4 letters or digits): the id of the press, made and KEPT by the screen before it saves, so a reload or a lost answer finds the same save (without it the writer makes one).
  const hasArgs=(opts.buckets!==undefined&&opts.buckets!==null)||(opts.sizes!==undefined&&opts.sizes!==null);
  const byArgs=hasArgs&&typeof qcv1On==='function'&&typeof session!=='undefined'&&!!session&&qcv1On(session.u);
  const RES=function(r){return byArgs?r:undefined;};
  if(!_qcCanRecord()){showToast('View only — your account cannot record QC.',true);return RES({ok:false,code:'forbidden',error:'View only — your account cannot record QC.'});}
  {const cr=typeof qcv1ClockReady==='function'&&typeof session!=='undefined'&&session?qcv1ClockReady(session.u):null;if(cr)await cr;}   // QC flow v1 (switch on): the server-synced clock is read first (js/qc-v1-write.js)
  const po=(typeof allPOs!=='undefined'?allPOs:[]).find(p=>p.fbKey===fbKey);
  if(!po){showToast('PO not found.',true);return RES({ok:false,code:'missing',error:'PO not found.'});}
  const fail=function(code,msg){showToast(msg,true);return RES({ok:false,code:code,error:msg});};
  // the sizes of this press: [{size, entries:[{kind,qty}], sum, fault, fv}]
  const multi=byArgs&&opts.sizes!==undefined&&opts.sizes!==null;
  let src;
  if(multi){
    src=Array.isArray(opts.sizes)?opts.sizes.slice():(typeof opts.sizes==='object'?Object.keys(opts.sizes).map(z=>Object.assign({},opts.sizes[z],{size:z})):[]);
    if(!src.length)return fail('invalid','Choose at least one size to save.');
  }else src=[{size:byArgs&&typeof opts.size==='string'&&opts.size?opts.size:_qcSize,buckets:byArgs?opts.buckets:null,fault:opts.fault}];
  const list=[];
  for(const x of src){
    const size=x&&typeof x.size==='string'&&x.size?x.size:'';
    if(!size)return fail('invalid','Pick a size.');
    if(list.some(y=>y.size===size))return fail('invalid','Size '+size+' is in the list twice.');
    const entries=[];let sum=0;
    QC_BUCKETS.forEach(b=>{const q=byArgs?(parseInt(x.buckets&&x.buckets[b.key])||0):(parseInt(document.getElementById('qc-in-'+b.key)?.value)||0);if(q>0){entries.push({kind:b.key,qty:q});sum+=q;}});
    if(!sum)return fail('invalid',multi?'Size '+size+': enter at least one quantity.':'Enter at least one quantity.');
    const fv=typeof qcv1SortFault==='function'?qcv1SortFault(po,session.u,entries,x.fault):null;   // QC flow v1 (switch off or an older PO = null): a bucket that is not plain QC Passed needs a fault type
    if(fv&&fv.error)return fail('invalid',(multi?'Size '+size+': ':'')+fv.error);
    list.push({size:size,entries:entries,sum:sum,fv:fv});
  }
  if(multi)list.sort((a,b)=>a.size<b.size?-1:a.size>b.size?1:0);   // the order fixes which id each size gets
  const total=list.reduce((a,x)=>a+x.sum,0),sizesKey=list.map(x=>x.size).join('+');
  if(_qcOfflineRefused())return RES({ok:false,code:'offline',error:'No connection. Nothing was saved.'});
  const bkey='disp:'+fbKey+':'+sizesKey;if(!_qcBusyStart(bkey))return RES({ok:false,code:'busy',error:'This save is already running.'});
  const btn=document.getElementById('qc-record-btn');if(btn){btn.disabled=true;btn.textContent='Saving…';}
  const idemKey='disp:'+fbKey+':'+(multi?'*:'+JSON.stringify(list.map(x=>[x.size,x.entries])):list[0].size+':'+JSON.stringify(list[0].entries));
  try{
    // QC M0: the live PO is read INSIDE the transaction and the pieces still waiting for QC are counted from it. Two people saving
    // on one PO both succeed (each appends to what is there NOW); a real over-count is refused with the live figure.
    const poRef=doc(db,'pos',fbKey),now=_qcNowMs(),ts=new Date(now).toISOString();
    const pr=byArgs&&opts.press&&/^\d{13}$/.test(String(opts.press.now))&&/^[A-Za-z0-9]{4}$/.test(String(opts.press.rnd))?{now:Number(opts.press.now),rnd:String(opts.press.rnd)}:null;
    const idem=pr||_qcIdemTake(idemKey),idNow=idem.now,rnd=idem.rnd;   // the ids of this press (the same after an error that may have saved); `now` above stays the time of this attempt (unconditional: switch off and old POs too)
    list.forEach((x,i)=>{x.dispId='QCD-'+idNow+'-'+_qcSortRnd(rnd,i);x.entryId=typeof qcwEntryId==='function'?qcwEntryId(fbKey,'disp',idNow,_qcSortRnd(rnd,i)):null;});   // QC M3: a flow:2 PO also gets ONE entry document per size (js/qc-write.js) in this same transaction; the ids are fixed here, so a retry finds them
    let merged=null,already=false,entryCount=null;
    await _qcTx(async tx=>{
      merged=null;already=false;entryCount=null;
      const live=await _qcLivePo(tx,poRef,po.id);
      const sg=typeof qcv1StampFor==='function'?qcv1StampFor(live,session.u,opts.pin,now):null;   // QC flow v1: the sort is stamped with the person who did it (ONE stamp for every size)
      if(sg&&sg.error)throw _qcRefusal(sg.error);
      const have=Array.isArray(live.qcDispositions)?live.qcDispositions:[];
      let found=0;
      for(const x of list){
        x.eref=x.entryId&&qcwLogs(live,session.u)?doc(db,'po_qc_entries',x.entryId):null;
        let there=false;
        if(x.eref){const ex=await tx.get(x.eref);if(ex&&typeof ex.exists==='function'&&ex.exists())there=true;}
        if(have.some(e=>e&&e.dispId===x.dispId))there=true;   // this press is already on the PO
        if(there)found++;
      }
      if(found===list.length){already=true;return;}
      if(found)throw _qcRefusal('Part of this save is on the PO already, and part is not. Nothing was changed. Ask the QC manager to look at '+po.id+'.');
      const pend=qcPendingBySize(live);
      for(const x of list)if(x.sum>(pend[x.size]||0))throw _qcRefusal(`Only ${pend[x.size]||0} pcs of size ${x.size} are waiting for QC now (you entered ${x.sum}).${_qcLastBy(live.qcDispositions)} Your numbers are kept: change them and save again.`);
      const stamp=_qcRowStamp(live,now);
      merged=have.slice();
      list.forEach(x=>{
        const fv=x.fv;
        merged=merged.concat(x.entries.map(e=>Object.assign({id:x.dispId+'-'+e.kind,dispId:x.dispId,size:x.size,kind:e.kind,qty:e.qty,ts,by:sg&&sg.byName?sg.byName:session.name},stamp,sg?qcv1RowExtra(sg):{},fv&&fv.faults[e.kind]?{fault:fv.faults[e.kind]}:{},fv&&fv.texts&&fv.texts[e.kind]?{faultText:fv.texts[e.kind]}:{})));
      });
      const patch={qcDispositions:merged};
      if(list.some(x=>x.eref)){
        // the rules bind EVERY entry of a commit to the same qcEntryCount + 1 (getAfter == get + 1), so N entries in one transaction need the count to rise by ONE, not N
        entryCount=qcwNextCount(live);patch.qcEntryCount=entryCount;
        list.forEach(x=>{
          if(!x.eref)return;
          const buckets={};x.entries.forEach(e=>{buckets[e.kind]=e.qty;});
          const fv=x.fv;
          const eb=qcwBuild(fbKey,live,{u:session.u,name:sg&&sg.byName?sg.byName:session.name,now},{type:'disp',id:x.entryId,size:x.size,buckets,total:x.sum,note:fv&&fv.summary?_qcv1Note(fv.summary,sg&&sg.tag?sg.tag:''):(sg&&sg.tag?sg.tag:undefined),fault:fv&&fv.single?fv.single:undefined});
          if(eb.error)throw _qcRefusal(eb.error);
          x.eb=eb;
        });
        list.forEach(x=>{if(x.eref)tx.set(x.eref,x.eb.data);});
      }
      tx.update(poRef,patch);
    });
    _qcIdemDone(idemKey);
    const sizes={};list.forEach(x=>{sizes[x.size]={dispId:x.dispId,entryId:x.entryId,total:x.sum};});
    const ans=Object.assign({ok:true,dispId:list[0].dispId,entryId:list[0].entryId,total:total,press:{now:idNow,rnd:rnd}},multi?{sizes:sizes}:{});
    if(already){showToast('Already saved: this disposition was recorded.');{const m=_qcdSlot('qc-disposition');if(m)m.innerHTML=renderQCDisposition();}return RES(Object.assign({already:true},ans));}
    _qcPatchPo(fbKey,entryCount===null?{qcDispositions:merged}:{qcDispositions:merged,qcEntryCount:entryCount});
    await logActivity('QC disposition',list.map(x=>`${po.id} ${x.size} — ${x.entries.map(e=>e.kind+'×'+e.qty).join(', ')}`).join('; ')+` by ${session.name}`).catch(()=>{});
    showToast(`Disposition recorded ✓ — ${total} pcs`);
    {const m=_qcdSlot('qc-disposition');if(m)m.innerHTML=renderQCDisposition();}
    return RES(ans);
  }catch(e){if(e&&e.qcRefuse)_qcIdemDone(idemKey);_qcFailToast(e);if(btn){btn.disabled=false;btn.textContent='Record disposition ✓';}return RES({ok:false,code:e&&e.qcRefuse?'refused':'failed',error:String(e&&e.message||e)});}
  finally{_qcBusyEnd(bkey);}
};
// QC R0 (17 Dec 2026): what is still open in rework for one size, GROUP by group. A group is one disposition row that sent pieces to
// rework (kind rafu | washing | alteration); a resolution row carries `src` (the group id) and `from` (its bucket). Old resolution rows
// carry neither: together they are a per-size pool that is taken off the oldest groups first, so nothing is counted twice and nothing
// is rewritten. -> [{id,from,qty,tagged,open}] oldest first (array order), open >= 0.
const _QC_RW_BUCKETS=['rafu','washing','alteration'];
function _qcReworkGroups(po,size){
  const rows=Array.isArray(po&&po.qcDispositions)?po.qcDispositions:[];
  const groups=[];
  rows.forEach(e=>{if(e&&e.size===size&&_QC_RW_BUCKETS.indexOf(e.kind)>-1&&(Number(e.qty)||0)>=0)groups.push({id:e.id,from:e.kind,qty:Number(e.qty)||0,tagged:0,open:0});});
  // QC M3: a voided disposition appends a NEGATIVE row (src = the row it cancels, js/qc-write.js) that takes its group back to nothing
  rows.forEach(e=>{if(e&&e.size===size&&_QC_RW_BUCKETS.indexOf(e.kind)>-1&&(Number(e.qty)||0)<0&&typeof e.src==='string'){const g=groups.find(x=>x.id===e.src);if(g)g.qty+=Number(e.qty);}});
  let untagged=0;
  rows.forEach(e=>{
    if(!e||e.size!==size||(e.kind!=='rework_to_barcode'&&e.kind!=='rework_to_bstock'))return;
    const q=Number(e.qty)||0,g=typeof e.src==='string'?groups.find(x=>x.id===e.src):null;
    if(g)g.tagged+=q;else untagged+=q;
  });
  groups.forEach(g=>{g.open=Math.max(0,g.qty-g.tagged);g.openTagged=g.open;});
  groups.forEach(g=>{const t=Math.min(g.open,untagged);g.open-=t;untagged-=t;});
  return groups;
}
// The rows one resolution writes: pieces go to the OLDEST open group first (fixed pieces first, then failed), one row per group and
// destination. The first row's id is the entry id (as the single row always was); the others add -2, -3 ...
function _qcReworkRows(groups,from,fixed,failed,entryId,size,ts,by,stamp){
  const use=groups.filter(g=>!from||g.from===from);
  const rows=[];let n=0;
  const take=(kind,qty)=>{
    for(const g of use){
      if(qty<=0)break;
      const t=Math.min(qty,from?g.openTagged:g.open);if(t<=0)continue;
      qty-=t;if(from)g.openTagged-=t;else g.open-=t;
      n++;rows.push(Object.assign({id:n===1?entryId:entryId+'-'+n,dispId:entryId,size,kind,qty:t,from:g.from,src:g.id,ts,by},stamp));
    }
  };
  take('rework_to_barcode',fixed);take('rework_to_bstock',failed);
  return rows;
}
// opts (optional, for scripts and tests; the screen passes none): {size, from:'rafu'|'washing'|'alteration', fixed, failed, qty, opId}.
// With fixed and/or failed one entry can carry both destinations; `from` limits it to one bucket; `opId` makes a repeated press find
// the first save ("already saved") instead of resolving more pieces.
window.qcResolveRework=async function(fbKey,dest,opts){
  opts=opts||{};
  // QC flow v1 (switch on): a screen that passes opts.fixed / opts.failed (and opts.size) gets a RESULT back ({ok:true,entryId,qty,already?} | {ok:false,code,error}); the old form answers nothing, as before.
  const byArgs=(opts.fixed!==undefined||opts.failed!==undefined)&&typeof qcv1On==='function'&&typeof session!=='undefined'&&!!session&&qcv1On(session.u);
  const RES=function(r){return byArgs?r:undefined;};
  if(!_qcCanRecord()){showToast('View only — your account cannot record QC.',true);return RES({ok:false,code:'forbidden',error:'View only — your account cannot record QC.'});}
  {const cr=typeof qcv1ClockReady==='function'&&typeof session!=='undefined'&&session?qcv1ClockReady(session.u):null;if(cr)await cr;}   // QC flow v1 (switch on): the server-synced clock is read first (js/qc-v1-write.js)
  const po=(typeof allPOs!=='undefined'?allPOs:[]).find(p=>p.fbKey===fbKey);
  if(!po){showToast('PO not found.',true);return RES({ok:false,code:'missing',error:'PO not found.'});}
  const size=opts.size||_qcRwSize;if(!size){showToast('Pick a size.',true);return RES({ok:false,code:'invalid',error:'Pick a size.'});}
  let fixed=0,failed=0;
  if(opts.fixed!==undefined||opts.failed!==undefined){fixed=Math.max(0,parseInt(opts.fixed)||0);failed=Math.max(0,parseInt(opts.failed)||0);}
  else{const q=parseInt(opts.qty!=null?opts.qty:document.getElementById('qc-rw-qty')?.value)||0;if(dest==='barcode')fixed=q;else failed=q;}
  const qty=fixed+failed;
  if(qty<=0){showToast('Enter a quantity.',true);return RES({ok:false,code:'invalid',error:'Enter a quantity.'});}
  const from=opts.from&&_QC_RW_BUCKETS.indexOf(opts.from)>-1?opts.from:'';
  if(opts.from&&!from){showToast('Pick rafu, washing or alteration.',true);return RES({ok:false,code:'invalid',error:'Pick rafu, washing or alteration.'});}
  const v1=typeof qcv1Rework==='function'?qcv1Rework(po,session.u,{fixed,failed,fault:opts.fault,pin:opts.pin,note:opts.note,opId:opts.opId}):null;   // QC flow v1 (switch off = null)
  if(v1&&v1.error){showToast(v1.error,true);return RES({ok:false,code:'invalid',error:v1.error});}
  if(_qcOfflineRefused())return RES({ok:false,code:'offline',error:'No connection. Nothing was saved.'});
  const bkey='rework:'+fbKey+':'+size+':'+(opts.opId||(from+'/'+fixed+'/'+failed));if(!_qcBusyStart(bkey))return RES({ok:false,code:'busy',error:'This save is already running.'});   // a second press of the SAME entry while it saves does nothing
  try{
    const poRef=doc(db,'pos',fbKey),now=_qcNowMs(),ts=new Date(now).toISOString();
    const entryId=opts.opId||('RWR-'+now+'-'+_qcRand4());
    let merged=null,already=false,entryCount=null;
    await _qcTx(async tx=>{
      merged=null;already=false;entryCount=null;
      const live=await _qcLivePo(tx,poRef,po.id);
      const have=Array.isArray(live.qcDispositions)?live.qcDispositions:[];
      if(opts.opId&&have.some(e=>e&&e.dispId===opts.opId)){already=true;return;}
      const groups=_qcReworkGroups(live,size);
      const bucketOpen=from?groups.filter(g=>g.from===from).reduce((a,g)=>a+g.openTagged,0):groups.reduce((a,g)=>a+g.open,0);
      const avail=Math.min(bucketOpen,qcInReworkBySize(live)[size]||0);
      if(qty>avail)throw _qcRefusal(`Only ${avail} pcs of size ${size}${from?' ('+from+')':''} are in rework now (you entered ${qty}).${_qcLastBy(live.qcDispositions)}`);
      const rows=_qcReworkRows(groups,from,fixed,failed,entryId,size,ts,v1&&v1.byName?v1.byName:session.name,Object.assign(_qcRowStamp(live,now),v1?qcv1RowExtra(v1):{}));
      if(rows.reduce((a,r)=>a+r.qty,0)!==qty)throw _qcRefusal(`Only part of those ${qty} pcs of size ${size} can be traced to a rework batch. Nothing was saved. Reload and try again.`);
      merged=have.concat(rows);
      const patch={qcDispositions:merged};
      if(v1){   // QC flow v1: ONE rework entry in the same transaction, bound to qcEntryCount + 1
        const eb=qcv1ReworkDoc(fbKey,live,entryId,v1,now,size,qty);if(eb.error)throw _qcRefusal(eb.error);
        const eref=doc(db,'po_qc_entries',eb.id),ex=await tx.get(eref);
        if(ex&&typeof ex.exists==='function'&&ex.exists())throw _qcRefusal('That rework entry was recorded already. Nothing was added twice.');
        entryCount=qcwNextCount(live);patch.qcEntryCount=entryCount;tx.set(eref,eb.data);
      }
      tx.update(poRef,patch);
    });
    if(already){showToast('Already saved: that rework entry was recorded a moment ago. Nothing was added twice.');return RES({ok:true,already:true,entryId:entryId,qty:qty});}
    _qcPatchPo(fbKey,entryCount===null?{qcDispositions:merged}:{qcDispositions:merged,qcEntryCount:entryCount});
    const detail=fixed&&failed?`fixed ${fixed}, failed ${failed}${from?' ('+from+')':''}`:`${qty} → ${fixed?'barcode':'bstock'}`;
    await logActivity('QC rework resolved',`${po.id} ${size} — ${detail} by ${session.name}`).catch(()=>{});
    showToast(fixed&&failed?`${fixed} ${size} fixed, ${failed} failed → B-stock ✓`:`${qty} ${size} resolved → ${fixed?'Barcode':'B-stock'} ✓`);
    {const m=_qcdSlot('qc-disposition');if(m)m.innerHTML=renderQCDisposition();}
    return RES({ok:true,entryId:entryId,qty:qty,fixed:fixed,failed:failed});
  }catch(e){_qcFailToast(e);return RES({ok:false,code:e&&e.qcRefuse?'refused':'failed',error:String(e&&e.message||e)});}
  finally{_qcBusyEnd(bkey);}
};

// ── B-stock carton inventory (Faizan / managers) ──────────────────────────
// The bstock pool generated at QC (qcBstockBySize) is boxed into numbered
// cartons, tagged PO · product · size, and later transferred out. Own
// collections (lazy-loaded): bstock_items (one doc per assignment) +
// bstock_cartons (carton meta + status). See PO_PRODUCTION_FLOW_PLAN.md §4.6.
let allBstockItems=[];
let allBstockCartons=[];
let _bstockLoaded=false;
let _bstockTab='unassigned';
async function loadBstockData(){
  try{
    const[iSnap,cSnap]=await Promise.all([
      getDocs(collection(db,'bstock_items')).catch(()=>({docs:[]})),
      getDocs(collection(db,'bstock_cartons')).catch(()=>({docs:[]}))
    ]);
    allBstockItems=iSnap.docs.map(d=>({...d.data(),_id:d.id}));
    allBstockCartons=cSnap.docs.map(d=>({...d.data(),_id:d.id}));
    _bstockLoaded=true;
  }catch(e){console.warn('[production] bstock load failed',e);}
}
function bstockAssignedBySize(po){
  const out={};
  (allBstockItems||[]).forEach(it=>{if(it.poId===po.id&&it.size)out[it.size]=(out[it.size]||0)+(Number(it.qty)||0);});
  return out;
}
function bstockUnassignedBySize(po){
  const gen=qcBstockBySize(po),asn=bstockAssignedBySize(po),out={};
  PO_FLOW_SIZES.forEach(sz=>{const v=Math.max(0,(gen[sz]||0)-(asn[sz]||0));if(v)out[sz]=v;});
  return out;
}
function _bstockOpenPOs(){
  return (typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]).filter(p=>_mapTotal(bstockUnassignedBySize(p))>0);
}

function renderBstock(){
  const openCartons=allBstockCartons.filter(c=>c.status!=='transferred');
  const totalPcs=allBstockItems.reduce((a,it)=>a+(Number(it.qty)||0),0);
  const unas=_bstockOpenPOs().reduce((a,p)=>a+_mapTotal(bstockUnassignedBySize(p)),0);
  return`<div class="page-head"><div class="page-title">B-Stock Inventory</div><div class="page-sub">${totalPcs} pcs boxed · ${allBstockCartons.length} carton${allBstockCartons.length!==1?'s':''} · ${unas} unassigned</div></div>
  <div class="gp-tabs">
    <button class="gp-tab${_bstockTab==='unassigned'?' active':''}" aria-pressed="${_bstockTab==='unassigned'}" onclick="window.bstockTab('unassigned')">Unassigned${unas?` (${unas})`:''}</button>
    <button class="gp-tab${_bstockTab==='cartons'?' active':''}" aria-pressed="${_bstockTab==='cartons'}" onclick="window.bstockTab('cartons')">Cartons${openCartons.length?` (${openCartons.length})`:''}</button>
  </div>
  <div id="bstock-tab-content">${_bstockTab==='cartons'?_bstockCartonsHTML():_bstockUnassignedHTML()}</div>
  <div style="height:80px"></div>`;
}
function _bstockCartonOptions(){
  const open=allBstockCartons.filter(c=>c.status!=='transferred').sort((a,b)=>(b.no||0)-(a.no||0));
  return`<option value="">Carton…</option>${open.map(c=>`<option value="${_gpEsc(c._id)}">${_gpEsc(c.id)}</option>`).join('')}<option value="__new__">+ New carton</option>`;
}
function _bstockUnassignedHTML(){
  const pos=_bstockOpenPOs();
  if(!pos.length)return'<div class="empty" style="padding:28px;text-align:center">No unassigned B-stock. Pieces marked B-stock at QC appear here to box.</div>';
  const canAssign=!_qcQaView()&&(isPacking()||['owner','manager'].includes(session.role));
  return pos.map(po=>{
    const un=bstockUnassignedBySize(po);
    const rows=PO_FLOW_SIZES.filter(sz=>(un[sz]||0)>0).map(sz=>`<tr style="border-bottom:1px solid var(--border)">
      <td style="padding:8px;font-weight:700">${sz}</td>
      <td style="padding:8px;text-align:center;color:var(--accent-urgent);font-weight:700">${un[sz]}</td>
      ${canAssign?`<td style="padding:8px;text-align:right">
        <div style="display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end">
          <input id="bs-qty-${po.fbKey}-${sz}" type="number" min="1" max="${un[sz]}" placeholder="qty" style="width:64px;padding:6px;border:1px solid var(--border);border-radius:6px;font-size:14px;text-align:center;font-family:inherit">
          <select id="bs-carton-${po.fbKey}-${sz}" style="padding:6px;border:1px solid var(--border);border-radius:6px;font-size:14px;font-family:inherit">${_bstockCartonOptions()}</select>
          <button class="btn-outline" style="width:auto;padding:6px 12px;margin:0" onclick="window.bstockAssign('${po.fbKey}','${sz}')">Box</button>
        </div></td>`:'<td></td>'}
    </tr>`).join('');
    return`<div class="card"><div class="card-title">${po.id} <span style="font-weight:400;color:var(--muted);font-size:13px">${_gpEsc(po.name||'')} · ${_gpEsc(po.code||'')}</span></div>
      <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:14px">
        <thead><tr style="background:var(--surface-2)"><th style="padding:8px;text-align:left;font-size:12px;text-transform:uppercase;color:var(--muted)">Size</th><th style="padding:8px;text-align:center;font-size:12px;text-transform:uppercase;color:var(--muted)">Unassigned</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>
    </div>`;
  }).join('');
}
function _bstockCartonsHTML(){
  if(!allBstockCartons.length)return'<div class="empty" style="padding:28px;text-align:center">No cartons yet. Box some B-stock from the Unassigned tab.</div>';
  const canTransfer=!_qcQaView()&&(isPacking()||['owner','manager'].includes(session.role));
  const cartons=allBstockCartons.slice().sort((a,b)=>(b.no||0)-(a.no||0));
  return cartons.map(c=>{
    const items=allBstockItems.filter(it=>it.cartonId===c._id);
    const tot=items.reduce((a,it)=>a+(Number(it.qty)||0),0);
    const transferred=c.status==='transferred';
    return`<div class="card" style="${transferred?'opacity:.75':''}">
      <div class="card-title" style="display:flex;justify-content:space-between;align-items:center">
        <span class="bsc-box"><span class="bsc-boxlabel">Box</span> <span class="bsc-boxno">${_gpEsc(c.id)}</span> <span style="font-weight:400;color:var(--muted);font-size:13px">${tot} pcs · ${items.length} line${items.length!==1?'s':''}</span></span>
        <span style="font-size:12px;font-weight:700;padding:3px 9px;border-radius:6px;background:${transferred?'#f0f0f0':'#dcfce7'};color:${transferred?'var(--muted)':'#16a34a'}">${transferred?'Transferred':'Open'}</span>
      </div>
      <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13.5px">
        <thead><tr style="background:var(--surface-2)"><th style="padding:7px;text-align:left;font-size:11px;text-transform:uppercase;color:var(--muted)">PO</th><th style="padding:7px;text-align:left;font-size:11px;text-transform:uppercase;color:var(--muted)">Article</th><th style="padding:7px;text-align:center;font-size:11px;text-transform:uppercase;color:var(--muted)">Size</th><th style="padding:7px;text-align:center;font-size:11px;text-transform:uppercase;color:var(--muted)">Qty</th><th style="padding:7px;text-align:left;font-size:11px;text-transform:uppercase;color:var(--muted)">By</th></tr></thead>
        <tbody>${items.map(it=>`<tr style="border-bottom:1px solid var(--border)"><td style="padding:7px;font-weight:600">${_gpEsc(it.poId||'')}</td><td style="padding:7px">${_gpEsc(it.productCode||it.article||'')}</td><td style="padding:7px;text-align:center;font-weight:700">${_gpEsc(it.size||'')}</td><td style="padding:7px;text-align:center;color:var(--accent-urgent);font-weight:700">${it.qty||0}</td><td style="padding:7px;color:var(--muted)">${_gpEsc(it.assignedBy||'')}</td></tr>`).join('')||'<tr><td colspan="5" style="padding:10px;text-align:center;color:var(--muted)">Empty carton</td></tr>'}</tbody>
      </table></div>
      <button class="mark-done-btn bsc-print-btn" style="width:auto;padding:8px 16px;margin-top:10px;margin-right:8px" onclick="window.bstockPrintCarton('${_gpEsc(c._id)}')">Print PDF (box ${_gpEsc(c.id)})</button>
      ${(!transferred&&canTransfer&&items.length)?`<button class="mark-done-btn" style="width:auto;padding:8px 16px;margin-top:10px" onclick="window.bstockTransferCarton('${_gpEsc(c._id)}')">Transfer carton out →</button>`:''}
    </div>`;
  }).join('');
}


// ── QC M0.7: the carton sheet (A5 packing list with the BOX NUMBER) ────────────────────────────────────────────────────────
// bstockCartonPdfData is PURE: the carton and its lines in, everything the print engine draws out (the engine computes nothing).
// A line that is voided or has no positive quantity is left out; lines of one PO x article x size are summed (it is a packing list,
// not the audit log). Sizes sort XS..2XL, then waist numbers, then anything else.
const _BSC_SIZE_ORDER=['XXXS','XXS','XS','S','M','L','XL','XXL','2XL','3XL'];
function _bscSizeRank(sz){
  const s=String(sz==null?'':sz).trim().toUpperCase(),i=_BSC_SIZE_ORDER.indexOf(s);
  if(i>-1)return[0,i,''];
  const n=Number(s);
  if(s!==''&&Number.isFinite(n))return[1,n,''];
  return[2,0,s];
}
function _bscCmpSize(a,b){
  const x=_bscSizeRank(a),y=_bscSizeRank(b);
  return x[0]-y[0]||x[1]-y[1]||(x[2]<y[2]?-1:x[2]>y[2]?1:0);
}
function _bscStampText(ms){
  const n=Number(ms);if(!Number.isFinite(n)||n<=0)return'';
  const d=new Date(n+5*3600000),M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];   // Pakistan time, UTC+5, no daylight saving
  const p=v=>String(v).padStart(2,'0');
  return d.getUTCDate()+' '+M[d.getUTCMonth()]+' '+d.getUTCFullYear()+' '+p(d.getUTCHours())+':'+p(d.getUTCMinutes());
}
function _bscQrMatrix(text){
  if(typeof gpxQrMatrix==='function')return gpxQrMatrix(text);
  if(typeof qrcode!=='function')return null;
  try{const q=qrcode(0,'M');q.addData(String(text));q.make();const n=q.getModuleCount(),m=[];for(let r=0;r<n;r++){const row=[];for(let c=0;c<n;c++)row.push(!!q.isDark(r,c));m.push(row);}return m;}catch(e){return null;}
}
function _bscBars(text){
  if(typeof gpxBarcodeBars==='function')return gpxBarcodeBars(text);
  const t=String(text==null?'':text);
  if(!t||t.length>24||!/^[\x20-\x7e]+$/.test(t)||typeof JsBarcode!=='function')return null;
  try{const o={};JsBarcode(o,t,{format:'CODE128'});const e=o.encodings&&o.encodings[0];if(!e||typeof e.data!=='string'||!/^[01]+$/.test(e.data))return null;return e.data.split('').map(c=>c==='1'?1:0);}catch(e){return null;}
}
function _bscLink(id){
  let base='/';try{base=String(location.origin||'')+String(location.pathname||'/');}catch(e){}
  return base+'#ctn='+encodeURIComponent(String(id||''));
}
function bstockCartonPdfData(carton,items,opts){
  opts=opts||{};
  const c=carton||{},id=String(c.id||c._id||'');
  const live=(Array.isArray(items)?items:[]).filter(it=>it&&!it.voided&&Number(it.qty)>0);
  const rows=[],byKey={},bySize={},names=[];
  let total=0;
  live.forEach(it=>{
    const q=Math.floor(Number(it.qty)),po=String(it.poId||''),code=String(it.productCode||it.article||''),size=String(it.size==null?'':it.size);
    const k=po+'\u0001'+code+'\u0001'+size;
    if(!byKey[k]){byKey[k]={po,code,name:String(it.poName||''),size,qty:0};rows.push(byKey[k]);}
    byKey[k].qty+=q;total+=q;bySize[size]=(bySize[size]||0)+q;
    if(it.assignedBy&&names.indexOf(String(it.assignedBy))<0)names.push(String(it.assignedBy));
  });
  rows.sort((a,b)=>(a.po<b.po?-1:a.po>b.po?1:0)||(a.code<b.code?-1:a.code>b.code?1:0)||_bscCmpSize(a.size,b.size));
  const sizeSummary=Object.keys(bySize).sort(_bscCmpSize).map(sz=>({size:sz,qty:bySize[sz]}));
  const status=c.voided?'void':(c.status==='transferred'?'transferred':'open');
  const boxedBy=names.length>3?names.slice(0,3).concat(['+ '+(names.length-3)]):names;
  const data={
    id,documentNumber:id,status,
    transferredOn:status==='transferred'&&c.transferredAt?_bscStampText(Date.parse(c.transferredAt)).split(' ').slice(0,3).join(' '):'',
    transferBy:c.transferBy||'',
    printedAt:_bscStampText(opts.now!=null?opts.now:Date.now()),printedBy:opts.by||'',
    boxedBy,lineCount:live.length,totalPieces:total,rows,sizeSummary
  };
  if(c.rev)data.rev=c.rev;
  if(opts.qr)data.qr=opts.qr;
  if(opts.barcode){data.barcode=opts.barcode;data.barcodeText=id;}
  return data;
}
window.bstockPrintCarton=async function(cartonId){
  try{
    const c=(typeof allBstockCartons!=='undefined'&&Array.isArray(allBstockCartons)?allBstockCartons:[]).find(x=>x&&(x._id===cartonId||x.id===cartonId));
    if(!c){showToast('Carton '+cartonId+' is not on this page. Refresh and try again.',true);return;}
    if(typeof window.printDocument!=='function'){showToast('The print engine is not loaded. Refresh and try again.',true);return;}
    const items=(typeof allBstockItems!=='undefined'&&Array.isArray(allBstockItems)?allBstockItems:[]).filter(it=>it&&it.cartonId===c._id);
    const id=String(c.id||c._id);
    const data=bstockCartonPdfData(c,items,{by:(typeof session!=='undefined'&&session&&session.name)||'',qr:_bscQrMatrix(_bscLink(id)),barcode:_bscBars(id)});
    await window.printDocument({type:'bstock-carton',data,filename:'carton-'+id+'.pdf'});
  }catch(e){
    try{console.error('[bstock] carton print failed',e);}catch(x){}
    showToast('Could not print the carton sheet: '+((e&&e.message)||'unknown error'),true);
  }
};

// ── B-stock handlers ──
window.bstockTab=function(tab,quiet){_bstockTab=tab;if(quiet)return;const m=_qcdSlot('bstock');if(m)m.innerHTML=renderBstock();};
// ── B-stock carton numbers ('CTN-012' <-> 12) ──────────────────────────────
function _ctnIdFor(n){return'CTN-'+String(n).padStart(3,'0');}
function _ctnNumberOf(v){
  if(typeof v==='number')return Number.isFinite(v)&&v>0?Math.floor(v):null;     // a carton's `no` field
  const m=/^CTN-0*(\d+)$/i.exec(String(v==null?'':v).trim());return m?parseInt(m[1],10):null;
}
async function _ctnFloorNow(){
  const loaded=[];
  (typeof allBstockCartons!=='undefined'&&Array.isArray(allBstockCartons)?allBstockCartons:[]).forEach(c=>{if(!c)return;if(c.id)loaded.push(c.id);if(c._id)loaded.push(c._id);if(c.no)loaded.push(Number(c.no));});
  return numberFloorNow({collection:'bstock_cartons',loaded,numberOf:_ctnNumberOf,what:'B-stock carton',also:['no']});
}
// QC M0: what is already boxed for a PO / sits in a carton, read from the SERVER (a transaction cannot query). Used only as a lower bound
// beside the PO's own bsBoxed counter, so a box made by an older cached page (which writes no counter) is still counted. -> items or null
async function _bstockFreshItems(field,value){
  try{
    const snap=await getDocs(query(collection(db,'bstock_items'),where(field,'==',value)));
    if(!snap||(snap.metadata&&snap.metadata.fromCache===true))return null;
    return (snap.docs||[]).map(d=>Object.assign({},d.data(),{_id:d.id}));
  }catch(e){return null;}
}
// The per-size boxed counts the box check uses: the larger of the PO's own counter and a fresh count of its item documents.
function _bstockBoxedMap(live,freshItems){
  const m={};
  (freshItems||[]).forEach(it=>{if(it&&it.size&&!it.voided)m[it.size]=(m[it.size]||0)+(Number(it.qty)||0);});
  const c=(live&&live.bsBoxed&&typeof live.bsBoxed==='object')?live.bsBoxed:{};
  Object.keys(c).forEach(k=>{m[k]=Math.max(m[k]||0,Number(c[k])||0);});
  return m;
}
// QC flow v1 (switch on): a save that needs the PIN of the person and was called without one asks through the keypad the screen registered (qcv1SetKeypad); no keypad = one plain refusal
// (code 'pin'). A manager's own login needs none. -> opts (with .pin when one was asked); throws a PIN refusal.
async function _qcKeypadPin(opts,reason,noKeypad,notEntered){
  if(opts.pin===undefined&&typeof qcv1PinNeeded==='function'&&qcv1PinNeeded(session.u)){
    if(typeof qcv1KeypadReady!=='function'||!qcv1KeypadReady())throw _qcPinRefusal(noKeypad);
    const g=await qcv1GetPin({reason:reason});
    if(!g.ok)throw _qcPinRefusal(g.error||notEntered);
    return Object.assign({},opts,{pin:g.pin});
  }
  return opts;
}
window.bstockAssign=async function(fbKey,size,opts){
  opts=opts||{};   // QC flow v1 (switch on): opts.pin = the PIN stamp of the person who boxes (qcv1GetPin); without the switch it is not read
  // QC flow v1 (switch ON only): the writer ANSWERS a result, {ok:true,itemId,cartonId,size,qty} | {ok:false,code,error}; the existing screen's call (two arguments, the numbers read from the page) is the same call.
  // A missing PIN is asked through the keypad the screen registered (qcv1SetKeypad); no keypad = one plain refusal, code 'pin', nothing written. Switch off: no answer and no PIN, exactly as before.
  const byRes=typeof qcv1On==='function'&&typeof session!=='undefined'&&!!session&&qcv1On(session.u);
  const RES=function(r){return byRes?r:undefined;};
  if(_qcQaRefused())return RES({ok:false,code:'forbidden',error:'View only — the QA account cannot write.'});
  if(_qcRoleRefused())return RES({ok:false,code:'forbidden',error:_qcRoleMsg()});
  const po=(typeof allPOs!=='undefined'?allPOs:[]).find(p=>p.fbKey===fbKey);if(!po){showToast('PO not found.',true);return RES({ok:false,code:'missing',error:'PO not found.'});}
  const qty=parseInt(document.getElementById(`bs-qty-${fbKey}-${size}`)?.value)||0;
  const cartonSel=document.getElementById(`bs-carton-${fbKey}-${size}`)?.value||'';
  if(qty<=0){showToast('Enter a quantity.',true);return RES({ok:false,code:'invalid',error:'Enter a quantity.'});}
  if(!cartonSel){showToast('Choose or create a carton.',true);return RES({ok:false,code:'invalid',error:'Choose or create a carton.'});}
  if(_qcOfflineRefused())return RES({ok:false,code:'offline',error:'No connection. Nothing was saved; your numbers are kept. Try again when you are back online.'});
  const bkey='box:'+fbKey+':'+size;if(!_qcBusyStart(bkey))return RES({ok:false,code:'busy',error:'This save is already running.'});
  let idemKey=null;
  try{
    if(byRes)opts=await _qcKeypadPin(opts,'box B-stock','Boxing B-stock needs your PIN, and this screen has no PIN keypad yet. Nothing was boxed.','The PIN was not entered. Nothing was boxed.');
    const floor=cartonSel==='__new__'?await _ctnFloorNow():0;   // first, as before: a list that cannot be trusted refuses before anything is read or written
    const freshItems=await _bstockFreshItems('poId',po.id);
    if(freshItems===null)throw _qcRefusal('Could not check what is already boxed for '+po.id+'. Nothing was saved. Check your connection and try again.');
    const poRef=doc(db,'pos',fbKey);
    {const cr=typeof qcv1ClockReady==='function'?qcv1ClockReady(session.u):null;if(cr)await cr;}   // QC flow v1 (switch on): the server-synced clock is read first (js/qc-v1-write.js)
    const now=_qcNowMs(),stampIso=new Date(now).toISOString();
    // QC flow v1 (switch on): this press has ONE item id, kept while it ends in an error that may have saved, so Save again (or the SDK re-running the save after a lost answer) finds the
    // first item instead of boxing the pieces twice. Switch off: idem = null, the id is new every time, exactly as before.
    idemKey=byRes?'box:'+fbKey+':'+size+':'+cartonSel+':'+qty:null;_qcIdemSeed(idemKey,opts.press);const idem=idemKey?_qcIdemTake(idemKey):null;
    const itemId='BSI-'+(idem?idem.now:now)+'-'+(idem?idem.rnd:_qcRand4());
    let dup=null;   // the item this very press already saved: nothing more is boxed
    const dupCheck=async tx=>{if(!idem)return;const ex=await tx.get(doc(db,'bstock_items',itemId));if(ex&&typeof ex.exists==='function'&&ex.exists()){const x=_qcRefusal('Already boxed.');x.qcDup={cartonId:(ex.data()||{}).cartonId||''};throw x;}};
    let sg=null;   // QC flow v1: the person who boxes (null with the switch off or on an older PO)
    // the check, on the PO as it is NOW: B-stock made by QC less what is already boxed
    const judge=live=>{
      sg=typeof qcv1StampFor==='function'?qcv1StampFor(live,session.u,opts.pin,now):null;
      if(sg&&sg.error)throw _qcRefusal(sg.error);
      const boxed=_bstockBoxedMap(live,freshItems),made=qcBstockBySize(live)[size]||0,unas=Math.max(0,made-(boxed[size]||0));
      if(qty>unas)throw _qcRefusal(`Only ${unas} pcs of size ${size} are waiting to be boxed now (you entered ${qty}). Someone else may have just boxed some; nothing was saved.`);
      const next=Object.assign({},boxed);next[size]=(next[size]||0)+qty;return next;
    };
    const itemRec=(live,cid)=>Object.assign({id:itemId,poId:po.id,poName:po.name||'',productCode:po.code||'',article:po.code||'',size,qty,cartonId:cid,cartonNo:cid,assignedBy:(sg&&sg.byName)||session.name,assignedAt:stampIso,transferred:false,ts:now},_qcRowStamp(live,now));
    let cartonId=cartonSel,boxedNext=null,itemDoc=null,cartonDoc=null,cartonCount=null;
    if(cartonSel==='__new__'){
      // The CTN number is minted INSIDE the transaction that writes the carton AND the first item boxed into it (createWithNextId).
      const stamp=stampIso,stampTs=now;
      const made=await _qcMint(()=>createWithNextId({field:'bstock_carton',collection:'bstock_cartons',floor,idFor:_ctnIdFor,
        build:(n,cid)=>({id:cid,no:n,status:'open',createdBy:session.name,createdAt:stamp,ts:stampTs,itemCount:1}),
        reads:async tx=>{await dupCheck(tx);const live=await _qcLivePo(tx,poRef,po.id);boxedNext=judge(live);return {data:()=>live};},
        writes:(tx,m)=>{
          const live=m.pre.data();itemDoc=itemRec(live,m.id);
          tx.set(doc(db,'bstock_items',itemId),itemDoc);
          tx.update(poRef,{bsBoxed:boxedNext});
        }
      })).catch(e=>{if(e&&e.qcDup){dup=e.qcDup;return null;}throw e;});
      if(made){cartonId=made.id;cartonDoc=Object.assign({},made.record,{_id:made.id});cartonCount=1;}
    }else{
      const inCarton=await _bstockFreshItems('cartonId',cartonSel);
      if(inCarton===null)throw _qcRefusal('Could not check carton '+cartonSel+'. Nothing was saved. Check your connection and try again.');
      await _qcTx(async tx=>{
        boxedNext=null;itemDoc=null;
        const cRef=doc(db,'bstock_cartons',cartonSel);
        await dupCheck(tx);
        const cs=await tx.get(cRef);
        if(!cs||typeof cs.exists!=='function'||!cs.exists())throw _qcRefusal('Carton '+cartonSel+' does not exist. Nothing was saved.');
        const c=cs.data()||{};
        if(c.status&&c.status!=='open')throw _qcRefusal('Carton '+cartonSel+' was transferred out'+(c.transferBy?' by '+c.transferBy:'')+'. Pick another carton or start a new one. Nothing was saved.');
        const live=await _qcLivePo(tx,poRef,po.id);
        boxedNext=judge(live);
        const count=(typeof c.itemCount==='number'?c.itemCount:inCarton.length)+1;
        itemDoc=itemRec(live,cartonSel);cartonCount=count;
        // the carton is WRITTEN too, so a carton transfer that read it before this commit re-runs and sees the new line
        tx.update(cRef,{itemCount:count});
        tx.set(doc(db,'bstock_items',itemId),itemDoc);
        tx.update(poRef,{bsBoxed:boxedNext});
      }).catch(e=>{if(e&&e.qcDup){dup=e.qcDup;return;}throw e;});
    }
    if(idemKey)_qcIdemDone(idemKey);
    if(dup){
      showToast(`${qty} ${size} → ${dup.cartonId||cartonSel} ✓ (already boxed: nothing more was boxed)`);
      {const m=_qcdSlot('bstock');if(m)m.innerHTML=renderBstock();}
      return RES({ok:true,itemId:itemId,cartonId:dup.cartonId||cartonSel,size:size,qty:qty});
    }
    _qcPatchPo(fbKey,{bsBoxed:boxedNext});
    // QC M1: the live listener may already have delivered these documents; adding them again would count the pieces twice
    if(Array.isArray(allBstockItems)&&!allBstockItems.some(x=>x&&x._id===itemId))allBstockItems.push(Object.assign({},itemDoc,{_id:itemId}));
    if(cartonDoc&&Array.isArray(allBstockCartons)){if(!allBstockCartons.some(x=>x&&x._id===cartonDoc._id))allBstockCartons.push(cartonDoc);}
    else if(Array.isArray(allBstockCartons)){const c=allBstockCartons.find(x=>x._id===cartonId);if(c)c.itemCount=cartonCount;}
    await logActivity('B-stock boxed',`${po.id} ${size}×${qty} → ${cartonId} by ${session.name}`).catch(()=>{});
    showToast(`${qty} ${size} → ${cartonId} ✓`);
    const m=_qcdSlot('bstock');if(m)m.innerHTML=renderBstock();
    return RES({ok:true,itemId:itemId,cartonId:cartonId,size:size,qty:qty});
  }catch(e){if(idemKey&&e&&e.qcRefuse)_qcIdemDone(idemKey);_qcFailToast(e);return RES({ok:false,code:e&&e.qcPin?'pin':e&&e.qcRefuse?'refused':e&&e.code==='permission-denied'?'permission':'failed',error:String(e&&e.message||e)});}
  finally{_qcBusyEnd(bkey);}
};
// QC M0: the carton and ALL its lines change in ONE commit (it used to be a carton write then a loop of line writes, so a failure
// part-way left an open line inside a closed carton). The lines are listed from the server first (a transaction cannot query), each is
// read again inside the transaction, and the carton's own itemCount must match: a line boxed in meanwhile makes it refuse.
window.bstockTransferCarton=async function(cartonId,opts){
  opts=opts||{};   // QC flow v1 (switch ON only): opts.pin = the PIN stamp of the person who hands the carton over; opts.asked = the screen asked "Transfer out?" itself. With the switch on the writer ANSWERS a result
                   // ({ok:true,cartonId,already?,n} | {ok:false,code,error}) and the carton keeps the PERSON (transferBy = "Basit (Packing Team)", transferEmp, transferLogin). Switch off: exactly as before (no PIN, no answer).
  const byRes=typeof qcv1On==='function'&&typeof session!=='undefined'&&!!session&&qcv1On(session.u);
  const RES=function(r){return byRes?r:undefined;};
  if(_qcQaRefused())return RES({ok:false,code:'forbidden',error:'View only — the QA account cannot write.'});
  if(_qcRoleRefused())return RES({ok:false,code:'forbidden',error:_qcRoleMsg()});
  const bkey='cartonout:'+cartonId;
  if(_qcBusy[bkey])return RES({ok:false,code:'busy',error:'This save is already running.'});
  if(_qcOfflineRefused())return RES({ok:false,code:'offline',error:'No connection. Nothing was saved.'});
  _qcBusy[bkey]=true;
  try{
    if(byRes)opts=await _qcKeypadPin(opts,'transfer a carton out','Transferring a carton out needs your PIN, and this screen has no PIN keypad yet. Nothing was changed.','The PIN was not entered. Nothing was changed.');
    if(!(byRes&&opts.asked===true)){
      const ask=typeof poAsk==='function'?await poAsk('Mark this carton as transferred out? This closes it.',{ok:'Transfer out',no:'Cancel'}):confirm('Mark this carton as transferred out? This closes it.');
      if(!ask)return RES({ok:false,code:'cancelled',error:'Cancelled. Nothing was changed.'});
    }
    const lines=await _bstockFreshItems('cartonId',cartonId);
    if(lines===null)throw _qcRefusal('Could not read the lines of '+cartonId+'. Nothing was changed. Check your connection and try again.');
    if(lines.length>400)throw _qcRefusal(cartonId+' has more than 400 lines, too many to close in one step. Nothing was changed.');
    {const cr=byRes&&typeof qcv1ClockReady==='function'?qcv1ClockReady(session.u):null;if(cr)await cr;}   // QC flow v1 (switch on): the server-synced clock is read first
    const cRef=doc(db,'bstock_cartons',cartonId),now=byRes?_qcNowMs():Date.now(),iso=new Date(now).toISOString();
    let already=null,done=null,sg=null;
    await _qcTx(async tx=>{
      already=null;done=null;
      const cs=await tx.get(cRef);
      if(!cs||typeof cs.exists!=='function'||!cs.exists())throw _qcRefusal('Carton '+cartonId+' does not exist. Nothing was changed.');
      const c=cs.data()||{};
      if(c.status==='transferred'){already=c;return;}
      sg=byRes&&typeof qcv1Who==='function'?qcv1Who(session.u,opts.pin,now):null;   // QC flow v1: the person who hands it over (a manager's own login needs no stamp)
      if(sg&&sg.error)throw _qcPinRefusal(sg.error);
      const live=[];
      for(const it of lines){
        const is=await tx.get(doc(db,'bstock_items',it._id));
        if(is&&typeof is.exists==='function'&&is.exists()){const d=is.data()||{};if(!d.transferred)live.push(it._id);}
      }
      if(typeof c.itemCount==='number'&&c.itemCount!==lines.length)throw _qcRefusal(`${cartonId} changed while you were looking at it (${c.itemCount} lines now, you saw ${lines.length}). Reload and try again. Nothing was changed.`);
      const who=sg&&sg.employeeId?sg.byName:session.name;
      tx.update(cRef,Object.assign({status:'transferred',transferredAt:iso,transferBy:who},sg&&sg.employeeId?{transferEmp:sg.employeeId,transferLogin:session.u}:{}));
      live.forEach(id=>tx.update(doc(db,'bstock_items',id),{transferred:true,transferredAt:iso}));
      done={n:live.length,ids:live,by:who};
    });
    if(already){showToast(`${cartonId} was already transferred out${already.transferBy?' by '+already.transferBy:''}.`);}
    else{
      allBstockCartons.forEach(c=>{if(c._id===cartonId){c.status='transferred';c.transferredAt=iso;c.transferBy=done.by;if(sg&&sg.employeeId){c.transferEmp=sg.employeeId;c.transferLogin=session.u;}}});
      allBstockItems.forEach(it=>{if(it.cartonId===cartonId&&(done?done.ids:[]).indexOf(it._id)>-1){it.transferred=true;it.transferredAt=iso;}});
      await logActivity('B-stock carton transferred',`${cartonId} — ${done?done.n:0} line(s) by ${done.by}`).catch(()=>{});
      showToast(`${cartonId} transferred ✓`);
    }
    const m=_qcdSlot('bstock');if(m)m.innerHTML=renderBstock();
    return RES(Object.assign({ok:true,cartonId:cartonId},already?{already:true}:{n:done?done.n:0}));
  }catch(e){_qcFailToast(e);return RES({ok:false,code:e&&e.qcPin?'pin':e&&e.qcRefuse?'refused':e&&e.code==='permission-denied'?'permission':'failed',error:String(e&&e.message||e)});}
  finally{_qcBusyEnd(bkey);}
};
