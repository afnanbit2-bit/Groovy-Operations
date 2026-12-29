/* ─────────────────────────────────────────────────────────────────────────
   js/gp-parties.js — Gate Pass: PARTIES and SETTINGS (Phase 6). Prefix gpp / _gpp / GPP_, CSS .gpp-.

   A "Parties" tab in Gate Pass: a directory of everyone passes go to (vendors; customers behind a
   tick), a page per party (details, what is still out and for how long, every pass, the returns,
   totals per unit) and, for the people who may change them, the Gate Pass Settings page.

   Rules held here (the plan's, gatepass-plan-v2.md B.5 / F):
     - Nothing is created automatically and NO pass is ever rewritten. A party with no saved record
       is DERIVED from the passes' destination text (js/gp-core.js: gpcDirectory) and shown as
       "not set up yet"; the four people who may edit a pass (abbas, mustafa, afnan, ammar) can
       create its record. Settings: Mustafa and the owners only. Both lists are by USERNAME, fail
       closed, and mirrored by email in firestore.rules (gp_parties, gp_settings).
     - Loaders never reject and a failed read is a NAMED card (which collection, and "republish
       firestore.rules"), never an empty list. Until the rules are published (Publish A) reads of
       the two collections are refused: the derived directory and the code defaults still work.
     - Writers never throw: {ok,code,error}. One transaction each, rev-checked, never a delete.
     - Counting is the app's own, ONE verdict: js/gatepass.js's _gpBackState over _gpReturnedSoFar
       is passed to js/gp-core.js as the adapter (`state`); the core keeps no second copy of it.
     - Every user string is escaped; there is no Urdu anywhere in this file (owner decision).

   Cross-file touchpoints (all typeof-guarded one-liners): js/gatepass.js renders the tab button,
   routes switchGPTab('parties') here, boots the settings load and links a pass's destination
   (gppDestHtml); js/print-engine.js reads the one-page line limit through gppPdfOnePageLines().
   ───────────────────────────────────────────────────────────────────────── */
'use strict';

const GPP_TIMEOUT_MS = 12000;
let _gpp = {
  parties: null, partiesErr: '', partiesCache: false,       // saved records (null = never read)
  settingsDoc: null, settingsLoaded: false, settingsErr: '',
  loading: false, view: 'list', key: '', q: '', filter: 'active', customers: false,
  form: null, sform: null, busy: false, msg: '', msgErr: false, errors: {}
};

function _gppEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function _gppUser() { try { return (typeof session !== 'undefined' && session && session.u) ? String(session.u).trim().toLowerCase() : ''; } catch (e) { return ''; } }
function gppCanEdit() { return typeof gpcCanEditParty === 'function' && gpcCanEditParty(_gppUser()); }
/** View only (28 Dec 2026): the Settings panel OPENS for the QA harness (qaCanLook, js/shared.js); saving still asks gppCanSettings() and is refused. */
function gppCanLookSettings() { return gppCanSettings() || (typeof qaCanLook === 'function' && qaCanLook()); }
function gppCanSettings() { return typeof gpcCanEditSettings === 'function' && gpcCanEditSettings(_gppUser()); }
function _gppOffline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
function _gppToday() { try { return new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10); } catch (e) { return ''; } }   // PKT = UTC+5, no DST
function _gppIsPerm(e) { return !!e && (e.code === 'permission-denied' || /permission/i.test(String(e.message || ''))); }
function _gppReadErr(col, e) {
  if (e && e.gppTimeout) return 'Could not read ' + col + ': it took too long. Check the connection and press Retry.';
  if (_gppIsPerm(e)) return 'Could not read ' + col + ': permission denied. The gp_parties rules need publishing by the rules publisher (Afnan\'s session); tell them, then press Retry.';
  return 'Could not read ' + col + ': ' + String((e && (e.message || e.code)) || 'unknown error').slice(0, 160) + '. Press Retry.';
}
function _gppWithTimeout(p) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => { const e = new Error('timeout'); e.gppTimeout = true; rej(e); }, GPP_TIMEOUT_MS);
    Promise.resolve(p).then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); });
  });
}

// ── settings accessors ─────────────────────────────────────────────────────
function gppSettings() { return gpcSettings(_gpp.settingsLoaded ? _gpp.settingsDoc : null).values; }
// js/print-engine.js asks this. null = settings not read: the PDF engine keeps its own constant, exactly as before.
function gppPdfOnePageLines() {
  if (!_gpp.settingsLoaded) return null;
  const n = gppSettings().pdfOnePageLines;
  return (Number.isInteger(n) && n >= 1 && n <= 50) ? n : null;
}

