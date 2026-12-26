/* ─────────────────────────────────────────────────────────────────
   js/po-flow-create.js — the New PO form's writer (PO flow redesign, Phase 4).

   A new PO is a flow:2 DRAFT, created only by afnan, ammar and mustafa (poCanCreate), on a PC. It is written as ONE transaction:
   the next PO number (counters/main, minted INSIDE the transaction and floored at the highest PO on file, exactly as the old
   submitPO did), the pos document and one append-only history row of type po_created. A refused, offline or failed write spends no
   number. The document is exactly what poFlowState reads as a draft: flow:2, poStatus 'reserved', no currentStage, no releasedAt /
   cutEntry / entryStartedAt / cutMaster / any cut field (the Phase 4 rules refuse a draft that carries one). The data entry (fabric,
   rolls, sizes cut, bundles, master) is typed on that document by Kashif (js/po-entry.js); nothing about fabric stock is touched
   here, and no roll is reserved.

   Public: poCreateClean, poCreateBuildDraft (pure), poCreateDraft (writer, never throws), poCreateSubmit (the form's button).
   All names poCreate* / _poc* / POC_*: classic scripts share one lexical scope (tests/invariants.test.js).
   submitPO (js/pos.js) is no longer reachable from any screen; it stays until Phase 5.
   ───────────────────────────────────────────────────────────────── */

const POC_SIZE_KEYS = ['XS', 'S', 'M', 'L', 'XL', '2XL'];
const POC_JOBCOPY_KEYS = ['embroidery', 'printing', 'washing'];
let _pocBusy = false;

