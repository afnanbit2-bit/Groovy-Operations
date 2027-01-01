/* ─────────────────────────────────────────────────────────────────�
   js/gp-edit.js — Gate Pass Stage 3 (plan phases 3a and 3b): who may change a pass, editing it, asking for a change,
   removing it (void), and the audit trail. Prefix gpe / _gpe / GPE_, CSS .gpe-.

   Owner decisions (Afnan, Dec 2026), by USERNAME and never by role (Arfat shares Mustafa's manager role and gets none):
     - ANY signed-in profile can create a pass and can ASK for an edit or a removal.
     - EDIT, CLOSE, REOPEN, TRACK a pass: abbas, afnan, ammar, mustafa (GPE_MANAGE; the same list as GP_MANAGE_USERS in js/gatepass.js).
     - REMOVE (void) or DELETE a pass: owners only, afnan and ammar (GPE_OWNERS), on the team's request or their own.
     - A sale pass cannot be removed until its Store Accounts entry is voided (O5).
     - "Removed" means VOID by default: the pass stays on file, struck through, with who / when / why, and no list counts it.
       A fabric ISSUE (the pass the Fabric page writes for a PO) is the one exception: it is still deleted, as before, because
       piece pay, Production Ops and the PO registry read those passes and a void issue must never be paid or counted. Its audit
       trail is the request document (which keeps a copy of the pass) and the Activity Log.
     - A true hard delete exists for owners only, from the row of a void pass ("Delete for good").
   Every change is ONE transaction that re-reads the pass, refuses when it moved since the person looked (rev / stamp), writes only
   the keys that changed, appends {at,by,byName,action,reason,changes} to the pass's own log and bumps rev. A fabric pass's
   quantity and rolls are NOT editable here (the stock was already taken for them): the sheet says why and what to do instead.
   An edit that would change a quantity on a pass that already has returns is refused, naming why. A void of a fabric pass puts its rolls
   back through the existing strict engine (_fabInvUpsert restockRollCodes) in the SAME transaction as the pass write.
   All gates are app-side only: firestore.rules still lets any signed-in user write gatepasses (Stage 9 hardens them).
   No native dialog (confirm/prompt/alert) anywhere in this file. No Urdu. No emoji. Every user string is escaped.
   Cross-file: js/gatepass.js loads first and this file uses its top-level helpers at call time; every call from gatepass.js into
   this file is typeof-guarded, so without this file the page behaves as before.
   */

const GPE_MANAGE = ['abbas', 'afnan', 'ammar', 'mustafa'];
const GPE_OWNERS = ['afnan', 'ammar'];
const GPE_REASON_MIN = 3;
const GPE_REASON_MAX = 300;
const GPE_LOG_MAX = 50;
const GPE_LIMITS = { article: 200, spec: 200, dest: 120, name: 80, purpose: 120, notes: 500 };
const GPE_FIELD_LABEL = { article: 'Article', spec: 'Specification', dest: 'Destination', date: 'Date', time: 'Time', name: 'Person', purpose: 'Purpose', notes: 'Notes', expectedBack: 'Expected back', items: 'Sizes and quantities', assetItems: 'Items' };

function _gpeLow(u) { return String(u == null ? '' : u).trim().toLowerCase(); }
function _gpeMe() { try { return (typeof session !== 'undefined' && session && session.u) ? _gpeLow(session.u) : ''; } catch (e) { return ''; } }
function _gpeMeName() { try { return (typeof session !== 'undefined' && session && (session.name || session.u)) ? String(session.name || session.u) : ''; } catch (e) { return ''; } }
function gpeIsManager(u) { const x = _gpeLow(u); return !!x && GPE_MANAGE.indexOf(x) >= 0; }
function gpeIsOwner(u) { const x = _gpeLow(u); return !!x && GPE_OWNERS.indexOf(x) >= 0; }
function _gpeErr(code, msg, extra) { const e = new Error(msg); e.gpCode = code; if (extra) Object.assign(e, extra); return e; }
function _gpeEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function _gpeSid(id) { return String(id == null ? '' : id).replace(/[^A-Za-z0-9_-]/g, ''); }

/* gpeCan(action, username, pass) — the ONE permission function. Fails closed: no user = no. */
function gpeCan(action, u, pass) {
  const x = _gpeLow(u);
  if (!x) return false;
  const dead = !!pass && (!!pass.voided || !!pass.cancelled);
  switch (action) {
    case 'create': return true;
    case 'request-edit': case 'request-removal': case 'request-return-void': return !dead;
    case 'edit': case 'close': case 'reopen': case 'track': return gpeIsManager(x) && !dead;
    case 'approve-edit': return gpeIsManager(x);
    case 'void': case 'delete': return gpeIsOwner(x) && !(pass && pass.voided && action === 'void');
    case 'approve-void': case 'force': case 'return-void': return gpeIsOwner(x);
    default: return false;
  }
}
function _gpeCan(action, pass) { return gpeCan(action, _gpeMe(), pass); }

/* ── what kind of pass it is, and what may be edited ────────────────────────────────────────────────── */
function gpeFacts(p) {
  p = p || {};
  const issue = (typeof _gpIsFabricIssue === 'function') ? _gpIsFabricIssue(p) : (p.gpType === 'fabric' && (!!p.poId || Array.isArray(p.fabrics)));
  const kind = issue ? 'issue' : (p.gpType === 'fabric' ? 'fabric' : ((p.gpType === 'item' || (!p.gpType && Array.isArray(p.assetItems) && p.assetItems.length)) ? 'item' : 'garments'));
  const combos = (p.gpType === 'fabric' && typeof _gpIssueCombos === 'function') ? _gpIssueCombos(p) : [];
  return { kind, issue, sale: !!p.sale, lots: combos.length, rolls: combos.reduce((n, c) => n + (c.codes || []).length, 0), combos };
}
const GPE_WHY_ISSUE = 'This is a fabric issue to a PO. Its article, date, cutting master, fabric and rolls are changed on the Fabric page (Edit there), not here.';
const GPE_WHY_FABRIC = 'Fabric weight, length and rolls cannot be changed here: the stock was already taken for these rolls. To change them, remove this pass and issue a new one.';
const GPE_WHY_SALE = 'This is a sale already posted to Store Accounts, so its quantity, customer and date are fixed. Void the Store Accounts entry and remove this pass to start again.';
const GPE_WHY_JOB = 'This is the job of the PO, and the next vendor depends on it. If the job is wrong, remove this pass and make it again. The vendor (Destination) can be changed.';
function gpeEditSpec(p) {
  const f = gpeFacts(p);
  let fields = ['article', 'spec', 'dest', 'date', 'time', 'name', 'purpose', 'notes'];
  const locked = [];
  let qty = { ok: true, why: '' };
  if (f.issue) {
    ['article', 'spec', 'dest', 'date', 'time', 'name'].forEach(k => locked.push({ f: k, why: GPE_WHY_ISSUE }));
    fields = ['purpose', 'notes'];
    qty = { ok: false, why: GPE_WHY_ISSUE };
  } else {
    if (f.kind === 'garments' && p.gpReason === 'process' && p.poId) {   // the job of a PO pass (js/vendor-pass.js finds it by its purpose)
      locked.push({ f: 'purpose', why: GPE_WHY_JOB });
      fields = fields.filter(k => k !== 'purpose');
    }
    if (f.kind === 'fabric') qty = { ok: false, why: GPE_WHY_FABRIC };
    if (f.sale) {
      ['dest', 'date'].forEach(k => locked.push({ f: k, why: GPE_WHY_SALE }));
      fields = fields.filter(k => k !== 'dest' && k !== 'date');
      qty = { ok: false, why: GPE_WHY_SALE };
    }
  }
  const expectedBack = !f.issue && !f.sale && !!p && p.expectReturn === true;
  return { kind: f.kind, issue: f.issue, sale: f.sale, fields, locked, qty, expectedBack };
}

/* ── quantity rows ─────────────────────────────────────────────────────────────────────────────────── */
function _gpeNum(v) { const n = typeof v === 'number' ? v : parseFloat(v); return isFinite(n) ? n : NaN; }
function _gpeR2(n) { return +(+n || 0).toFixed(2); }
// One garments row, whitelisted. bundles (when present) decide units and bundleCount; a row with no bundles keeps its own units.
function gpeNormGarmRow(it) {
  it = it || {};
  const size = String(it.size == null ? '' : it.size).trim();
  const out = { size };
  if (Array.isArray(it.bundles) && it.bundles.length) {
    const b = it.bundles.map(_gpeNum);
    if (b.some(x => !(x > 0))) return { bad: 'Every bundle number must be above 0 (size ' + (size || '?') + ').' };
    out.bundles = b; out.bundleCount = b.length; out.units = _gpeR2(b.reduce((s, x) => s + x, 0));
  } else {
    const u = _gpeNum(it.units);
    if (!(u > 0)) return { bad: 'Units for size ' + (size || '?') + ' must be above 0.' };
    out.units = u;
    if (it.bundleCount != null && isFinite(_gpeNum(it.bundleCount))) out.bundleCount = _gpeNum(it.bundleCount);
  }
  if (it.weight != null && isFinite(_gpeNum(it.weight))) out.weight = _gpeNum(it.weight);
  if (!size) return { bad: 'Every row needs a size.' };
  return { row: out };
}
function gpeNormAssetRow(it) {
  it = it || {};
  const name = String(it.name == null ? '' : it.name).trim();
  const q = _gpeNum(it.qty);
  if (!name) return { bad: 'Every item needs a name.' };
  if (!(q > 0)) return { bad: 'Quantity of "' + name + '" must be above 0.' };
  return { row: { name, qty: q, returnable: !!it.returnable } };
}
function gpeItemsText(items, kind) {
  return (Array.isArray(items) ? items : []).map(it => kind === 'item' ? ((it.name || '?') + ' x' + (it.qty == null ? 0 : it.qty) + (it.returnable ? ' (returnable)' : '')) : ((it.size || '?') + ' ' + (it.units == null ? 0 : it.units))).join(' · ');
}

