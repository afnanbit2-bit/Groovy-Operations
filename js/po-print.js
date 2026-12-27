/* ─────────────────────────────────────────────────────────────────────────
   Print PO after the cut (WP6, Oct 2026). Plain classic script, loaded right after js/pos.js.

   The first stage (draft, issue, fabric issue, cut) is digital, so once the cut is recorded the
   system holds the true numbers. Other mills still work on paper, so the PO traveler still exists
   but is meant for AFTER the cut, carrying what was really cut. js/pos.js has ONE hook
   (generatePOPdf -> window.poPrintRun, typeof-guarded) and the button/info slots on the PO page.

   - cut recorded (po.cutAt and a cutQty with pieces): the traveler prints the ACTUAL cut: per-size
     quantities and total from po.cutQty, the bundles read by poId, the fabric used if the PO records it.
     The bundles are read first; if they cannot be read (failed, offline copy, or none returned for a PO
     that lists bundleIds) the print STILL carries the recorded cut (po.cutQty per size and total), the
     bundle list is left out and the actual-cut block says "Bundles unavailable"; the PO page says so too.
     The ordered values are never printed as if they were the cut. Never blank.
   - no cut yet: still available, labelled "before cut"; the page is marked ORDERED QUANTITIES.
   - every print is recorded in an additive field on the pos document, po.printLog =
     [{at,by,byName,stage:'before-cut'|'after-cut'|'draft'}] (draft: the A4 sheet for cutting, js/po-new.js), appended inside a transaction. NO firestore.rules
     change: the pos document is `write: if signedIn()` and the pos/{id}/history rule is isProdOps()-gated
     (not every printing user is on the Production Ops team), so history could not be used. A failed log
     write never blocks the print; it is said on the PO page.
   ───────────────────────────────────────────────────────────────────────── */
var _poPrintState = {};   // fbKey -> { unread:string|'', logFail:string }

function _poPrintEsc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

/* Pure. Is the cut recorded on this PO? */
function poPrintCutRecorded(po) {
  if (!po || !po.cutAt || !po.cutQty || typeof po.cutQty !== 'object') return false;
  return Object.keys(po.cutQty).reduce(function (a, k) { return a + (Number(po.cutQty[k]) || 0); }, 0) > 0;
}
/* Pure. The print log of a PO, oldest first, junk dropped. */
function poPrintLogOf(po) {
  const l = po && Array.isArray(po.printLog) ? po.printLog : [];
  return l.filter(function (e) { return e && typeof e === 'object' && Number(e.at) > 0; });
}

/* PO flow redesign, Phase 2: the PRINT GATE. A legacy PO (no `flow: 2`) is ALWAYS open. A flow:2 PO prints only once it is LIVE (its
   cut is committed: stages.cutting.done or cutAt, the same test js/po-flow.js poFlowState uses for 'live'); a draft, an in-progress PO
   and a cancelled PO that never went live are gated. Pure; the same answer decides the buttons, poPrintRun, generatePOPdf, the three
   job copies and the registry action, so no route can disagree with another. */
var PO_PRINT_GATE_REASON = 'Printing opens when the data is complete and the PO is live.';
function poPrintWentLive(po) {
  if (!po || typeof po !== 'object') return false;
  const c = po.stages && typeof po.stages === 'object' && po.stages.cutting && typeof po.stages.cutting === 'object' ? po.stages.cutting : null;
  if (c && c.done === true) return true;
  return po.cutAt !== undefined && po.cutAt !== null && po.cutAt !== '';
}
window.poPrintGate = function (po) {
  if (!po || po.flow !== 2) return { ok: true };
  if (poPrintWentLive(po)) return { ok: true };
  return { ok: false, reason: PO_PRINT_GATE_REASON };
};

/* Printed PO for LIVE new-style (flow:2) POs. Pure. Everything comes from the PO document: nothing is invented, a missing value stays ''
   (the engine prints a visible dash). Returns {cut:{...extras}, fabricCode, fabricCodeDerived}; only ever called for po.flow === 2.
   Fabric code: when the PO's own fabricCode is empty, it is derived ONLY from the recorded roll codes, which the app builds as
   <fabric code>-R<nn> with a fabric code of the form <base>-<lot digits> (js/fabric.js, receipt and re-lot paths); every roll must match
   that form, otherwise nothing is derived. */
