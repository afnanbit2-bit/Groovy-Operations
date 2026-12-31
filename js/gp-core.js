/* ─────────────────────────────────────────────────────────────────────────
   js/gp-core.js — Gate Pass, the pure core for Parties and Settings (Phase 6).

   PURE. No DOM, no Firestore, no session, no clock: a caller passes `today`
   (a PKT day, YYYY-MM-DD) wherever a day matters. A guarded `module.exports`
   at the foot is how the node tests require it (the js/ma-core.js shape).

   What is here:
     - the party KEY (`gpcPartyKey`) and how a pass is linked to a party
       (`gpcPartyOf`) WITHOUT rewriting the pass: partyId, else the key of the
       destination, then through an alias map (data, never code);
     - the derived directory and a party's totals (`gpcDirectory`,
       `gpcPartyView`): sent, back, outstanding and overdue PER UNIT (units are
       never added together), last pass date, expected-back days;
     - the party record (`gpcPartyClean`, `gpcPartyBuild`) and the settings
       document (`gpcSettings` reads with per-key fallback, `gpcSettingsClean`
       validates a save, `gpcSettingsBuild` makes the document);
     - the audience lists (parties: afnan, ammar, mustafa, abbas; settings:
       afnan, ammar, mustafa), by USERNAME, failing closed;
     - the backdating rule as a pure helper (the form uses it in a later stage).

   Counting returns: js/gatepass.js owns the single verdict (_gpBackState over GP_RET_TOL; voided and old-shape returns never count).
   The page (js/gp-parties.js) passes it in as `opts.adapter.state`; there is no second copy of the counting here.

   Every global is `gpc`/`GPC_`-prefixed: these are classic scripts in ONE
   lexical scope (the `tb` lesson in CLAUDE.md).
   ───────────────────────────────────────────────────────────────────────── */
'use strict';

// ── audience: by USERNAME, never by role (Arfat shares Mustafa's role and gets none of it).
// Mirrored by email in firestore.rules (isGpManager / isGpSettings); tests/gp-parties.test.js holds the lists equal.
const GPC_PARTY_USERS = ['abbas', 'mustafa', 'afnan', 'ammar'];      // edit party details; also edit passes
const GPC_SETTINGS_USERS = ['afnan', 'ammar', 'mustafa'];            // change Gate Pass settings
function _gpcUser(u) { return String(u == null ? '' : u).trim().toLowerCase(); }
function gpcCanEditParty(u) { const x = _gpcUser(u); return !!x && (GPC_PARTY_USERS.indexOf(x) >= 0 || typeof gvUserHasRole === 'function' && gvUserHasRole(x, 'own', 'opm')); }
function gpcCanEditSettings(u) { const x = _gpcUser(u); return !!x && (GPC_SETTINGS_USERS.indexOf(x) >= 0 || typeof gvUserHasRole === 'function' && gvUserHasRole(x, 'own', 'opm')); }

// ── the party key: lower-case, every run of non-alphanumerics to "_", trim "_", at most 60.
// Proven on the real destination spellings (22 typed spellings collapse to 19 keys by this rule alone,
// e.g. "YASEEN  embroidery" and "YASEEN EMBROIDERY"; case-variants of one name). NO noise words are
// stripped: the real data needed none, and stripping "enterprise" or "traders" would merge different vendors.
// The few spellings that are one party under two names ("X stitching" for "X") are ALIASES: data on the
// party record, never code.
const GPC_KEY_MAX = 60;
function gpcPartyKey(text) {
  return String(text == null ? '' : text).toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, GPC_KEY_MAX).replace(/_+$/g, '');
}
const GPC_KEY_RE = /^[a-z0-9_]{1,60}$/;
function gpcKeyOk(k) { return typeof k === 'string' && GPC_KEY_RE.test(k); }