/* ── the edit plan: pure; throws coded errors; returns {patch, changes, fields} ───────────────────────────── */
function gpePlanEdit(live, input, ctx) {
  const E = _gpeErr;
  ctx = ctx || {}; input = input || {};
  const now = ctx.now || Date.now(), who = ctx.who || { u: '', name: '' };
  if (!live) throw E('missing', 'The pass is no longer on file. Nothing was saved. Reload the page.');
  if (live.voided) throw E('void', (live.id || 'This pass') + ' was removed (void) and cannot be edited. Nothing was saved.');
  if (live.cancelled) throw E('cancelled', (live.id || 'This pass') + ' is cancelled and cannot be edited.');
  const reason = String(input.reason == null ? '' : input.reason).trim();
  if (reason.length < GPE_REASON_MIN) throw E('reason', 'Write the reason for the change (at least ' + GPE_REASON_MIN + ' characters).');
  if (reason.length > GPE_REASON_MAX) throw E('reason', 'The reason is too long (most ' + GPE_REASON_MAX + ' characters).');
  const spec = gpeEditSpec(live), f = gpeFacts(live);
  const patch = {}, changes = [];
  const note = (field, from, to, fromText, toText) => { changes.push({ f: field, from: fromText == null ? from : fromText, to: toText == null ? to : toText }); };
  const F = input.fields || {};
  const today = ctx.today || (typeof _gpDayStr === 'function' ? _gpDayStr(Date.now()) : new Date(now).toISOString().slice(0, 10));
  const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && isFinite(Date.parse(s + 'T00:00:00Z'));
  const dayPlus1 = d => new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  const cur = k => String(live[k] == null ? '' : live[k]);
  // text fields
  Object.keys(F).forEach(k => {
    if (k === 'expectedBack') return;
    if (GPE_FIELD_LABEL[k] == null) return;
    if (['items', 'assetItems'].indexOf(k) >= 0) return;
    const v = String(F[k] == null ? '' : F[k]).trim();
    if (v === cur(k)) return;                                         // unchanged: never written
    const lock = spec.locked.find(x => x.f === k);
    if (lock) throw E('locked', GPE_FIELD_LABEL[k] + ' cannot be changed on this pass. ' + lock.why);
    if (spec.fields.indexOf(k) < 0) throw E('locked', GPE_FIELD_LABEL[k] + ' cannot be changed here.');
    if (GPE_LIMITS[k] && v.length > GPE_LIMITS[k]) throw E('too-long', GPE_FIELD_LABEL[k] + ' is too long (most ' + GPE_LIMITS[k] + ' characters).');
    if (k === 'article' && !v) throw E('required', 'Article is required.');
    if (k === 'dest' && !v && !f.sale) throw E('required', 'Destination is required.');
    if (k === 'spec' && !v && f.kind !== 'item') throw E('required', 'Specification is required.');
    if (k === 'date') {
      if (!isDay(v)) throw E('date', 'Date must be a real day (YYYY-MM-DD).');
      if (v > dayPlus1(today)) throw E('date', 'Date cannot be in the future.');
    }
    if (k === 'time' && v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw E('time', 'Time must look like 14:30.');
    patch[k] = v; note(k, cur(k), v);
  });
  if (F.expectedBack !== undefined) {
    const v = String(F.expectedBack == null ? '' : F.expectedBack).trim();
    if (v !== cur('expectedBack')) {
      if (!spec.expectedBack) throw E('locked', 'Expected back can only be changed on a pass that is waiting for a return. Use Track return or Reopen first.');
      if (!isDay(v)) throw E('date', 'Expected back must be a real day (YYYY-MM-DD).');
      const day = Object.prototype.hasOwnProperty.call(patch, 'date') ? patch.date : cur('date');
      if (day && v < day) throw E('date', 'Expected back cannot be before the pass date.');
      patch.expectedBack = v; note('expectedBack', cur('expectedBack'), v);
    }
  }
  // quantities
  const qtyBlocked = () => {
    if (!spec.qty.ok) throw E('qty-locked', spec.qty.why);
    if (ctx.hasReturns || (parseFloat(live.returnedQty) || 0) > 0) throw E('has-returns', 'Quantities cannot be changed because ' + (live.id || 'this pass') + ' already has returns recorded. Void those returns first (Returns tab), then edit, or leave the quantity as it is.');
  };
  if (input.items !== undefined) {
    if (f.kind !== 'garments') throw E('locked', 'Sizes and quantities are only edited on a garments pass.');
    if (!Array.isArray(input.items)) throw E('items', 'Sizes are not in the expected shape.');
    const rows = [];
    for (const it of input.items) { const r = gpeNormGarmRow(it); if (r.bad) throw E('items', r.bad); rows.push(r.row); }
    if (!rows.length) throw E('items', 'A garments pass needs at least one size.');
    const before = Array.isArray(live.items) ? live.items : [];
    if (JSON.stringify(rows) !== JSON.stringify(before.map(x => { const n = gpeNormGarmRow(x); return n.row || x; }))) {
      qtyBlocked();
      const tooMany = ctx.chain && typeof vgpEditBlock === 'function' ? vgpEditBlock(live, rows, ctx.chain.po, ctx.chain.passes) : '';
      if (tooMany) throw E('too-many', tooMany + ' Nothing was saved.');
      patch.items = rows;
      patch.totalUnits = _gpeR2(rows.reduce((s, r) => s + (r.units || 0), 0));
      if (rows.every(r => Array.isArray(r.bundles))) patch.totalBundles = rows.reduce((s, r) => s + (r.bundleCount || 0), 0);
      note('items', before, rows, gpeItemsText(before, 'garments'), gpeItemsText(rows, 'garments'));
    }
  }
  if (input.assetItems !== undefined) {
    if (f.kind !== 'item') throw E('locked', 'Items are only edited on an item pass.');
    if (!Array.isArray(input.assetItems)) throw E('items', 'Items are not in the expected shape.');
    const rows = [];
    for (const it of input.assetItems) { const r = gpeNormAssetRow(it); if (r.bad) throw E('items', r.bad); rows.push(r.row); }
    if (!rows.length) throw E('items', 'An item pass needs at least one item.');
    const before = Array.isArray(live.assetItems) ? live.assetItems : [];
    if (JSON.stringify(rows) !== JSON.stringify(before.map(x => { const n = gpeNormAssetRow(x); return n.row || x; }))) {
      qtyBlocked();
      if (live.expectReturn && !rows.some(r => r.returnable)) throw E('items', 'This pass is waiting for a return, so at least one item must stay Returnable.');
      if (!live.expectReturn && rows.some(r => r.returnable)) throw E('items', 'An item is ticked Returnable but this pass is not tracked for return. Use Track return first.');
      patch.assetItems = rows;
      patch.totalUnits = _gpeR2(rows.reduce((s, r) => s + (r.qty || 0), 0));
      note('assetItems', before, rows, gpeItemsText(before, 'item'), gpeItemsText(rows, 'item'));
    }
  }
  if (!changes.length) throw E('nochange', 'Nothing was changed on ' + (live.id || 'the pass') + '.');
  const logText = v => { const s = typeof v === 'string' ? v : (v == null ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v))); return s.length > 200 ? s.slice(0, 200) + '...' : s; };
  const entry = { at: now, by: who.u, byName: who.name, action: 'edit', reason, changes: changes.map(c => ({ f: c.f, from: logText(c.from), to: logText(c.to) })) };
  if (ctx.viaRequest) entry.viaRequest = ctx.viaRequest;
  const log = (Array.isArray(live.log) ? live.log : []).concat([entry]).slice(-GPE_LOG_MAX);
  const party = patch.dest !== undefined && live.partyId && typeof gpnPartyIdFor === 'function' ? { partyId: gpnPartyIdFor(patch.dest) } : {};   // the party page goes by this key, so it follows the name
  const full = Object.assign({}, patch, party, { updatedAt: now, updatedBy: who.name, rev: (parseInt(live.rev, 10) || 0) + 1, log });
  return { patch: full, fieldsPatch: patch, changes, entry };
}

/* ── the void plan ───────────────────────────────────────────────────────────────────────────────────── */
function gpePlanVoid(live, ctx) {
  const E = _gpeErr;
  ctx = ctx || {};
  const now = ctx.now || Date.now(), who = ctx.who || { u: '', name: '' };
  if (!live) throw E('missing', 'The pass is no longer on file. Nothing was saved.');
  if (live.voided) throw E('void', (live.id || 'This pass') + ' was already removed by ' + (live.voided.byName || live.voided.by || 'someone') + '. Nothing was saved.');
  const reason = String(ctx.reason == null ? '' : ctx.reason).trim();
  if (reason.length < GPE_REASON_MIN) throw E('reason', 'Write the reason (at least ' + GPE_REASON_MIN + ' characters).');
  if (reason.length > GPE_REASON_MAX) throw E('reason', 'The reason is too long (most ' + GPE_REASON_MAX + ' characters).');
  const n = ctx.returnsLive || 0;
  if (n > 0 || (parseFloat(live.returnedQty) || 0) > 0)
    throw E('has-returns', (live.id || 'This pass') + ' has ' + (n || 'some') + ' return' + (n === 1 ? '' : 's') + ' recorded. The returned goods and stock depend on it. Void those returns first (Returns tab), then remove this pass. Nothing was saved.');
  if (live.sale) {
    const s = ctx.saleEntry || { state: 'unread' };
    if (s.state === 'unread') throw E('sale-unread', 'Could not check the Store Accounts entry for this sale' + (s.error ? ' (' + s.error + ')' : '') + '. Check the connection and try again. Nothing was saved.');
    if (s.state === 'live') throw E('sale-entry', (live.id || 'This sale') + ' is posted in Store Accounts' + (s.id ? ' (entry ' + s.id + ')' : '') + '. Void that entry in Store Accounts first, then remove this pass. Nothing was saved.');
  }
  const voided = { at: now, by: who.u, byName: who.name, reason };
  if (ctx.requestId) voided.requestId = ctx.requestId;
  const entry = { at: now, by: who.u, byName: who.name, action: 'void', reason };
  if (ctx.requestId) entry.viaRequest = ctx.requestId;
  if (ctx.forced) entry.rollsNotRestored = ctx.forced.slice(0, 20);
  const log = (Array.isArray(live.log) ? live.log : []).concat([entry]).slice(-GPE_LOG_MAX);
  return { patch: { voided, updatedAt: now, updatedBy: who.name, rev: (parseInt(live.rev, 10) || 0) + 1, log }, entry };
}