function _poPrintNum2(n) { return Math.round(Number(n) * 100) / 100; }
window.poPrintFlow2Extras = function (po) {
  const ce = po && po.cutEntry && typeof po.cutEntry === 'object' ? po.cutEntry : {};
  const rolls = (Array.isArray(ce.rolls) ? ce.rolls : []).filter(function (r) { return r && typeof r === 'object' && r.rollCode; })
    .map(function (r) { return { code: String(r.rollCode), w: Number(r.useWeight != null && r.useWeight !== '' ? r.useWeight : r.weight), unit: r.unit ? String(r.unit) : '' }; });
  const rollUnits = rolls.map(function (r) { return r.unit; }).filter(Boolean);
  let unit = ce.unit ? String(ce.unit) : '';
  if (!unit && rollUnits.length && rollUnits.every(function (u) { return u === rollUnits[0]; })) unit = rollUnits[0];
  const fc = po && po.fabricConsumed && typeof po.fabricConsumed === 'object' ? po.fabricConsumed : null;
  let qty = fc && Number(fc.qty) > 0 ? Number(fc.qty) : (Number(po && po.totalWeight) > 0 ? Number(po.totalWeight) : 0);
  if (!(qty > 0)) { const sum = rolls.reduce(function (a, r) { return a + (isFinite(r.w) ? r.w : 0); }, 0); if (sum > 0) qty = sum; }
  const rollsKnown = rolls.filter(function (r) { return isFinite(r.w) && r.w > 0; });
  let day = po && typeof po.cutDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(po.cutDate) ? po.cutDate : '';
  if (!day && po && po.cutAt) { const t = Date.parse(po.cutAt); if (isFinite(t)) day = new Date(t + 5 * 3600000).toISOString().slice(0, 10); }
  let derived = '';
  if (!(po && po.fabricCode) && rolls.length) {
    const lots = [];
    let ok = true;
    rolls.forEach(function (r) { const m = /^(.+-\d+)-R\d+$/i.exec(r.code); if (!m) ok = false; else if (lots.indexOf(m[1]) < 0) lots.push(m[1]); });
    if (ok && lots.length && lots.length <= 2) derived = lots.join(', ');
  }
  const qtxt = qty > 0 ? String(_poPrintNum2(qty)) : '';
  const suffix = qty > 0 && unit ? ' ' + unit : '';
  return {
    fabricCode: derived, fabricCodeDerived: !!derived,
    cut: {
      flow2: true,
      master: String((po && (po.cutMaster || ce.master)) || ''),
      cutDay: day, gpId: String(ce.passId || ''),
      ordered: po && po.qty != null && po.qty !== '' && isFinite(Number(po.qty)) ? Number(po.qty) : null,
      weightText: qtxt ? qtxt + suffix : '',
      fabricUsed: qtxt ? qtxt + suffix + (rolls.length ? ' (' + rolls.length + ' roll' + (rolls.length === 1 ? '' : 's') + ')' : '') : '',
      rolls: rolls.map(function (r) { return { code: r.code, w: isFinite(r.w) ? _poPrintNum2(r.w) : null }; }),
      rollTotal: rollsKnown.length === rolls.length && rolls.length ? _poPrintNum2(rolls.reduce(function (a, r) { return a + r.w; }, 0)) : null,
      unit: unit
    }
  };
};

/* One line for each outside job of the PO: job, vendor, gate pass number. */
function poPrintOutside(po) {
  const known = _gppPassState().ok;
  return vgpJobs(po).map(function (j) {
    const p = vgpPassOf(po, j.kind, allPasses);
    return j.label + ' \u00b7 ' + String(p ? p.dest : j.vendor).slice(0, 36) + ' \u00b7 ' + (p ? p.id : 'gate pass ' + (known ? 'not made yet' : 'not known (passes did not load)'));
  });
}

window.poPrintButtonHTML = function (po, cancelled) {
  const k = _poPrintEsc(po.fbKey);
  const gate = window.poPrintGate(po);
  if (!gate.ok && typeof ponOwns === 'function' && ponOwns(po)) return '';   // a PO of New PO has its own sheet until it is live (ponButtons)
  if (!gate.ok) return '<span class="pofl-gated" data-print-gate="1"><button class="btn-pdf" id="po-print-btn" disabled aria-disabled="true">⬇ Print PO</button><span class="pofl-why">' + _poPrintEsc(gate.reason) + '</span></span>';
  if (cancelled) return '<button class="btn-pdf" onclick="window.generatePOPdf(\'' + k + '\')">⬇ PDF</button>';
  if (poPrintCutRecorded(po)) {
    return '<button class="mark-done-btn" id="po-print-btn" style="width:auto;padding:9px 18px" onclick="window.generatePOPdf(\'' + k + '\')">Print PO - after cut</button>';
  }
  return '<button class="btn-pdf" id="po-print-btn" onclick="window.generatePOPdf(\'' + k + '\')">⬇ Print PO (before cut)</button>';
};

window.poPrintInfoHTML = function (po) {
  const st = _poPrintState[po.fbKey] || {};
  const log = poPrintLogOf(po);
  const parts = [];
  if (log.length) {
    const last = log[log.length - 1];
    parts.push('Printed ' + log.length + ' time' + (log.length === 1 ? '' : 's') + ', last by ' + _poPrintEsc(last.byName || last.by || '?') +
      ' on ' + _poPrintEsc(new Date(Number(last.at)).toLocaleDateString('en-GB')) + (last.stage === 'after-cut' ? ' (after cut)' : last.stage === 'draft' ? ' (draft sheet)' : ' (before cut)'));
  } else {
    parts.push('Not printed yet.');
  }
  let warn = '';
  if (st.unread) warn += '<div style="color:var(--accent-warning);margin-top:4px">The bundles could not be read (' + _poPrintEsc(st.unread) + '), so the print has no bundle list (the actual-cut block says "Bundles unavailable"). The quantities printed are the cut recorded on the PO. Try again when you are online.</div>';
  if (st.logFail) warn += '<div style="color:var(--accent-warning);margin-top:4px">The print was NOT recorded (' + _poPrintEsc(st.logFail) + '). The PDF itself was made.</div>';
  return '<div id="po-print-info" style="font-size:13px;color:var(--muted);margin-bottom:10px">' + parts.join('') + warn + '</div>';
};