// ── loaders (never reject) ─────────────────────────────────────────────────
async function gppLoad(force) {
  if (_gpp.loading) return _gpp.loadP;
  if (!force && _gpp.parties && _gpp.settingsLoaded) return;
  _gpp.loading = true;
  _gpp.loadP = (async () => {
    try {
      if (typeof db === 'undefined' || typeof getDocs === 'undefined') { _gpp.partiesErr = 'Could not read gp_parties: the database is not ready.'; return; }
      const [a, b] = await Promise.allSettled([
        _gppWithTimeout(getDocs(collection(db, 'gp_parties'))),
        _gppWithTimeout(getDoc(doc(db, 'gp_settings', 'main')))
      ]);
      if (a.status === 'fulfilled') {
        _gpp.parties = a.value.docs.map(d => Object.assign({}, d.data(), { key: d.id }));
        _gpp.partiesErr = ''; _gpp.partiesCache = !!(a.value.metadata && a.value.metadata.fromCache);
      } else { _gpp.partiesErr = _gppReadErr('gp_parties', a.reason); }
      if (b.status === 'fulfilled') {
        _gpp.settingsDoc = b.value.exists() ? b.value.data() : null; _gpp.settingsLoaded = true; _gpp.settingsErr = '';
      } else { _gpp.settingsErr = _gppReadErr('gp_settings', b.reason); }
    } catch (e) { _gpp.partiesErr = _gppReadErr('gp_parties', e); }
    finally { _gpp.loading = false; }
  })();
  return _gpp.loadP;
}
// Called by js/gatepass.js when the Gate Pass page opens: starts the settings read in the background (so a PDF made from
// this page uses the saved one-page limit). Never throws, never awaited.
function gppBoot() { try { if (!_gpp.settingsLoaded && !_gpp.loading) gppLoad(false); } catch (e) { /* silent */ } }

// ── the directory (the app's own counting through the adapter) ─────────────
function _gppAdapter() {
  const o = {};
  if (typeof _gpBackState === 'function' && typeof _gpReturnedSoFar === 'function') o.state = p => _gpBackState(p, _gpReturnedSoFar(p.id));
  return o;
}
function _gppPassState() {
  // 'ok' | 'unread'. loadData records which hard reads failed; null = it has not finished yet.
  const st = typeof gplPassState === 'function' ? gplPassState() : null;
  const failed = st ? (st.state === 'loading' ? null : st.names) : (typeof _posLoadFailed !== 'undefined') ? _posLoadFailed : null;
  if (failed === null || failed === undefined) return { ok: false, why: 'Gate passes are still loading. Open the page again in a moment.' };
  if (failed.indexOf('gatepasses') >= 0 || failed.indexOf('returns') >= 0) return { ok: false, why: 'Could not read ' + failed.filter(n => n === 'gatepasses' || n === 'returns').join(' and ') + '. The directory cannot be worked out until they load: reload the page.' };
  return { ok: true, why: '' };
}
function gppDirectory() {
  const passes = (typeof allPasses !== 'undefined' && Array.isArray(allPasses)) ? allPasses : [];
  const returns = (typeof allReturns !== 'undefined' && Array.isArray(allReturns)) ? allReturns : [];
  return gpcDirectory(passes, returns, _gpp.parties || [], { today: _gppToday(), settings: gppSettings(), adapter: _gppAdapter() });
}

// ── destination link (used by js/gatepass.js) ──────────────────────────────
function gppDestHtml(dest, pass) {
  const text = String(dest == null ? '' : dest);
  if (!text.trim()) return '—';
  try {
    if (pass && typeof gpcIsIssue === 'function' && gpcIsIssue(pass)) return _gppEsc(text);
    const am = gpcAliasMap(_gpp.parties || []).map;
    const key = gpcResolveKey(gpcPartyKey(text), am);
    if (!key) return _gppEsc(text);
    return '<a class="gpp-destlink" href="#" data-key="' + _gppEsc(key) + '" onclick="event.stopPropagation();window.gppOpen(this.getAttribute(\'data-key\'));return false" title="Open this party">' + _gppEsc(text) + '</a>';
  } catch (e) { return _gppEsc(text); }
}