// ── alias map: aliasKey -> party key. Built from the party records' `aliases` (raw typed text; each is keyed
// by gpcPartyKey), plus an optional extra map (data). A saved party's own key is never aliased away: an alias
// that equals ANOTHER saved party's key is ignored and reported in `conflicts` (the saved party wins).
function gpcAliasMap(parties, extra) {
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
function gpcResolveKey(key, aliasMap) {
  let k = key, guard = 0;
  while (k && aliasMap && Object.prototype.hasOwnProperty.call(aliasMap, k) && guard++ < 5) k = aliasMap[k];
  return k || '';
}

// A fabric issue (Factory, to a PO) is not a party's pass. Same test as _gpIsFabricIssue in js/gatepass.js.
function gpcIsIssue(p) { return !!p && p.gpType === 'fabric' && (!!p.poId || Array.isArray(p.fabrics)) && !p.gpReason; }
function gpcRawName(p) {
  if (!p) return '';
  const n = (p.gpReason === 'return_vendor' && p.sourceVendor) ? p.sourceVendor : p.dest;
  return String(n == null ? '' : n).trim();
}
// Which party a pass belongs to: its own partyId (written by later stages), else the key of the destination
// (the source vendor for a return to a vendor), then through the aliases. '' = none. Never writes anything.
function gpcPartyOf(pass, parties, aliases) {
  if (!pass || gpcIsIssue(pass)) return '';
  const am = gpcAliasMap(parties, aliases).map;
  const own = (typeof pass.partyId === 'string' && gpcKeyOk(pass.partyId)) ? pass.partyId : '';
  const raw = own || gpcPartyKey(gpcRawName(pass));
  return gpcResolveKey(raw, am);
}

// ── settings ───────────────────────────────────────────────────────────────
const GPC_SETTINGS_SCHEMA = 1;
const GPC_PROCESS_DEFAULT = ['dyeing', 'embroidery', 'washing', 'stitching', 'finishing', 'knitting', 'printing', 'sublimation', 'repair', 'other'];
const GPC_REASON_KEYS = ['process', 'return_vendor', 'sale', 'other'];
const GPC_REASON_DEFAULT = { process: 'For process', return_vendor: 'Return to vendor', sale: 'Sale', other: 'Other' };
const GPC_SETTINGS_DEFAULTS = {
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
const GPC_EXTRA_KEYS = ['extraQr', 'extraGateOut', 'extraPhotos', 'extraBarcode'];
const GPC_SETTINGS_KEYS = Object.keys(GPC_SETTINGS_DEFAULTS);   // the value keys; the document adds schema, rev, updatedAt/By, log
const GPC_SETTINGS_FIELDS = GPC_SETTINGS_KEYS.concat(['schema', 'rev', 'updatedAt', 'updatedBy', 'log']);
const GPC_LOG_KEEP = 30;
const GPC_LIMITS = {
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
function gpcSettings(raw) {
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
function gpcSettingsClean(input) {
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
function gpcReasonOk(r) { return typeof r === 'string' && r.trim().length >= GPC_LIMITS.reasonMin && r.length <= GPC_LIMITS.reasonMax; }
// The document written by a save. `prev` = the stored document (or null on the first save). The saved values are
// ONLY the ones that differ from "default" (a key the person reset is dropped). The log keeps the newest first;
// each row names the keys that changed and the reason. Never deletes the old log.
function gpcSettingsBuild(prev, input, ctx) {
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
function gpcAddDays(day, n) { const d = _gpcDayNum(day); if (d == null) return ''; return new Date((d + n) * 86400000).toISOString().slice(0, 10); }
function gpcDaysBetween(a, b) { const x = _gpcDayNum(a), y = _gpcDayNum(b); return (x == null || y == null) ? null : y - x; }
function gpcBackdateCheck(date, today, user, settings) {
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
function _gpcDefaultAdapter(returns) {
  const rs = Array.isArray(returns) ? returns : [];
  return {
    state: p => {
      if (typeof _gpBackState !== 'function' || typeof _gpBackSum !== 'function') throw new Error('gp-core: js/gatepass.js (_gpBackState / _gpBackSum) is not loaded, so returns cannot be counted');
      return _gpBackState(p, _gpBackSum(rs.filter(r => r && r.gpNum === p.id)));
    }
  };
}
const _gpcRound = n => +(+n || 0).toFixed(2);
// The unit label shown for a pass: fabric uses its stored unit, goods use qtyUnit (pcs by default), items "qty".
function gpcUnitLabel(p) {
  if (p.gpType === 'fabric') return /^m(eter|eters|etre|etres)?$/i.test(String(p.fabricUnit || '')) ? 'm' : (p.fabricUnit || 'kg');
  if (p.gpType === 'item') return 'qty';
  return p.qtyUnit || 'pcs';
}
// Expected-back day of an outstanding pass: the stored date when the pass has one, else its issue date plus the
// party's expected-back days (party override, else the setting). Overdue = that day is BEFORE today (PKT).
function gpcDueDay(p, days) {
  if (p.expectedBack && _gpcDayNum(p.expectedBack) != null) return p.expectedBack;
  return p.date ? gpcAddDays(p.date, days) : '';
}

// One pass's counted facts (the same counting as the app).
function gpcPassFacts(p, ad, opts) {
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
function gpcDirectory(passes, returns, parties, opts) {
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
function gpcUnitText(m) {
  const ks = Object.keys(m || {}).filter(k => m[k]);
  return ks.length ? ks.map(k => (+m[k]) + ' ' + k).join(', ') : '0';
}

// ── the party record ───────────────────────────────────────────────────────
const GPC_PARTY_FIELDS = ['key', 'name', 'aliases', 'contact', 'phone', 'address', 'processTypes', 'notes', 'expectedBackDays', 'active', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt', 'rev'];
const GPC_PARTY_EDIT = ['name', 'aliases', 'contact', 'phone', 'address', 'processTypes', 'notes', 'expectedBackDays', 'active'];
const GPC_PARTY_LIMITS = { name: 80, alias: 80, aliases: 20, contact: 80, phone: 30, address: 200, process: 40, processTypes: 12, notes: 500 };
function _gpcTrim(v, n) { return String(v == null ? '' : v).trim().replace(/[ \t]+/g, ' ').slice(0, n); }
// Validate and clean a party form. Returns {ok, errors:{field:text}, value}.
function gpcPartyClean(input, ownKey) {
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
function gpcPartyBuild(key, value, ctx, prev) {
  const u = _gpcUser(ctx && ctx.user);
  const doc = Object.assign({}, value, {
    key,
    createdBy: prev ? prev.createdBy : u, createdAt: prev ? prev.createdAt : ctx.now,
    updatedBy: u, updatedAt: ctx.now, rev: prev && Number.isInteger(prev.rev) ? prev.rev + 1 : 1
  });
  const out = {}; GPC_PARTY_FIELDS.forEach(f => { out[f] = doc[f]; });
  return out;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    GPC_PARTY_USERS, GPC_SETTINGS_USERS, gpcCanEditParty, gpcCanEditSettings,
    GPC_KEY_MAX, GPC_KEY_RE, gpcPartyKey, gpcKeyOk, gpcAliasMap, gpcResolveKey, gpcIsIssue, gpcRawName, gpcPartyOf,
    GPC_SETTINGS_SCHEMA, GPC_SETTINGS_DEFAULTS, GPC_EXTRA_KEYS, GPC_SETTINGS_KEYS, GPC_SETTINGS_FIELDS, GPC_LOG_KEEP, GPC_LIMITS, GPC_REASON_KEYS, GPC_PROCESS_DEFAULT,
    gpcSettings, gpcSettingsClean, gpcSettingsBuild, gpcReasonOk,
    gpcAddDays, gpcDaysBetween, gpcBackdateCheck,
    gpcUnitLabel, gpcDueDay, gpcPassFacts, gpcDirectory, gpcUnitText,
    GPC_PARTY_FIELDS, GPC_PARTY_EDIT, GPC_PARTY_LIMITS, gpcPartyClean, gpcPartyBuild,
    _gpcDefaultAdapter
  };
}