function _poPrintRefresh(po) {
  try {
    const el = typeof document !== 'undefined' && document.getElementById ? document.getElementById('po-print-info') : null;
    if (el) { const t = document.createElement('div'); t.innerHTML = window.poPrintInfoHTML(po); el.outerHTML = t.innerHTML; }
  } catch (e) { /* the page repaints on the next visit */ }
}

/* Bundles of the PO. {ok:true,list} or {ok:false,error}. Never rejects. */
async function poPrintReadBundles(po) {
  try {
    const snap = await getDocs(query(collection(db, 'bundles'), where('poId', '==', po.id)));
    if (snap && snap.metadata && snap.metadata.fromCache) return { ok: false, error: 'offline copy only' };
    const list = snap.docs.map(function (d) { return d.data(); })
      .sort(function (a, b) { return (Number(a.bundleNumber) || 0) - (Number(b.bundleNumber) || 0); })
      .map(function (b) { return { no: b.bundleNumber != null ? b.bundleNumber : b.bundleId, size: b.size || '', units: b.units }; });
    if (!list.length && Array.isArray(po.bundleIds) && po.bundleIds.length) return { ok: false, error: 'none came back for ' + po.bundleIds.length + ' on the PO' };
    return { ok: true, list: list };
  } catch (e) { return { ok: false, error: (e && e.message) || 'read failed' }; }
}

/* Append {at,by,byName,stage} to po.printLog in a transaction. Resolves '' or the failure text. Never rejects. */
async function poPrintRecord(po, stage) {
  const entry = { at: Date.now(), by: (session && session.u) || '', byName: (session && session.name) || '', stage: stage };
  if (typeof window._gvSilentSaveStart === 'function') window._gvSilentSaveStart();
  try {
    let next = null;
    await runTransaction(db, async function (tx) {
      const ref = doc(db, 'pos', po.fbKey);
      const s = await tx.get(ref);
      if (!s.exists()) throw new Error('the PO document was not found');
      const cur = Array.isArray(s.data().printLog) ? s.data().printLog : [];
      next = cur.concat([entry]).slice(-200);
      tx.update(ref, { printLog: next });
    });
    po.printLog = next;
    return '';
  } catch (e) { return (e && e.message) || 'write failed'; }
  finally { if (typeof window._gvSilentSaveStop === 'function') window._gvSilentSaveStop(); }
}

window.poPrintRun = async function (po, data) {
  const gate = window.poPrintGate(po);   // the gate FIRST: before any read, any print, any print-log write
  if (!gate.ok) { if (typeof showToast === 'function') showToast(gate.reason, true); return; }
  if (po && po.flow === 2 && !poPrintCutRecorded(po)) { if (typeof showToast === 'function') showToast('This PO has no recorded cut, so it cannot be printed.', true); return; }   // a flow:2 PO is never printed "before cut"
  const st = _poPrintState[po.fbKey] = { unread: '', logFail: '' };
  const d = Object.assign({}, data);
  let stage = 'before-cut';
  if (poPrintCutRecorded(po)) {
    const rb = await poPrintReadBundles(po);
    const fc = po.fabricConsumed && typeof po.fabricConsumed === 'object' ? po.fabricConsumed : null;
    d.cut = {
      sizes: Object.assign({}, po.cutQty), bundles: rb.ok ? rb.list : null, bundlesUnavailable: !rb.ok, by: po.cutBy || '',
      fabricUsed: fc && Number(fc.qty) > 0 ? String(Math.round(Number(fc.qty) * 100) / 100) + (Array.isArray(fc.rollCodes) && fc.rollCodes.length ? ' (' + fc.rollCodes.length + ' rolls)' : '') : ''
    };
    if (po.flow === 2) {
      const x = window.poPrintFlow2Extras(po);
      Object.assign(d.cut, x.cut, { barcode: _bscBars(po.id), outside: poPrintOutside(po) });
      if (x.fabricCode) { d.fabricCode = x.fabricCode; d.fabricCodeDerived = true; }
    }
    stage = 'after-cut';
    if (!rb.ok) st.unread = rb.error;
  } else { d.qtyBasis = 'ordered'; }
  let r;
  try { r = await window.printDocument({ type: 'po', filename: po.id + '.pdf', data: d }); if (r === false) { _poPrintRefresh(po); return; } }   // no PDF was made: not a print
  catch (e) { if (typeof showToast === 'function') showToast('Print failed: ' + ((e && e.message) || e), true); _poPrintRefresh(po); return; }
  st.logFail = await poPrintRecord(po, stage);
  if (st.logFail && typeof showToast === 'function') showToast('PDF made, but the print was not recorded: ' + st.logFail, true);
  _poPrintRefresh(po);
  return r;
};