// ── writers (never throw) ──────────────────────────────────────────────────
function _gppFail(code, error) { return { ok: false, code, error }; }
function _gppErrOf(e) {
  if (_gppIsPerm(e)) return _gppFail('permission', 'Not saved: permission denied. If the Gate Pass rules (Publish A) have not been published yet, publish firestore.rules from the repo first.');
  return _gppFail('failed', 'Not saved: ' + String((e && (e.message || e.code)) || 'unknown error').slice(0, 160));
}
// Save a party record. create=true makes a new one at key; otherwise expectedRev is the revision the person saw.
async function gppSaveParty(key, input, o) {
  try {
    o = o || {};
    if (!gppCanEdit()) return _gppFail('forbidden', 'Only Abbas, Mustafa, Afnan and Ammar can edit party details.');
    if (!gpcKeyOk(key)) return _gppFail('invalid', 'That party has no usable name.');
    if (_gppOffline()) return _gppFail('offline', 'You are offline. Saving a party needs a connection; nothing was saved.');
    const c = gpcPartyClean(input, key);
    if (!c.ok) return { ok: false, code: 'invalid', error: 'Check the highlighted fields.', errors: c.errors };
    if (typeof runTransaction === 'undefined') return _gppFail('failed', 'The database is not ready.');
    const ref = doc(db, 'gp_parties', key);
    const now = Date.now(), ctx = { user: _gppUser(), now };
    let out = null;
    await runTransaction(db, async tx => {
      const s = await tx.get(ref);
      if (o.create) {
        if (s.exists()) { out = _gppFail('exists', 'A record for this party already exists. Reload the list.'); return; }
        out = { ok: true, doc: gpcPartyBuild(key, c.value, ctx, null) }; tx.set(ref, out.doc); return;
      }
      if (!s.exists()) { out = _gppFail('missing', 'This party has no saved record yet.'); return; }
      const prev = s.data();
      if (o.expectedRev != null && prev.rev !== o.expectedRev) { out = _gppFail('stale', 'Someone changed this party since you opened it. Reload and try again.'); return; }
      out = { ok: true, doc: gpcPartyBuild(key, c.value, ctx, prev) }; tx.set(ref, out.doc);
    });
    if (out && out.ok) {
      const list = _gpp.parties || (_gpp.parties = []);
      const i = list.findIndex(x => x.key === key); if (i >= 0) list[i] = out.doc; else list.push(out.doc);
      try { if (typeof logActivity === 'function') logActivity(o.create ? 'Gate pass party created' : 'Gate pass party updated', out.doc.name + ' (' + key + ')'); } catch (e) { /* silent */ }
    }
    return out || _gppFail('failed', 'Not saved.');
  } catch (e) { return _gppErrOf(e); }
}
// Save the settings. input = the keys the person set (null / '' = back to default); reason is required.
async function gppSaveSettings(input, reason) {
  try {
    if (!gppCanSettings()) return _gppFail('forbidden', 'Only Mustafa, Afnan and Ammar can change Gate Pass settings.');
    if (_gppOffline()) return _gppFail('offline', 'You are offline. Saving settings needs a connection; nothing was saved.');
    if (typeof runTransaction === 'undefined') return _gppFail('failed', 'The database is not ready.');
    if (!_gpp.settingsLoaded) return _gppFail('unread', 'The current settings could not be read, so nothing is saved over them. ' + (_gpp.settingsErr || 'Press Retry.'));
    const pre = gpcSettingsClean(input);
    if (!pre.ok) return { ok: false, code: 'invalid', error: 'Check the highlighted fields.', errors: pre.errors };
    if (!gpcReasonOk(reason)) return { ok: false, code: 'reason', error: 'Give a reason of 3 or more characters.', errors: { reason: 'Give a reason of 3 or more characters.' } };
    const ref = doc(db, 'gp_settings', 'main');
    const seenRev = _gpp.settingsDoc ? _gpp.settingsDoc.rev : 0;
    const now = Date.now();
    let out = null;
    await runTransaction(db, async tx => {
      const s = await tx.get(ref);
      const prev = s.exists() ? s.data() : null;
      if ((prev ? prev.rev : 0) !== (seenRev || 0)) { out = _gppFail('stale', 'Someone changed the settings since you opened them. Reload and try again.'); return; }
      const b = gpcSettingsBuild(prev, input, { user: _gppUser(), userName: (typeof session !== 'undefined' && session && session.name) || '', now, reason });
      if (!b.ok) { out = { ok: false, code: b.code, error: b.code === 'nochange' ? 'Nothing changed.' : (b.code === 'reason' ? (b.errors.reason) : 'Check the highlighted fields.'), errors: b.errors }; return; }
      out = { ok: true, doc: b.doc, changed: b.changed }; tx.set(ref, b.doc);
    });
    if (out && out.ok) {
      _gpp.settingsDoc = out.doc; _gpp.settingsLoaded = true;
      try { if (typeof logActivity === 'function') logActivity('Gate pass settings changed', out.changed.join(', ')); } catch (e) { /* silent */ }
    }
    return out || _gppFail('failed', 'Not saved.');
  } catch (e) { return _gppErrOf(e); }
}

