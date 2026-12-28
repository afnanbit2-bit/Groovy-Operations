// Gate Pass screens of the new kit (Out now, Registry, Parties, Reports, Outward, Returns): the plain logic. No React, no DOM, no Firebase
// (tests/kit-gatepass.test.js imports this under node and compares it with today's js/gp-core.js and js/gatepass.js on the same data).
// Two parts. (1) A mechanical port of js/gp-core.js (the party key, aliases, directory, party record and settings checks, backdate rule), with the
// returns counting taken from part 2. (2) The returns counting of js/gatepass.js (_gpBackState and friends: ONE verdict for what is back), the Out now list,
// the Returns form checks and preview, and the Outward form checks. View models only: the writers (_gpReturnOp, submitGP, gppSaveParty...) stay in
// js/gatepass.js and js/gp-parties.js and are not reimplemented. Nothing here reads a clock: `today` / `now` are arguments.

// ───────── part 2: returns counting (js/gatepass.js) ─────────
export const GP_RET_TOL = { kg: 0.02, pcs: 0.01, qty: 0 }   // +-2% wash/dye, +-1% garments, exact items
export const gpRound2 = (n) => +(+n || 0).toFixed(2)
export const gpRetKey = (p) => (p.gpType === 'fabric' ? 'kg' : p.gpType === 'item' ? 'qty' : 'pcs')
export function gpSentQty(p) {
  if (p.gpType === 'fabric') return parseFloat(p.fabricQty) || 0
  if (p.gpType === 'item') return (p.assetItems || []).filter((i) => i.returnable).reduce((s, i) => s + (parseFloat(i.qty) || 0), 0)
  return parseFloat(p.totalUnits) || 0
}
export const gpTolFor = (p) => +(gpSentQty(p) * (GP_RET_TOL[gpRetKey(p)] || 0)).toFixed(2)
export const gpRetIsVoid = (r) => !!(r && r.voided)
export const gpRetIsLegacy = (r) => !r || typeof r.unit !== 'string' || r.unit.trim() === ''
export const gpRetCounts = (r) => !!r && !gpRetIsVoid(r) && !gpRetIsLegacy(r)
export const gpBackSum = (list) => gpRound2((list || []).filter(gpRetCounts).reduce((s, r) => s + (parseFloat(r.returnedQty) || 0), 0))
/** What is back for one pass: only returns that name it, not voided, not old-shape. */
export const gpBackOf = (gpId, returns) => gpBackSum((returns || []).filter((r) => r && r.gpNum === gpId))
/** The one verdict for (pass, back): {sent,tol,back,lo,hi,over,full,status,outstanding}. */
export function gpBackState(p, back) {
  const sent = gpSentQty(p), tol = gpTolFor(p), b = gpRound2(back)
  const lo = gpRound2(sent - tol), hi = gpRound2(sent + tol)
  const over = b > hi, full = b >= lo
  return { sent, tol, back: b, lo, hi, over, full, status: over ? 'Overage' : full ? 'Complete' : b > 0 ? 'Partial' : 'Open', outstanding: gpRound2(sent - b) }
}
export const gpDaysOut = (p, now) => { const t = p.ts || 0; return t ? Math.floor((now - t) / 86400000) : 0 }
/** Overdue: an expected-back day before today (PKT day, passed in). */
export const gpIsOverdue = (p, today) => !!p.expectedBack && p.expectedBack < today
/** A pass waits for a return when it expects one, is not voided, sent something and is not fully back. */
export function gpIsOutstanding(p, returns) {
  if (p.voided || !p.expectReturn) return false
  if (gpSentQty(p) <= 0) return false
  return !gpBackState(p, gpBackOf(p.id, returns)).full
}
export function gpReturnStatus(p, returns, today) {
  if (gpSentQty(p) <= 0) return 'No quantity'
  const st = gpBackState(p, gpBackOf(p.id, returns))
  if (st.over) return 'Overage'
  if (st.full) return 'Complete'
  if (gpIsOverdue(p, today)) return 'Overdue'
  return st.back > 0 ? 'Partial' : 'Open'
}
export const gpRetNorm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[\s\-_]+/g, '')
/** Returns-tab search: "GP-132", "gp132", "132", "13" all find GP-132; party / article text matches too. */
export function gpRetMatches(p, q) {
  const n = gpRetNorm(q)
  if (!n) return true
  const id = gpRetNorm(p.id)
  if (id.indexOf(n) >= 0) return true
  const bare = n.replace(/^gp/, '')
  if (bare && id.replace(/^gp/, '').indexOf(bare) >= 0) return true
  return gpRetNorm((p.article || '') + ' ' + (p.dest || '')).indexOf(n) >= 0
}
export const OUT_PART = 50
/** Out now: the outstanding passes, oldest first, filtered by the search, cut to `max`. Rows carry sent / back / still-out / status / age. */
export function outNow(passes, returns, { q = '', max = OUT_PART, today, now } = {}) {
  const all = passes.filter((p) => gpIsOutstanding(p, returns)).sort((a, b) => (a.ts || 0) - (b.ts || 0))
  const open = all.filter((p) => gpRetMatches(p, q))
  const rows = open.slice(0, max).map((p) => {
    const sent = gpSentQty(p), back = gpBackOf(p.id, returns)
    return { id: p.id, article: p.article || '', dest: p.dest || '', sent, back, stillOut: +(sent - back).toFixed(2), status: gpReturnStatus(p, returns, today), overdue: gpIsOverdue(p, today), daysOut: gpDaysOut(p, now), pct: sent > 0 ? Math.min(100, Math.round((back / sent) * 100)) : 0 }
  })
  return { total: all.length, matching: open.length, more: Math.max(0, open.length - rows.length), rows }
}
/** The Returns form, before saving (today's submitReturn checks, same words). */
export function returnCheck({ pass, qtyText, date, today, dateProblem }) {
  if (!pass) return { ok: false, error: 'Pick an outstanding pass first.' }
  const qty = parseFloat(qtyText) || 0
  if (qty <= 0) return { ok: false, error: 'Enter the returned quantity.' }
  const d = date || today
  if (dateProblem) return { ok: false, error: dateProblem }
  return { ok: true, qty, date: d }
}
/** The pass picked in the Returns tab: its numbers (today's gpPickReturn header). Refuses a pass that expects no return. */
export function returnPick(pass, returns) {
  if (!pass) return { ok: false, error: 'Pass not found.' }
  if (!pass.expectReturn) return { ok: false, error: 'This pass does not expect a return.' }
  const sent = gpSentQty(pass), back = gpBackOf(pass.id, returns)
  return { ok: true, sent, back, balance: +(sent - back).toFixed(2), tol: gpTolFor(pass) }
}
/** The preview under the quantity box (today's gpRetPreview): 'over' | 'full' | 'open', with the numbers. */
export function returnPreview(pass, returns, qty) {
  if (!(qty > 0)) return null
  const now = gpBackState(pass, gpBackOf(pass.id, returns)), ns = gpBackState(pass, now.back + qty)
  if (ns.over) return { kind: 'over', outstanding: Math.max(0, now.outstanding), tol: ns.tol, extra: gpRound2(ns.back - ns.sent) }
  if (ns.full) return { kind: 'full', back: ns.back, sent: ns.sent }
  return { kind: 'open', left: gpRound2(ns.sent - ns.back) }
}
/** Paging of the Registry and Outward lists (today: 15 a page). */
export const GP_PER = 15
export const gpPages = (total, per = GP_PER) => Math.max(1, Math.ceil(total / per))
export const gpSlice = (list, page, per = GP_PER) => list.slice((page - 1) * per, page * per)