/* ── the request's staleness: has the pass moved since it was asked? ──────────────────────────────────── */
function gpeRequestStale(req, live) {
  if (!req || !live) return null;
  const tr = req.targetRev;
  if (tr != null && (parseInt(live.rev, 10) || 0) !== (parseInt(tr, 10) || 0))
    return 'The pass was changed (revision ' + (parseInt(live.rev, 10) || 0) + ') since this was asked (revision ' + (parseInt(tr, 10) || 0) + '). Reject it and ask again.';
  if ((req.kind === 'edit' || (!req.kind && req.action === 'edit')) && req.currentData && req.proposedData) {
    const moved = [];
    const OLD_APPLIED = ['article', 'spec', 'dest', 'date', 'time', 'name', 'purpose'];   // an old-shaped request applies only these, so only these can be stale
    Object.keys(req.proposedData).forEach(k => {
      if (!req.v && OLD_APPLIED.indexOf(k) < 0) return;
      if (!Object.prototype.hasOwnProperty.call(req.currentData, k)) return;
      const a = req.currentData[k], b = live[k];
      if (JSON.stringify(a == null ? '' : a) !== JSON.stringify(b == null ? '' : b)) moved.push(GPE_FIELD_LABEL[k] || k);
    });
    if (moved.length) return 'Changed since the request was made: ' + moved.join(', ') + '. Reject it and ask again.';
  }
  return null;
}

/* ═══ the operations (never throw: {ok,...}) ═══════════════════════════════════════════════════════════ */
const _gpeBusy = {};
function _gpeWho() { return { u: _gpeMe(), name: _gpeMeName() || _gpeMe() }; }
function _gpePageRev(id) { const p = (typeof allPasses !== 'undefined' ? allPasses : []).find(x => x && x.id === id); return p ? (parseInt(p.rev, 10) || 0) : null; }
function _gpeApplyPatch(gpId, patch) { const p = (typeof allPasses !== 'undefined' ? allPasses : []).find(x => x && x.id === gpId); if (p) Object.assign(p, patch); }
function _gpeFail(e, fallback) {
  if (e && e.gpCode) return { ok: false, code: e.gpCode, error: e.message, rollCodes: e.rollCodes };
  if (e && e.code === 'fabric/rolls-unavailable') return { ok: false, code: 'rolls-unavailable', rollCodes: e.rollCodes || [], error: /Nothing was saved|retrying is safe/.test(String(e.message || '')) ? String(e.message) : String(e.message || '') + ' Nothing was saved.' };
  const m = String((e && e.message) || e);
  // a message that already says what did or did not happen (a multi-lot restock that got part way) is kept as it is
  return { ok: false, code: 'failed', error: /Nothing was saved|retrying is safe/.test(m) ? m : (fallback || 'Not saved') + ': ' + m + '. Nothing was saved.' };
}
async function _gpeReadFresh(gpId, chain) { return _gpReadLiveReturns(gpId, chain); }   // server read of the pass and its returns (throws coded errors)
function _gpeLiveReturnCount(returns) { return (returns || []).filter(r => r && !(typeof _gpRetIsVoid === 'function' ? _gpRetIsVoid(r) : r.voided)).length; }

// The Store Accounts entry of a sale: {state:'none'|'live'|'void'|'unread', id}. Read from the SERVER.
async function _gpeSaleEntryState(p) {
  if (!p || !p.sale) return { state: 'none' };
  try {
    let live = null, any = false;
    if (p.cashLedgerId) {
      const s = await getDoc(doc(db, 'acct_entries', String(p.cashLedgerId)));
      if (!s || (s.metadata && s.metadata.fromCache === true)) return { state: 'unread', error: 'the answer was not from the server' };
      if (typeof s.exists === 'function' && s.exists()) { any = true; const d = s.data() || {}; if (d.status !== 'void') live = String(p.cashLedgerId); }
    }
    const q = await getDocs(query(collection(db, 'acct_entries'), where('saleRef', '==', p.id)));
    if (!q || (q.metadata && q.metadata.fromCache === true)) return { state: 'unread', error: 'the answer was not from the server' };
    (q.docs || []).forEach(d => { any = true; const x = d.data() || {}; if (x.status !== 'void' && !live) live = d.id; });
    return live ? { state: 'live', id: live } : { state: any ? 'void' : 'none' };
  } catch (e) { return { state: 'unread', error: (e && e.message) || String(e) }; }
}

async function _gpeCommitPass(gpId, patch, fresh, extra) {
  const ref = doc(db, 'gatepasses', gpId), stamp = _gpPassStamp(fresh.pass);
  await runTransaction(db, async tx => {
    const ps = await tx.get(ref);
    const live = (ps && typeof ps.exists === 'function' && ps.exists()) ? ps.data() : null;
    if (_gpPassStamp(live) !== stamp) throw _gpeErr('moved', gpId + ' was changed by someone else while this was being saved.');
    if (extra && extra.reqRef) {
      const rs = await tx.get(extra.reqRef);
      const rd = (rs && typeof rs.exists === 'function' && rs.exists()) ? rs.data() : null;
      if (!rd || rd.status !== 'pending') throw _gpeErr('request-gone', 'This request is no longer pending. Nothing was saved.');
    }
    if (patch.items && fresh.chain && !await vgpChainSame(tx, fresh.chain)) throw _gpeErr('moved', 'Another gate pass of this PO was made or changed while this was being saved.');
    if (extra && extra.also) await extra.also.reads(tx, Object.assign({ id: gpId }, live));   // saved with the edit, or not at all (js/qc-steps.js qcsAddLate)
    tx.update(ref, patch);
    if (extra && extra.also) extra.also.writes(tx);
    if (extra && extra.reqRef) tx.update(extra.reqRef, extra.reqPatch);
  });
}

// Edit one pass: managers only. input = {baseRev, reason, fields, items?, assetItems?}.
async function gpeEdit(gpId, input, opt) {
  opt = opt || {};
  if (!_gpeCan('edit', (typeof allPasses !== 'undefined' ? allPasses : []).find(x => x && x.id === gpId)) && !opt.viaRequest)
    return { ok: false, code: 'forbidden', error: 'Only Abbas, Mustafa, Afnan and Ammar can edit a pass. Use Request edit to ask them.' };
  if (opt.viaRequest && !_gpeCan('approve-edit')) return { ok: false, code: 'forbidden', error: 'Only Abbas, Mustafa, Afnan and Ammar can approve an edit.' };
  if (_gpeBusy[gpId]) return { ok: false, code: 'busy', error: 'Already saving ' + gpId + '. Wait a moment.' };
  _gpeBusy[gpId] = true;
  const who = _gpeWho();
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const fresh = await _gpeReadFresh(gpId, !!(input && input.items));
      if (!fresh.pass) throw _gpeErr('missing', gpId + ' is no longer on file. Nothing was saved. Reload the page.');
      const base = (input && input.baseRev != null) ? (parseInt(input.baseRev, 10) || 0) : null;
      if (base != null && (parseInt(fresh.pass.rev, 10) || 0) !== base)
        throw _gpeErr('stale', gpId + ' was changed by someone else since you opened it. Close this and open it again. Nothing was saved.');
      const hasReturns = _gpeLiveReturnCount(fresh.returns) > 0;
      const plan = gpePlanEdit(Object.assign({ id: gpId }, fresh.pass), input, { now: Date.now(), who, hasReturns, chain: fresh.chain, viaRequest: opt.viaRequest ? opt.viaRequest.id : null });
      try {
        await _gpeCommitPass(gpId, plan.patch, fresh, Object.assign({ also: opt.also }, opt.viaRequest ? { reqRef: doc(db, 'gatepass_edit_requests', opt.viaRequest.id), reqPatch: opt.reqPatch } : null));
        _gpeApplyPatch(gpId, plan.patch);
        try { await logActivity('Gate pass edited', gpId + ' - ' + plan.changes.map(c => GPE_FIELD_LABEL[c.f] || c.f).join(', ') + ' - ' + input.reason); } catch (e) { }
        return { ok: true, plan, patch: plan.patch };
      } catch (e) {
        if (e && e.gpCode === 'moved' && attempt < 2) continue;
        throw e;
      }
    }
    throw _gpeErr('moved', gpId + ' keeps changing: someone else is saving it right now. Nothing was saved. Try again.');
  } catch (e) { return _gpeFail(e, 'Not saved'); }
  finally { delete _gpeBusy[gpId]; }
}

function _gpeRestockDraws(g) {
  const partials = {};
  (Array.isArray(g.partialRolls) ? g.partialRolls : []).forEach(p => { if (p && p.rollCode) partials[p.rollCode] = { weight: parseFloat(p.usedWeight) || 0, po: g.poId || '', ts: g.ts || 0 }; });
  return partials;
}