// ── rendering ──────────────────────────────────────────────────────────────
function _gppHost() { return document.getElementById('gp-tab-content'); }
function gppRenderTab(host) {
  const el = host || _gppHost(); if (!el) return;
  gppPaint();
  if (!_gpp.parties && !_gpp.loading) { gppLoad(false).then(() => { if (typeof gpActiveTab !== 'undefined' && gpActiveTab === 'parties') gppPaint(); }); }
}
function gppPaint() {
  const el = _gppHost(); if (!el) return;
  let h;
  try {
    if (_gpp.view === 'settings' && gppCanLookSettings()) h = _gppSettingsHtml();
    else if (_gpp.view === 'form' && _gpp.form) h = _gppFormHtml();
    else if (_gpp.view === 'party') h = _gppPartyHtml();
    else h = _gppListHtml();
  } catch (e) { h = '<div class="card"><div class="gpp-alert">Parties could not be drawn: ' + _gppEsc(e && e.message || e) + '</div></div>'; }
  el.innerHTML = '<div class="gpp-wrap">' + h + '</div>';
}
function _gppBanners() {
  let h = '';
  const ps = _gppPassState();
  if (!ps.ok) h += '<div class="gpp-alert" role="alert">' + _gppEsc(ps.why) + '</div>';
  if (_gpp.partiesErr) h += '<div class="gpp-alert" role="alert">' + _gppEsc(_gpp.partiesErr) + ' <button type="button" class="gpp-btn" onclick="window.gppRetry()">Retry</button><div class="gpp-sub">Parties are still worked out from the passes below; saved details are not shown until this loads.</div></div>';
  else if (_gpp.partiesCache) h += '<div class="gpp-note">Showing a saved copy from this device; it may be out of date.</div>';
  if (_gpp.settingsErr) h += '<div class="gpp-alert" role="alert">' + _gppEsc(_gpp.settingsErr) + ' Built-in defaults are in use.</div>';
  if (_gpp.loading && !_gpp.parties) h += '<div class="gpp-note">Loading parties…</div>';
  if (_gpp.msg) h += '<div class="' + (_gpp.msgErr ? 'gpp-alert' : 'gpp-note') + '" role="status">' + _gppEsc(_gpp.msg) + '</div>';
  return h;
}
function _gppMatch(e, q) {
  if (!q) return true;
  const hay = (e.name + ' ' + e.key + ' ' + ((e.record && e.record.aliases) || []).join(' ') + ' ' + ((e.record && e.record.contact) || '') + ' ' + ((e.record && e.record.processTypes) || []).join(' ')).toLowerCase();
  return hay.indexOf(q) >= 0;
}
function _gppListHtml() {
  const ps = _gppPassState();
  const dir = ps.ok ? gppDirectory() : { list: [], byKey: {}, conflicts: [], noKey: 0 };
  const q = String(_gpp.q || '').trim().toLowerCase();
  let rows = dir.list.filter(e => (_gpp.customers || e.kind !== 'customer') && _gppMatch(e, q));
  const nAll = rows.length;
  if (_gpp.filter === 'active') rows = rows.filter(e => e.active); else if (_gpp.filter === 'inactive') rows = rows.filter(e => !e.active);
  const chip = (id, label) => '<button type="button" class="gpp-chip' + (_gpp.filter === id ? ' on' : '') + '" aria-pressed="' + (_gpp.filter === id) + '" onclick="window.gppSetFilter(\'' + id + '\')">' + label + '</button>';
  let h = '<div class="gpp-head"><div><div class="gpp-title">Parties</div><div class="gpp-sub">Everyone passes go to. A party with no saved record is worked out from the passes\' destination text; nothing is changed on the passes.</div></div>'
    + (gppCanLookSettings() ? '<button type="button" class="gpp-btn" onclick="window.gppOpenSettings()">Gate Pass settings</button>' : '') + '</div>'
    + _gppBanners()
    + '<div class="gpp-tools"><input id="gpp-search" type="search" class="gpp-input" placeholder="Find a party, alias, contact or process" value="' + _gppEsc(_gpp.q) + '" oninput="window.gppSearch(this.value)" aria-label="Find a party">'
    + '<div class="gpp-chips">' + chip('active', 'Active') + chip('inactive', 'Inactive') + chip('all', 'All')
    + '<label class="gpp-check"><input type="checkbox" ' + (_gpp.customers ? 'checked' : '') + ' onchange="window.gppSetCustomers(this.checked)"> Include customers</label></div></div>';
  if (!ps.ok) return '<div class="card">' + h + '</div>';
  if (!rows.length) {
    h += '<div class="gpp-empty">' + (nAll === 0 && !q ? 'No party yet: no pass has a destination.' : 'No party matches.') + '</div>';
  } else {
    h += '<div class="gpp-list">' + rows.map(_gppRowHtml).join('') + '</div>';
  }
  if (dir.noKey) h += '<div class="gpp-note">' + dir.noKey + ' pass' + (dir.noKey === 1 ? ' has' : 'es have') + ' no destination typed, so they belong to no party.</div>';
  if (dir.conflicts.length) h += '<div class="gpp-note">' + dir.conflicts.length + ' alias' + (dir.conflicts.length === 1 ? ' was' : 'es were') + ' ignored because it is also another party\'s own name.</div>';
  return '<div class="card">' + h + '</div>';
}
function _gppRowHtml(e) {
  const chips = (e.saved ? '' : '<span class="gpp-pill warn">Not set up yet</span>') + (e.active ? '' : '<span class="gpp-pill">Inactive</span>') + (e.kind === 'customer' ? '<span class="gpp-pill">Customer</span>' : '')
    + (e.overdueCount ? '<span class="gpp-pill bad">' + e.overdueCount + ' overdue</span>' : '');
  return '<button type="button" class="gpp-row" data-key="' + _gppEsc(e.key) + '" onclick="window.gppOpen(this.getAttribute(\'data-key\'))">'
    + '<span class="gpp-row-main"><span class="gpp-name">' + _gppEsc(e.name) + '</span><span class="gpp-chips-inline">' + chips + '</span></span>'
    + '<span class="gpp-row-meta">' + (e.outstandingCount ? 'Out now: ' + _gppEsc(gpcUnitText(e.out)) + ' on ' + e.outstandingCount + ' pass' + (e.outstandingCount === 1 ? '' : 'es') : 'Nothing out')
    + (e.lastDate ? ' · last pass ' + _gppEsc(e.lastDate) : '') + ' · ' + e.passCount + ' pass' + (e.passCount === 1 ? '' : 'es') + '</span></button>';
}
function _gppTile(label, value, cls) { return '<div class="gpp-tile' + (cls ? ' ' + cls : '') + '"><div class="gpp-tile-v">' + value + '</div><div class="gpp-tile-l">' + _gppEsc(label) + '</div></div>'; }
function _gppPartyHtml() {
  const ps = _gppPassState();
  const back = '<button type="button" class="gpp-btn" onclick="window.gppBack()">← Parties</button>';
  if (!ps.ok) return '<div class="card">' + back + _gppBanners() + '</div>';
  const dir = gppDirectory(), e = dir.byKey[_gpp.key];
  if (!e) return '<div class="card">' + back + '<div class="gpp-empty">This party was not found. It may have been merged or renamed: go back and pick it from the list.</div></div>';
  const r = e.record || {};
  const phone = String(r.phone || '').replace(/[^0-9+]/g, '');
  const set = gppSettings();
  const days = e.expectedBackDays != null ? e.expectedBackDays + ' days (this party)' : set.expectedBackDays + ' days (Gate Pass setting)';
  const chips = (e.saved ? '' : '<span class="gpp-pill warn">Not set up yet</span>') + (e.active ? '' : '<span class="gpp-pill">Inactive</span>');
  let h = '<div class="gpp-head">' + back + '</div>' + _gppBanners()
    + '<div class="gpp-pagehead"><div class="gpp-title">' + _gppEsc(e.name) + '</div><div class="gpp-chips-inline">' + chips + '</div></div>';
  if (e.saved) {
    h += '<div class="gpp-details">'
      + _gppDt('Contact', r.contact) + _gppDt('Phone', phone ? '<a class="gpp-destlink" href="tel:' + _gppEsc(phone) + '">' + _gppEsc(r.phone) + '</a>' : '', true) + _gppDt('Address', r.address)
      + _gppDt('Usual work', (r.processTypes || []).join(', ')) + _gppDt('Also typed as', (r.aliases || []).join(', ')) + _gppDt('Notes', r.notes)
      + _gppDt('Expected back', days) + '</div>';
  } else {
    h += '<div class="gpp-note">No record is saved for this party. The figures below come from the passes only. Expected back: ' + _gppEsc(days) + '.</div>';
  }
  h += gppCanEdit()
    ? '<button type="button" class="gpp-btn primary" onclick="window.gppEdit()">' + (e.saved ? 'Edit details' : 'Set up this party') + '</button>'
    : '<div class="gpp-sub">To ' + (e.saved ? 'change' : 'set up') + ' these details ask Abbas, Mustafa, Afnan or Ammar.</div>';
  h += '<div class="gpp-tiles">' + _gppTile('Passes', e.passCount) + _gppTile('Sent', _gppEsc(gpcUnitText(e.sent))) + _gppTile('Back', _gppEsc(gpcUnitText(e.back)))
    + _gppTile('Still out', _gppEsc(gpcUnitText(e.out)), e.outstandingCount ? 'warn' : '') + _gppTile('Overdue', e.overdueCount, e.overdueCount ? 'bad' : '') + _gppTile('Last pass', e.lastDate ? _gppEsc(e.lastDate) : '—') + '</div>';
  const outs = e.rows.filter(f => f.outstanding);
  h += '<div class="gpp-h">Still out</div>' + (outs.length ? '<div class="gpp-list">' + outs.sort((a, b) => (a.date || '').localeCompare(b.date || '')).map(f => _gppOutRow(f, e)).join('') + '</div>' : '<div class="gpp-empty">Nothing is waiting to come back.</div>');
  const byId = {}; e.passes.forEach(p => { byId[p.id] = p; });
  h += '<div class="gpp-h">All passes (' + e.rows.length + ')</div><div class="gpp-list">' + e.rows.slice(0, 200).map(f => _gppPassRow(f, byId[f.id])).join('') + '</div>' + (e.rows.length > 200 ? '<div class="gpp-note">The newest 200 are shown.</div>' : '');
  const ids = Object.create(null); e.passes.forEach(p => { ids[p.id] = 1; });
  const rets = ((typeof allReturns !== 'undefined' && Array.isArray(allReturns)) ? allReturns : []).filter(x => x && ids[x.gpNum]).sort((a, b) => (b.ts || 0) - (a.ts || 0));
  h += '<div class="gpp-h">Returns (' + rets.length + ')</div>' + (rets.length ? '<div class="gpp-list">' + rets.slice(0, 100).map(x => '<div class="gpp-line"' + (_gpRetIsVoid(x) ? ' style="text-decoration:line-through;opacity:.7"' : '') + '><span class="gpp-id">' + _gppEsc(x.gpNum) + '</span><span>' + _gppEsc(x.date || '') + ' · ' + _gppEsc(String(x.returnedQty == null ? '' : x.returnedQty)) + ' ' + _gppEsc(x.unit ? _gpRetUnitLabel(x) : '') + (_gpRetIsVoid(x) ? ' · Voided' : x.status ? ' · ' + _gppEsc(x.status) : '') + '</span></div>').join('') + '</div>' : '<div class="gpp-empty">No return has been recorded for this party.</div>');
  return '<div class="card">' + h + '</div>';
}
function _gppDt(label, value, raw) { if (value == null || value === '') return ''; return '<div class="gpp-dt"><div class="gpp-dl">' + _gppEsc(label) + '</div><div class="gpp-dv">' + (raw ? value : _gppEsc(value)) + '</div></div>'; }
function _gppOutRow(f, e) {
  const age = f.ageDays == null ? '' : f.ageDays + ' d out';
  return '<div class="gpp-line"><span class="gpp-id">' + _gppEsc(f.id) + '</span><span>' + _gppEsc(f.date) + ' · sent ' + f.sent + ' ' + _gppEsc(f.unit) + ' · back ' + f.back + ' · left ' + f.left + ' ' + _gppEsc(f.unit) + ' · ' + _gppEsc(age)
    + (f.due ? ' · due ' + _gppEsc(f.due) : '') + '</span>' + (f.overdue ? '<span class="gpp-pill bad">Overdue</span>' : '')
    + (typeof gpPickReturn === 'function' ? '<button type="button" class="gpp-btn" data-id="' + _gppEsc(f.id) + '" onclick="window.gppRecordReturn(this.getAttribute(\'data-id\'))">Record return</button>' : '') + '</div>';
}
// The pieces of a pass by size, short: " · S 40, M 60". '' for a pass without sizes.
function _gppSizes(p) { const l = ((p && p.items) || []).filter(i => i && i.size).map(i => i.size + ' ' + i.units); return l.length ? ' · ' + _gppEsc(l.join(', ')) : ''; }
function _gppPassRow(f, p) {
  const short = p && p.closedShort, of = f.back + ' of ' + f.sent;
  const st = !f.live ? 'Void' : f.outstanding ? (f.overdue ? 'Overdue' : 'Out') : short ? 'Closed short, ' + of + (typeof vgpShortText === 'function' ? vgpShortText(p, ' (', ')') : '')
    : f.sent > 0 && f.back >= f.sent || f.expectReturn || p && p.returnStatus === 'Complete' ? 'Returned' : f.back > 0 ? 'Not waiting, ' + of + ' back' : 'One way';
  return '<div class="gpp-line"><span class="gpp-id">' + _gppEsc(f.id) + '</span><span>' + _gppEsc(f.date) + ' · ' + _gppEsc((p && p.article) || '') + ' · ' + f.sent + ' ' + _gppEsc(f.unit) + (p && p.poId ? ' · ' + _gppEsc(p.poId + (p.purpose ? ' · ' + p.purpose : '')) : '') + _gppSizes(p) + '</span><span class="gpp-pill' + (st === 'Overdue' ? ' bad' : '') + '">' + st + '</span></div>';
}