export const GP_REASON_LABEL = { process: 'For process', return_vendor: 'Return to vendor', sale: 'Sale', other: 'Other' }
/** Registry: today's _gpRegFiltered (type, reason, issuer, date range, search), newest first. f = {q,type,reason,issuer,from,to}, all optional ('all' = no filter). */
export function registryList(passes, f = {}) {
  const { q = '', type = 'all', reason = 'all', issuer = 'all', from = '', to = '' } = f
  const s = q.toLowerCase().trim()
  return passes.filter((p) => {
    if (type !== 'all' && (p.gpType || 'garments') !== type) return false
    if (reason !== 'all' && (p.gpReason || 'other') !== reason) return false
    if (issuer !== 'all' && (p.issuer || p.name) !== issuer) return false
    if (from && (p.date || '') < from) return false
    if (to && (p.date || '') > to) return false
    if (s) { const hay = `${p.id || ''} ${p.article || ''} ${p.spec || ''} ${p.dest || ''} ${p.name || ''} ${p.issuer || ''} ${p.poId || ''} ${p.sourceVendor || ''} ${GP_REASON_LABEL[p.gpReason] || ''} ${p.gpType || ''}`.toLowerCase(); if (!hay.includes(s)) return false }
    return true
  }).sort((a, b) => (b.ts || 0) - (a.ts || 0))
}
/** Outward (new pass): the form checks of today's submitGP before anything is read or written, in today's order and words.
 * f = {will:'yes'|'no'|'', reason, reasonOk (is `reason` one of the reasons offered for this type and answer), article, dest, cust, spec, kind:'garments'|'fabric'|'item',
 *      srcVendor, dateMsg (today's date-rule text, '' if fine), expectedBack, outDay, items:[{name,qty,returnable}] , fabStock, fabRolls:number, rowNoName}. */
export function outwardCheck(f) {
  const bad = (error, field) => ({ ok: false, error, field })
  if (f.will !== 'yes' && f.will !== 'no') return bad('Choose whether this will come back: "Will come back" or "Will not come back".', 'willback')
  if (!f.reasonOk) return bad('Choose the reason for this pass.', 'reason')
  const comeBack = f.will === 'yes', isSale = f.reason === 'sale'
  if (!f.article) return bad('Article / description required.')
  if (isSale) { if (!f.cust) return bad('Customer name required for a sale.') } else if (!f.dest) return bad('Destination required.')
  if (f.kind !== 'item' && !f.spec) return bad('Specification is required.')
  if (f.reason === 'return_vendor' && f.kind === 'fabric' && !f.srcVendor) return bad('Enter the vendor to return to.')
  if (f.dateMsg) return bad(f.dateMsg, 'date')
  if (comeBack && f.expectedBack && f.outDay && f.expectedBack < f.outDay) return bad('"Expected back" is before the day the pass goes out. Correct the date.', 'expback')
  if (f.kind === 'fabric') {
    if (!f.fabStock) return bad('Pick a fabric stock row.')
    if (!f.fabRolls) return bad('Select at least one roll.')
  } else if (f.kind === 'item') {
    const items = (f.items || []).filter((i) => i.name)
    if (f.rowNoName) return bad(`Item row ${f.rowNoName} has a quantity but no name. Write the name, or remove the row. Nothing was saved.`)
    if (!items.length) return bad('Add at least one item.')
    const noQty = items.find((i) => (i.returnable ? !(i.qty > 0) : i.qty < 0))
    if (noQty) return bad(`Write how many of "${noQty.name}" ${noQty.returnable ? 'must come back' : 'are going out'}: the quantity must be above 0. Nothing was saved.`)
    const anyRet = items.some((i) => i.returnable)
    if (comeBack && !anyRet) return bad('You chose "Will come back": tick Returnable on the item(s) that must come back.')
    if (!comeBack && anyRet) return bad('An item is ticked Returnable but you chose "Will not come back". Untick it, or choose "Will come back".')
  }
  return { ok: true, comeBack, isSale }
}

// ───────── part 1: js/gp-core.js, ported ─────────


// ── audience: by USERNAME, never by role (Arfat shares Mustafa's role and gets none of it).
// Mirrored by email in firestore.rules (isGpManager / isGpSettings); tests/gp-parties.test.js holds the lists equal.
export const GPC_PARTY_USERS = ['abbas', 'mustafa', 'afnan', 'ammar'];      // edit party details; also edit passes
export const GPC_SETTINGS_USERS = ['afnan', 'ammar', 'mustafa'];            // change Gate Pass settings
function _gpcUser(u) { return String(u == null ? '' : u).trim().toLowerCase(); }
export function gpcCanEditParty(u) { const x = _gpcUser(u); return !!x && GPC_PARTY_USERS.indexOf(x) >= 0; }
export function gpcCanEditSettings(u) { const x = _gpcUser(u); return !!x && GPC_SETTINGS_USERS.indexOf(x) >= 0; }

// ── the party key: lower-case, every run of non-alphanumerics to "_", trim "_", at most 60.
// Proven on the real destination spellings (22 typed spellings collapse to 19 keys by this rule alone,
// e.g. "YASEEN  embroidery" and "YASEEN EMBROIDERY"; case-variants of one name). NO noise words are
// stripped: the real data needed none, and stripping "enterprise" or "traders" would merge different vendors.
// The few spellings that are one party under two names ("X stitching" for "X") are ALIASES: data on the
// party record, never code.
export const GPC_KEY_MAX = 60;
export function gpcPartyKey(text) {
  return String(text == null ? '' : text).toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, GPC_KEY_MAX).replace(/_+$/g, '');
}
export const GPC_KEY_RE = /^[a-z0-9_]{1,60}$/;
export function gpcKeyOk(k) { return typeof k === 'string' && GPC_KEY_RE.test(k); }

// ── alias map: aliasKey -> party key. Built from the party records' `aliases` (raw typed text; each is keyed
// by gpcPartyKey), plus an optional extra map (data). A saved party's own key is never aliased away: an alias
// that equals ANOTHER saved party's key is ignored and reported in `conflicts` (the saved party wins).
export function gpcAliasMap(parties, extra) {
  const map = Object.create(null), conflicts = [];
  const list = Array.isArray(parties) ? parties : [];
  const saved = Object.create(null);
  list.forEach(p => { if (p && gpcKeyOk(p.key)) saved[p.key] = true; });
  const put = (aliasText, target) => {
    const ak = gpcPartyKey(aliasText);
    if (!ak || !gpcKeyOk(target) || ak === target) return;
    if (saved[ak] && saved[ak] !== target) { conflicts.push({ alias: ak, party: target }); return; }
    if (map[ak] && map[ak] !== target) { conflicts.push({ alias: ak, party: target }); return; }
    map[ak] = target;
  };
  list.forEach(p => { if (p && gpcKeyOk(p.key) && Array.isArray(p.aliases)) p.aliases.forEach(a => put(a, p.key)); });
  if (extra && typeof extra === 'object') Object.keys(extra).forEach(k => put(k, gpcPartyKey(extra[k])));
  return { map, conflicts };
}
export function gpcResolveKey(key, aliasMap) {
  let k = key, guard = 0;
  while (k && aliasMap && Object.prototype.hasOwnProperty.call(aliasMap, k) && guard++ < 5) k = aliasMap[k];
  return k || '';
}