// Remove a pass. VOID for every pass except a fabric ISSUE (deleted, as before). Owners only.
// input = {reason, requestId?, force?}. The request document (when given) is closed in the SAME transaction as a void.
async function gpeRemove(gpId, input) {
  input = input || {};
  const known = (typeof allPasses !== 'undefined' ? allPasses : []).find(x => x && x.id === gpId);
  if (!_gpeCan('void', known)) return { ok: false, code: 'forbidden', error: 'Only Afnan and Ammar can remove a pass. Use Request removal to ask them.' };
  if (_gpeBusy[gpId]) return { ok: false, code: 'busy', error: gpId + ' is already being changed. Wait a moment.' };
  _gpeBusy[gpId] = true;
  const who = _gpeWho();
  try {
    const reasonTxt = String(input.reason == null ? '' : input.reason).trim();
    if (reasonTxt.length < GPE_REASON_MIN) throw _gpeErr('reason', 'Write the reason (at least ' + GPE_REASON_MIN + ' characters).');
    for (let attempt = 0; attempt < 3; attempt++) {
      const fresh = await _gpeReadFresh(gpId);
      const live0 = fresh.pass ? Object.assign({ id: gpId }, fresh.pass) : null;
      if (!live0) {
        if (input.requestId) { await _gpeCloseRequestOnly(input.requestId, 'approved', who, 'The pass is already gone.'); return { ok: true, already: true, kind: 'gone' }; }
        throw _gpeErr('missing', gpId + ' is no longer on file. Nothing was saved.');
      }
      if (input.targetRev != null && (parseInt(live0.rev, 10) || 0) !== (parseInt(input.targetRev, 10) || 0))
        throw _gpeErr('stale', gpId + ' was changed since the request was made (revision ' + (parseInt(live0.rev, 10) || 0) + ' now, ' + (parseInt(input.targetRev, 10) || 0) + ' then). Reject the request and ask again. Nothing was saved.');
      const facts = gpeFacts(live0);
      const retN = _gpeLiveReturnCount(fresh.returns);
      // a fabric ISSUE: the existing delete (restock the rolls, then delete the document)
      if (facts.issue) {
        if (retN > 0 || (parseFloat(live0.returnedQty) || 0) > 0) throw _gpeErr('has-returns', gpId + ' has returns recorded, so it cannot be removed. Nothing was saved.');
        const res = await _gpDeleteGatePass(gpId, { tolerateMissing: !!input.force, gp: live0 });
        if (input.requestId) { try { await _gpeCloseRequestOnly(input.requestId, 'approved', who, 'Removed (deleted)'); } catch (e) { } }
        try { await logActivity(input.force ? 'Gate pass deleted — rolls NOT restored' : 'Gate pass deleted', gpId + ' deleted by ' + who.name + (res.rolls ? ' - ' + res.rolls + ' roll(s) returned to stock' : '') + (input.force ? ' - not restored: ' + ((res.skipped || []).join(', ')) : '') + ' - ' + reasonTxt + ' - ' + String(live0.article || '')); } catch (e) { }
        return { ok: true, kind: 'deleted', rolls: res.rolls || 0, skipped: res.skipped || [], forced: !!input.force };
      }
      const saleEntry = live0.sale ? await _gpeSaleEntryState(live0) : { state: 'none' };
      const plan = gpePlanVoid(live0, { now: Date.now(), who, reason: reasonTxt, returnsLive: retN, saleEntry, requestId: input.requestId || '', forced: input.force ? (input.forceCodes || []) : null });
      const reqRef = input.requestId ? doc(db, 'gatepass_edit_requests', input.requestId) : null;
      const reqPatch = input.requestId ? { status: 'approved', reviewedBy: who.u, reviewedByName: who.name, reviewedAt: Date.now(), outcome: 'voided' } : null;
      const gpRef = doc(db, 'gatepasses', gpId), stamp = _gpPassStamp(fresh.pass);
      const reads = async tx => {
        const ps = await tx.get(gpRef);
        const lv = (ps && typeof ps.exists === 'function' && ps.exists()) ? ps.data() : null;
        if (_gpPassStamp(lv) !== stamp) throw _gpeErr('moved', gpId + ' was changed by someone else while this was being saved.');
        if (reqRef) {
          const rs = await tx.get(reqRef);
          const rd = (rs && typeof rs.exists === 'function' && rs.exists()) ? rs.data() : null;
          if (!rd || rd.status !== 'pending') throw _gpeErr('request-gone', 'This request is no longer pending. Nothing was saved.');
        }
        if (live0.sale) {
          const entryId = live0.cashLedgerId ? String(live0.cashLedgerId) : '';
          if (entryId) {
            const es = await tx.get(doc(db, 'acct_entries', entryId));
            if (es && typeof es.exists === 'function' && es.exists() && (es.data() || {}).status !== 'void')
              throw _gpeErr('sale-entry', gpId + ' is posted in Store Accounts (entry ' + entryId + '). Void that entry first. Nothing was saved.');
          }
        }
        return lv;
      };
      const writes = tx => { tx.update(gpRef, plan.patch); if (reqRef) tx.update(reqRef, reqPatch); };
      try {
        let restock = null;
        if (facts.rolls > 0) {
          if (facts.lots > 1) throw _gpeErr('multi-lot', gpId + ' holds fabric from more than one lot, so its rolls cannot be put back in one step. Nothing was saved. Ask Afnan or Ammar.');
          const c = facts.combos[0];
          const res = await _fabInvUpsert({ fabType: c.fabType, gsm: c.gsm, color: c.color, unit: c.unit, restockRollCodes: c.codes, restockDraws: (function () { const all = _gpeRestockDraws(live0), o = {}; c.codes.forEach(rc => { if (all[rc]) o[rc] = all[rc]; }); return o; })(), tolerateMissing: !!input.force,
            note: 'Gate pass ' + gpId + ' removed (void) - returned to stock by ' + who.name, sourceCol: 'gatepasses', sourceId: gpId, keepSourceId: true, txReads: reads, txWrites: writes });
          restock = res.restock || null; restock = Object.assign({ skipped: res.skipped || [] }, restock || {});
        } else {
          await runTransaction(db, async tx => { await reads(tx); writes(tx); });
        }
        _gpeApplyPatch(gpId, plan.patch);
        if (reqRef) { const r = (typeof allGPEditRequests !== 'undefined' ? allGPEditRequests : []).find(x => x && x.id === input.requestId); if (r) Object.assign(r, reqPatch); }
        const rolls = restock ? ((restock.returned || []).length + (restock.restoredPartial || []).length) : 0;
        try { await logActivity(input.force ? 'Gate pass removed (void) — rolls NOT restored' : 'Gate pass removed (voided)', gpId + ' by ' + who.name + ' - ' + reasonTxt + (rolls ? ' - ' + rolls + ' roll(s) returned to stock' : '') + (live0.sale ? ' - sale' : '')); } catch (e) { }
        return { ok: true, kind: 'voided', rolls, skipped: restock ? restock.skipped : [], forced: !!input.force, plan };
      } catch (e) {
        if (e && e.gpCode === 'moved' && attempt < 2) continue;
        throw e;
      }
    }
    throw _gpeErr('moved', gpId + ' keeps changing: someone else is saving it right now. Nothing was saved. Try again.');
  } catch (e) {
    return _gpeFail(e, 'Not removed');
  } finally { delete _gpeBusy[gpId]; }
}

async function _gpeCloseRequestOnly(reqId, status, who, note) {
  const patch = { status, reviewedBy: who.u, reviewedByName: who.name, reviewedAt: Date.now() };
  if (note) patch.reviewNote = note;
  await updateDoc(doc(db, 'gatepass_edit_requests', reqId), patch);
  const r = (typeof allGPEditRequests !== 'undefined' ? allGPEditRequests : []).find(x => x && x.id === reqId);
  if (r) Object.assign(r, patch);
}

// Delete for good: owners only, a VOID pass only, never with any return on file. One transaction; the Activity Log keeps the record.
async function gpeDeleteForGood(gpId, reasonIn) {
  const known = (typeof allPasses !== 'undefined' ? allPasses : []).find(x => x && x.id === gpId);
  if (!_gpeCan('delete', known)) return { ok: false, code: 'forbidden', error: 'Only Afnan and Ammar can delete a pass for good.' };
  const reason = String(reasonIn == null ? '' : reasonIn).trim();
  if (reason.length < GPE_REASON_MIN) return { ok: false, code: 'reason', error: 'Write the reason (at least ' + GPE_REASON_MIN + ' characters).' };
  if (_gpeBusy[gpId]) return { ok: false, code: 'busy', error: gpId + ' is already being changed. Wait a moment.' };
  _gpeBusy[gpId] = true;
  const who = _gpeWho();
  try {
    const fresh = await _gpeReadFresh(gpId);
    if (!fresh.pass) throw _gpeErr('missing', gpId + ' is no longer on file. Nothing was saved.');
    if (!fresh.pass.voided) throw _gpeErr('not-void', gpId + ' is not removed (void) yet. Remove it first; only a void pass can be deleted for good. Nothing was saved.');
    if ((fresh.returns || []).length) throw _gpeErr('has-returns', gpId + ' still has ' + fresh.returns.length + ' return record(s) naming it, so deleting it would leave them pointing at nothing. Keep it on file. Nothing was saved.');
    const ref = doc(db, 'gatepasses', gpId), stamp = _gpPassStamp(fresh.pass);
    await runTransaction(db, async tx => {
      const ps = await tx.get(ref);
      const lv = (ps && typeof ps.exists === 'function' && ps.exists()) ? ps.data() : null;
      if (_gpPassStamp(lv) !== stamp || !lv || !lv.voided) throw _gpeErr('moved', gpId + ' was changed while this was being saved. Nothing was saved.');
      tx.delete(ref);
    });
    if (typeof allPasses !== 'undefined') allPasses = allPasses.filter(p => p.id !== gpId);
    try { await logActivity('Gate pass deleted for good', gpId + ' by ' + who.name + ' - ' + reason + ' - was void: ' + ((fresh.pass.voided && fresh.pass.voided.reason) || '') + ' - ' + String(fresh.pass.article || '')); } catch (e) { }
    return { ok: true };
  } catch (e) { return _gpeFail(e, 'Not deleted'); }
  finally { delete _gpeBusy[gpId]; }
}