// ── forms ──────────────────────────────────────────────────────────────────
function _gppField(id, label, value, o) {
  o = o || {};
  const err = (_gpp.errors && _gpp.errors[o.key || id]) || '';
  const common = 'id="gpp-f-' + id + '" class="gpp-input" aria-label="' + _gppEsc(label) + '"' + (o.max ? ' maxlength="' + o.max + '"' : '');
  const ctl = o.area ? '<textarea ' + common + ' rows="3">' + _gppEsc(value) + '</textarea>' : '<input ' + common + ' value="' + _gppEsc(value) + '"' + (o.type ? ' type="' + o.type + '"' : '') + (o.inputmode ? ' inputmode="' + o.inputmode + '"' : '') + '>';
  return '<div class="gpp-field"><label for="gpp-f-' + id + '">' + _gppEsc(label) + '</label>' + ctl + (o.hint ? '<div class="gpp-hint">' + _gppEsc(o.hint) + '</div>' : '') + (err ? '<div class="gpp-err" role="alert">' + _gppEsc(err) + '</div>' : '') + '</div>';
}
function _gppFormHtml() {
  const f = _gpp.form;
  return '<div class="card"><div class="gpp-head"><button type="button" class="gpp-btn" onclick="window.gppCancelForm()">← Cancel</button></div>'
    + '<div class="gpp-title">' + (f.create ? 'Set up party' : 'Edit party') + '</div>' + _gppBanners()
    + '<div class="gpp-sub">Saving writes only this party\'s record. No pass is changed. The party key stays <b>' + _gppEsc(f.key) + '</b>.</div>'
    + _gppField('name', 'Name', f.name, { max: 80, key: 'name' })
    + _gppField('aliases', 'Also typed as (one per line)', f.aliases, { area: true, key: 'aliases', hint: 'Other spellings that mean this same party. Passes typed with them are counted here.' })
    + _gppField('contact', 'Contact person', f.contact, { max: 80, key: 'contact' })
    + _gppField('phone', 'Phone', f.phone, { max: 30, key: 'phone', type: 'tel', inputmode: 'tel' })
    + _gppField('address', 'Address', f.address, { max: 200, key: 'address' })
    + _gppField('processTypes', 'Usual work (comma separated)', f.processTypes, { key: 'processTypes', hint: 'For example dyeing, embroidery.' })
    + _gppField('expectedBackDays', 'Expected back after (days)', f.expectedBackDays, { key: 'expectedBackDays', inputmode: 'numeric', hint: 'Leave empty to use the Gate Pass setting (' + gppSettings().expectedBackDays + ' days).' })
    + _gppField('notes', 'Notes', f.notes, { area: true, max: 500, key: 'notes' })
    + '<label class="gpp-check"><input type="checkbox" id="gpp-f-active" ' + (f.active ? 'checked' : '') + '> Active (untick to retire this party; its history stays)</label>'
    + '<div class="gpp-actions"><button type="button" class="gpp-btn primary" ' + (_gpp.busy ? 'disabled' : '') + ' onclick="window.gppSaveForm()">' + (_gpp.busy ? 'Saving…' : 'Save party') + '</button><button type="button" class="gpp-btn" onclick="window.gppCancelForm()">Cancel</button></div></div>';
}
function _gppReadForm() {
  const v = id => { const e = document.getElementById('gpp-f-' + id); return e ? e.value : ''; };
  return { name: v('name'), aliases: v('aliases'), contact: v('contact'), phone: v('phone'), address: v('address'), processTypes: v('processTypes'), expectedBackDays: v('expectedBackDays'), notes: v('notes'),
    active: (document.getElementById('gpp-f-active') || {}).checked !== false };
}
function _gppSettingsHtml() {
  const set = gppSettings(), D = GPC_SETTINGS_DEFAULTS, doc0 = _gpp.settingsDoc, f = _gpp.sform || {};
  const val = (k, fallback) => f[k] != null ? f[k] : fallback;
  const row = (k, label, value, hint, o) => {
    o = o || {};
    const err = (_gpp.errors && _gpp.errors[k]) || '';
    const stored = doc0 && doc0[k] != null;
    const dflt = k === 'reasonLabels' ? GPC_REASON_KEYS.map(x => x + '=' + D[k][x]).join(', ') : (Array.isArray(D[k]) ? D[k].join(', ') : String(D[k]));
    return '<div class="gpp-field"><label for="gpp-s-' + k + '">' + _gppEsc(label) + (stored ? ' <span class="gpp-pill">Changed</span>' : '') + '</label>'
      + '<input id="gpp-s-' + k + '" class="gpp-input" value="' + _gppEsc(value) + '"' + (o.numeric ? ' inputmode="numeric"' : '') + ' aria-label="' + _gppEsc(label) + '">'
      + '<div class="gpp-hint">' + _gppEsc(hint) + ' Default: ' + _gppEsc(dflt) + '.</div>' + (err ? '<div class="gpp-err" role="alert">' + _gppEsc(err) + '</div>' : '')
      + '<button type="button" class="gpp-btn" data-k="' + k + '" onclick="window.gppSettingDefault(this.getAttribute(\'data-k\'))">Back to default</button></div>';
  };
  const rl = set.reasonLabels;
  const log = (doc0 && Array.isArray(doc0.log) ? doc0.log : []).slice(0, 5);
  return '<div class="card"><div class="gpp-head"><button type="button" class="gpp-btn" onclick="window.gppBack()">← Parties</button></div>'
    + '<div class="gpp-title">Gate Pass settings</div>' + _gppBanners()
    + '<div class="gpp-sub">Only Mustafa and the owners can change these. Every save needs a reason and is kept in the log below. A value equal to the default is not stored.</div>'
    + row('expectedBackDays', 'Expected back after (days)', val('expectedBackDays', set.expectedBackDays), 'A returnable pass is overdue after this many days unless the party has its own.', { numeric: true })
    + row('backdateDays', 'Backdating allowed (days)', val('backdateDays', set.backdateDays), 'Anyone may date a pass up to this many days back; older only Abbas, Mustafa, Afnan and Ammar; never the future.', { numeric: true })
    + row('pdfOnePageLines', 'Lines on one page (PDF)', val('pdfOnePageLines', set.pdfOnePageLines), 'A pass with up to this many lines prints on one page.', { numeric: true })
    + row('units', 'Units (comma separated)', val('units', set.units.join(', ')), 'Quantity units offered on a pass.')
    + row('purposes', 'Process kinds (comma separated)', val('purposes', set.purposes.join(', ')), 'The kinds of work a pass can be for.')
    + row('reasonLabels', 'Reason labels (process, return_vendor, sale, other)', val('reasonLabels', GPC_REASON_KEYS.map(k => k + '=' + rl[k]).join(', ')), 'Write them as key=label, in this form.')
    + (typeof gpxSettingsHtml === 'function' ? gpxSettingsHtml(set, f, _gpp.errors) : '')
    + '<div class="gpp-field"><label for="gpp-s-reason">Reason for this change (required)</label><textarea id="gpp-s-reason" class="gpp-input" rows="2" maxlength="500" aria-label="Reason for this change">' + _gppEsc(f.reason || '') + '</textarea>' + (_gpp.errors && _gpp.errors.reason ? '<div class="gpp-err" role="alert">' + _gppEsc(_gpp.errors.reason) + '</div>' : '') + '</div>'
    + '<div class="gpp-actions"><button type="button" class="gpp-btn primary" ' + (_gpp.busy ? 'disabled' : '') + ' onclick="window.gppSaveSettingsForm()">' + (_gpp.busy ? 'Saving…' : 'Save settings') + '</button></div>'
    + '<div class="gpp-h">Recent changes' + (doc0 ? ' (revision ' + (doc0.rev || 0) + ')' : '') + '</div>'
    + (log.length ? '<div class="gpp-list">' + log.map(x => '<div class="gpp-line"><span>' + _gppEsc(typeof gplDayOfMs === 'function' ? gplDayOfMs(x.at || 0) : new Date(x.at || 0).toISOString().slice(0, 10)) + ' · ' + _gppEsc(x.byName || x.by || '') + ' · ' + _gppEsc((x.fields || []).join(', ')) + '</span><span class="gpp-sub">' + _gppEsc(x.reason || '') + '</span></div>').join('') + '</div>' : '<div class="gpp-empty">No change has been saved. The built-in defaults are in use.</div>')
    + '</div>';
}
// "key=label" pairs and comma lists back into values for gpcSettingsClean.
function _gppParseSettingsInput() {
  const g = k => { const e = document.getElementById('gpp-s-' + k); return e ? e.value : ''; };
  const list = s => String(s).split(/[,;\n]+/).map(x => x.trim()).filter(Boolean);
  const out = {}, raw = {};
  ['expectedBackDays', 'backdateDays', 'pdfOnePageLines'].forEach(k => { raw[k] = g(k === 'expectedBackDays' ? 'expectedBackDays' : k); out[k] = String(raw[k]).trim() === '' ? null : raw[k]; });
  raw.units = g('units'); out.units = list(raw.units);
  raw.purposes = g('purposes'); out.purposes = list(raw.purposes);
  raw.reasonLabels = g('reasonLabels');
  const m = {}; list(raw.reasonLabels).forEach(p => { const i = p.indexOf('='); if (i > 0) m[p.slice(0, i).trim()] = p.slice(i + 1).trim(); });
  out.reasonLabels = m;
  if (typeof gpxReadSettings === 'function') gpxReadSettings(out, raw);   // Stage 10: the four optional-extra tick boxes
  return { out, raw };
}