// A fabric issue (Factory, to a PO) is not a party's pass. Same test as _gpIsFabricIssue in js/gatepass.js.
export function gpcIsIssue(p) { return !!p && p.gpType === 'fabric' && (!!p.poId || Array.isArray(p.fabrics)) && !p.gpReason; }
export function gpcRawName(p) {
  if (!p) return '';
  const n = (p.gpReason === 'return_vendor' && p.sourceVendor) ? p.sourceVendor : p.dest;
  return String(n == null ? '' : n).trim();
}
// Which party a pass belongs to: its own partyId (written by later stages), else the key of the destination
// (the source vendor for a return to a vendor), then through the aliases. '' = none. Never writes anything.
export function gpcPartyOf(pass, parties, aliases) {
  if (!pass || gpcIsIssue(pass)) return '';
  const am = gpcAliasMap(parties, aliases).map;
  const own = (typeof pass.partyId === 'string' && gpcKeyOk(pass.partyId)) ? pass.partyId : '';
  const raw = own || gpcPartyKey(gpcRawName(pass));
  return gpcResolveKey(raw, am);
}

// ── settings ───────────────────────────────────────────────────────────────
export const GPC_SETTINGS_SCHEMA = 1;
export const GPC_PROCESS_DEFAULT = ['dyeing', 'embroidery', 'washing', 'stitching', 'finishing', 'knitting', 'printing', 'repair', 'other'];
export const GPC_REASON_KEYS = ['process', 'return_vendor', 'sale', 'other'];
const GPC_REASON_DEFAULT = { process: 'For process', return_vendor: 'Return to vendor', sale: 'Sale', other: 'Other' };
export const GPC_SETTINGS_DEFAULTS = {
  expectedBackDays: 21,    // days a returnable pass may stay out (the real median turnaround is 32; the old form default was 7)
  backdateDays: 7,         // anyone may date a pass up to this many days back; older only the party list; never future
  pdfOnePageLines: 10,     // a pass with up to this many lines prints on ONE page (js/print-engine.js GP_PDF_ONE_PAGE_LINES)
  units: ['pcs', 'm', 'kg'],
  purposes: GPC_PROCESS_DEFAULT.slice(),
  reasonLabels: Object.assign({}, GPC_REASON_DEFAULT),
  // Stage 10: optional extras, each OFF unless a settings owner switches it on (js/gp-extras.js). Only `true` is ever stored.
  extraQr: false,          // a QR code (opens #gp=<GP number>) on the gate pass PDF
  extraGateOut: false,     // a "Mark as gone" tick: who let the pass leave the gate, once
  extraPhotos: false,      // up to 6 photos on a pass
  extraBarcode: false      // a Code 128 barcode of the GP number on the PDF
};
export const GPC_EXTRA_KEYS = ['extraQr', 'extraGateOut', 'extraPhotos', 'extraBarcode'];
export const GPC_SETTINGS_KEYS = Object.keys(GPC_SETTINGS_DEFAULTS);   // the value keys; the document adds schema, rev, updatedAt/By, log
export const GPC_SETTINGS_FIELDS = GPC_SETTINGS_KEYS.concat(['schema', 'rev', 'updatedAt', 'updatedBy', 'log']);
export const GPC_LOG_KEEP = 30;
export const GPC_LIMITS = {
  expectedBackDays: [1, 365], backdateDays: [0, 365], pdfOnePageLines: [1, 50],
  unitsMax: 8, unitLen: 10, purposesMax: 20, purposeLen: 30, labelLen: 40, reasonMin: 3, reasonMax: 500
};
function _gpcInt(v, lo, hi) {
  if (typeof v === 'string' && /^\s*\d+\s*$/.test(v)) v = parseInt(v, 10);
  return (typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= lo && v <= hi) ? v : null;
}
function _gpcWordList(v, max, len, lower) {
  if (!Array.isArray(v) || v.length < 1 || v.length > max) return null;
  const out = [], seen = Object.create(null);
  for (let i = 0; i < v.length; i++) {
    if (typeof v[i] !== 'string') return null;
    let s = v[i].trim().replace(/\s+/g, ' ');
    if (lower) s = s.toLowerCase();
    if (!s || s.length > len) return null;
    if (lower && !/^[a-z0-9 ._-]+$/.test(s)) return null;
    if (seen[s.toLowerCase()]) return null;
    seen[s.toLowerCase()] = 1; out.push(s);
  }
  return out;
}
function _gpcReasonMap(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out = {};
  for (let i = 0; i < GPC_REASON_KEYS.length; i++) {
    const k = GPC_REASON_KEYS[i];
    const s = typeof v[k] === 'string' ? v[k].trim().replace(/\s+/g, ' ') : '';
    if (!s || s.length > GPC_LIMITS.labelLen) return null;
    out[k] = s;
  }
  return out;
}
// One checker per key: returns the clean value, or undefined when the value is not acceptable.
const _GPC_CHECK = {
  expectedBackDays: v => { const n = _gpcInt(v, GPC_LIMITS.expectedBackDays[0], GPC_LIMITS.expectedBackDays[1]); return n == null ? undefined : n; },
  backdateDays: v => { const n = _gpcInt(v, GPC_LIMITS.backdateDays[0], GPC_LIMITS.backdateDays[1]); return n == null ? undefined : n; },
  pdfOnePageLines: v => { const n = _gpcInt(v, GPC_LIMITS.pdfOnePageLines[0], GPC_LIMITS.pdfOnePageLines[1]); return n == null ? undefined : n; },
  units: v => { const l = _gpcWordList(v, GPC_LIMITS.unitsMax, GPC_LIMITS.unitLen, true); return l == null ? undefined : l; },
  purposes: v => { const l = _gpcWordList(v, GPC_LIMITS.purposesMax, GPC_LIMITS.purposeLen, true); return l == null ? undefined : l; },
  reasonLabels: v => { const m = _gpcReasonMap(v); return m == null ? undefined : m; },
  extraQr: v => (v === true || v === false) ? v : undefined,
  extraGateOut: v => (v === true || v === false) ? v : undefined,
  extraPhotos: v => (v === true || v === false) ? v : undefined,
  extraBarcode: v => (v === true || v === false) ? v : undefined
};
// READ: each key is checked on its own; a missing or bad value falls back to the default (and a bad one is named
// in `bad`), so a half-damaged document never takes the whole page down.
export function gpcSettings(raw) {
  const r = (raw && typeof raw === 'object') ? raw : {};
  const values = {}, bad = [], fromDoc = [];
  GPC_SETTINGS_KEYS.forEach(k => {
    const d = GPC_SETTINGS_DEFAULTS[k];
    if (!Object.prototype.hasOwnProperty.call(r, k) || r[k] == null) { values[k] = Array.isArray(d) ? d.slice() : (typeof d === 'object' ? Object.assign({}, d) : d); return; }
    const c = _GPC_CHECK[k](r[k]);
    if (c === undefined) { bad.push(k); values[k] = Array.isArray(d) ? d.slice() : (typeof d === 'object' ? Object.assign({}, d) : d); }
    else { values[k] = c; fromDoc.push(k); }
  });
  return { values, bad, fromDoc, rev: _gpcInt(r.rev, 0, 1e9) || 0 };
}
// SAVE: strict. `input` holds the keys the person set (a key with null/undefined means "back to default" = leave
// it out of the document). Returns {ok, errors:{key:text}, clean:{key:value}}. Nothing falls back silently here.
export function gpcSettingsClean(input) {
  const errors = {}, clean = {};
  const inp = (input && typeof input === 'object') ? input : {};
  Object.keys(inp).forEach(k => { if (GPC_SETTINGS_KEYS.indexOf(k) < 0) errors[k] = 'Unknown setting.'; });
  GPC_SETTINGS_KEYS.forEach(k => {
    if (inp[k] == null || inp[k] === '') return;            // default
    const c = _GPC_CHECK[k](inp[k]);
    if (c === undefined) errors[k] = _gpcSettingsHint(k); else clean[k] = c;
  });
  return { ok: !Object.keys(errors).length, errors, clean };
}
function _gpcSettingsHint(k) {
  const L = GPC_LIMITS;
  if (k === 'expectedBackDays') return 'A whole number of days from ' + L.expectedBackDays[0] + ' to ' + L.expectedBackDays[1] + '.';
  if (k === 'backdateDays') return 'A whole number of days from ' + L.backdateDays[0] + ' to ' + L.backdateDays[1] + '.';
  if (k === 'pdfOnePageLines') return 'A whole number of lines from ' + L.pdfOnePageLines[0] + ' to ' + L.pdfOnePageLines[1] + '.';
  if (k === 'units') return 'Between 1 and ' + L.unitsMax + ' short units (up to ' + L.unitLen + ' letters or digits each), no repeats.';
  if (k === 'purposes') return 'Between 1 and ' + L.purposesMax + ' process names (up to ' + L.purposeLen + ' characters each), no repeats.';
  if (GPC_EXTRA_KEYS.indexOf(k) >= 0) return 'Either on or off.';
  return 'Give all four reasons a label of up to ' + L.labelLen + ' characters.';
}
export function gpcReasonOk(r) { return typeof r === 'string' && r.trim().length >= GPC_LIMITS.reasonMin && r.length <= GPC_LIMITS.reasonMax; }
// The document written by a save. `prev` = the stored document (or null on the first save). The saved values are
// ONLY the ones that differ from "default" (a key the person reset is dropped). The log keeps the newest first;
// each row names the keys that changed and the reason. Never deletes the old log.
export function gpcSettingsBuild(prev, input, ctx) {
  const c = gpcSettingsClean(input);
  if (!c.ok) return { ok: false, errors: c.errors, code: 'invalid' };
  if (!gpcCanEditSettings(ctx && ctx.user)) return { ok: false, code: 'forbidden', errors: {} };
  if (!gpcReasonOk(ctx && ctx.reason)) return { ok: false, code: 'reason', errors: { reason: 'Give a reason of ' + GPC_LIMITS.reasonMin + ' or more characters.' } };
  Object.keys(c.clean).forEach(k => { if (JSON.stringify(c.clean[k]) === JSON.stringify(GPC_SETTINGS_DEFAULTS[k])) delete c.clean[k]; });   // a value equal to the default is "back to default": not stored
  const p = (prev && typeof prev === 'object') ? prev : null;
  const rev = (p && Number.isInteger(p.rev) ? p.rev : 0) + 1;
  const before = gpcSettings(p || {}).values, after = gpcSettings(c.clean).values;
  const changed = GPC_SETTINGS_KEYS.filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
  if (!changed.length) return { ok: false, code: 'nochange', errors: {} };
  const oldLog = (p && Array.isArray(p.log)) ? p.log.filter(x => x && typeof x === 'object') : [];
  const row = { at: ctx.now, by: _gpcUser(ctx.user), byName: String(ctx.userName || ctx.user || '').slice(0, 60), reason: String(ctx.reason).trim(), fields: changed, rev };
  const doc = Object.assign({}, c.clean, { schema: GPC_SETTINGS_SCHEMA, rev, updatedAt: ctx.now, updatedBy: _gpcUser(ctx.user), log: [row].concat(oldLog).slice(0, GPC_LOG_KEEP) });
  return { ok: true, doc, changed, expectedRev: rev - 1, errors: {} };
}