/* ═══ requests: anyone asks, the right people decide ════════════════════════════════════════════════════ */
function _gpeNotify(users, p) {
  if (typeof _hrmNotify !== 'function') return Promise.resolve(0);
  const me = _gpeMe();
  return Promise.all(users.filter(u => u !== me).map(u => _hrmNotify(Object.assign({ forUser: u, actionRequired: true, priority: 'high', actionUrl: 'gatepass' }, p)))).then(a => a.length).catch(() => 0);
}
async function _gpePendingServer(gpId) {
  const list = (typeof allGPEditRequests !== 'undefined' ? allGPEditRequests : []);
  const mem = list.find(r => r && r.status === 'pending' && r.type === 'gp' && r.targetId === gpId);
  if (mem) return mem;
  try {
    const q = await getDocs(query(collection(db, 'gatepass_edit_requests'), where('targetId', '==', gpId)));
    if (!q || (q.metadata && q.metadata.fromCache === true)) throw new Error('not from the server');
    const hit = (q.docs || []).map(d => d.data()).find(r => r && r.status === 'pending' && r.type === 'gp');
    return hit || null;
  } catch (e) { throw _gpeErr('unread', 'Could not check for an open request on ' + gpId + ' (' + ((e && e.message) || e) + '). Try again when the connection is back. Nothing was sent.'); }
}
// kind: 'edit' | 'void'. input for an edit: same as gpeEdit. Resolves {ok,...}. Never throws.
async function gpeRequest(kind, gpId, input) {
  input = input || {};
  const who = _gpeWho();
  const known = (typeof allPasses !== 'undefined' ? allPasses : []).find(x => x && x.id === gpId);
  if (!_gpeCan(kind === 'edit' ? 'request-edit' : 'request-removal', known)) return { ok: false, code: 'forbidden', error: 'Sign in first, and the pass must still be live.' };
  if (_gpeBusy['req:' + gpId]) return { ok: false, code: 'busy', error: 'Already sending a request for ' + gpId + '.' };
  _gpeBusy['req:' + gpId] = true;
  try {
    const reason = String(input.reason == null ? '' : input.reason).trim();
    if (reason.length < GPE_REASON_MIN) throw _gpeErr('reason', 'Write the reason (at least ' + GPE_REASON_MIN + ' characters).');
    const pend = await _gpePendingServer(gpId);
    if (pend) throw _gpeErr('pending', 'A request is already waiting for ' + gpId + ' (' + (pend.requestedByName || pend.requestedBy || 'someone') + '). Wait for the decision.');
    const fresh = await _gpeReadFresh(gpId, kind === 'edit' && !!input.items);
    if (!fresh.pass) throw _gpeErr('missing', gpId + ' is no longer on file. Nothing was sent.');
    if (fresh.pass.voided) throw _gpeErr('void', gpId + ' was already removed. Nothing was sent.');
    const live = Object.assign({ id: gpId }, fresh.pass);
    const ref = doc(collection(db, 'gatepass_edit_requests'));
    let payload;
    if (kind === 'edit') {
      const base = input.baseRev != null ? (parseInt(input.baseRev, 10) || 0) : null;
      if (base != null && (parseInt(live.rev, 10) || 0) !== base) throw _gpeErr('stale', gpId + ' was changed since you opened it. Open it again. Nothing was sent.');
      const plan = gpePlanEdit(live, input, { now: Date.now(), who, hasReturns: _gpeLiveReturnCount(fresh.returns) > 0, chain: fresh.chain });
      const proposed = {}, current = {};
      Object.keys(plan.fieldsPatch).forEach(k => { proposed[k] = plan.fieldsPatch[k]; current[k] = live[k] == null ? '' : live[k]; });
      payload = { id: ref.id, v: 3, ts: Date.now(), type: 'gp', action: 'edit', kind: 'edit', targetId: gpId, targetRev: parseInt(live.rev, 10) || 0, proposedData: proposed, currentData: current, summary: plan.changes.map(c => (GPE_FIELD_LABEL[c.f] || c.f)).join(', ') };
    } else {
      const facts = gpeFacts(live);
      payload = { id: ref.id, v: 3, ts: Date.now(), type: 'gp', action: 'delete', kind: 'void', targetId: gpId, targetRev: parseInt(live.rev, 10) || 0, proposedData: null,
        currentData: { id: gpId, gpType: live.gpType || 'garments', article: live.article || '', dest: live.dest || '', date: live.date || '', totalUnits: live.totalUnits == null ? null : live.totalUnits, fabricQty: live.fabricQty == null ? null : live.fabricQty, sale: !!live.sale, issue: facts.issue, rolls: facts.rolls }, summary: 'remove the pass' };
    }
    Object.assign(payload, { requestedBy: who.u, requestedByName: who.name, requestedByRole: (typeof session !== 'undefined' && session && session.role) || '', status: 'pending', reason, reviewedBy: '', reviewedByName: '', reviewedAt: 0, reviewNote: '' });
    await setDoc(ref, payload);
    if (typeof allGPEditRequests !== 'undefined') allGPEditRequests.unshift(payload);
    const who2 = kind === 'edit' ? GPE_MANAGE : GPE_OWNERS;
    const told = await _gpeNotify(who2, { type: kind === 'edit' ? 'gp_edit_request' : 'gp_void_request', title: (kind === 'edit' ? 'Gate pass edit request: ' : 'Gate pass removal request: ') + gpId, message: who.name + ' asks to ' + (kind === 'edit' ? 'change ' + payload.summary + ' on ' : 'remove ') + gpId + '. Open the Gate Pass page to approve or reject.', relatedTo: ref.id });
    try { await logActivity(kind === 'edit' ? 'Gate pass edit requested' : 'Gate pass removal requested', gpId + ' by ' + who.name + ' - ' + reason); } catch (e) { }
    return { ok: true, request: payload, told };
  } catch (e) { return _gpeFail(e, 'Request not sent'); }
  finally { delete _gpeBusy['req:' + gpId]; }
}
// A non-owner asks for a wrong RETURN to be voided (the owners approve it with the existing return void).
async function gpeRequestReturnVoid(retId, reasonIn) {
  const who = _gpeWho();
  try {
    if (!who.u) throw _gpeErr('forbidden', 'Sign in first.');
    const reason = String(reasonIn == null ? '' : reasonIn).trim();
    if (reason.length < GPE_REASON_MIN) throw _gpeErr('reason', 'Write the reason (at least ' + GPE_REASON_MIN + ' characters).');
    const r = (typeof allReturns !== 'undefined' ? allReturns : []).find(x => x && x.id === retId);
    if (!r) throw _gpeErr('missing', 'Return not found. Reload the page.');
    if (r.voided) throw _gpeErr('void', retId + ' is already voided.');
    if ((typeof allGPEditRequests !== 'undefined' ? allGPEditRequests : []).some(x => x && x.status === 'pending' && x.type === 'return' && x.targetId === retId)) throw _gpeErr('pending', 'A request is already waiting for ' + retId + '.');
    const ref = doc(collection(db, 'gatepass_edit_requests'));
    const payload = { id: ref.id, v: 3, ts: Date.now(), type: 'return', action: 'delete', kind: 'return-void', targetId: retId, targetRev: parseInt(r.rev, 10) || 0, proposedData: null, currentData: { id: retId, gpNum: r.gpNum || '', returnedQty: r.returnedQty == null ? null : r.returnedQty, date: r.date || '', unit: r.unit || '' }, summary: 'void the return', requestedBy: who.u, requestedByName: who.name, requestedByRole: (typeof session !== 'undefined' && session && session.role) || '', status: 'pending', reason, reviewedBy: '', reviewedByName: '', reviewedAt: 0, reviewNote: '' };
    await setDoc(ref, payload);
    if (typeof allGPEditRequests !== 'undefined') allGPEditRequests.unshift(payload);
    await _gpeNotify(GPE_OWNERS, { type: 'gp_return_void_request', title: 'Return void request: ' + retId, message: who.name + ' asks to void ' + retId + ' (' + (r.gpNum || '') + '). Open the Gate Pass page to approve or reject.', relatedTo: ref.id });
    try { await logActivity('Return void requested', retId + ' by ' + who.name + ' - ' + reason); } catch (e) { }
    return { ok: true, request: payload };
  } catch (e) { return _gpeFail(e, 'Request not sent'); }
}

// Which request may this person decide? 'edit' -> managers; 'void' and 'return-void' -> owners.
function gpeRequestKind(r) { return r && (r.kind || (r.type === 'gp' ? (r.action === 'delete' ? 'void' : 'edit') : (r.type === 'return' ? 'return-old' : 'other'))); }
function gpeCanDecide(r, u) {
  const k = gpeRequestKind(r);
  if (k === 'edit') return gpeIsManager(u);
  if (k === 'void' || k === 'return-void' || k === 'return-old') return gpeIsOwner(u);
  return false;
}

// Approve. Only gp requests and the new return-void ones come here; the rest keep js/gatepass.js's own path.
async function gpeApprove(reqId) {
  const r = (typeof allGPEditRequests !== 'undefined' ? allGPEditRequests : []).find(x => x && x.id === reqId);
  if (!r || r.status !== 'pending') return { ok: false, code: 'gone', error: 'That request is not waiting any more.' };
  const who = _gpeWho(), kind = gpeRequestKind(r);
  if (!gpeCanDecide(r, who.u)) return { ok: false, code: 'forbidden', error: kind === 'edit' ? 'Only Abbas, Mustafa, Afnan and Ammar can approve an edit.' : 'Only Afnan and Ammar can approve a removal.' };
  try {
    if (kind === 'void') {
      const res = await gpeRemove(r.targetId, { reason: r.reason || ('Approved request ' + r.id), requestId: r.id, targetRev: r.targetRev });
      if (res.ok) await _gpeNotifyRequester(r, true, '');
      return res.ok ? Object.assign({ request: r }, res) : res;
    }
    if (kind === 'return-void') {
      const ret = (typeof allReturns !== 'undefined' ? allReturns : []).find(x => x && x.id === r.targetId);
      if (!ret) throw _gpeErr('missing', r.targetId + ' is no longer on file. Reject the request.');
      const stale = gpeRequestStale(r, { rev: ret.rev });
      if (stale) throw _gpeErr('stale', stale);
      const res = await _gpReturnOp('void', ret.gpNum, { retId: r.targetId, reason: r.reason || ('Approved request ' + r.id) });
      if (!res.ok && res.code !== 'void') return res;
      if (res.ok) _gpApplyReturnOp(res.plan, res);
      await _gpeCloseRequestOnly(r.id, 'approved', who, '');
      await _gpeNotifyRequester(r, true, '');
      return { ok: true, request: r, kind: 'return-voided' };
    }
    // edit
    const live = await _gpeReadFresh(r.targetId);
    if (!live.pass) throw _gpeErr('missing', r.targetId + ' is no longer on file. Reject the request.');
    const stale = gpeRequestStale(r, Object.assign({ id: r.targetId }, live.pass));
    if (stale) throw _gpeErr('stale', stale);
    const input = { reason: r.reason || ('Approved request ' + r.id), fields: {} };
    const pd = r.proposedData || {};
    let ignored = [];
    Object.keys(pd).forEach(k => {
      if (k === 'items' || k === 'assetItems') { input[k] = pd[k]; return; }
      if (GPE_FIELD_LABEL[k] && k !== 'expectedBack') input.fields[k] = pd[k];
      else if (k === 'expectedBack') input.fields.expectedBack = pd[k];
      else ignored.push(k);
    });
    if (!r.v) {   // an OLD request: only the plain text fields are applied; quantity, type, bundles are ignored on purpose
      delete input.items; delete input.assetItems;
      ignored = Object.keys(pd).filter(k => ['article', 'spec', 'dest', 'date', 'time', 'name', 'purpose'].indexOf(k) < 0);
    }
    input.baseRev = r.targetRev != null ? r.targetRev : null;
    const reqPatch = { status: 'approved', reviewedBy: who.u, reviewedByName: who.name, reviewedAt: Date.now(), outcome: 'edited' };
    const late = input.items && typeof qcsLateOf === 'function' ? qcsLateOf(Object.assign({ id: r.targetId }, live.pass), input.items, r) : null;   // a late piece of a garment dye lot: its line on the PO, in the same save
    const res = await gpeEdit(r.targetId, input, { viaRequest: r, reqPatch, also: late && late.also });
    if (!res.ok) return res;
    if (late) late.done();
    Object.assign(r, reqPatch);
    await _gpeNotifyRequester(r, true, '');
    return { ok: true, request: r, ignored, patch: res.patch };
  } catch (e) { return _gpeFail(e, 'Approve failed'); }
}
async function _gpeNotifyRequester(r, approved, note) {
  if (typeof _hrmNotify !== 'function' || !r || !r.requestedBy) return;
  const verb = (r.kind === 'void' || r.action === 'delete') ? 'removal' : (r.kind === 'return-void' ? 'return void' : 'edit');
  try { await _hrmNotify({ type: approved ? 'gp_request_approved' : 'gp_request_rejected', title: (approved ? 'Approved: ' : 'Rejected: ') + verb + ' of ' + r.targetId, message: 'Your request to ' + (verb === 'edit' ? 'edit ' : 'remove ') + r.targetId + ' was ' + (approved ? 'approved' : 'rejected') + ' by ' + _gpeMeName() + '.' + (note ? ' Reason: ' + note : ''), forUser: r.requestedBy, relatedTo: r.id, priority: approved ? 'normal' : 'high' }); } catch (e) { }
}
async function gpeReject(reqId, noteIn) {
  const r = (typeof allGPEditRequests !== 'undefined' ? allGPEditRequests : []).find(x => x && x.id === reqId);
  if (!r || r.status !== 'pending') return { ok: false, code: 'gone', error: 'That request is not waiting any more.' };
  const who = _gpeWho();
  const okRole = (r.type === 'gp' || r.kind === 'return-void') ? gpeCanDecide(r, who.u) : (typeof _gpCanApprove === 'function' && _gpCanApprove());
  if (!okRole) return { ok: false, code: 'forbidden', error: gpeRequestKind(r) === 'edit' ? 'Only Abbas, Mustafa, Afnan and Ammar can reject an edit.' : 'Only Afnan and Ammar can reject this.' };
  const note = String(noteIn == null ? '' : noteIn).trim().slice(0, GPE_REASON_MAX);
  try {
    await _gpeCloseRequestOnly(reqId, 'rejected', who, note);
    await _gpeNotifyRequester(r, false, note);
    try { await logActivity('GP request rejected', (r.action || '') + ' ' + r.targetId + ' rejected by ' + who.name); } catch (e) { }
    return { ok: true, request: r };
  } catch (e) { return _gpeFail(e, 'Reject failed'); }
}

