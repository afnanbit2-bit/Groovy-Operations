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
     A new-style PO (flow:2) gets its own one-page sheet, data.final (poPrintFinal below, drawn by _renderPoFinal in js/print-engine.js).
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

/* The final sheet of a LIVE new-style (flow:2) PO: everything js/print-engine.js _renderPoFinal draws, in words. Pure: nothing is invented, a missing value says so.
   bundles: [{no,size,units}] or null (not read); they leave here in the order of the sizes, then of their numbers. units null: not recorded. passes: the gate passes in memory; known: they did load.
   o: {now, by, bars, mark, markOk}; mark: the managers' marks of the PO (po_marks: priority, hold), markOk: they were read. */
function poPrintFinal(po, bundles, passes, known, o) {
  const n = function (v) { return Number(v) || 0; }, pcs = function (v) { return v + (v === 1 ? ' piece' : ' pieces'); }, two = function (v) { return Math.round(v * 100) / 100; };
  const day = function (s) { return /^\d{4}-\d\d-\d\d$/.test(s || '') ? s.split('-').reverse().join('/') : ''; };
  const ce = po.cutEntry && typeof po.cutEntry === 'object' ? po.cutEntry : {}, ord = po.sizes || {}, cut = po.cutQty || {}, bl = bundles || [], live = (passes || []).filter(function (p) { return p && !p.voided && !p.cancelled; });
  // sizes: everything that was ordered or cut
  const names = PON_SZ.concat(Object.keys(ord), Object.keys(cut)).filter(function (z, i, a) { return a.indexOf(z) === i && (n(ord[z]) > 0 || n(cut[z]) > 0); });
  const sizes = names.map(function (z) {
    return { k: z, ordered: n(ord[z]), cut: n(cut[z]) };
  });
  const sum = function (k) { return sizes.reduce(function (a, s) { return a + s[k]; }, 0); }, ordered = n(po.qty) || sum('ordered'), total = sum('cut'), diff = total - ordered;
  const at = function (z) { const i = names.indexOf(z); return i < 0 ? names.length : i; }, none = names.filter(function (z) { return n(cut[z]) > 0 && !bl.some(function (b) { return b.size === z; }); });
  const list = bl.map(function (b, i) { return { no: b.no != null ? b.no : 'No number', size: b.size || 'No size', units: b.units == null || b.units === '' ? null : n(b.units), i: i }; })
    .sort(function (a, b) { return at(a.size) - at(b.size) || (a.size < b.size ? -1 : a.size > b.size ? 1 : 0) || (Number(a.no) || 0) - (Number(b.no) || 0) || a.i - b.i; }).map(function (b) { return { no: b.no, size: b.size, units: b.units }; });
  const uncounted = list.filter(function (b) { return b.units === null; }).length;
  const now = poPrintMarkNow(po, o.mark, !!o.markOk), said = now.said;
  // the fabric that was used
  const rolls = (Array.isArray(ce.rolls) ? ce.rolls : []).filter(function (r) { return r && r.rollCode; }), use = function (r) { return n(r.useWeight != null && r.useWeight !== '' ? r.useWeight : r.weight); };
  const units = rolls.map(function (r) { return r.unit; }).filter(function (u, i, a) { return u && a.indexOf(u) === i; }), unit = ce.unit || (units.length === 1 ? units[0] : '');
  const qty = n(po.fabricConsumed && po.fabricConsumed.qty) || n(po.totalWeight) || rolls.reduce(function (a, r) { return a + use(r); }, 0), fp = ce.passId ? live.find(function (p) { return p.id === ce.passId; }) : null;
  const used = !fp ? [] : (Array.isArray(fp.fabrics) && fp.fabrics.length ? fp.fabrics : [{ fabType: fp.fabricType, gsm: fp.fabricGsm, color: fp.fabricColor }]).filter(function (f) { return f && f.fabType; });
  const words = function (f) { return [f.fabType, n(f.gsm) ? f.gsm + 'gsm' : '', f.color].filter(Boolean).join(' '); };
  const odd = used.map(function (f) { return [f, poeRollOdd(po, f)]; }).filter(function (x) { return x[1]; });
  const fabricLine = (qty > 0 ? two(qty) + (unit ? ' ' + unit : '') + ' used' : 'Weight not recorded') + (rolls.length ? ' from ' + rolls.length + (rolls.length === 1 ? ' roll' : ' rolls') : '')
    + (po.avgPerUnit ? ', ' + po.avgPerUnit + ' for one piece' : '') + '. Gate pass: ' + (ce.passId || 'none') + '.' + (used.length ? ' ' + used.map(words).join(', ') + '.' : '');
  // outside work: every gate pass of every job
  const wait = { qc: 'After stitching', dye: 'After garment dye' };
  const jobs = [].concat.apply([], vgpJobs(po).map(function (j) {
    const l = vgpPassesOf(po, j.kind, passes);
    const b = l.length ? null : vgpBefore(po, j.kind, passes);
    if (b) return [[j.label, j.vendor, b.pass || 'No number', 'Before the app', b.was === 'back' ? 'Back' : 'Not back yet']];
    if (!l.length) return [[j.label, j.vendor, known ? 'Not made yet' : 'Not known', known ? wait[j.at] || '' : 'The passes did not load', '']];
    return l.map(function (p, i) {
      const sent = n(p.totalUnits), back = n(p.returnedQty);
      return [i ? '' : j.label, p.dest || j.vendor, p.id, pcs(sent) + ', ' + day(p.date), p.closedShort ? 'Closed short, ' + back + ' of ' + sent + vgpShortText(p, ' (', ')')
        : back >= sent ? 'All ' + sent + ' back' : (back ? back + ' of ' + sent + ' back' : 'Not back yet') + (p.expectReturn && p.expectedBack ? ', due ' + day(p.expectedBack).slice(0, 5) : '')];
    });
  }));
  const dye = !!(po.work && po.work.dye), pkt = function (ms) { return day(_poPktDay(ms)); }, cutDay = day(po.cutDate) || (Date.parse(po.cutAt) ? pkt(Date.parse(po.cutAt)) : '');
  return {
    id: po.id, documentNumber: po.id, barcode: o.bars || null, priority: now.priority, hold: now.hold, sample: po.poType === 'sample', state: 'FINAL', name: po.name, code: po.code,
    facts: [['Code', po.code], ['Fabric', po.fabric], [dye ? 'Colour before dyeing' : 'Fabric colour', po.colour]].concat(po.finishedColour ? [['Finished colour', po.finishedColour]] : [], _ponTwo(po) ? [['Second fabric', _ponTwo(po)]] : [],
      [['Cut by', po.cutMaster || ce.master], ['Cut on', cutDay]], day(po.dueDate) ? [['Due', day(po.dueDate)]] : []),
    sizes: sizes, ordered: ordered, cut: total, diff: diff ? pcs(Math.abs(diff)) + (diff < 0 ? ' less' : ' more') + ' than planned' : '',
    bundles: bundles ? list : null,
    bundleNote: !bundles ? 'Bundles unavailable. See them in the app' : !bl.length ? 'No bundles recorded' : bl.length + (bl.length === 1 ? ' bundle, ' : ' bundles, ') + (uncounted ? 'pieces not recorded for ' + uncounted : pcs(list.reduce(function (a, b) { return a + b.units; }, 0))) + (none.length ? '. No bundles recorded for ' + none.join(', ') : ''),
    fabricLine: fabricLine, rolls: rolls.map(function (r) { return [r.rollCode, use(r) ? two(use(r)) + (r.unit || unit ? ' ' + (r.unit || unit) : '') : '']; }),
    days: (ce.days || []).length > 1 ? 'Cut on ' + ce.days.map(function (x) { return day(_poPktDay(x.at)).slice(0, 5) + ': ' + Object.values(poeDaySum([x])).reduce(function (a, b) { return a + b; }, 0); }).join(', ') : '',
    odd: odd.length ? odd.map(function (x) { return 'Not the ' + (x[1] === 'fabric' ? 'fabric' : 'colour') + ' of this PO: used ' + words(x[0]) + ', ordered ' + [po.fabric, po.colour].filter(Boolean).join(' ') + '.'; }).join(' ')
      : ce.passId && !fp && !known ? 'The gate passes did not load, so the fabric used was not compared with the PO.' : '',
    jobs: jobs,
    notes: [said, po.notes || ''].concat((po.addNotes || []).map(function (x) { return 'Added by ' + x.byName + ': ' + x.text; })).filter(Boolean).join('\n'), issuedBy: po.createdBy || '', printed: pkt(o.now), by: o.by || ''
  };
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
  if (st.unread) warn += '<div style="color:var(--accent-warning);margin-top:4px">The bundles could not be read (' + _poPrintEsc(st.unread) + '), so the print has no bundle list (it says "Bundles unavailable"). The quantities printed are the cut recorded on the PO. Try again when you are online.</div>';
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

/* What a paper says of the managers' marks, on the cutting sheet and the final one: {priority, hold, said}. The priority is the one of the PO or the mark set on it later,
   whichever is more urgent (the same rule as the Cutting list, phkLists). ok: the marks were read; false says so on the paper. */
function poPrintMarkNow(po, mark, ok) {
  const m = mark || {};
  return {
    priority: ['urgent', 'high'].find(function (p) { return po.priority === p || m.priority === p; }) || 'normal', hold: !!m.hold,
    said: m.hold ? 'On hold: ' + (m.hold.reason || 'no reason written') : ok ? '' : 'The marks of the managers did not load: see in the app if the priority changed or the PO is on hold.'
  };
}
/* The managers' marks of the PO as they are now: one read; without an answer what this page read before. {ok, mark}. Never rejects. */
async function poPrintReadMark(po) {
  try {
    const s = await getDoc(doc(db, 'po_marks', po.id));
    if (!(s.metadata && s.metadata.fromCache)) return { ok: true, mark: s.exists() && s.data().marks || null };
  } catch (e) { /* below */ }
  const m = phMarkOf(po.id);
  return { ok: phMarksState().ok, mark: m && m.marks || null };
}
/* poPrintFinal with what is known now, for both ways to print: this file, and "Print all" (js/po-sheet.js). rb: the answer of poPrintReadBundles. */
async function poPrintFinalNow(po, rb) {
  const mk = await poPrintReadMark(po);
  return poPrintFinal(po, rb.ok ? rb.list : null, allPasses, _gppPassState().ok, { now: Date.now(), by: session.name, bars: _bscBars(po.id), mark: mk.mark, markOk: mk.ok });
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
    if (po.flow === 2) d.final = await poPrintFinalNow(po, rb);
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