// ── backdating: pure, for the form (Stage 7 enforces it; here only the rule). today / date are PKT days.
function _gpcDayNum(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); if (!m) return null; return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000); }
export function gpcAddDays(day, n) { const d = _gpcDayNum(day); if (d == null) return ''; return new Date((d + n) * 86400000).toISOString().slice(0, 10); }
export function gpcDaysBetween(a, b) { const x = _gpcDayNum(a), y = _gpcDayNum(b); return (x == null || y == null) ? null : y - x; }
export function gpcBackdateCheck(date, today, user, settings) {
  const back = gpcDaysBetween(date, today);
  if (back == null || _gpcDayNum(today) == null) return { ok: false, code: 'bad-date' };
  if (back < 0) return { ok: false, code: 'future' };
  const limit = gpcSettings(settings && settings.values ? settings.values : settings).values.backdateDays;
  if (back <= limit) return { ok: true, code: 'ok', days: back, limit };
  return gpcCanEditParty(user) ? { ok: true, code: 'manager', days: back, limit } : { ok: false, code: 'too-old', days: back, limit };
}

// ── counting: NOT done here. js/gatepass.js owns the ONE verdict (_gpBackState over GP_RET_TOL, _gpBackSum which skips voided
// and old-shape returns). The adapter hands it in: {state(p) -> {sent,back,tol,full}}. The default adapter below reads those
// globals (so a node test that loads js/gatepass.js into the same scope gets the app's own counting); with none it refuses
// loudly rather than counting a second way. (Stage 6's DUPLICATE of this logic was removed when Stage 4 merged.)
export function _gpcDefaultAdapter(returns) {
  const rs = Array.isArray(returns) ? returns : [];
  return {
    state: p => gpBackState(p, gpBackSum(rs.filter(r => r && r.gpNum === p.id)))
  };
}
const _gpcRound = n => +(+n || 0).toFixed(2);
// The unit label shown for a pass: fabric uses its stored unit, goods use qtyUnit (pcs by default), items "qty".
export function gpcUnitLabel(p) {
  if (p.gpType === 'fabric') return /^m(eter|eters|etre|etres)?$/i.test(String(p.fabricUnit || '')) ? 'm' : (p.fabricUnit || 'kg');
  if (p.gpType === 'item') return 'qty';
  return p.qtyUnit || 'pcs';
}
// Expected-back day of an outstanding pass: the stored date when the pass has one, else its issue date plus the
// party's expected-back days (party override, else the setting). Overdue = that day is BEFORE today (PKT).
export function gpcDueDay(p, days) {
  if (p.expectedBack && _gpcDayNum(p.expectedBack) != null) return p.expectedBack;
  return p.date ? gpcAddDays(p.date, days) : '';
}