/* ═══ screens: module dialogs (no native dialog), tokens only ═══════════════════════════════════════════ */
const GPE_TYPE_NAME = { issue: 'fabric issue', fabric: 'fabric pass', item: 'item pass', garments: 'garments pass' };
function gpeVoidLineHtml(p) {
  if (!p || !p.voided) return '';
  const v = p.voided;
  return '<div class="gpe-voidline" role="note">Removed (void)' + (v.byName ? ' by ' + _gpeEsc(v.byName) : '') + (v.at && typeof _gpDayStr === 'function' ? ' on ' + _gpeEsc(_gpDayStr(v.at)) : '') + (v.reason ? ': ' + _gpeEsc(v.reason) : '') + '</div>';
}
function gpeRowButtonsHtml(p) {
  if (!p) return '';
  const me = _gpeMe(), sid = _gpeSid(p.id);
  const btn = (label, fn, danger) => '<button type="button" class="gpe-btn' + (danger ? ' gpe-danger' : '') + '" onclick="window.' + fn + '(\'' + sid + '\')">' + label + '</button>';
  if (p.voided) return gpeIsOwner(me) ? btn('Delete for good', 'gpeOpenDelete', true) : '';
  let h = '';
  h += gpeIsManager(me) ? '<button type="button" class="gpe-btn" onclick="window.editGP(\'' + sid + '\')">Edit</button>' : btn('Request edit', 'gpeOpenRequestEdit', false);
  h += gpeIsOwner(me) ? btn('Remove', 'gpeOpenRemove', true) : btn('Request removal', 'gpeOpenRemove', true);
  return h;
}
function gpeReturnReqBtn(r) {
  if (!r || r.voided || !_gpeMe()) return '';
  return '<button type="button" class="gpe-btn gpe-danger gp-ret-request" onclick="window.gpeOpenReturnRequest(\'' + _gpeSid(r.id) + '\')">Request void</button>';
}
function _gpeField(id, label, value, o) {
  o = o || {};
  const t = o.type || 'text';
  return '<div class="field gpe-field' + (o.wide ? ' gpe-wide' : '') + '"><label for="' + id + '">' + _gpeEsc(label) + (o.req ? ' *' : '') + '</label><input id="' + id + '" type="' + t + '"' + (o.max ? ' maxlength="' + o.max + '"' : '') + ' value="' + _gpeEsc(value) + '"' + (o.disabled ? ' disabled' : '') + '></div>';
}
function _gpeLockedRow(label, value, why) {
  return '<div class="gpe-lockedrow"><div class="gpe-lockedlab">' + _gpeEsc(label) + '</div><div class="gpe-lockedval">' + _gpeEsc(value) + '</div><div class="gpe-lockedwhy">' + _gpeEsc(why) + '</div></div>';
}
function gpeQtyHtml(p, spec) {
  const f = gpeFacts(p);
  if (!spec.qty.ok) {
    let sum = '';
    if (f.kind === 'fabric' || f.issue) sum = (p.fabricQty == null ? 0 : p.fabricQty) + ' ' + (p.fabricUnit || 'kg') + (p.rollsCount ? ' - ' + p.rollsCount + ' roll(s)' : '');
    else if (f.kind === 'item') sum = gpeItemsText(p.assetItems, 'item');
    else sum = gpeItemsText(p.items, 'garments') || ((p.totalUnits || 0) + ' ' + _gpUnitLabel(p));
    return '<div class="gpe-section">Quantity</div>' + _gpeLockedRow('Quantity', sum, spec.qty.why);
  }
  if (f.kind === 'item') {
    const rows = (Array.isArray(p.assetItems) ? p.assetItems : []).map((it, i) => '<tr class="gpe-qrow" data-i="' + i + '"><td><input class="gpe-qin" aria-label="Item name, row ' + (i + 1) + '" value="' + _gpeEsc(it.name || '') + '"></td><td><input class="gpe-qin gpe-qnum" type="number" min="0" step="any" aria-label="Quantity, row ' + (i + 1) + '" value="' + _gpeEsc(it.qty == null ? '' : it.qty) + '"></td><td class="gpe-qchk"><input type="checkbox" class="gpe-qret" aria-label="Returnable, row ' + (i + 1) + '"' + (it.returnable ? ' checked' : '') + '></td></tr>').join('');
    return '<div class="gpe-section">Items</div><div class="gpe-tablewrap"><table class="gpe-table"><thead><tr><th>Item</th><th>Quantity</th><th>Returnable</th></tr></thead><tbody id="gpe-qbody">' + rows + '</tbody></table></div>';
  }
  const rows = (Array.isArray(p.items) ? p.items : []).map((it, i) => {
    const hasB = Array.isArray(it.bundles) && it.bundles.length;
    return '<tr class="gpe-qrow" data-i="' + i + '"><td><input class="gpe-qin gpe-qsize" aria-label="Size, row ' + (i + 1) + '" value="' + _gpeEsc(it.size || '') + '"></td><td>' +
      (hasB ? '<input class="gpe-qin gpe-qbun" aria-label="Bundles of size ' + _gpeEsc(it.size || '') + ' (numbers separated by spaces)" value="' + _gpeEsc(it.bundles.join(' ')) + '">' : '<input class="gpe-qin gpe-qnum" type="number" min="0" step="any" aria-label="Units of size ' + _gpeEsc(it.size || '') + '" value="' + _gpeEsc(it.units == null ? '' : it.units) + '">') +
      '</td></tr>';
  }).join('');
  return '<div class="gpe-section">Sizes and quantities</div><div class="gpe-tablewrap"><table class="gpe-table"><thead><tr><th>Size</th><th>Bundles (numbers) or units</th></tr></thead><tbody id="gpe-qbody">' + rows + '</tbody></table></div><div class="gpe-hint">Bundles are the pieces in each bundle, separated by spaces. Units follow from them.</div>';
}
// The edit sheet body. mode: 'direct' (a manager saves) | 'request' (anyone else asks). Pure.
function gpeEditHtml(p, mode) {
  const spec = gpeEditSpec(p), f = gpeFacts(p);
  const direct = mode === 'direct';
  const intro = direct ? 'Changes are saved at once and logged under your name with the reason.' : 'This sends a request to Abbas, Mustafa, Afnan and Ammar. Nothing changes until one of them approves it.';
  const val = k => p[k] == null ? '' : p[k];
  let h = '<div class="gpe-intro">' + _gpeEsc(intro) + '</div>';
  if (spec.issue) h += '<div class="gpe-lockedall" role="note">' + _gpeEsc(GPE_WHY_ISSUE) + '</div>';
  h += '<div class="gpe-grid">';
  const labelOf = k => GPE_FIELD_LABEL[k];
  ['article', 'spec', 'dest', 'date', 'time', 'name'].forEach(k => {
    if (spec.fields.indexOf(k) >= 0) h += _gpeField('gpe-f-' + k, labelOf(k), val(k), { type: k === 'date' ? 'date' : (k === 'time' ? 'time' : 'text'), req: (k === 'article' || (k === 'dest' && !f.sale) || (k === 'spec' && f.kind !== 'item')), max: GPE_LIMITS[k] });
    else if (!spec.issue) { const lk = spec.locked.find(x => x.f === k); if (lk) h += '<div class="gpe-wide">' + _gpeLockedRow(labelOf(k), val(k), lk.why) + '</div>'; }
  });
  if (spec.expectedBack) h += _gpeField('gpe-f-expectedBack', 'Expected back', val('expectedBack'), { type: 'date' });
  const pl = spec.locked.find(x => x.f === 'purpose');
  h += pl ? '<div class="gpe-wide">' + _gpeLockedRow('Purpose', val('purpose'), pl.why) + '</div>' : _gpeField('gpe-f-purpose', 'Purpose', val('purpose'), { max: GPE_LIMITS.purpose, wide: true });
  h += _gpeField('gpe-f-notes', 'Notes (printed as Remarks)', val('notes'), { max: GPE_LIMITS.notes, wide: true });
  h += '</div>';
  h += gpeQtyHtml(p, spec);
  h += '<div class="field gpe-field"><label for="gpe-reason">Reason for the change *</label><input id="gpe-reason" maxlength="' + GPE_REASON_MAX + '" placeholder="Why is this being changed?"></div>';
  h += '<div id="gpe-err" class="gpe-err" role="alert"></div>';
  h += '<div class="gpe-actions"><button type="button" class="btn-outline" onclick="window._gpCloseRetModal()">Cancel</button><button type="button" class="btn-primary gpe-go" onclick="window.gpeEditGo(\'' + _gpeSid(p.id) + '\',\'' + (direct ? 'direct' : 'request') + '\')">' + (direct ? 'Save changes' : 'Send request') + '</button></div>';
  return h;
}
// What a removal does, in words (pure).
function gpeRemoveInfo(p, ctx) {
  ctx = ctx || {};
  const f = gpeFacts(p);
  const lines = [];
  if (f.issue) lines.push('This is a fabric issue to a PO. It is deleted (not kept as void) and its ' + f.rolls + ' roll(s) go back into stock; a copy of the request stays as the record.');
  else {
    lines.push('The pass stays on file, struck through, with who removed it, when and why. It stops counting everywhere.');
    if (f.rolls) lines.push('Its ' + f.rolls + ' fabric roll(s) go back into fabric inventory in the same step. If one cannot be put back, nothing happens and you are told which.');
  }
  if (f.sale) lines.push('This is a sale. It cannot be removed while its Store Accounts entry is live: void that entry first.');
  if (ctx.returns) lines.push('It has ' + ctx.returns + ' return(s) recorded. Void those first.');
  return lines;
}
function gpeRemoveHtml(p, mode, ctx) {
  const owner = mode === 'owner';
  const info = gpeRemoveInfo(p, ctx).map(t => '<li>' + _gpeEsc(t) + '</li>').join('');
  let h = '<div class="gpe-intro">' + (owner ? 'Remove ' : 'Ask to remove ') + _gpeEsc(p.id) + (owner ? '.' : '. Afnan or Ammar decide; nothing changes until they approve.') + '</div><ul class="gpe-list">' + info + '</ul>';
  h += '<div class="field gpe-field"><label for="gpe-reason">Reason *</label><input id="gpe-reason" maxlength="' + GPE_REASON_MAX + '" placeholder="Why should this pass be removed?"></div>';
  h += '<div id="gpe-err" class="gpe-err" role="alert"></div>';
  h += '<div id="gpe-force" class="gpe-forcebox" hidden></div>';
  h += '<div class="gpe-actions"><button type="button" class="btn-outline" onclick="window._gpCloseRetModal()">Cancel</button><button type="button" class="btn-primary gpe-go gpe-danger-go" onclick="window.gpeRemoveDialogGo(\'' + _gpeSid(p.id) + '\',\'' + (owner ? 'owner' : 'request') + '\')">' + (owner ? 'Remove this pass' : 'Send request') + '</button></div>';
  return h;
}
function _gpeShell(title, sub, body) {
  if (typeof _gpRetModalShell === 'function') return _gpRetModalShell(title, sub, body);
  return null;
}
function _gpeSay(m) { const e = document.getElementById('gpe-err'); if (e) e.textContent = m || ''; }
const GPE_NO_ACCESS = 'Only Abbas, Mustafa and the owners can edit a gate pass. Use Request edit to ask them.';
function _gpeRepaint() {
  try { if (typeof _gpRepaintManage === 'function') _gpRepaintManage(); else if (typeof _gpRefreshActiveTab === 'function') _gpRefreshActiveTab(); } catch (e) { }
  try { const el = document.getElementById('gp-pending-approvals'); if (el && typeof _renderGPPendingApprovals === 'function') el.innerHTML = _renderGPPendingApprovals(); } catch (e) { }
}
function _gpePass(id) { return (typeof allPasses !== 'undefined' ? allPasses : []).find(p => p && p.id === id); }
window.editGP = function (gpId) {
  const p = _gpePass(gpId);
  if (!_gpeCan('edit', p)) return showToast(GPE_NO_ACCESS, true);
  if (!p) return showToast('Gate pass not found.', true);
  if (p.voided) return showToast(gpId + ' was removed and cannot be edited.', true);
  if (typeof _gpPendingFor === 'function' && _gpPendingFor('gp', gpId)) return showToast('A request is already waiting for ' + gpId + '. Decide it first.', true);
  _gpeShell('Edit gate pass', _gpeEsc(p.id) + ' · ' + _gpeEsc(GPE_TYPE_NAME[gpeFacts(p).kind] || 'pass') + ' · ' + _gpeEsc(p.article || ''), gpeEditHtml(p, 'direct'));
};
window.gpeOpenRequestEdit = function (gpId) {
  const p = _gpePass(gpId);
  if (!p) return showToast('Gate pass not found.', true);
  if (!_gpeCan('request-edit', p)) return showToast('Sign in first.', true);
  if (typeof _gpPendingFor === 'function' && _gpPendingFor('gp', gpId)) return showToast('A request is already waiting for ' + gpId + '.', true);
  _gpeShell('Request an edit', _gpeEsc(p.id) + ' · ' + _gpeEsc(p.article || ''), gpeEditHtml(p, gpeIsManager(_gpeMe()) ? 'direct' : 'request'));
};
function _gpeRead(id) { const e = document.getElementById(id); return e ? String(e.value == null ? '' : e.value) : ''; }
function _gpeCollect(p) {
  const spec = gpeEditSpec(p), f = gpeFacts(p), fields = {};
  // A date or time input cannot hold an old free-text value (it shows blank). A blank input over such a value means "not touched", never "cleared".
  const holdable = (k, v) => k === 'date' || k === 'expectedBack' ? /^\d{4}-\d{2}-\d{2}$/.test(String(v == null ? '' : v)) : (k === 'time' ? /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v == null ? '' : v)) : true);
  spec.fields.forEach(k => { const v = _gpeRead('gpe-f-' + k); if (v === '' && !holdable(k, p[k]) && String(p[k] == null ? '' : p[k]) !== '') return; fields[k] = v; });
  if (spec.expectedBack) { const v = _gpeRead('gpe-f-expectedBack'); if (!(v === '' && !holdable('expectedBack', p.expectedBack) && p.expectedBack)) fields.expectedBack = v; }
  const input = { baseRev: parseInt(p.rev, 10) || 0, reason: _gpeRead('gpe-reason'), fields };
  if (spec.qty.ok) {
    const rows = document.querySelectorAll ? document.querySelectorAll('#gpe-qbody tr') : [];
    const orig = f.kind === 'item' ? (p.assetItems || []) : (p.items || []);
    const out = [];
    for (let k = 0; k < rows.length; k++) {
      const tr = rows[k], i = parseInt(tr.getAttribute('data-i'), 10), o = orig[i] || {};
      const ins = tr.querySelectorAll('input');
      if (f.kind === 'item') out.push(Object.assign({}, o, { name: ins[0] ? ins[0].value : '', qty: ins[1] ? ins[1].value : '', returnable: !!(ins[2] && ins[2].checked) }));
      else {
        const size = ins[0] ? ins[0].value : '', second = ins[1] ? ins[1].value : '';
        if (Array.isArray(o.bundles) && o.bundles.length) out.push(Object.assign({}, o, { size, bundles: String(second).split(/[^0-9.]+/).filter(Boolean).map(Number) }));
        else out.push(Object.assign({}, o, { size, units: second }));
      }
    }
    if (out.length) { if (f.kind === 'item') input.assetItems = out; else if (f.kind === 'garments') input.items = out; }   // the sheet has no remove-row button: no rows read means nothing to send, never "all removed"
  }
  return input;
}
window.gpeEditGo = async function (gpId, mode) {
  const p = _gpePass(gpId);
  if (!p) { _gpeSay('Gate pass not found. Reload the page.'); return; }
  const input = _gpeCollect(p);
  _gpeSay('');
  const direct = mode === 'direct' && _gpeCan('edit', p);
  const res = direct ? await gpeEdit(gpId, input) : await gpeRequest('edit', gpId, input);
  if (!res.ok) { _gpeSay(res.error || 'Not saved.'); showToast(res.error || 'Not saved.', true); return; }
  if (typeof _gpCloseRetModal === 'function') _gpCloseRetModal();
  showToast(direct ? gpId + ' updated. ' + res.plan.changes.length + ' change(s) logged.' : 'Request sent to ' + (res.told || 0) + ' people. Nothing changes until it is approved.');
  _gpeRepaint();
};
window.gpeOpenRemove = function (gpId) {
  const p = _gpePass(gpId);
  if (!p) return showToast('Gate pass not found.', true);
  if (p.voided) return showToast(gpId + ' was already removed.', true);
  const owner = _gpeCan('void', p);
  if (!owner && !_gpeCan('request-removal', p)) return showToast('Sign in first.', true);
  if (typeof _gpPendingFor === 'function' && _gpPendingFor('gp', gpId)) return showToast('A request is already waiting for ' + gpId + '. Decide it first.', true);
  const ret = (typeof allReturns !== 'undefined' ? allReturns : []).filter(r => r && r.gpNum === gpId && !r.voided).length;
  _gpeShell(owner ? 'Remove gate pass' : 'Request removal', _gpeEsc(p.id) + ' · ' + _gpeEsc(p.article || ''), gpeRemoveHtml(p, owner ? 'owner' : 'request', { returns: ret }));
};
window.requestDeleteGP = function (gpId) { return window.gpeOpenRemove(gpId); };
window.gpeRemoveDialogGo = async function (gpId, mode) {
  const reason = _gpeRead('gpe-reason');
  _gpeSay('');
  if (mode === 'owner') {
    const res = await window.gpeRemoveGo(gpId, { reason }, true);
    return res;
  }
  const res = await gpeRequest('void', gpId, { reason });
  if (!res.ok) { _gpeSay(res.error || 'Not sent.'); showToast(res.error || 'Not sent.', true); return; }
  if (typeof _gpCloseRetModal === 'function') _gpCloseRetModal();
  showToast('Removal request sent to ' + (res.told || 0) + ' people.');
  _gpeRepaint();
};
// The action behind the Remove dialog (and the one the tests drive). Toasts and repaints; returns the result.
window.gpeRemoveGo = async function (gpId, input, fromDialog) {
  input = Object.assign({}, input || {});
  const res = await gpeRemove(gpId, input);
  if (!res.ok) {
    if (fromDialog) {
      _gpeSay(res.error || 'Not removed.');
      if (res.code === 'rolls-unavailable' && _gpeCan('force')) _gpeOfferForce(gpId, input, res);
    }
    showToast(gpId + ' was NOT removed — ' + (res.error || 'unknown reason'), true);
    return res;
  }
  if (fromDialog && typeof _gpCloseRetModal === 'function') _gpCloseRetModal();
  const tail = (res.rolls ? ' · ' + res.rolls + ' roll(s) returned to stock' : '') + (res.forced ? ' · NOT restored: ' + (res.skipped || []).join(', ') : '');
  showToast(gpId + (res.kind === 'deleted' ? ' deleted' : ' removed (kept on file as void)') + tail);
  _gpeRepaint();
  return res;
};
function _gpeOfferForce(gpId, input, res) {
  const box = document.getElementById('gpe-force');
  if (!box) return;
  box.hidden = false;
  box.innerHTML = '<div class="gpe-forcetext">Remove it anyway? The rolls ' + _gpeEsc((res.rollCodes || []).join(', ')) + ' will NOT be put back into stock, and any weight drawn from them will not be restored. This is logged with the roll names.</div><button type="button" class="btn-outline gpe-danger gpe-force-btn" onclick="window.gpeForceGo(\'' + _gpeSid(gpId) + '\')">Remove anyway, rolls not restored</button>';
  window._gpeForceCodes = res.rollCodes || [];
}
window.gpeForceGo = function (gpId) {
  if (!_gpeCan('force')) return showToast('Only Afnan and Ammar can do this.', true);
  return window.gpeRemoveGo(gpId, { reason: _gpeRead('gpe-reason'), force: true, forceCodes: window._gpeForceCodes || [] }, true);
};
window.gpeOpenDelete = function (gpId) {
  const p = _gpePass(gpId);
  if (!p) return showToast('Gate pass not found.', true);
  if (!_gpeCan('delete', p)) return showToast('Only Afnan and Ammar can delete a pass for good.', true);
  if (!p.voided) return showToast(gpId + ' must be removed (void) before it can be deleted for good.', true);
  _gpeShell('Delete for good', _gpeEsc(p.id) + ' · ' + _gpeEsc(p.article || ''), '<div class="gpe-intro">This erases the void pass from the system. It cannot be undone. Use it only for a pass that should never have existed (a test entry). The Activity Log keeps who did it and why.</div><div class="field gpe-field"><label for="gpe-reason">Reason *</label><input id="gpe-reason" maxlength="' + GPE_REASON_MAX + '"></div><div id="gpe-err" class="gpe-err" role="alert"></div><div class="gpe-actions"><button type="button" class="btn-outline" onclick="window._gpCloseRetModal()">Cancel</button><button type="button" class="btn-primary gpe-go gpe-danger-go" onclick="window.gpeDeleteGo(\'' + _gpeSid(gpId) + '\')">Delete for good</button></div>');
};
window.gpeDeleteGo = async function (gpId) {
  const res = await gpeDeleteForGood(gpId, _gpeRead('gpe-reason'));
  if (!res.ok) { _gpeSay(res.error || 'Not deleted.'); showToast(gpId + ' was NOT deleted — ' + (res.error || ''), true); return res; }
  if (typeof _gpCloseRetModal === 'function') _gpCloseRetModal();
  showToast(gpId + ' deleted for good.');
  _gpeRepaint();
  return res;
};
window.gpeOpenReturnRequest = function (retId) {
  const r = (typeof allReturns !== 'undefined' ? allReturns : []).find(x => x && x.id === retId);
  if (!r) return showToast('Return not found.', true);
  _gpeShell('Request to void a return', _gpeEsc(r.id) + ' · ' + _gpeEsc(r.gpNum || ''), '<div class="gpe-intro">Afnan or Ammar decide. The return stays counted until one of them approves.</div><div class="field gpe-field"><label for="gpe-reason">Why is this return wrong? *</label><input id="gpe-reason" maxlength="' + GPE_REASON_MAX + '"></div><div id="gpe-err" class="gpe-err" role="alert"></div><div class="gpe-actions"><button type="button" class="btn-outline" onclick="window._gpCloseRetModal()">Cancel</button><button type="button" class="btn-primary gpe-go" onclick="window.gpeReturnRequestGo(\'' + _gpeSid(retId) + '\')">Send request</button></div>');
};
window.gpeReturnRequestGo = async function (retId) {
  const res = await gpeRequestReturnVoid(retId, _gpeRead('gpe-reason'));
  if (!res.ok) { _gpeSay(res.error || 'Not sent.'); showToast(res.error || 'Not sent.', true); return res; }
  if (typeof _gpCloseRetModal === 'function') _gpCloseRetModal();
  showToast('Request sent to the owners.');
  _gpeRepaint();
  return res;
};