// ── handlers ───────────────────────────────────────────────────────────────
function _gppSay(msg, err) { _gpp.msg = msg || ''; _gpp.msgErr = !!err; }
window.gppRetry = async function () { _gpp.msg = ''; await gppLoad(true); gppPaint(); };
window.gppSearch = function (v) { _gpp.q = String(v || ''); clearTimeout(window._gppT); window._gppT = setTimeout(() => { gppPaint(); const i = document.getElementById('gpp-search'); if (i) { i.focus(); try { i.setSelectionRange(i.value.length, i.value.length); } catch (e) { /* silent */ } } }, 160); };
window.gppSetFilter = function (f) { _gpp.filter = (f === 'inactive' || f === 'all') ? f : 'active'; gppPaint(); };
window.gppSetCustomers = function (on) { _gpp.customers = !!on; gppPaint(); };
window.gppOpen = function (key) {
  if (!gpcKeyOk(key)) return;
  _gpp.view = 'party'; _gpp.key = key; _gpp.msg = ''; _gpp.errors = {};
  if (typeof gpActiveTab !== 'undefined' && gpActiveTab === 'parties') { gppPaint(); try { window.scrollTo(0, 0); } catch (e) { /* silent */ } }
  else if (typeof window.switchGPTab === 'function') window.switchGPTab('parties');
};
window.gppBack = function () { _gpp.view = 'list'; _gpp.key = ''; _gpp.msg = ''; _gpp.errors = {}; gppPaint(); };
window.gppOpenSettings = function () {
  if (!gppCanLookSettings()) { if (typeof showToast === 'function') showToast('Only Mustafa, Afnan and Ammar can change Gate Pass settings.', true); return; }
  _gpp.view = 'settings'; _gpp.sform = null; _gpp.errors = {}; _gpp.msg = ''; gppPaint();
};
window.gppSettingDefault = function (k) {
  if (GPC_SETTINGS_KEYS.indexOf(k) < 0) return;
  const D = GPC_SETTINGS_DEFAULTS[k], e = document.getElementById('gpp-s-' + k); if (!e) return;
  e.value = k === 'reasonLabels' ? GPC_REASON_KEYS.map(x => x + '=' + D[x]).join(', ') : (Array.isArray(D) ? D.join(', ') : String(D));
};
window.gppEdit = function () {
  if (!gppCanEdit()) { if (typeof showToast === 'function') showToast('Only Abbas, Mustafa, Afnan and Ammar can edit party details.', true); return; }
  const dir = gppDirectory(), e = dir.byKey[_gpp.key]; if (!e) return;
  const r = e.record || {};
  _gpp.form = { key: e.key, create: !e.saved, rev: e.saved ? r.rev : null, name: e.saved ? r.name : e.name, aliases: (r.aliases || []).join('\n'), contact: r.contact || '', phone: r.phone || '', address: r.address || '',
    processTypes: (r.processTypes || []).join(', '), expectedBackDays: r.expectedBackDays != null ? String(r.expectedBackDays) : '', notes: r.notes || '', active: e.saved ? r.active !== false : true };
  _gpp.view = 'form'; _gpp.errors = {}; _gpp.msg = ''; gppPaint();
};
window.gppCancelForm = function () { _gpp.form = null; _gpp.view = 'party'; _gpp.errors = {}; gppPaint(); };
window.gppSaveForm = async function () {
  if (_gpp.busy || !_gpp.form) return;
  const f = _gpp.form, vals = _gppReadForm();
  Object.assign(f, vals);
  _gpp.busy = true; _gpp.errors = {}; _gpp.msg = ''; gppPaint();
  const r = await gppSaveParty(f.key, vals, { create: f.create, expectedRev: f.create ? null : f.rev });
  _gpp.busy = false;
  if (r.ok) { _gpp.form = null; _gpp.view = 'party'; _gppSay('Saved.', false); if (typeof showToast === 'function') showToast('Party saved'); }
  else { _gpp.errors = r.errors || {}; _gppSay(r.error || 'Not saved.', true); }
  gppPaint();
};
window.gppSaveSettingsForm = async function () {
  if (_gpp.busy) return;
  const p = _gppParseSettingsInput(), reason = (document.getElementById('gpp-s-reason') || {}).value || '';
  _gpp.sform = Object.assign({}, p.raw, { reason });
  _gpp.busy = true; _gpp.errors = {}; _gpp.msg = ''; gppPaint();
  const r = await gppSaveSettings(p.out, reason);
  _gpp.busy = false;
  if (r.ok) { _gpp.sform = null; _gppSay('Settings saved.', false); if (typeof showToast === 'function') showToast('Gate Pass settings saved'); }
  else { _gpp.errors = r.errors || {}; _gppSay(r.error || 'Not saved.', true); }
  gppPaint();
};
window.gppRecordReturn = function (id) {
  try { if (typeof window.switchGPTab === 'function') window.switchGPTab('returns'); if (typeof window.gpPickReturn === 'function') window.gpPickReturn(id); } catch (e) { /* silent */ }
};

if (typeof module !== 'undefined' && module.exports) { module.exports = { _gpp, gppSaveParty, gppSaveSettings, gppDirectory, gppDestHtml }; }