// One pass's counted facts (the same counting as the app).
export function gpcPassFacts(p, ad, opts) {
  const st = ad.state(p), sent = st.sent, back = st.back, unit = gpcUnitLabel(p);
  const live = !p.cancelled && !p.voided;
  const outstanding = live && !!p.expectReturn && sent > 0 && !st.full;
  const days = opts.days;
  const due = outstanding ? gpcDueDay(p, days) : '';
  const overdue = !!(outstanding && due && opts.today && due < opts.today);
  return { id: p.id, date: p.date || '', sent: _gpcRound(sent), back: _gpcRound(back), left: _gpcRound(Math.max(0, sent - back)), unit, live, outstanding, overdue, due,
    ageDays: (p.date && opts.today) ? gpcDaysBetween(p.date, opts.today) : null, expectReturn: !!p.expectReturn };
}
function _gpcAdd(map, unit, n) { if (!n) return; map[unit] = _gpcRound((map[unit] || 0) + n); }

// ── the directory ─────────────────────────────────────────────────────────
// passes, returns: the app's arrays. parties: saved records ({key,name,aliases,active,expectedBackDays,...}).
// opts: {today, aliases (extra data map), settings (gpcSettings values), adapter}.
// Returns {list, byKey, conflicts, noKey}: one entry per party that has a saved record OR at least one pass.
// A pass whose destination gives no key (blank) is counted in `noKey` and shown nowhere as a party.
export function gpcDirectory(passes, returns, parties, opts) {
  opts = opts || {};
  const saved = (Array.isArray(parties) ? parties : []).filter(p => p && gpcKeyOk(p.key));
  const am = gpcAliasMap(saved, opts.aliases);
  const set = gpcSettings(opts.settings && opts.settings.values ? opts.settings.values : opts.settings).values;
  const ad = Object.assign(_gpcDefaultAdapter(returns), opts.adapter || {});
  const byKey = Object.create(null), list = [];
  const make = key => {
    const rec = saved.find(s => s.key === key) || null;
    const e = { key, saved: !!rec, record: rec, name: rec && rec.name ? rec.name : '', active: rec ? rec.active !== false : true,
      passes: [], names: Object.create(null), kinds: { vendor: 0, customer: 0 },
      sent: {}, back: {}, out: {}, outstandingCount: 0, overdueCount: 0, oldestOut: null, lastDate: '', expectedBackDays: null };
    byKey[key] = e; list.push(e); return e;
  };
  saved.forEach(s => make(s.key));
  let noKey = 0;
  (Array.isArray(passes) ? passes : []).forEach(p => {
    if (!p || gpcIsIssue(p)) return;
    const key = gpcPartyOf(p, saved, opts.aliases);
    if (!key) { noKey++; return; }
    const e = byKey[key] || make(key);
    e.passes.push(p);
    const raw = gpcRawName(p); if (raw) e.names[raw] = (e.names[raw] || 0) + 1;
    e.kinds[(p.sale || p.gpReason === 'sale') ? 'customer' : 'vendor']++;
  });
  list.forEach(e => {
    e.expectedBackDays = (e.record && Number.isInteger(e.record.expectedBackDays)) ? e.record.expectedBackDays : null;
    const days = e.expectedBackDays != null ? e.expectedBackDays : set.expectedBackDays;
    e.effectiveDays = days;
    if (!e.name) {   // derived name: the most typed spelling, the latest on a tie
      let best = '', bc = -1;
      e.passes.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0)).forEach(p => { const r = gpcRawName(p); if (r && (e.names[r] >= bc)) { best = r; bc = e.names[r]; } });
      e.name = best || e.key;
    }
    e.kind = e.kinds.customer > 0 && e.kinds.vendor === 0 ? 'customer' : 'vendor';
    e.rows = [];
    e.passes.forEach(p => {
      const f = gpcPassFacts(p, ad, { today: opts.today, days });
      e.rows.push(f);
      if (!f.live) return;
      _gpcAdd(e.sent, f.unit, f.sent); _gpcAdd(e.back, f.unit, f.back);
      if (f.outstanding) {
        e.outstandingCount++; _gpcAdd(e.out, f.unit, f.left);
        if (f.overdue) e.overdueCount++;
        if (p.date && (e.oldestOut == null || p.date < e.oldestOut)) e.oldestOut = p.date;
      }
      if (f.date && f.date > e.lastDate) e.lastDate = f.date;
    });
    e.rows.sort((a, b) => (b.date || '').localeCompare(a.date || '') || String(b.id).localeCompare(String(a.id)));
    e.passCount = e.passes.length;
  });
  // overdue first, then most outstanding, then name
  list.sort((a, b) => (b.overdueCount - a.overdueCount) || (b.outstandingCount - a.outstandingCount) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  return { list, byKey, conflicts: am.conflicts, noKey };
}
// The unit-by-unit text of a totals map: "120 pcs, 4.5 kg". Units are never added together.
export function gpcUnitText(m) {
  const ks = Object.keys(m || {}).filter(k => m[k]);
  return ks.length ? ks.map(k => (+m[k]) + ' ' + k).join(', ') : '0';
}