/* ── the pending-requests card: every request the viewer may DECIDE, with what it will do and whether it went stale ── */
function gpeRequestDetailHtml(r) {
  const kind = gpeRequestKind(r);
  const live = (typeof allPasses !== 'undefined' ? allPasses : []).find(p => p && p.id === r.targetId);
  let h = '';
  if (kind === 'edit') {
    if (typeof _renderGPEditDiff === 'function') h += _renderGPEditDiff(r);
    if (!r.v) h += '<div class="gpe-oldnote">An older request: only article, specification, destination, date, time, person and purpose are applied. Quantity changes in it are ignored.</div>';
  } else if (kind === 'void') {
    const f = live ? gpeFacts(live) : null;
    h += '<ul class="gpe-list">' + (live ? gpeRemoveInfo(live, { returns: (typeof allReturns !== 'undefined' ? allReturns : []).filter(x => x && x.gpNum === r.targetId && !x.voided).length }).map(t => '<li>' + _gpeEsc(t) + '</li>').join('') : '<li>The pass is not in this list. The approval reads it from the server.</li>') + '</ul>';
    if (f && f.sale) h += '<div class="gpe-oldnote">Sale: refused while its Store Accounts entry is live.</div>';
  } else if (kind === 'return-void') {
    h += '<ul class="gpe-list"><li>Voids ' + _gpeEsc(r.targetId) + ': it stops counting, the pass is recounted and may open again for return.</li></ul>';
  }
  const stale = live ? gpeRequestStale(r, live) : null;
  if (stale && kind === 'edit') h += '<div class="gpe-stale" role="alert">' + _gpeEsc(stale) + '</div>';
  return h;
}
function gpeRequestsHtml() {
  const me = _gpeMe();
  const all = (typeof allGPEditRequests !== 'undefined' ? allGPEditRequests : []).filter(r => r && r.status === 'pending');
  const mine = all.filter(r => r.type === 'gp' || r.kind === 'return-void' ? gpeCanDecide(r, me) : (typeof _gpCanApprove === 'function' && _gpCanApprove()));
  if (!mine.length) return '';
  const labelMap = { gp: 'Gate Pass', return: 'Return', fabric: 'Fabric In' };
  return '<div class="card gpe-pending"><div class="card-title">Waiting for a decision · ' + mine.length + '</div>' + mine.map(r => {
    const kind = gpeRequestKind(r);
    const verb = (kind === 'void' || (kind === 'return-old' && r.action === 'delete') || kind === 'return-void' || (kind === 'other' && r.action === 'delete')) ? 'Remove' : 'Edit';
    const live = (typeof allPasses !== 'undefined' ? allPasses : []).find(p => p && p.id === r.targetId);
    const stale = (r.type === 'gp' && live) ? gpeRequestStale(r, live) : null;
    const sid = _gpeSid(r.id);
    const detail = (r.type === 'gp' || kind === 'return-void') ? gpeRequestDetailHtml(r) : (r.action === 'edit' && typeof _renderGPEditDiff === 'function' ? _renderGPEditDiff(r) : '');
    return '<div class="gpe-req" data-req="' + sid + '"><div class="gpe-reqmain"><div class="gpe-reqtitle">' + verb + ' · ' + _gpeEsc(labelMap[r.type] || r.type) + ' · <span class="gpe-reqid">' + _gpeEsc(r.targetId) + '</span></div>' +
      '<div class="gpe-reqwho">Asked by ' + _gpeEsc(r.requestedByName || r.requestedBy || '—') + (r.ts ? ' · ' + _gpeEsc(new Date(r.ts).toLocaleString()) : '') + '</div>' +
      (r.reason ? '<div class="gpe-reqreason"><b>Reason:</b> ' + _gpeEsc(r.reason) + '</div>' : '') + detail + '</div>' +
      '<div class="gpe-reqbtns">' + (stale && r.type === 'gp' && kind === 'edit' ? '' : '<button type="button" class="gpe-btn gpe-approve" onclick="window.gpApproveRequest(\'' + sid + '\')">Approve</button>') +
      '<button type="button" class="gpe-btn gpe-danger" onclick="window.gpRejectRequest(\'' + sid + '\')">Reject</button></div></div>';
  }).join('') + '</div>';
}
// The Approve button of a gp request, after the module's own checks (called from gpApproveRequest).
// A top-level function (not window.X=): js/gatepass.js reaches it by bare name behind a typeof guard.
async function gpeApproveGo(reqId) {
  const res = await gpeApprove(reqId);
  if (!res.ok) { showToast('Approve failed: ' + (res.error || ''), true); return res; }
  const extra = (res.ignored && res.ignored.length ? ' (ignored in an old request: ' + res.ignored.join(', ') + ')' : '') + (res.rolls ? ' · ' + res.rolls + ' roll(s) returned to stock' : '');
  showToast('Approved' + extra);
  _gpeRepaint();
  return res;
}
function gpeOpenReject(reqId) {
  const r = (typeof allGPEditRequests !== 'undefined' ? allGPEditRequests : []).find(x => x && x.id === reqId);
  if (!r || r.status !== 'pending') return;
  _gpeShell('Reject request', _gpeEsc(r.targetId), '<div class="gpe-intro">The person who asked is told it was rejected.</div><div class="field gpe-field"><label for="gpe-note">Reason (optional)</label><input id="gpe-note" maxlength="' + GPE_REASON_MAX + '"></div><div id="gpe-err" class="gpe-err" role="alert"></div><div class="gpe-actions"><button type="button" class="btn-outline" onclick="window._gpCloseRetModal()">Cancel</button><button type="button" class="btn-primary gpe-go" onclick="window.gpeRejectGo(\'' + _gpeSid(reqId) + '\')">Reject</button></div>');
}
window.gpeRejectGo = async function (reqId) {
  const res = await gpeReject(reqId, _gpeRead('gpe-note'));
  if (!res.ok) { _gpeSay(res.error || 'Not rejected.'); showToast(res.error || 'Not rejected.', true); return res; }
  if (typeof _gpCloseRetModal === 'function') _gpCloseRetModal();
  showToast('Rejected.');
  _gpeRepaint();
  return res;
};

// Stage 5 wraps write handlers (offline pre-check, write counter) when js/gp-load.js loads; this file loads after it.
try { if (typeof gplWrapWrites === "function") gplWrapWrites(); } catch (e) { console.warn("[gp-edit] wrap", e); }
