/* ─────────────────────────────────────────────────────────────────
   js/po-flow-create.js — the writer of a new PO (PO flow redesign, Phase 4).

   A new PO is a flow:2 DRAFT, created only by afnan, ammar and mustafa (poCanCreate), on a PC. It is written as ONE transaction:
   the next PO number (counters/main, minted INSIDE the transaction and floored at the highest PO on file, exactly as the old
   submitPO did), the pos document and one append-only history row of type po_created. A refused, offline or failed write spends no
   number. The document is exactly what poFlowState reads as a draft: flow:2, poStatus 'reserved', no currentStage, no releasedAt /
   cutEntry / entryStartedAt / cutMaster / any cut field (the Phase 4 rules refuse a draft that carries one). The data entry (fabric,
   rolls, sizes cut, bundles, master) is typed on that document by Kashif (js/po-entry.js); nothing about fabric stock is touched
   here, and no roll is reserved.

   Public: poCreateClean, poCreateBuildDraft (pure), poCreateDraft (writer, never throws). The screen is js/po-new.js.
   All names poCreate* / _poc* / POC_*: classic scripts share one lexical scope (tests/invariants.test.js).
   ───────────────────────────────────────────────────────────────── */

const POC_SIZE_KEYS = ['XS', 'S', 'M', 'L', 'XL', '2XL'];
const POC_JOBCOPY_KEYS = ['embroidery', 'printing', 'washing'];
let _pocBusy = false;

function _pocObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
function _pocStr(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
function _pocFail(code, error, extra) { return Object.assign({ ok: false, code: code, error: error }, extra || {}); }
function _pocOffline() { try { return typeof navigator !== 'undefined' && navigator && navigator.onLine === false; } catch (e) { return false; } }
// The list on this page has the new PO at once; it is read again later.
function _pocHeld(id, rec) { if (typeof allPOs !== 'undefined' && Array.isArray(allPOs) && !allPOs.some(function (p) { return p && (p.fbKey === id || p.id === id); })) allPOs.unshift(Object.assign({}, rec, { fbKey: id })); }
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
 * Create a flow:2 draft PO. Never throws. input: see poCreateClean. opts:
 *   stageKeys          defaults to the page's STAGE_KEYS
 *   tried, onTry(id)   the PO numbers this form tried before, and a call with each number just before it is written. With input.extra.tryId a try whose
 *                      answer was lost is found again inside the transaction: {ok:true, id, po, again:true}, and no second PO is made
 *   check(tx)          more reads in the same transaction. An error with .say stops it with those words (code 'blocked')
 * Result {ok:true, id, po} or {ok:false, code, error}; codes: forbidden, offline, invalid, busy, unavailable, unread, blocked, failed.
 * The PC-only rule is enforced by the form (js/po-new.js): a device check is a heuristic, not a boundary.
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
      reads: async function (tx) {
        for (const id of (po.tryId && Array.isArray(o.tried) ? o.tried : [])) {
          const s = await tx.get(doc(db, 'pos', id)), d = s.exists() ? s.data() : null;
          if (d && d.tryId === po.tryId) throw { pocFound: { id: id, po: d } };
        }
        if (typeof o.check === 'function') await o.check(tx);
      },
      build: function (n, id) { if (typeof o.onTry === 'function') o.onTry(id); return Object.assign({}, po, { id: id }); },
      writes: function (tx, c) {
        const h = phBuildHistoryRow({ type: 'po_created', from: '', to: 'draft', data: { poId: c.id, qty: po.qty, code: po.code } }, { u: who.u, name: who.name, now: now });
        if (h.error) throw new Error(h.error);
        tx.set(doc(db, 'pos', c.id, 'history', h.id), h.data);
      }
    });
    _pocHeld(made.id, made.record);
    return { ok: true, id: made.id, po: made.record };
  } catch (e) {
    if (e && e.pocFound) { _pocHeld(e.pocFound.id, e.pocFound.po); return Object.assign({ ok: true, again: true }, e.pocFound); }
    if (e && e.say) return _pocFail('blocked', e.say);
    const msg = (e && e.message) || String(e);
    const off = _pocOffline() || /unavailable|offline|network/i.test(String((e && e.code) || '') + ' ' + msg);
    if (off && _pocObj(input) && _pocObj(input.extra) && input.extra.tryId) return _pocFail('offline', 'The answer did not come back, so it is not known yet if the PO was saved. Check your connection and press Create again: if it was saved, it is found, and no second PO is made. Your form is kept.');
    return _pocFail(off ? 'offline' : 'failed', off ? 'Needs a connection; nothing was created. Check your signal and press Create again. Your form is kept.' : 'Error: ' + msg + ' Nothing was created.');
  } finally { if (owned) _pocBusy = false; }
}