function _pocObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
function _pocStr(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
function _pocFail(code, error, extra) { return Object.assign({ ok: false, code: code, error: error }, extra || {}); }
function _pocOffline() { try { return typeof navigator !== 'undefined' && navigator && navigator.onLine === false; } catch (e) { return false; } }
function _pocWho() {
  try { return typeof session !== 'undefined' && session && typeof session.u === 'string' ? { u: session.u, name: session.name || session.u } : null; } catch (e) { return null; }
}

/**
 * Validate and clean the form input. Pure. Returns {value, problems}; value is only meaningful when problems is empty.
 * Required: product name and code, a whole quantity above 0, a fabric type, a front image address. Sizes are whole pieces (0 allowed).
 */
function poCreateClean(input) {
  const i = _pocObj(input) ? input : {};
  const problems = [];
  const name = _pocStr(i.name, 120), code = _pocStr(i.code, 40);
  if (!name || !code) problems.push('Select a product from the search dropdown.');
  const qty = typeof i.qty === 'number' ? i.qty : parseInt(i.qty, 10);
  if (!(Number.isInteger(qty) && qty > 0 && qty <= 1000000)) problems.push('Quantity required: a whole number of pieces above 0.');
  const fabric = _pocStr(i.fabric, 120);
  if (!fabric) problems.push('Fabric type required.');
  const imgFront = _pocStr(i.imgFront, 600);
  if (!/^https:\/\//.test(imgFront)) problems.push('Front image required.');
  const imgBack = _pocStr(i.imgBack, 600);
  if (imgBack && !/^https:\/\//.test(imgBack)) problems.push('The back image address is not valid.');
  const sizes = {};
  POC_SIZE_KEYS.forEach(function (k) {
    const raw = _pocObj(i.sizes) ? i.sizes[k] : 0;
    const n = typeof raw === 'number' ? raw : (raw === '' || raw == null ? 0 : parseInt(raw, 10));
    if (!(Number.isInteger(n) && n >= 0 && n <= 1000000)) { problems.push('Size ' + k + ' must be a whole number of pieces.'); sizes[k] = 0; } else sizes[k] = n;
  });
  const jc = {};
  POC_JOBCOPY_KEYS.forEach(function (k) { jc[k] = _pocObj(i.jobCopies) && i.jobCopies[k] === true; });
  const emb = _pocObj(i.embellishment) ? i.embellishment : { required: false };
  const parts = Array.isArray(i.bundlingParts) && i.bundlingParts.length ? i.bundlingParts : [{ name: 'Full Garment', notes: '', dest: 'Warehouse' }];
  return {
    value: {
      name: name, code: code, qty: qty, sizes: sizes, fabric: fabric,
      pattern: _pocStr(i.pattern, 80), ratio: _pocStr(i.ratio, 60), fabricCode: _pocStr(i.fabricCode, 80), store: _pocStr(i.store, 120),
      notes: _pocStr(i.notes, 2000), imgFront: imgFront, imgBack: imgBack, jobCopies: jc, embellishment: emb, bundlingParts: parts,
      extra: _pocObj(i.extra) ? i.extra : {}
    },
    problems: problems
  };
}

/**
 * The draft document, without its id. Pure. Key order follows js/pos.js submitPO, minus everything a draft must not carry
 * (currentStage, releasedAt) and plus flow:2. `ctx` = {user:'Afnan', now:ms, pktDay:'YYYY-MM-DD', stageKeys:[...]}.
 */
function poCreateBuildDraft(clean, ctx) {
  const c = _pocObj(ctx) ? ctx : {};
  const stages = {};
  (Array.isArray(c.stageKeys) ? c.stageKeys : []).forEach(function (k) { stages[k] = { done: false, doneAt: null, doneBy: null, dueDate: '', notes: '' }; });
  const po = {
    ts: c.now, name: clean.name, code: clean.code, pattern: clean.pattern, qty: clean.qty, sizes: clean.sizes, ratio: clean.ratio,
    fabric: clean.fabric, fabricCode: clean.fabricCode, store: clean.store, totalRoll: '', fabrics: [],
    imgFront: clean.imgFront, imgBack: clean.imgBack, poStatus: 'reserved', stages: stages, bundlingParts: clean.bundlingParts,
    embellishment: clean.embellishment, jobCopies: clean.jobCopies, notes: clean.notes, createdBy: c.user, createdAt: c.pktDay, flow: 2
  };
  Object.keys(clean.extra || {}).forEach(function (k) { if (!(k in po) && k !== 'id') po[k] = clean.extra[k]; });
  return po;
}

/**
 * Create a flow:2 draft PO. Never throws. input: see poCreateClean. opts: {stageKeys} (defaults to the page's STAGE_KEYS).
 * Result {ok:true, id, po} or {ok:false, code, error}; codes: forbidden, offline, invalid, busy, unavailable, unread, failed.
 * The PC-only rule is enforced by the form (poCreateSubmit / renderPOCreate): a device check is a heuristic, not a boundary.
 */
async function poCreateDraft(input, opts) {
  const o = _pocObj(opts) ? opts : {};
  let owned = false;                                  // only the call that set the busy flag may clear it
  try {
    const who = _pocWho();
    if (!who || typeof poCanCreate !== 'function' || !poCanCreate(who.u)) return _pocFail('forbidden', 'Only Afnan, Ammar and Mustafa create a PO. Nothing was created.');
    if (_pocBusy) return _pocFail('busy', 'A PO is already being created. Wait a moment.');
    if (_pocOffline()) return _pocFail('offline', 'Needs a connection; nothing was created. Check your signal and press Create again. Your form is kept.');
    const cl = poCreateClean(input);
    if (cl.problems.length) return _pocFail('invalid', cl.problems[0] + (cl.problems.length > 1 ? ' (and ' + (cl.problems.length - 1) + ' more)' : '') + ' Nothing was created.', { problems: cl.problems });
    if (typeof createWithNextId !== 'function' || typeof runTransaction !== 'function' || typeof _poFloorNow !== 'function' || typeof _poIdFor !== 'function' || typeof phBuildHistoryRow !== 'function')
      return _pocFail('unavailable', 'The numbering or history code is not loaded. Reload the page. Nothing was created.');
    const stageKeys = Array.isArray(o.stageKeys) ? o.stageKeys : (typeof STAGE_KEYS !== 'undefined' ? STAGE_KEYS : []);
    const now = typeof o.now === 'number' ? o.now : Date.now();
    const pktDay = typeof _poPktDay === 'function' ? _poPktDay(now) : '';
    const po = poCreateBuildDraft(cl.value, { user: who.name, now: now, pktDay: pktDay, stageKeys: stageKeys });
    _pocBusy = true; owned = true;
    let floor;
    try { floor = await _poFloorNow(); }
    catch (e) { return _pocFail('unread', (e && e.message) || 'The PO list could not be read, so the next PO number cannot be checked. Nothing was created.'); }
    const made = await createWithNextId({
      field: 'pos', collection: 'pos', floor: floor, idFor: _poIdFor,
      build: function (n, id) { return Object.assign({}, po, { id: id }); },
      writes: function (tx, c) {
        const h = phBuildHistoryRow({ type: 'po_created', from: '', to: 'draft', data: { poId: c.id, qty: po.qty, code: po.code } }, { u: who.u, name: who.name, now: now });
        if (h.error) throw new Error(h.error);
        tx.set(doc(db, 'pos', c.id, 'history', h.id), h.data);
      }
    });
    const rec = made.record;
    try { if (typeof allPOs !== 'undefined' && Array.isArray(allPOs) && !allPOs.some(function (p) { return p && (p.fbKey === made.id || p.id === made.id); })) allPOs.unshift(Object.assign({}, rec, { fbKey: made.id })); } catch (e) { /* the list reloads */ }
    return { ok: true, id: made.id, po: rec };
  } catch (e) {
    const msg = (e && e.message) || String(e);
    const off = _pocOffline() || /unavailable|offline|network/i.test(String((e && e.code) || '') + ' ' + msg);
    return _pocFail(off ? 'offline' : 'failed', off ? 'Needs a connection; nothing was created. Check your signal and press Create again. Your form is kept.' : 'Error: ' + msg + ' Nothing was created.');
  } finally { if (owned) _pocBusy = false; }
}

/** The New PO form's button. Reads the form, uploads the pictures, creates the draft, then opens the PO's data-entry document. */
window.poCreateSubmit = async function () {
  const $ = function (id) { return document.getElementById(id); };
  const toast = function (m, bad) { if (typeof showToast === 'function') showToast(m, !!bad); };
  if (typeof poCanCreateNow !== 'function' || !poCanCreateNow()) { toast('Only Afnan, Ammar and Mustafa create a PO.', true); return; }
  if (typeof poFlowIsPc !== 'function' || !poFlowIsPc()) { toast('Creating a PO needs a computer (PC).', true); return; }
  const v = function (id) { const e = $(id); return e ? String(e.value || '').trim() : ''; };
  const sizes = {};
  POC_SIZE_KEYS.forEach(function (k) { sizes[k] = parseInt(v('sz-' + k), 10) || 0; });
  const input = {
    name: v('po-name'), code: v('po-code'), qty: parseInt(v('po-qty'), 10) || 0, sizes: sizes, fabric: v('po-fabric'),
    pattern: v('po-pattern'), ratio: ($('ratio-disp') && $('ratio-disp').textContent) || '', fabricCode: v('po-fabriccode'), store: v('po-store'), notes: v('po-notes'),
    jobCopies: typeof _poJobCopiesRead === 'function' ? _poJobCopiesRead() : {}, embellishment: (typeof _poEmbellishment !== 'undefined' && _poEmbellishment) || { required: false },
    bundlingParts: typeof window.getBundleParts === 'function' ? window.getBundleParts() : null
  };
  const imgs = typeof poImages !== 'undefined' ? poImages : { front: null, back: null };
  // The same checks, in the same order, as the draft's own validator but before the pictures are uploaded (uploads are slow).
  if (!input.name || !input.code) { toast('Select a product from the search dropdown.', true); if ($('po-search')) $('po-search').focus(); return; }
  if (!input.qty) { toast('Quantity required.', true); return; }
  if (!input.fabric) { toast('Fabric type required.', true); return; }
  if (!imgs.front) { toast('Front image required.', true); return; }
  if (typeof _poEmbAsk !== 'undefined' && _poEmbAsk) { toast('Say if this article needs printing or embroidery (yes or no) before the PO is made.', true); return; }
  const btn = $('po-submit-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Uploading image…'; }
  let createdId = '';
  try {
    input.imgFront = await uploadToCloudinary(imgs.front);
    input.imgBack = imgs.back ? await uploadToCloudinary(imgs.back) : '';
    if (btn) btn.textContent = 'Creating…';
    // Pattern Hub (M6): the block this article is cut from, stamped on the PO (guarded; the free-text pattern box is never touched).
    input.extra = typeof window.ptnPoFieldsFor === 'function' ? await window.ptnPoFieldsFor(input.code).catch(function () { return {}; }) : {};
    const r = await poCreateDraft(input);
    if (!r.ok) { toast(r.error, true); if (btn) { btn.disabled = false; btn.textContent = 'Create PO draft'; } return; }
    createdId = r.id;
    const emb = input.embellishment;
    if (typeof logActivity === 'function') {
      await logActivity('PO created', r.id + ' — ' + input.name + ' (' + input.qty + ' pcs) — draft');
      if (emb.required && emb.recipeStatus === 'missing') await logActivity('Recipe Missing', r.id + ' — ' + (emb.articleCode || input.code) + ': Recipe required before PP approval. Ammar notified.').catch(function () {});
      if (emb.required && emb.recipeStatus === 'draft') await logActivity('Recipe Needs Lock', r.id + ' — ' + (emb.articleCode || input.code) + ': Recipe exists but not locked by Ammar.').catch(function () {});
    }
    if (typeof _poEmbellishment !== 'undefined') _poEmbellishment = null;
    let note = '';
    try {
      const snap = await getDocs(query(collection(db, 'trim_templates'), where('productCode', '==', input.code)));
      // an empty list is a product whose trims were all removed: there is nothing to issue
      if (!snap.empty && (snap.docs[0].data().items || []).length && typeof _createPoIssueRequest === 'function') {
        await _createPoIssueRequest({ id: r.id, name: input.name, code: input.code, qty: input.qty, sizes: input.sizes }, Object.assign({}, snap.docs[0].data(), { _id: snap.docs[0].id }));
        note = ' — Trim issue request created ✓';
      }
    } catch (te) { note = ' (trim request failed: ' + te.message + ')'; }
    toast(r.id + ' created as a draft ✓' + note);
    if (typeof poImages !== 'undefined') poImages = { front: null, back: null };
    try { if (typeof loadData === 'function') await loadData(); } catch (e) { /* the list reloads on the next page */ }
    if (typeof window.poeOpen === 'function' && window.poeOpen(r.id)) return;
    window.showPage('po-registry');
  } catch (e) {
    toast(createdId ? createdId + ' was created, but a follow-up step failed: ' + e.message : 'Error: ' + ((e && e.message) || e), true);
    if (btn) { btn.disabled = false; btn.textContent = 'Create PO draft'; }
  }
};