// ── the party record ───────────────────────────────────────────────────────
export const GPC_PARTY_FIELDS = ['key', 'name', 'aliases', 'contact', 'phone', 'address', 'processTypes', 'notes', 'expectedBackDays', 'active', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt', 'rev'];
export const GPC_PARTY_EDIT = ['name', 'aliases', 'contact', 'phone', 'address', 'processTypes', 'notes', 'expectedBackDays', 'active'];
export const GPC_PARTY_LIMITS = { name: 80, alias: 80, aliases: 20, contact: 80, phone: 30, address: 200, process: 40, processTypes: 12, notes: 500 };
function _gpcTrim(v, n) { return String(v == null ? '' : v).trim().replace(/[ \t]+/g, ' ').slice(0, n); }
// Validate and clean a party form. Returns {ok, errors:{field:text}, value}.
export function gpcPartyClean(input, ownKey) {
  const L = GPC_PARTY_LIMITS, i = (input && typeof input === 'object') ? input : {}, errors = {};
  const name = _gpcTrim(i.name, L.name + 1);
  if (!name) errors.name = 'A name is needed.'; else if (name.length > L.name) errors.name = 'The name is at most ' + L.name + ' characters.';
  if (!errors.name && !gpcPartyKey(name)) errors.name = 'The name needs at least one letter or digit.';
  const rawAliases = Array.isArray(i.aliases) ? i.aliases : String(i.aliases == null ? '' : i.aliases).split(/[\n,;]+/);
  const aliases = [], seen = Object.create(null);
  rawAliases.forEach(a => {
    const t = _gpcTrim(a, L.alias + 1); if (!t) return;
    if (t.length > L.alias) { errors.aliases = 'Each alias is at most ' + L.alias + ' characters.'; return; }
    const k = gpcPartyKey(t);
    if (!k || k === ownKey || seen[k]) return;
    seen[k] = 1; aliases.push(t);
  });
  if (aliases.length > L.aliases) errors.aliases = 'At most ' + L.aliases + ' aliases.';
  const contact = _gpcTrim(i.contact, L.contact + 1); if (contact.length > L.contact) errors.contact = 'At most ' + L.contact + ' characters.';
  const phone = _gpcTrim(i.phone, L.phone + 1);
  if (phone.length > L.phone) errors.phone = 'At most ' + L.phone + ' characters.'; else if (phone && !/^[0-9+()\- ]+$/.test(phone)) errors.phone = 'Digits, spaces, + ( ) and - only.';
  const address = _gpcTrim(i.address, L.address + 1); if (address.length > L.address) errors.address = 'At most ' + L.address + ' characters.';
  const notes = String(i.notes == null ? '' : i.notes).trim().slice(0, L.notes + 1); if (notes.length > L.notes) errors.notes = 'At most ' + L.notes + ' characters.';
  const rawP = Array.isArray(i.processTypes) ? i.processTypes : String(i.processTypes == null ? '' : i.processTypes).split(/[\n,;]+/);
  const processTypes = [], pseen = Object.create(null);
  rawP.forEach(x => { const t = _gpcTrim(x, L.process + 1).toLowerCase(); if (!t) return; if (t.length > L.process) { errors.processTypes = 'Each process is at most ' + L.process + ' characters.'; return; } if (!pseen[t]) { pseen[t] = 1; processTypes.push(t); } });
  if (processTypes.length > L.processTypes) errors.processTypes = 'At most ' + L.processTypes + ' processes.';
  let days = null;
  if (i.expectedBackDays != null && String(i.expectedBackDays).trim() !== '') {
    days = _gpcInt(i.expectedBackDays, 1, 365);
    if (days == null) errors.expectedBackDays = 'A whole number of days from 1 to 365, or leave it empty to use the setting.';
  }
  const active = i.active !== false;
  return { ok: !Object.keys(errors).length, errors, value: { name, aliases, contact, phone, address, processTypes, notes, expectedBackDays: days, active } };
}
// The document written to gp_parties/{key}. prev = the stored record (null on create). Exactly GPC_PARTY_FIELDS.
export function gpcPartyBuild(key, value, ctx, prev) {
  const u = _gpcUser(ctx && ctx.user);
  const doc = Object.assign({}, value, {
    key,
    createdBy: prev ? prev.createdBy : u, createdAt: prev ? prev.createdAt : ctx.now,
    updatedBy: u, updatedAt: ctx.now, rev: prev && Number.isInteger(prev.rev) ? prev.rev + 1 : 1
  });
  const out = {}; GPC_PARTY_FIELDS.forEach(f => { out[f] = doc[f]; });
  return out;
}



// ───────── part 3: Reports (js/gp-reports.js gprBuild and what it stands on, ported) ─────────
export const GPR_DECIDERS = ['abbas', 'mustafa', 'afnan', 'ammar'];          // who gets the daily digest (the gate pass managers)
export const GPR_AGE_BUCKETS = [{ k: '0-7', lo: 0, hi: 7 }, { k: '8-14', lo: 8, hi: 14 }, { k: '15-30', lo: 15, hi: 30 }, { k: '31-60', lo: 31, hi: 60 }, { k: 'Over 60', lo: 61, hi: 1e9 }];
export const GPR_DEFAULT_RANGE_DAYS = 30;
export const GPR_SHOW = 15;                  // rows drawn per table before "Show all"
export const GPR_TYPE_LABEL = { garments: 'Garments', fabric: 'Fabric', item: 'Item / asset', issue: 'Fabric issue (to cutting)' };

export function gprCanSee(u) { const x = String(u == null ? '' : u).trim().toLowerCase(); return !!x && GPR_DECIDERS.indexOf(x) >= 0; }
function _gprPktDay(ms) {            // the PKT day of an instant; the same maths as js/gp-load.js (UTC+5, no DST)
  const n = Number(ms); if (!isFinite(n)) return '';
  return new Date(n + 5 * 3600000).toISOString().slice(0, 10);
}
const _gprDayRe = /^(\d{4})-(\d{2})-(\d{2})$/;
function _gprDayNum(s) { const m = _gprDayRe.exec(String(s || '')); if (!m) return null; return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000); }
function _gprNumDay(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }
function _gprDaysBetween(a, b) { const x = _gprDayNum(a), y = _gprDayNum(b); return (x == null || y == null) ? null : y - x; }
function _gprAddDays(day, n) { const d = _gprDayNum(day); return d == null ? '' : _gprNumDay(d + n); }
const _gprR = n => +(+n || 0).toFixed(2);
function _gprAddU(map, unit, n) { if (!n) return; map[unit] = _gprR((map[unit] || 0) + n); }
function _gprArr(a) { return Array.isArray(a) ? a.filter(x => x) : []; }
function _gprMedian(xs) { if (!xs.length) return null; const s = xs.slice().sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : _gprR((s[m - 1] + s[m]) / 2); }
function _gprUnitText(m) { return gpcUnitText(m); }

// The grouping of the "went out" table: a short range by day, a medium one by week (Monday start), a long one by month.
export function gprGranFor(from, to) { const n = _gprDaysBetween(from, to); if (n == null || n <= 31) return 'day'; return n <= 150 ? 'week' : 'month'; }
function _gprPeriodKey(day, gran) {
  if (gran === 'day') return day;
  if (gran === 'month') return day.slice(0, 7);
  const n = _gprDayNum(day); if (n == null) return '';
  const dow = (n + 3) % 7;            // 1970-01-01 was a Thursday: (n+3)%7 === 0 is Monday
  return _gprNumDay(n - dow);
}
function _gprPeriodLabel(key, gran) { return gran === 'week' ? 'Week of ' + key : key; }

// What one pass sent out, in its own unit (the fabric weight or length, the garment or item count).
function _gprWentQty(p) { return p.gpType === 'fabric' ? (parseFloat(p.fabricQty) || 0) : (parseFloat(p.totalUnits) || 0); }
function _gprTypeOf(p) { return gpcIsIssue(p) ? 'issue' : (p.gpType || 'garments'); }
/* ═══ the model ═══════════════════════════════════════════════════════════════════════════════════════════
   input: {passes, returns, requests, parties, settings, aliases, adapter, today, from, to, gran, pos}
   Never throws on bad data (a null entry is skipped); throws one clear Error when js/gatepass.js is not loaded, because counting a
   second way would be worse than refusing. */
export function gprBuild(inp) {
  inp = inp || {};
  const D = inp.deps || {};   // today's gpWhyNotOutstanding / gpLooksLikeProcess / phPoKey (not ported: passed in by the caller)
  const passes = _gprArr(inp.passes), returns = _gprArr(inp.returns), requests = _gprArr(inp.requests);
  const today = inp.today;   // a PKT day, YYYY-MM-DD: always passed (nothing here reads a clock)
  const to = inp.to || today;
  const from = inp.from || _gprAddDays(to, -(GPR_DEFAULT_RANGE_DAYS - 1));
  const gran = inp.gran && inp.gran !== 'auto' ? inp.gran : gprGranFor(from, to);
  const settings = gpcSettings(inp.settings && inp.settings.values ? inp.settings.values : inp.settings).values;
  const ad = Object.assign(_gpcDefaultAdapter(returns), inp.adapter || {});
  const dir = gpcDirectory(passes, returns, inp.parties || [], { today, settings, adapter: inp.adapter, aliases: inp.aliases });
  const inRange = d => !!d && (!from || d >= from) && (!to || d <= to);

  // one item per pass that is not a fabric issue: its counted facts and its party
  const items = [], factById = Object.create(null), partyOf = Object.create(null);
  dir.list.forEach(e => {
    e.rows.forEach(f => { factById[f.id] = f; });
    e.passes.forEach(p => { partyOf[p.id] = { key: e.key, name: e.name }; });
  });
  passes.forEach(p => {
    if (gpcIsIssue(p)) return;
    let f = factById[p.id], pt = partyOf[p.id];
    if (!f) { f = gpcPassFacts(p, ad, { today, days: settings.expectedBackDays }); pt = { key: '', name: '(no destination)' }; }
    items.push({ p, f, key: pt.key, name: pt.name });
  });
  const live = items.filter(i => i.f.live);
  const issues = passes.filter(p => gpcIsIssue(p));
  const livePassById = Object.create(null);
  passes.forEach(p => { livePassById[p.id] = p; });

  // 1. out now, by party
  const outItems = live.filter(i => i.f.outstanding);
  const byPartyOut = Object.create(null);
  outItems.forEach(i => {
    const e = byPartyOut[i.key] || (byPartyOut[i.key] = { key: i.key, name: i.name, passes: 0, out: {}, oldest: null, overdue: 0, ids: [], overdueIds: [] });
    e.passes++; _gprAddU(e.out, i.f.unit, i.f.left); e.ids.push(i.p.id);
    if (i.p.date && (e.oldest == null || i.p.date < e.oldest)) e.oldest = i.p.date;
    if (i.f.overdue) { e.overdue++; e.overdueIds.push(i.p.id); }
  });
  const outParty = Object.keys(byPartyOut).map(k => byPartyOut[k]).sort((a, b) => (b.overdue - a.overdue) || (b.passes - a.passes) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  const outTotals = { passes: outItems.length, overdue: outItems.filter(i => i.f.overdue).length, units: {}, oldestDays: null, oldestOverdueDays: null };
  outItems.forEach(i => {
    _gprAddU(outTotals.units, i.f.unit, i.f.left);
    if (i.f.ageDays != null) {
      if (outTotals.oldestDays == null || i.f.ageDays > outTotals.oldestDays) outTotals.oldestDays = i.f.ageDays;
      if (i.f.overdue && (outTotals.oldestOverdueDays == null || i.f.ageDays > outTotals.oldestOverdueDays)) outTotals.oldestOverdueDays = i.f.ageDays;
    }
  });

  // 2. ageing of what is out (days since the pass date)
  const ageing = GPR_AGE_BUCKETS.map(b => ({ k: b.k, passes: 0, units: {}, ids: [] }));
  const ageUnknown = { k: 'No date', passes: 0, units: {}, ids: [] };
  outItems.forEach(i => {
    const b = i.f.ageDays == null ? ageUnknown : ageing[GPR_AGE_BUCKETS.findIndex(x => i.f.ageDays >= x.lo && i.f.ageDays <= x.hi)] || ageUnknown;
    b.passes++; _gprAddU(b.units, i.f.unit, i.f.left); b.ids.push(i.p.id);
  });
  if (ageUnknown.passes) ageing.push(ageUnknown);

  // 3. what went out in the range, by period, by type, by party. A void or cancelled pass is not here.
  const wentItems = live.filter(i => inRange(i.p.date)).concat(issues.filter(p => !p.voided && !p.cancelled && inRange(p.date)).map(p => ({ p, f: null, key: '', name: '' })));
  const periodsM = Object.create(null), typesM = Object.create(null), wentPartyM = Object.create(null);
  wentItems.forEach(i => {
    const p = i.p, type = _gprTypeOf(p), q = _gprWentQty(p), unit = i.f ? i.f.unit : gpcUnitLabel(p);
    const pk = _gprPeriodKey(p.date, gran);
    const per = periodsM[pk] || (periodsM[pk] = { key: pk, label: _gprPeriodLabel(pk, gran), count: 0, types: {}, units: {}, ids: [] });
    per.count++; per.types[type] = (per.types[type] || 0) + 1; _gprAddU(per.units, unit, q); per.ids.push(p.id);
    const ty = typesM[type] || (typesM[type] = { type, label: GPR_TYPE_LABEL[type] || type, count: 0, units: {}, ids: [] });
    ty.count++; _gprAddU(ty.units, unit, q); ty.ids.push(p.id);
    if (type !== 'issue') {
      const pe = wentPartyM[i.key] || (wentPartyM[i.key] = { key: i.key, name: i.name, count: 0, units: {}, types: {}, ids: [] });
      pe.count++; _gprAddU(pe.units, unit, q); pe.types[type] = (pe.types[type] || 0) + 1; pe.ids.push(p.id);
    }
  });
  const went = {
    gran, from, to, total: wentItems.length,
    periods: Object.keys(periodsM).sort().map(k => periodsM[k]),
    byType: Object.keys(typesM).map(k => typesM[k]).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    byParty: Object.keys(wentPartyM).map(k => wentPartyM[k]).sort((a, b) => b.count - a.count || a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
  };

  // 4. returns in the range, per party (counted returns only); shortages and overage (all time)
  const retDay = r => r.date || _gprPktDay(r.ts);
  const retAll = returns.filter(r => inRange(retDay(r)));
  const retCounted = retAll.filter(r => gpRetCounts(r));
  const retVoid = retAll.filter(r => r.voided);
  const retLegacy = retAll.filter(r => !r.voided && !gpRetCounts(r));
  const retPartyM = Object.create(null);
  retCounted.forEach(r => {
    const pt = partyOf[r.gpNum] || (livePassById[r.gpNum] ? { key: '', name: '(no destination)' } : { key: '', name: '(pass not on file)' });
    const e = retPartyM[pt.key + '|' + pt.name] || (retPartyM[pt.key + '|' + pt.name] = { key: pt.key, name: pt.name, loads: 0, units: {}, ids: [] });
    const rp = livePassById[r.gpNum];   // goods counted in kg or metres keep their own unit (the return stores its tolerance key)
    e.loads++; _gprAddU(e.units, rp ? gpcUnitLabel(rp) : r.unit, parseFloat(r.returnedQty) || 0); e.ids.push(r.id);
  });
  const shortM = Object.create(null);
  live.forEach(i => {
    const p = i.p, f = i.f;
    const st = ad.state(p);
    const e = () => shortM[i.key + '|' + i.name] || (shortM[i.key + '|' + i.name] = { key: i.key, name: i.name, closedShort: 0, short: {}, over: 0, overQty: {}, ids: [], overIds: [] });
    if (p.closedShort) { const s = e(); s.closedShort++; _gprAddU(s.short, f.unit, Math.max(0, _gprR(st.sent - st.back))); s.ids.push(p.id); }
    if (st.over) { const s = e(); s.over++; _gprAddU(s.overQty, f.unit, _gprR(st.back - st.sent)); s.overIds.push(p.id); }
  });
  const returnsM = {
    from, to, loads: retCounted.length, voided: retVoid.length, legacy: retLegacy.length,
    byParty: Object.keys(retPartyM).map(k => retPartyM[k]).sort((a, b) => b.loads - a.loads || a.name.toLowerCase().localeCompare(b.name.toLowerCase())),
    shortOver: Object.keys(shortM).map(k => shortM[k]).sort((a, b) => (b.closedShort + b.over) - (a.closedShort + a.over) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
  };

  // turnaround (new-shape returns only): issue date to the day the return that made it complete came in
  const turnM = Object.create(null);
  live.forEach(i => {
    const p = i.p; if (!p.date) return;   // not expectReturn: a full return switches it off, so the passes this counts would all be left out
    const rs = returns.filter(r => r.gpNum === p.id && gpRetCounts(r)).sort((a, b) => (a.ts || 0) - (b.ts || 0));
    if (!rs.length) return;
    let cum = 0, done = '';
    for (const r of rs) { cum = _gprR(cum + (parseFloat(r.returnedQty) || 0)); if (gpBackState(p, cum).full) { done = retDay(r); break; } }
    const d = done ? _gprDaysBetween(p.date, done) : null;
    if (d == null || d < 0) return;
    const e = turnM[i.key + '|' + i.name] || (turnM[i.key + '|' + i.name] = { key: i.key, name: i.name, days: [], ids: [] });
    e.days.push(d); e.ids.push(p.id);
  });
  const turnaround = Object.keys(turnM).map(k => { const e = turnM[k]; return { key: e.key, name: e.name, completed: e.days.length, median: _gprMedian(e.days), longest: Math.max.apply(null, e.days), ids: e.ids }; })
    .sort((a, b) => b.completed - a.completed || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

  // 5. fabric issues per cutting master and per PO (range)
  const issueRange = issues.filter(p => !p.voided && !p.cancelled && inRange(p.date));
  const masterM = Object.create(null), poM = Object.create(null);
  const poName = p => { const raw = String(p.poId == null ? '' : p.poId).trim(); if (!raw) return '(no PO)'; return (D.poKey && D.poKey(raw)) || raw; };
  issueRange.forEach(p => {
    const unit = gpcUnitLabel(p), q = _gprWentQty(p);
    const m = String(p.cutMaster || '').trim() || '(no master)';
    const me = masterM[m] || (masterM[m] = { master: m, issues: 0, units: {}, pos: {}, ids: [] });
    me.issues++; _gprAddU(me.units, unit, q); me.pos[poName(p)] = 1; me.ids.push(p.id);
    const pn = poName(p);
    const pe = poM[pn] || (poM[pn] = { po: pn, issues: 0, units: {}, masters: {}, ids: [] });
    pe.issues++; _gprAddU(pe.units, unit, q); pe.masters[m] = 1; pe.ids.push(p.id);
  });
  const fabricIssues = {
    from, to, total: issueRange.length,
    byMaster: Object.keys(masterM).map(k => { const e = masterM[k]; return { master: e.master, issues: e.issues, units: e.units, pos: Object.keys(e.pos).sort(), ids: e.ids }; }).sort((a, b) => b.issues - a.issues || a.master.localeCompare(b.master)),
    byPo: Object.keys(poM).map(k => { const e = poM[k]; return { po: e.po, issues: e.issues, units: e.units, masters: Object.keys(e.masters).sort(), ids: e.ids }; }).sort((a, b) => b.issues - a.issues || a.po.localeCompare(b.po))
  };

  // 6. counts: closed short, void, requests
  const closedShortList = live.filter(i => i.p.closedShort).map(i => i.p.id);
  const voidPasses = passes.filter(p => p.voided);
  const voidPassesRange = voidPasses.filter(p => inRange(_gprPktDay(p.voided.at)));
  const voidReturns = returns.filter(r => r.voided);
  const reqRange = requests.filter(r => inRange(_gprPktDay(r.ts)));
  const reqBy = { pending: 0, approved: 0, rejected: 0, other: 0 };
  reqRange.forEach(r => { const s = String(r.status || ''); reqBy[(s === 'pending' || s === 'approved' || s === 'rejected') ? s : 'other']++; });
  const counts = {
    closedShort: closedShortList.length, closedShortIds: closedShortList,
    voidPasses: voidPasses.length, voidPassesInRange: voidPassesRange.length, voidPassIds: voidPasses.map(p => p.id),
    voidReturns: voidReturns.length, voidReturnIds: voidReturns.map(r => r.id),
    requests: inp.requests == null ? null : { total: reqRange.length, pending: reqBy.pending, approved: reqBy.approved, rejected: reqBy.rejected, other: reqBy.other }
  };

  // 7. data checks and the passes with no tracking decision
  const why = p => D.why ? D.why(p) : { code: '' };
  const noDecision = live.filter(i => why(i.p).code === 'not-tracked');
  const processLike = noDecision.filter(i => !!D.looksLikeProcess && D.looksLikeProcess(i.p));
  const zeroQty = live.filter(i => why(i.p).code === 'zero-qty');
  const legacyAll = returns.filter(r => !r.voided && !gpRetCounts(r));
  const legacyNoPass = legacyAll.filter(r => !r.gpNum || !livePassById[r.gpNum]);
  const noExpected = outItems.filter(i => !i.p.expectedBack);
  const posArr = Array.isArray(inp.pos) ? inp.pos : null;
  let issuesNoPo = null;
  if (posArr && posArr.length) {
    const have = Object.create(null);
    posArr.forEach(o => { if (o && o.id) have[(D.poKey && D.poKey(o.id)) || String(o.id)] = 1; });
    issuesNoPo = issues.filter(p => !p.voided && !p.cancelled && p.poId && !have[(D.poKey && D.poKey(p.poId)) || String(p.poId)]).map(p => p.id);
  }
  const saleLike = live.filter(i => !i.p.sale && i.p.gpReason === 'other' && /\b(sale|sold|invoice|bill)\b/i.test(String(i.p.purpose || '') + ' ' + String(i.p.article || '')));
  const checks = {
    noDecision: noDecision.map(i => i.p.id), processLike: processLike.map(i => i.p.id),
    zeroQty: zeroQty.map(i => i.p.id), legacyReturns: legacyAll.length, legacyNoPass: legacyNoPass.map(r => r.id),
    outstandingNoExpectedBack: noExpected.map(i => i.p.id), noDestination: items.filter(i => i.f.live && !i.key).map(i => i.p.id),
    issuesNoPo, saleLikeOther: saleLike.map(i => i.p.id), partyConflicts: dir.conflicts ? dir.conflicts.length : 0
  };

  return {
    ok: true, today, from, to, gran,
    passCount: passes.length, livePassCount: items.filter(i => i.f.live).length + issues.filter(p => !p.voided && !p.cancelled).length,
    outstanding: { totals: outTotals, byParty: outParty, ageing, ids: outItems.map(i => i.p.id), overdueIds: outItems.filter(i => i.f.overdue).map(i => i.p.id) },
    went, returns: returnsM, turnaround, fabricIssues, counts, checks
  };
}
