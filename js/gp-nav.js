/* Groovy Operations — gp-nav.js — Gate Pass Stage 7: navigation, Out now, pass detail, find box, New pass helpers.
   Plain global JS (no modules), loaded after js/gp-load.js. Names `gpn` / `_gpn` / `GPN_`, CSS `.gpn-` (css/main.css, block
   "gatepass-nav"), tokens only. NO Urdu, NO emoji, NO native dialogs, NO stored data of its own: it only READS allPasses /
   allReturns / the parties and calls writers that already exist (generateGPPdf, gpPickReturn, the Stage 3 edit buttons, the
   Phase 1 Track / Close short / Reopen panel). Everything here that decides something is a pure function (gpnStatus, gpnOutList,
   gpnFind, gpnDetailFields, gpnDateCheck) so a test can assert it with no screen.

   The pieces:
     * gpnPage()            the page shell (js/gatepass.js renderGatePass calls it): head, find box, tabs with counts, panes.
     * Out now (tab 'out')  what is waiting for a return, overdue first, with Record return on every row. THE landing tab.
     * gpnOpen(id)          the pass detail: every stored field, its returns, its log, the actions THIS person may do
                            (right drawer on a desktop, bottom sheet on a phone). Deep link #gp=GP-300 by replaceState.
     * the find box         one box: GP number, party, article, PO, roll code. It always says a pass's status in words.
     * New pass helpers     recent parties, party type-ahead, backdating check, trip ("add another article"), done panel.
   Permission is NEVER decided here: every action button comes from the existing gates (gpeCan / _gpCanManage). */

const GPN_TAB_IDS = ['out', 'outward', 'returns', 'registry', 'parties'];
const GPN_PARTY_CHIPS = 6;          // recent parties offered as chips on the form
const GPN_RECENT_DAYS = 60;
const GPN_FIND_MAX = 8;
const GPN_OUT_PAGE = 50;
const GPN_SEARCH_MS = 120;

const _gpn = {
  landed: false, outMax: GPN_OUT_PAGE, outParty: '', outProcess: '', outOverdue: false,
  detailId: '', opener: null, findQ: '', findIdx: -1, findTimer: null,
  reuseTrip: '', lastTrip: '', lastDone: null, partyTouchedExp: false
};

function _gpnEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function _gpnSid(id) { return String(id == null ? '' : id).replace(/[^A-Za-z0-9_-]/g, ''); }
function _gpnMe() { try { return (typeof session !== 'undefined' && session && session.u) ? String(session.u).trim().toLowerCase() : ''; } catch (e) { return ''; } }
function _gpnPasses() { return (typeof allPasses !== 'undefined' && Array.isArray(allPasses)) ? allPasses : []; }
/* The number of passes on file, voided ones included: the "All passes" tab's count AND the list's "N matches of M" (js/gatepass.js _gpRegRender) both
   read it, so the tab and the list can never differ (a voided pass stays on the list, with its Void status, so it stays findable). */
function gpnAllCount() { return _gpnPasses().length; }
function _gpnReturns() { return (typeof allReturns !== 'undefined' && Array.isArray(allReturns)) ? allReturns : []; }
function _gpnToday() { return typeof gplTodayPkt === 'function' ? gplTodayPkt() : new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10); }
function _gpnT(fn, ms) { const t = setTimeout(fn, ms); if (t && typeof t === 'object' && typeof t.unref === 'function') t.unref(); return t; }

/* ── icons: local to this file (the Mood Boards precedent: js/shared.js _icon() is cross-track and none of these are wanted elsewhere).
   24x24 stroke paths, currentColor, aria-hidden. A button that shows ONLY an icon must carry aria-label and title. ─────────── */
const GPN_ICONS = {
  truck: '<path d="M2 6h11v9H2zM13 9h4l3 3v3h-7z"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="16.5" cy="17.5" r="1.8"/>',
  return: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4-2v-4z"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  printer: '<rect x="6" y="3" width="12" height="6"/><path d="M6 17H4a2 2 0 01-2-2v-3a2 2 0 012-2h16a2 2 0 012 2v3a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="7"/>',
  pencil: '<path d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M14 6l4 4"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  phone: '<path d="M6 3h4l2 5-2.5 1.5a11 11 0 005 5L16 12l5 2v4a2 2 0 01-2 2A16 16 0 014 5a2 2 0 012-2z"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  factory: '<path d="M3 21V9l6 4V9l6 4V5h6v16z"/><path d="M8 21v-4M13 21v-4"/>',
  history: '<path d="M3 12a9 9 0 109-9 9 9 0 00-7 3"/><path d="M3 4v5h5M12 8v4l3 2"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h8"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  scale: '<path d="M12 4v16M6 20h12M5 8l7-2 7 2"/><path d="M5 8l-3 7a3.5 3.5 0 006 0zM19 8l-3 7a3.5 3.5 0 006 0z"/>',
  ruler: '<rect x="2" y="8" width="20" height="8" rx="1"/><path d="M6 8v3M10 8v4M14 8v3M18 8v4"/>',
  shirt: '<path d="M8 3L3 6l2 4 3-1v12h8V9l3 1 2-4-5-3a4 4 0 01-8 0z"/>',
  roll: '<ellipse cx="7" cy="12" rx="4" ry="8"/><path d="M7 4h11a4 8 0 010 16H7"/>',
  wrench: '<path d="M14 6a4 4 0 005 5l-9 9a2.5 2.5 0 01-4-4z"/><path d="M14 6l3 3"/>',
  receipt: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M8 8h8M8 12h8"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4V7zM3 7l9 4 9-4M12 11v10"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><circle cx="17" cy="9" r="2.5"/><path d="M22 19c0-2.5-2-4.5-4.5-4.5"/>'
};
function gpnIcon(name, size) {
  const p = GPN_ICONS[name]; if (!p) return '';
  const s = size || 18;
  return '<svg class="gpn-ico" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
}
// A button with an icon and a word (the primary shape). An icon-only one must pass opts.label.
function _gpnBtn(icon, text, onclick, opts) {
  opts = opts || {};
  return '<button type="button" class="gpn-btn' + (opts.cls ? ' ' + opts.cls : '') + '"' + (opts.id ? ' id="' + opts.id + '"' : '') + ' onclick="' + onclick + '"' + (opts.label ? ' aria-label="' + _gpnEsc(opts.label) + '" title="' + _gpnEsc(opts.label) + '"' : '') + (opts.data ? ' ' + opts.data : '') + '>' + gpnIcon(icon, opts.size || 18) + (text ? '<span>' + _gpnEsc(text) + '</span>' : '') + '</button>';
}

/* ── the status of one pass, in words (pure; never stored). One function for the Out now chip, the find box, the detail. ──── */
function _gpnBack(p, back) { return typeof back === 'number' ? back : (typeof _gpReturnedSoFar === 'function' ? _gpReturnedSoFar(p.id) : 0); }
function gpnStatus(p, o) {
  o = o || {};
  const out = (key, label, tone, icon) => ({ key, label, tone, icon });
  if (!p) return out('missing', 'Not found', 'bad', 'alert');
  if (p.voided) return out('void', 'Void', 'bad', 'ban');
  if (p.cancelled) return out('cancelled', 'Cancelled', 'muted', 'ban');
  if (typeof _gpIsFabricIssue === 'function' && _gpIsFabricIssue(p) && !p.gpReason) return out('issue', 'To cutting', 'muted', 'roll');
  if (p.sale || p.gpReason === 'sale') return out('sale', 'Sale', 'muted', 'receipt');
  const sent = typeof _gpSentQtyForPass === 'function' ? _gpSentQtyForPass(p) : 0;
  const back = _gpnBack(p, o.back);
  const bs = (typeof _gpBackState === 'function') ? _gpBackState(p, back) : { full: false, over: false, back };
  if (p.closedShort) return out('closed-short', 'Closed short', 'muted', 'lock');
  if (p.expectReturn) {
    if (sent <= 0) return out('zero', 'Nothing to return', 'muted', 'check');
    if (bs.over) return out('overage', 'Over-returned', 'warn', 'alert');
    if (bs.full) return out('returned', 'Returned', 'good', 'check');
    const today = o.today || _gpnToday();
    const due = o.due != null ? o.due : (p.expectedBack || '');
    if (due && due < today) {
      const n = typeof gpcDaysBetween === 'function' ? gpcDaysBetween(due, today) : null;
      return Object.assign(out('overdue', 'Overdue' + (n ? ' ' + n + ' d' : ''), 'bad', 'alert'), { days: n });
    }
    if (back > 0) return out('partial', 'Partial', 'warn', 'return');
    return out('out', 'Out', 'neutral', 'truck');
  }
  const old = (typeof _gpLegacyBack === 'function') ? _gpLegacyBack(p.id) : 0;
  if (old > 0 && typeof _gpBackState === 'function' && _gpBackState(p, old).full) return out('returned-old', 'Returned (old record)', 'good', 'check');
  if (back > 0 && bs.full) return out('returned', 'Returned', 'good', 'check');   // every piece is back, so it stopped waiting
  return out('one-way', 'One way', 'muted', 'truck');
}
function gpnChipHtml(st) { return '<span class="gpn-chip gpn-' + _gpnEsc(st.tone) + '">' + gpnIcon(st.icon, 14) + '<span>' + _gpnEsc(st.label) + '</span></span>'; }

/* ── Out now: the passes waiting for a return (pure list; the SAME counting as the party page: gpcPassFacts) ──────────────── */
function _gpnPartySaved(key) { try { const L = (typeof _gpp !== 'undefined' && _gpp.parties) || []; return L.find(x => x && x.key === key) || null; } catch (e) { return null; } }
function gpnProcessOf(p) {
  const kind = typeof vgpKindOf === 'function' ? vgpKindOf(p) : '';   // the pass of a PO says its job, whatever words are in the settings
  if (kind) return kind === 'dye' ? 'dyeing' : kind;
  const hay = (String(p.processKind || '') + ' ' + String(p.purpose || '')).toLowerCase();
  if (!hay.trim()) return '';
  let list = ['dyeing', 'embroidery', 'washing', 'stitching', 'finishing', 'knitting', 'printing', 'sublimation', 'repair'];
  try { if (typeof gppSettings === 'function') { const pl = gppSettings().purposes; if (Array.isArray(pl) && pl.length) list = pl.filter(x => x !== 'other'); } } catch (e) { }
  const pk = String(p.processKind || '').toLowerCase();
  if (pk && list.indexOf(pk) >= 0) return pk;
  for (let i = 0; i < list.length; i++) { const stem = list[i].replace(/(ing|ery|ment)$/, '').slice(0, 4); if (stem.length >= 3 && hay.indexOf(stem) >= 0) return list[i]; }
  return '';
}
function gpnOutList(opts) {
  opts = opts || {};
  const passes = opts.passes || _gpnPasses(), returns = opts.returns || _gpnReturns();
  const today = opts.today || _gpnToday();
  let set = { expectedBackDays: 21 };
  try { if (typeof gppSettings === 'function') set = gppSettings(); } catch (e) { }
  let ad = null;
  try {
    if (typeof _gpcDefaultAdapter === 'function') ad = Object.assign(_gpcDefaultAdapter(returns), (typeof _gppAdapter === 'function' ? _gppAdapter() : {}));
  } catch (e) { ad = null; }
  const parties = (typeof _gpp !== 'undefined' && _gpp.parties) || [];
  const rows = [];
  passes.forEach(p => {
    if (!p || p.voided || p.cancelled || !p.expectReturn) return;
    if (typeof gpcIsIssue === 'function' && gpcIsIssue(p)) return;
    let key = '', f;
    try { key = typeof gpcPartyOf === 'function' ? gpcPartyOf(p, parties, null) : ''; } catch (e) { key = ''; }
    const rec = key ? _gpnPartySaved(key) : null;
    const days = rec && Number.isInteger(rec.expectedBackDays) ? rec.expectedBackDays : set.expectedBackDays;
    try { f = (ad && typeof gpcPassFacts === 'function') ? gpcPassFacts(p, ad, { today, days }) : null; } catch (e) { f = null; }
    if (!f) {   // gp-core not loaded: the old counting
      const outst = typeof _gpIsOutstanding === 'function' ? _gpIsOutstanding(p) : false;
      f = { id: p.id, sent: 0, back: 0, left: 0, unit: p.qtyUnit || 'pcs', live: true, outstanding: outst, overdue: outst && typeof _gpIsOverdue === 'function' ? _gpIsOverdue(p) : false, due: p.expectedBack || '', ageDays: null };
    }
    if (!f.outstanding) return;
    const st = gpnStatus(p, { today, due: f.due, back: f.back });
    rows.push({ p, f, key, st, process: gpnProcessOf(p) });
  });
  const rank = r => r.st.key === 'overdue' ? 0 : (r.st.key === 'partial' ? 1 : 2);
  rows.sort((a, b) => (rank(a) - rank(b)) || (rank(a) === 0 ? String(a.f.due).localeCompare(String(b.f.due)) : String(a.p.date || '').localeCompare(String(b.p.date || ''))) || String(a.p.id).localeCompare(String(b.p.id)));
  return rows;
}
function gpnOutFilter(rows, o) {
  o = o || {};
  return rows.filter(r => (!o.party || r.key === o.party) && (!o.process || r.process === o.process) && (!o.overdueOnly || r.st.key === 'overdue'));
}
function gpnOutTotals(rows) {
  const m = {}; rows.forEach(r => { const u = r.f.unit; m[u] = +(((m[u] || 0) + (+r.f.left || 0)).toFixed(2)); });
  return m;
}
function _gpnUnitText(m) { return typeof gpcUnitText === 'function' ? gpcUnitText(m) : JSON.stringify(m); }
function _gpnPartyName(p) { return (typeof gpcRawName === 'function' ? gpcRawName(p) : p.dest) || '—'; }

function _gpnLoadState() {
  // 'loading' | 'error' | 'ok'. Never claims "nothing out" before the read finished (the Store lesson).
  try {
    if (typeof gplPassState === 'function') return gplPassState();
    const failed = (typeof _gpLoadFailedNames === 'function') ? _gpLoadFailedNames(['gatepasses', 'returns']) : [];
    if (failed.length) return { state: 'error', names: failed };
    if (typeof _posLoadFailed !== 'undefined' && (_posLoadFailed === null || _posLoadFailed === undefined)) return { state: 'loading', names: [] };
  } catch (e) { }
  return { state: 'ok', names: [] };
}
function gpnOutRowHtml(r) {
  const p = r.p, f = r.f, sid = _gpnSid(p.id);
  const pct = f.sent > 0 ? Math.min(100, Math.round(f.back / f.sent * 100)) : 0;
  const bits = [];
  if (f.ageDays != null) bits.push(f.ageDays + ' d out');
  if (f.due) bits.push('due ' + f.due);
  const party = typeof gppDestHtml === 'function' ? gppDestHtml(_gpnPartyName(p), p) : _gpnEsc(_gpnPartyName(p));
  return '<div class="gpn-card gpn-out-' + _gpnEsc(r.st.key) + '" data-id="' + _gpnEsc(p.id) + '">'
    + '<button type="button" class="gpn-card-main" onclick="window.gpnOpen(\'' + sid + '\')" aria-label="Open ' + _gpnEsc(p.id) + ' details">'
    + '<span class="gpn-card-top"><span class="gpn-id">' + _gpnEsc(p.id) + '</span>' + gpnChipHtml(r.st) + '</span>'
    + '<span class="gpn-card-title">' + _gpnEsc(p.article || '—') + (p.spec ? ' <span class="gpn-dim">· ' + _gpnEsc(p.spec) + '</span>' : '') + '</span>'
    + '<span class="gpn-card-meta">' + _gpnEsc(p.date || '') + (bits.length ? ' · ' + _gpnEsc(bits.join(' · ')) : '') + '</span>'
    + '<span class="gpn-card-qty"><span>sent <b>' + _gpnEsc(f.sent) + ' ' + _gpnEsc(f.unit) + '</b></span><span>back <b>' + _gpnEsc(f.back) + '</b></span><span>left <b class="gpn-left">' + _gpnEsc(f.left) + ' ' + _gpnEsc(f.unit) + '</b></span></span>'
    + '<span class="gpn-bar" aria-hidden="true"><span style="width:' + pct + '%"></span></span></button>'
    + '<div class="gpn-card-foot"><span class="gpn-party">' + gpnIcon('factory', 15) + '<span>' + party + '</span></span>'
    + _gpnBtn('return', 'Record return', 'window.gpnRecordReturn(\'' + sid + '\')', { cls: 'gpn-primary' }) + '</div></div>';
}
function gpnOutBodyHtml() {
  const ls = _gpnLoadState();
  if (ls.state === 'error') return typeof _gpLoadErrorHtml === 'function' ? _gpLoadErrorHtml(ls.names) : '<div class="gpn-alert" role="alert">Could not read ' + _gpnEsc(ls.names.join(' and ')) + '.</div>';
  if (ls.state === 'loading') return '<div class="gpn-note" role="status">Loading gate passes…</div>';
  const all = gpnOutList();
  const rows = gpnOutFilter(all, { party: _gpn.outParty, process: _gpn.outProcess, overdueOnly: _gpn.outOverdue });
  const overdue = all.filter(r => r.st.key === 'overdue').length;
  // chips: most-out parties and the processes present
  const byParty = {}, names = {};
  all.forEach(r => { if (!r.key) return; byParty[r.key] = (byParty[r.key] || 0) + 1; const nm = _gpnPartyName(r.p); (names[r.key] = names[r.key] || {})[nm] = (names[r.key][nm] || 0) + 1; });
  const partyLabel = k => { const rec = _gpnPartySaved(k); if (rec && rec.name) return rec.name; const m = names[k] || {}; return Object.keys(m).sort((a, b) => m[b] - m[a])[0] || k; };
  const pk = Object.keys(byParty).sort((a, b) => byParty[b] - byParty[a]).slice(0, 8);
  const procs = {}; all.forEach(r => { if (r.process) procs[r.process] = (procs[r.process] || 0) + 1; });
  const chip = (on, label, fn) => '<button type="button" class="gpn-fchip' + (on ? ' on' : '') + '" aria-pressed="' + (on ? 'true' : 'false') + '" onclick="' + fn + '">' + _gpnEsc(label) + '</button>';
  let h = '<div class="gpn-summary"><div class="gpn-sum-main"><span class="gpn-sum-n">' + all.length + '</span> pass' + (all.length === 1 ? '' : 'es') + ' out · '
    + _gpnEsc(_gpnUnitText(gpnOutTotals(all))) + ' still to come back</div>'
    + (overdue ? '<div class="gpn-sum-bad">' + gpnIcon('alert', 16) + '<span>' + overdue + ' overdue</span></div>' : '') + '</div>';
  if (all.length) {
    h += '<div class="gpn-fchips" role="group" aria-label="Filter what is out">'
      + chip(!_gpn.outParty && !_gpn.outProcess && !_gpn.outOverdue, 'Everything', 'window.gpnOutSet(\'all\',\'\')')
      + (overdue ? chip(_gpn.outOverdue, 'Overdue only', 'window.gpnOutSet(\'overdue\',\'\')') : '')
      + pk.map(k => chip(_gpn.outParty === k, partyLabel(k) + ' (' + byParty[k] + ')', 'window.gpnOutSet(\'party\',\'' + _gpnSid(k) + '\')')).join('')
      + Object.keys(procs).map(k => chip(_gpn.outProcess === k, k + ' (' + procs[k] + ')', 'window.gpnOutSet(\'process\',\'' + _gpnSid(k) + '\')')).join('') + '</div>';
  }
  if (!all.length) return h + '<div class="gpn-empty">Nothing is out. Every pass that expects a return is back.</div>';
  if (!rows.length) return h + '<div class="gpn-empty">No pass matches these filters.</div>';
  h += '<div class="gpn-list">' + rows.slice(0, _gpn.outMax).map(gpnOutRowHtml).join('') + '</div>';
  if (rows.length > _gpn.outMax) h += '<div class="gpn-more"><button type="button" class="gpn-btn" onclick="window.gpnOutMore()"><span>Show more (' + (rows.length - _gpn.outMax) + ' more of ' + rows.length + ')</span></button></div>';
  return h;
}
function gpnRenderOut(host) {
  const el = host || document.getElementById('gp-tab-content'); if (!el) return;
  el.innerHTML = '<div class="gpn-wrap"><div class="gpn-sect-head"><h2 class="gpn-h2">Out now</h2><div class="gpn-sub">Passes waiting for a return. Overdue first.</div></div><div id="gpn-out-body">' + gpnOutBodyHtml() + '</div></div><div class="gpn-pad"></div>';
}
function gpnPaintOut() { const b = document.getElementById('gpn-out-body'); if (b) b.innerHTML = gpnOutBodyHtml(); }
window.gpnOutSet = function (k, v) {
  if (k === 'all') { _gpn.outParty = ''; _gpn.outProcess = ''; _gpn.outOverdue = false; }
  else if (k === 'overdue') _gpn.outOverdue = !_gpn.outOverdue;
  else if (k === 'party') _gpn.outParty = _gpn.outParty === v ? '' : v;
  else if (k === 'process') _gpn.outProcess = _gpn.outProcess === v ? '' : v;
  _gpn.outMax = GPN_OUT_PAGE; gpnPaintOut();
};
window.gpnOutMore = function () { _gpn.outMax += GPN_OUT_PAGE; gpnPaintOut(); };
// Record return: the existing Returns tab form for that pass (Stage 4 writer). One tap from the row.
window.gpnRecordReturn = function (id) {
  try { _gpnCloseDrawer(true); if (typeof window.switchGPTab === 'function') window.switchGPTab('returns'); if (typeof window.gpPickReturn === 'function') window.gpPickReturn(id); } catch (e) { /* silent */ }
};

/* ── the page shell ──────────────────────────────────────────────────────────────────────────────────────────────────────── */
function _gpnTabsHtml() {
  const tab = (id, icon, label, extra) => '<button type="button" class="gp-tab gpn-tab" id="gptab-' + id + '" onclick="window.switchGPTab(\'' + id + '\')">' + gpnIcon(icon, 17) + '<span>' + label + '</span>' + (extra || '') + '</button>';
  return '<div class="gp-tabs gpn-tabs" aria-label="Gate pass sections">'
    + tab('out', 'truck', 'Out now', '<span class="gpn-count" id="gpn-count-out"></span>')
    + tab('outward', 'plus', 'New pass')
    + tab('returns', 'return', 'Returns')
    + tab('registry', 'list', 'All passes', '<span class="gpn-count gpn-count-quiet" id="gpn-count-all"></span>')
    + (typeof gppRenderTab === 'function' ? tab('parties', 'factory', 'Parties') : '')
    // Stage 8 (js/gp-reports.js): the Reports tab, shown only to Abbas, Mustafa, Afnan and Ammar (gprTabButton decides).
    + (typeof gprTabButton === 'function' ? gprTabButton().replace('class="gp-tab"', 'class="gp-tab gpn-tab"') : '') + '</div>';
}
function gpnPage() {
  if (typeof gppBoot === 'function') gppBoot();
  _gpn.outMax = GPN_OUT_PAGE;
  // Landing is Out now (owner decision), every time the page is opened. A #gp= link opens the pass on top of it.
  try { gpActiveTab = 'out'; } catch (e) { }
  const canSettings = (typeof gppCanLookSettings === 'function') && gppCanLookSettings();
  return '<div class="page-head"><div class="page-title">Gate Pass</div>'
    + '<div class="gpn-head-actions">' + _gpnBtn('plus', 'New pass', 'window.gpnNewPass()', { cls: 'gpn-primary', id: 'gpn-new-btn' })
    + (canSettings ? _gpnBtn('gear', 'Settings', 'window.gpnSettings()', { id: 'gpn-settings-btn' }) : '') + '</div>'
    + '<div id="gp-fresh" class="gpl-fresh">' + (typeof gplStripHtml === 'function' ? gplStripHtml() : '') + '</div></div><div id="gp-unposted"></div>'
    + '<div class="gpn-find" id="gpn-find-wrap"><label class="gpn-find-label" for="gpn-find">Find a pass</label><div class="gpn-find-box">' + gpnIcon('search', 18)
    + '<input id="gpn-find" type="search" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="gpn-find-res" placeholder="GP number, party, article, PO, roll" oninput="window.gpnFindInput(this.value)" onkeydown="window.gpnFindKey(event)" onfocus="window.gpnFindInput(this.value)"></div>'
    + '<div id="gpn-find-res" class="gpn-find-res" role="listbox" aria-label="Matching passes" style="display:none"></div></div>'
    + '<div id="gp-pending-approvals">' + (typeof _renderGPPendingApprovals === 'function' ? _renderGPPendingApprovals() : '') + '</div>'
    + _gpnTabsHtml()
    + '<div id="gp-tab-content"><div id="gp-pane-outward" class="gp-pane" style="display:none"></div><div id="gp-pane-returns" class="gp-pane" style="display:none"></div><div id="gp-pane-registry" class="gp-pane" style="display:none"></div><div id="gp-pane-other" class="gp-pane"></div></div>';
}
window.gpnNewPass = function () { try { _gpnCloseDrawer(true); window.switchGPTab('outward'); const a = document.getElementById('gp-article'); if (a && a.scrollIntoView) a.scrollIntoView({ block: 'nearest' }); } catch (e) { } };
window.gpnSettings = function () {
  try { _gpnCloseDrawer(true); window.switchGPTab('parties'); if (typeof window.gppOpenSettings === 'function') window.gppOpenSettings(); } catch (e) { }
};
function gpnPaintTabs() {
  try {
    const ls = _gpnLoadState();
    const c = document.getElementById('gpn-count-out');
    if (c) {
      if (ls.state !== 'ok') { c.textContent = ''; c.className = 'gpn-count'; }
      else {
        const rows = gpnOutList(), od = rows.filter(r => r.st.key === 'overdue').length;
        c.textContent = rows.length ? String(rows.length) : '';
        c.className = 'gpn-count' + (od ? ' gpn-count-bad' : '');
        c.setAttribute('aria-label', rows.length + ' out' + (od ? ', ' + od + ' overdue' : ''));
      }
    }
    const a = document.getElementById('gpn-count-all');
    if (a) a.textContent = (ls.state === 'ok' && gpnAllCount()) ? String(gpnAllCount()) : '';
  } catch (e) { /* silent */ }
}
// Called by js/gp-load.js (after a background read) and by js/gatepass.js (after a manage action).
function gpnRepaintAll() {
  try {
    gpnPaintTabs();
    if (typeof gpActiveTab !== 'undefined' && gpActiveTab === 'out') gpnPaintOut();
    if (_gpn.detailId) gpnPaintDetail();
  } catch (e) { console.warn('[gpnRepaintAll]', e); }
}
function gpnTabShown(tab) { gpnPaintTabs(); }

/* ── the find box ────────────────────────────────────────────────────────────────────────────────────────────────────────── */
function _gpnNorm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[\s\-_]+/g, ''); }
function gpnFind(q, opts) {
  opts = opts || {};
  const n = _gpnNorm(q); if (!n) return { passes: [], parties: [], total: 0, more: 0 };
  const digits = /^\d+$/.test(n), bare = n.replace(/^gp/, '');
  const hits = [];
  _gpnPasses().forEach(p => {
    if (!p) return;
    const id = _gpnNorm(p.id), idDigits = id.replace(/^gp0*/, '');
    let score = 0, why = '';
    if (id === n || (/^(?:gp)?\d+$/.test(n) && idDigits === bare.replace(/^0+/, ''))) { score = 100; why = 'GP number'; }
    else if (id.indexOf(n) === 0 || (bare && /^\d+$/.test(bare) && idDigits.indexOf(bare.replace(/^0+/, '')) === 0 && !digits) || (digits && idDigits.indexOf(n.replace(/^0+/, '')) === 0)) { score = 80; why = 'GP number'; }
    if (!score) {
      const rolls = [].concat(Array.isArray(p.rollCodes) ? p.rollCodes : [], Array.isArray(p.ribRollCodes) ? p.ribRollCodes : []);
      const rc = rolls.find(c => _gpnNorm(c) === n); if (rc) { score = 70; why = 'Roll code ' + rc; }
      else if (p.poId && (_gpnNorm(p.poId) === n || _gpnNorm(p.poId).replace(/^po/, '') === n.replace(/^po/, ''))) { score = 70; why = 'PO ' + p.poId; }
      else {
        const rc2 = n.length >= 3 ? rolls.find(c => _gpnNorm(c).indexOf(n) >= 0) : null;
        if (rc2) { score = 45; why = 'Roll code ' + rc2; }
        else {
          const fields = [['Article', p.article], ['Specification', p.spec], ['Party', p.dest], ['Party', p.sourceVendor], ['Person', p.name], ['Purpose', p.purpose], ['PO', p.poId], ['Customer', p.sale && p.sale.customer], ['Trip', p.tripId]];
          const hit = fields.find(f => f[1] && _gpnNorm(f[1]).indexOf(n) >= 0);
          if (hit && n.length >= 2) { score = hit[0] === 'Party' ? 50 : 40; why = hit[0]; }
        }
      }
    }
    if (score) hits.push({ p, score, why });
  });
  hits.sort((a, b) => (b.score - a.score) || ((b.p.ts || 0) - (a.p.ts || 0)));
  const passes = hits.slice(0, opts.max || GPN_FIND_MAX).map(h => {
    const st = gpnStatus(h.p);
    let reason = '';
    if (typeof gpWhyNotOutstanding === 'function' && !h.p.voided) {
      const w = gpWhyNotOutstanding(h.p);
      if (w.canTrack) reason = w.text;
    }
    return { p: h.p, why: h.why, st, reason, canTrack: !!reason };
  });
  let parties = [];
  try {
    if (typeof gppDirectory === 'function' && n.length >= 2) {
      const dir = gppDirectory();
      parties = dir.list.filter(e => e.kind !== 'customer' || true).filter(e => _gpnNorm(e.name).indexOf(n) >= 0 || _gpnNorm(e.key).indexOf(n) >= 0 || ((e.record && e.record.aliases) || []).some(a => _gpnNorm(a).indexOf(n) >= 0)).slice(0, 3)
        .map(e => ({ key: e.key, name: e.name, out: e.outstandingCount || 0, overdue: e.overdueCount || 0 }));
    }
  } catch (e) { parties = []; }
  return { passes, parties, total: hits.length, more: Math.max(0, hits.length - passes.length) };
}
function gpnFindHtml(q) {
  const r = gpnFind(q);
  if (!r.passes.length && !r.parties.length) return '<div class="gpn-find-none" role="status">Nothing found for “' + _gpnEsc(String(q).trim()) + '”. Try the GP number, the party, the article, the PO or a roll code.</div>';
  const canManage = typeof _gpCanManage === 'function' && _gpCanManage();
  let h = r.passes.map((x, i) => '<button type="button" class="gpn-find-row" role="option" id="gpn-find-opt-' + i + '" aria-selected="false" data-id="' + _gpnEsc(x.p.id) + '" onclick="window.gpnOpen(this.getAttribute(\'data-id\'));window.gpnFindClear()">'
    + '<span class="gpn-find-top"><span class="gpn-id">' + _gpnEsc(x.p.id) + '</span>' + gpnChipHtml(x.st) + '<span class="gpn-dim">' + _gpnEsc(x.why) + '</span></span>'
    + '<span class="gpn-find-title">' + _gpnEsc(x.p.article || '—') + ' <span class="gpn-dim">· ' + _gpnEsc(_gpnPartyName(x.p)) + ' · ' + _gpnEsc(x.p.date || '') + '</span></span>'
    + (x.canTrack ? '<span class="gpn-find-why">' + _gpnEsc(x.reason) + ' ' + (canManage ? 'Open it to turn tracking on.' : 'Ask Afnan, Ammar, Mustafa or Abbas to track it.') + '</span>' : '') + '</button>').join('');
  if (r.more) h += '<div class="gpn-find-more">' + r.more + ' more match: type more to narrow it down, or use All passes.</div>';
  h += r.parties.map(e => '<button type="button" class="gpn-find-row gpn-find-party" role="option" data-key="' + _gpnEsc(e.key) + '" onclick="window.gpnOpenParty(this.getAttribute(\'data-key\'))"><span class="gpn-find-top">' + gpnIcon('factory', 15) + '<span class="gpn-find-title">' + _gpnEsc(e.name) + '</span></span><span class="gpn-dim">Party · ' + (e.out ? e.out + ' out' + (e.overdue ? ', ' + e.overdue + ' overdue' : '') : 'nothing out') + '</span></button>').join('');
  return h;
}
function _gpnFindPaint() {
  const res = document.getElementById('gpn-find-res'), inp = document.getElementById('gpn-find'); if (!res) return;
  const q = _gpn.findQ;
  if (!String(q).trim()) { res.style.display = 'none'; res.innerHTML = ''; if (inp) inp.setAttribute('aria-expanded', 'false'); return; }
  res.innerHTML = gpnFindHtml(q); res.style.display = 'block'; _gpn.findIdx = -1;
  if (inp) inp.setAttribute('aria-expanded', 'true');
}
window.gpnFindInput = function (v) {
  _gpn.findQ = String(v == null ? '' : v);
  clearTimeout(_gpn.findTimer);
  _gpn.findTimer = _gpnT(_gpnFindPaint, GPN_SEARCH_MS);
};
window.gpnFindClear = function () {
  _gpn.findQ = ''; const i = document.getElementById('gpn-find'); if (i) i.value = ''; _gpnFindPaint();
};
window.gpnFindKey = function (ev) {
  if (!ev) return;
  const res = document.getElementById('gpn-find-res');
  const opts = res ? Array.prototype.slice.call(res.querySelectorAll ? res.querySelectorAll('.gpn-find-row') : []) : [];
  if (ev.key === 'Escape') { window.gpnFindClear(); return; }
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    if (!opts.length) return; ev.preventDefault && ev.preventDefault();
    _gpn.findIdx = (_gpn.findIdx + (ev.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
    opts.forEach((o, i) => o.setAttribute('aria-selected', i === _gpn.findIdx ? 'true' : 'false'));
    const o = opts[_gpn.findIdx]; if (o && o.scrollIntoView) o.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (ev.key === 'Enter') {
    clearTimeout(_gpn.findTimer); _gpn.findQ = String((document.getElementById('gpn-find') || {}).value || ''); _gpnFindPaint();
    const r = gpnFind(_gpn.findQ);
    const pick = _gpn.findIdx >= 0 ? null : r.passes[0];
    if (_gpn.findIdx >= 0) { const o = opts[_gpn.findIdx]; if (o && o.click) o.click(); return; }
    if (pick) { ev.preventDefault && ev.preventDefault(); window.gpnOpen(pick.p.id); window.gpnFindClear(); }
    else if (r.parties[0]) { ev.preventDefault && ev.preventDefault(); window.gpnOpenParty(r.parties[0].key); }
  }
};
window.gpnOpenParty = function (key) { try { window.gpnFindClear(); _gpnCloseDrawer(true); if (typeof window.gppOpen === 'function') window.gppOpen(key); } catch (e) { } };
// "/" focuses the find box (not while typing in a field; not on another page).
function _gpnSlash(ev) {
  try {
    if (!ev || ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (typeof currentPage !== 'undefined' && currentPage !== 'gatepass') return;
    const t = ev.target, tag = t && t.tagName ? String(t.tagName).toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
    const i = document.getElementById('gpn-find'); if (!i) return;
    ev.preventDefault && ev.preventDefault(); i.focus();
  } catch (e) { }
}

/* ── the pass detail ─────────────────────────────────────────────────────────────────────────────────────────────────────── */
const GPN_TYPE_NAME = { fabric: 'Fabric', item: 'Item / asset', garments: 'Garments' };
// label, section. EVERY key a pass is known to carry is listed; a key not here is shown under "Other recorded fields".
const GPN_FIELDS = [
  ['gpType', 'Type', 'about'], ['gpReason', 'Reason', 'about'], ['article', 'Article', 'about'], ['articleName', 'Article name', 'about'], ['articleCode', 'Article code', 'about'], ['spec', 'Specification', 'about'],
  ['dest', 'Party / destination', 'about'], ['partyId', 'Party key', 'about'], ['sourceVendor', 'Vendor to return to', 'about'], ['purpose', 'Purpose', 'about'], ['processKind', 'Process', 'about'], ['poId', 'PO', 'about'], ['tripId', 'Trip', 'about'],
  ['date', 'Date', 'when'], ['time', 'Time', 'when'], ['ts', 'Recorded at', 'when'], ['name', 'Person', 'when'], ['issuer', 'Issued by', 'when'], ['issuerU', 'Issuer login', 'when'],
  ['expectReturn', 'Waiting for a return', 'when'], ['willComeBack', 'Will come back (answered)', 'when'], ['expectedBack', 'Expected back by', 'when'],
  ['totalUnits', 'Total units', 'qty'], ['totalBundles', 'Total bundles', 'qty'], ['boras', 'Boras', 'qty'], ['totalWeight', 'Total weight', 'qty'], ['totalLength', 'Total length', 'qty'], ['qtyUnit', 'Unit', 'qty'],
  ['fabricType', 'Fabric', 'qty'], ['fabricGsm', 'GSM', 'qty'], ['fabricColor', 'Colour', 'qty'], ['fabricQty', 'Fabric quantity', 'qty'], ['fabricUnit', 'Fabric unit', 'qty'], ['fabricUsed', 'Fabric used', 'qty'], ['fabricCount', 'Fabrics', 'qty'], ['rollsCount', 'Rolls', 'qty'],
  ['rollCodes', 'Roll codes', 'qty'], ['ribRollCodes', 'Rib roll codes', 'qty'], ['partialRolls', 'Part rolls', 'qty'], ['partialCount', 'Part roll count', 'qty'], ['fabrics', 'Fabrics in this issue', 'qty'], ['sizeBreakdown', 'Cut by size', 'qty'], ['cutQty', 'Cut quantity', 'qty'], ['plannedQty', 'Planned quantity', 'qty'],
  ['avgConsumption', 'Average consumption', 'qty'], ['consumptionUnit', 'Consumption unit', 'qty'], ['cutMaster', 'Cutting master', 'qty'], ['inventoryKey', 'Stock row', 'qty'],
  ['ribType', 'Rib', 'qty'], ['ribGsm', 'Rib GSM', 'qty'], ['ribColor', 'Rib colour', 'qty'], ['ribWeight', 'Rib weight', 'qty'], ['ribRolls', 'Rib rolls', 'qty'],
  ['vehicleNo', 'Vehicle', 'transport'], ['carrierName', 'Carrier / driver', 'transport'], ['receiverName', 'Receiver', 'transport'], ['notes', 'Notes (printed as Remarks)', 'transport'], ['remarks', 'Remarks', 'transport'],
  ['sale', 'Sale', 'sale'], ['cashLedgerId', 'Store Accounts entry', 'sale'],
  ['returnedQty', 'Returned so far', 'track'], ['returnStatus', 'Return status', 'track'], ['returnIds', 'Return numbers', 'track'], ['closedAt', 'Closed at', 'track'], ['closedShort', 'Closed short', 'track'], ['closedBy', 'Closed by (login)', 'track'], ['closedByName', 'Closed by', 'track'], ['closeReason', 'Close reason', 'track'],
  ['trackedAt', 'Tracking turned on at', 'track'], ['trackedBy', 'Tracking turned on by', 'track'], ['trackedByName', 'Tracking turned on by (name)', 'track'], ['reopenedAt', 'Reopened at', 'track'], ['reopenedBy', 'Reopened by', 'track'], ['reopenReason', 'Reopen reason', 'track'],
  ['cancelled', 'Cancelled', 'track'], ['voided', 'Void', 'track'], ['rev', 'Revision', 'track'], ['v', 'Schema version', 'track']
];
const GPN_INTERNAL = ['id', 'items', 'assetItems', 'log'];   // drawn in their own blocks, never in the grid or "Other"
const GPN_TIME_KEYS = ['ts', 'closedAt', 'trackedAt', 'reopenedAt'];
const GPN_SECTIONS = [['about', 'The pass'], ['when', 'Dates and people'], ['qty', 'Quantity'], ['transport', 'Transport and notes'], ['sale', 'Sale'], ['track', 'Return tracking']];
function _gpnAt(ms) {
  const n = +ms; if (!isFinite(n) || n <= 0) return String(ms);
  return (typeof gplDayOfMs === 'function' ? gplDayOfMs(n) : new Date(n + 5 * 3600000).toISOString().slice(0, 10)) + (typeof gplTimePkt === 'function' ? ' ' + gplTimePkt(n) : '');
}
function gpnValText(v, key) {
  if (v === null || v === undefined || v === '') return '';
  if (GPN_TIME_KEYS.indexOf(key) >= 0 && typeof v === 'number') return _gpnAt(v);
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number' || typeof v === 'string') return String(v);
  if (Array.isArray(v)) {
    if (!v.length) return '';
    if (v.every(x => x === null || typeof x !== 'object')) return v.map(String).join(', ');
    return v.map(x => gpnValText(x, '')).join('\n');
  }
  if (typeof v === 'object') {
    return Object.keys(v).filter(k => v[k] !== null && v[k] !== undefined && v[k] !== '').map(k => {
      const x = v[k];
      return k + ': ' + (GPN_TIME_KEYS.indexOf(k) >= 0 || k === 'at' ? (typeof x === 'number' ? _gpnAt(x) : String(x)) : (typeof x === 'object' ? gpnValText(x, k).replace(/\n/g, '; ') : String(x)));
    }).join(' · ');
  }
  return String(v);
}
// Pure: every stored key of a pass sorted into sections, and the keys the app does not know.
function gpnDetailFields(p) {
  const known = {}; GPN_FIELDS.forEach(f => { known[f[0]] = f; });
  const sections = {}; GPN_SECTIONS.forEach(s => { sections[s[0]] = []; });
  GPN_FIELDS.forEach(f => {
    if (!Object.prototype.hasOwnProperty.call(p, f[0])) return;
    let text = gpnValText(p[f[0]], f[0]);
    if (f[0] === 'gpType') text = (GPN_TYPE_NAME[p.gpType] || String(p.gpType));
    if (f[0] === 'gpReason' && typeof GP_REASON_LABEL !== 'undefined') text = GP_REASON_LABEL[p.gpReason] || String(p.gpReason);
    if (text === '' && p[f[0]] !== 0 && p[f[0]] !== false) return;
    sections[f[2]].push({ key: f[0], label: f[1], text });
  });
  const other = Object.keys(p).filter(k => !known[k] && GPN_INTERNAL.indexOf(k) < 0 && p[k] !== undefined).map(k => ({ key: k, label: k, text: gpnValText(p[k], k) }));
  return { sections, other };
}
function _gpnFactHtml(f) {
  const multi = f.text.indexOf('\n') >= 0 || f.text.length > 90;
  return '<div class="gpn-fact' + (multi ? ' gpn-fact-wide' : '') + '"><div class="gpn-fact-l">' + _gpnEsc(f.label) + '</div><div class="gpn-fact-v">' + _gpnEsc(f.text).replace(/\n/g, '<br>') + '</div></div>';
}
function _gpnItemsHtml(p) {
  let h = '';
  const unit = typeof gpcUnitLabel === 'function' ? gpcUnitLabel(p) : (p.qtyUnit || 'pcs');
  if (Array.isArray(p.items) && p.items.length && p.items.some(i => i && (i.size !== undefined || i.units !== undefined || i.qty !== undefined))) {
    h += '<div class="gpn-table-wrap"><table class="gpn-table"><thead><tr><th scope="col">Size / line</th><th scope="col">Bundles</th><th scope="col" class="gpn-num">Quantity (' + _gpnEsc(unit) + ')</th></tr></thead><tbody>'
      + p.items.map(i => '<tr><th scope="row">' + _gpnEsc(i.size || i.name || '—') + '</th><td>' + _gpnEsc(Array.isArray(i.bundles) && i.bundles.length ? i.bundles.join(' - ') + ' (' + (i.bundleCount || i.bundles.length) + ')' : (i.bundleCount || '')) + '</td><td class="gpn-num">' + _gpnEsc(i.units != null ? i.units : (i.qty != null ? i.qty : '')) + '</td></tr>').join('') + '</tbody></table></div>';
  }
  if (Array.isArray(p.assetItems) && p.assetItems.length) {
    h += '<div class="gpn-table-wrap"><table class="gpn-table"><thead><tr><th scope="col">Item</th><th scope="col" class="gpn-num">Qty</th><th scope="col">Returnable</th></tr></thead><tbody>'
      + p.assetItems.map(i => '<tr><th scope="row">' + _gpnEsc(i.name || '—') + '</th><td class="gpn-num">' + _gpnEsc(i.qty) + '</td><td>' + (i.returnable ? 'Yes' : 'No') + '</td></tr>').join('') + '</tbody></table></div>';
  }
  return h;
}
function _gpnReturnsHtml(p) {
  const rs = _gpnReturns().filter(r => r && r.gpNum === p.id).sort((a, b) => (a.ts || 0) - (b.ts || 0));
  if (!rs.length) return '<div class="gpn-dim">No return recorded yet.</div>';
  return rs.map(r => {
    const v = typeof _gpRetIsVoid === 'function' && _gpRetIsVoid(r), lg = typeof _gpRetIsLegacy === 'function' && _gpRetIsLegacy(r);
    return '<div class="gpn-line' + (v ? ' gpn-struck' : '') + '"><span class="gpn-id">' + _gpnEsc(r.id) + '</span><span>' + _gpnEsc(r.date || '') + ' · ' + _gpnEsc(r.receivedBy || '—') + '</span><span class="gpn-qty-pos">+' + _gpnEsc(r.returnedQty) + ' ' + _gpnEsc(r.unit ? _gpRetUnitLabel(r) : '') + '</span>'
      + (v ? '<span class="gpn-chip gpn-bad"><span>Voided</span></span>' : '') + (lg && !v ? '<span class="gpn-chip gpn-muted"><span>Old entry, not counted</span></span>' : '') + (r.notes ? '<span class="gpn-dim">' + _gpnEsc(r.notes) + '</span>' : '') + '</div>';
  }).join('');
}
// The timeline: issue, every return, every log row, oldest first. Pure (returns rows).
function gpnTimeline(p) {
  const ev = [];
  if (p.ts) ev.push({ at: p.ts, who: p.issuer || p.name || '', act: 'Issued', note: '' });
  _gpnReturns().filter(r => r && r.gpNum === p.id).forEach(r => ev.push({ at: r.ts || 0, who: r.receivedBy || '', act: (r.voided ? 'Return voided ' : 'Return ') + (r.id || ''), note: '+' + r.returnedQty + ' ' + (r.unit ? _gpRetUnitLabel(r) : '') + (r.notes ? ' · ' + r.notes : '') }));
  (Array.isArray(p.log) ? p.log : []).forEach(l => { if (!l) return; ev.push({ at: l.at || 0, who: l.byName || l.by || '', act: l.act || l.action || 'Change', note: (l.note || l.reason || '') + (l.damaged != null && l.missing != null ? ' (damaged ' + l.damaged + ', missing ' + l.missing + ')' : '') + (Array.isArray(l.changes) && l.changes.length ? ' [' + l.changes.map(c => (c.f || c.field) + ': ' + gpnValText(c.from, '') + ' to ' + gpnValText(c.to, '')).join('; ') + ']' : '') }); });
  return ev.sort((a, b) => (a.at || 0) - (b.at || 0));
}
function _gpnTimelineHtml(p) {
  const ev = gpnTimeline(p);
  if (!ev.length) return '<div class="gpn-dim">Nothing recorded.</div>';
  return '<ol class="gpn-tl">' + ev.map(e => '<li><span class="gpn-tl-at">' + _gpnEsc(e.at ? _gpnAt(e.at) : '—') + '</span><span class="gpn-tl-act">' + _gpnEsc(e.act) + (e.who ? ' <span class="gpn-dim">by ' + _gpnEsc(e.who) + '</span>' : '') + '</span>' + (e.note ? '<span class="gpn-tl-note">' + _gpnEsc(e.note) + '</span>' : '') + '</li>').join('') + '</ol>';
}
function gpnDetailBodyHtml(p) {
  const st = gpnStatus(p), fl = gpnDetailFields(p);
  let h = '<div class="gpn-d-status">' + gpnChipHtml(st) + '<span class="gpn-dim">' + _gpnEsc(GPN_TYPE_NAME[(typeof _gpPdfType === 'function' ? _gpPdfType(p) : p.gpType)] || '') + '</span></div>';
  if (p.voided) h += typeof gpeVoidLineHtml === 'function' ? gpeVoidLineHtml(p) : '<div class="gpn-alert">Removed (void).</div>';
  if (typeof gpWhyNotOutstanding === 'function' && !p.voided) { const w = gpWhyNotOutstanding(p); if (w && w.text) h += '<div class="gpn-why">' + _gpnEsc(w.text) + '</div>'; }
  if (typeof vgpNextHtml === 'function') h += vgpNextHtml(p);   // pieces of a PO are back: the gate pass for the next vendor (js/vendor-pass.js)
  GPN_SECTIONS.forEach(s => {
    const rows = fl.sections[s[0]]; if (!rows.length && !(s[0] === 'qty' && ((p.items && p.items.length) || (p.assetItems && p.assetItems.length)))) return;
    h += '<section class="gpn-sec"><h3 class="gpn-h3">' + _gpnEsc(s[1]) + '</h3><div class="gpn-facts">' + rows.map(f => f.key === 'dest' && typeof gppDestHtml === 'function' ? '<div class="gpn-fact"><div class="gpn-fact-l">' + _gpnEsc(f.label) + '</div><div class="gpn-fact-v">' + gppDestHtml(p.dest, p) + '</div></div>' : _gpnFactHtml(f)).join('') + '</div>' + (s[0] === 'qty' ? _gpnItemsHtml(p) : '') + '</section>';
  });
  h += '<section class="gpn-sec"><h3 class="gpn-h3">Returns</h3>' + _gpnReturnsHtml(p) + '</section>';
  h += '<section class="gpn-sec"><h3 class="gpn-h3">History</h3>' + _gpnTimelineHtml(p) + '</section>';
  if (fl.other.length) h += '<section class="gpn-sec gpn-other"><h3 class="gpn-h3">Other recorded fields</h3><div class="gpn-facts">' + fl.other.map(_gpnFactHtml).join('') + '</div></section>';
  return h;
}
// Which buttons THIS person sees. Nothing is decided here: each one is the existing gate's own output.
function gpnDetailFootHtml(p) {
  const sid = _gpnSid(p.id);
  let h = '';
  if (!p.voided) {
    h += _gpnBtn('printer', 'Print PDF', 'window.generateGPPdf(\'' + sid + '\')', { cls: 'gpn-primary' });
    let outstanding = false; try { outstanding = typeof _gpIsOutstanding === 'function' && _gpIsOutstanding(p); } catch (e) { }
    if (outstanding) h += _gpnBtn('return', 'Record return', 'window.gpnRecordReturn(\'' + sid + '\')');
  }
  if (typeof gpeRowButtonsHtml === 'function') h += gpeRowButtonsHtml(p);
  const acts = typeof _gpActionsHtml === 'function' ? _gpActionsHtml(p) : '';
  return '<div class="gpn-d-btns">' + h + '</div>' + acts;
}
function _gpnFindPass(id) { return _gpnPasses().find(x => x && x.id === id); }
function _gpnDetailInner(id) {
  const p = _gpnFindPass(id);
  if (!p) {
    const ls = _gpnLoadState();
    return { title: id, sub: '', body: ls.state === 'loading' ? '<div class="gpn-note" role="status">Loading this pass…</div>' : (ls.state === 'error' ? '<div class="gpn-alert" role="alert">Could not read the gate passes, so this one cannot be shown yet.</div>' : '<div class="gpn-alert" role="alert">No gate pass ' + _gpnEsc(id) + ' was found. It may have been removed, or the number is wrong.</div>'), foot: '' };
  }
  return { title: p.id, sub: (p.article || '') + (p.dest ? ' · ' + _gpnPartyNameText(p) : ''), body: gpnDetailBodyHtml(p), foot: gpnDetailFootHtml(p) };
}
function _gpnPartyNameText(p) { return _gpnPartyName(p); }
function gpnPaintDetail() {
  const d = document.getElementById('gpn-drawer'); if (!d || !_gpn.detailId) return;
  const x = _gpnDetailInner(_gpn.detailId);
  const body = document.getElementById('gpn-d-body'), top = body ? body.scrollTop : 0;
  const t = document.getElementById('gpn-d-title'); if (t) t.textContent = x.title;
  const s = document.getElementById('gpn-d-sub'); if (s) s.textContent = x.sub;
  if (body) { body.innerHTML = x.body; body.scrollTop = top; }
  const f = document.getElementById('gpn-d-foot'); if (f) f.innerHTML = x.foot;
}
window.gpnOpen = function (id) {
  id = _gpnSid(id); if (!id) return;
  try { _gpn.opener = document.activeElement || null; } catch (e) { _gpn.opener = null; }
  _gpnCloseDrawer(true);
  _gpn.detailId = id;
  const x = _gpnDetailInner(id);
  const scrim = document.createElement('div'); scrim.id = 'gpn-scrim'; scrim.className = 'gpn-scrim'; scrim.onclick = function () { window.gpnClose(); };
  const d = document.createElement('aside'); d.id = 'gpn-drawer'; d.className = 'gpn-drawer'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'gpn-d-title'); d.tabIndex = -1;
  d.innerHTML = '<div class="gpn-d-head"><div class="gpn-d-headtxt"><div class="gpn-d-title" id="gpn-d-title"></div><div class="gpn-d-sub" id="gpn-d-sub"></div></div>'
    + '<button type="button" class="gpn-iconbtn" id="gpn-d-close" aria-label="Close details" title="Close details" onclick="window.gpnClose()">' + gpnIcon('close', 20) + '</button></div>'
    + '<div class="gpn-d-body" id="gpn-d-body"></div><div class="gpn-d-foot" id="gpn-d-foot"></div>';
  document.body.appendChild(scrim); document.body.appendChild(d);
  const t = document.getElementById('gpn-d-title'); if (t) t.textContent = x.title;
  const s = document.getElementById('gpn-d-sub'); if (s) s.textContent = x.sub;
  const b = document.getElementById('gpn-d-body'); if (b) b.innerHTML = x.body;
  const f = document.getElementById('gpn-d-foot'); if (f) f.innerHTML = x.foot;
  try { if (d.focus) d.focus(); } catch (e) { }
  try { if (typeof history !== 'undefined' && history.replaceState) history.replaceState(null, '', '#gp=' + id); } catch (e) { }
};
function _gpnCloseDrawer(silent) {
  const had = !!_gpn.detailId;
  ['gpn-drawer', 'gpn-scrim'].forEach(i => { const e = document.getElementById(i); if (e && e.remove) e.remove(); });
  _gpn.detailId = '';
  try { if (typeof location !== 'undefined' && /^#gp=/.test(location.hash || '') && history.replaceState) history.replaceState(null, '', location.pathname + location.search); } catch (e) { }
  if (had && !silent && _gpn.opener && _gpn.opener.focus) { try { _gpn.opener.focus(); } catch (e) { } }
}
window.gpnClose = function (silent) { _gpnCloseDrawer(silent === true); };
function _gpnEsc2(ev) { if (ev && ev.key === 'Escape' && _gpn.detailId) { if (document.getElementById('hrm-modal-back')) return; _gpnCloseDrawer(); } }

/* ── deep link #gp=GP-300 ────────────────────────────────────────────────────────────────────────────────────────────────── */
function gpnParseHash(h) {
  const m = /^#gp=([A-Za-z0-9_-]{1,40})/.exec(h == null ? ((typeof location !== 'undefined' && location.hash) || '') : String(h));
  return m ? m[1] : '';
}
function gpnConsumeLink() {
  const id = gpnParseHash();
  if (!id || typeof session === 'undefined' || !session) return false;
  if (_gpn.detailId === id) return false;
  if (typeof currentPage !== 'undefined' && currentPage !== 'gatepass') { window.showPage('gatepass'); }
  _gpnT(function () { window.gpnOpen(id); }, 0);
  return true;
}

/* ── New pass: recent parties, type-ahead, backdating, trips, the done panel ────────────────────────────────────────────── */
function gpnRecentParties(opts) {
  opts = opts || {};
  const today = opts.today || _gpnToday(), since = typeof gpcAddDays === 'function' ? gpcAddDays(today, -GPN_RECENT_DAYS) : '';
  const parties = (typeof _gpp !== 'undefined' && _gpp.parties) || [];
  const count = {}, names = {}, last = {};
  (opts.passes || _gpnPasses()).forEach(p => {
    if (!p || p.voided || (typeof gpcIsIssue === 'function' && gpcIsIssue(p)) || p.sale || p.gpReason === 'sale') return;
    if (since && String(p.date || '') < since) return;
    let k = ''; try { k = typeof gpcPartyOf === 'function' ? gpcPartyOf(p, parties, null) : ''; } catch (e) { }
    if (!k) return;
    count[k] = (count[k] || 0) + 1; last[k] = Math.max(last[k] || 0, p.ts || 0);
    const nm = _gpnPartyName(p); (names[k] = names[k] || {})[nm] = (names[k][nm] || 0) + 1;
  });
  return Object.keys(count).sort((a, b) => (count[b] - count[a]) || (last[b] - last[a])).slice(0, opts.max || GPN_PARTY_CHIPS).map(k => {
    const rec = parties.find(x => x && x.key === k);
    const m = names[k]; const nm = (rec && rec.name) || Object.keys(m).sort((a, b) => m[b] - m[a])[0];
    return { key: k, name: nm, count: count[k] };
  });
}
function gpnPartyChipsHtml() {
  const rec = gpnRecentParties();
  if (!rec.length) return '<div class="gpn-dim" id="gpn-party-chips">No recent party yet. Type the name below.</div>';
  return '<div class="gpn-fchips" id="gpn-party-chips" role="group" aria-label="Recent parties">' + rec.map(r => '<button type="button" class="gpn-fchip" data-name="' + _gpnEsc(r.name) + '" data-key="' + _gpnEsc(r.key) + '" onclick="window.gpnPickParty(this.getAttribute(\'data-name\'),this.getAttribute(\'data-key\'))">' + _gpnEsc(r.name) + '</button>').join('') + '</div>';
}
function gpnPartySearch(q, max) {
  const n = _gpnNorm(q); if (!n) return [];
  let list = [];
  try { if (typeof gppDirectory === 'function') list = gppDirectory().list; } catch (e) { list = []; }
  return list.filter(e => e.active !== false && e.kind !== 'customer' && (_gpnNorm(e.name).indexOf(n) >= 0 || _gpnNorm(e.key).indexOf(n) >= 0 || ((e.record && e.record.aliases) || []).some(a => _gpnNorm(a).indexOf(n) >= 0)))
    .sort((a, b) => ((_gpnNorm(a.name).indexOf(n) === 0 ? 0 : 1) - (_gpnNorm(b.name).indexOf(n) === 0 ? 0 : 1)) || (b.passCount - a.passCount)).slice(0, max || 6).map(e => ({ key: e.key, name: e.name, out: e.outstandingCount || 0, saved: !!e.saved }));
}
function gpnLooksLikeArticleCode(s) { return /^[a-z]{1,3}\d{2,4}(-[a-z0-9]+)?$/i.test(String(s || '').trim()); }
function gpnPartyHint(text) {
  const t = String(text || '').trim(); if (!t) return { kind: 'none', html: '' };
  if (gpnLooksLikeArticleCode(t)) return { kind: 'code', html: '<span class="gpn-hint gpn-warn">' + gpnIcon('alert', 15) + '<span>“' + _gpnEsc(t) + '” looks like an article code, not a party. Check the name.</span></span>' };
  let key = '';
  try { const am = typeof gpcAliasMap === 'function' ? gpcAliasMap((typeof _gpp !== 'undefined' && _gpp.parties) || []).map : {}; key = gpcResolveKey(gpcPartyKey(t), am); } catch (e) { key = ''; }
  let e = null; try { if (key && typeof gppDirectory === 'function') e = gppDirectory().byKey[key] || null; } catch (x) { e = null; }
  if (e && e.passCount) return { kind: 'known', key, html: '<span class="gpn-hint">' + gpnIcon('factory', 15) + '<span>' + _gpnEsc(e.name) + ' · ' + (e.outstandingCount ? e.outstandingCount + ' pass' + (e.outstandingCount === 1 ? '' : 'es') + ' out' + (e.overdueCount ? ', ' + e.overdueCount + ' overdue' : '') : 'nothing out') + '</span><a href="#" class="gpn-link" data-key="' + _gpnEsc(key) + '" onclick="window.gpnOpenParty(this.getAttribute(\'data-key\'));return false">Open party</a></span>' };
  return { kind: 'new', key, html: '<span class="gpn-hint">' + gpnIcon('plus', 15) + '<span>New party: it will appear under Parties from this pass.</span></span>' };
}
window.gpnPartyInput = function (v) {
  const h = document.getElementById('gpn-party-hint'); if (h) h.innerHTML = gpnPartyHint(v).html;
  const dd = document.getElementById('gpn-party-dd'); if (!dd) return;
  const m = gpnPartySearch(v);
  if (!m.length || !String(v || '').trim()) { dd.style.display = 'none'; dd.innerHTML = ''; return; }
  dd.innerHTML = m.map(e => '<button type="button" class="gpn-dd-row" data-name="' + _gpnEsc(e.name) + '" data-key="' + _gpnEsc(e.key) + '" onmousedown="event.preventDefault();window.gpnPickParty(this.getAttribute(\'data-name\'),this.getAttribute(\'data-key\'))"><span>' + _gpnEsc(e.name) + '</span><span class="gpn-dim">' + (e.out ? e.out + ' out' : (e.saved ? 'saved' : '')) + '</span></button>').join('');
  dd.style.display = 'block';
};
window.gpnPickParty = function (name, key) {
  const i = document.getElementById('gp-dest'); if (i) i.value = name;
  const dd = document.getElementById('gpn-party-dd'); if (dd) { dd.style.display = 'none'; dd.innerHTML = ''; }
  const h = document.getElementById('gpn-party-hint'); if (h) h.innerHTML = gpnPartyHint(name).html;
  // Defaults from the party record: its usual process (only into an empty Purpose), and its expected-back days (only if nobody typed a date).
  try {
    const rec = key ? (((typeof _gpp !== 'undefined' && _gpp.parties) || []).find(x => x && x.key === key) || null) : null;
    const pur = document.getElementById('gp-purpose');
    if (rec && pur && !pur.value && Array.isArray(rec.processTypes) && rec.processTypes[0]) pur.value = rec.processTypes[0];
    const exp = document.getElementById('gp-exp-back');
    if (rec && exp && exp.dataset && exp.dataset.touched !== '1' && Number.isInteger(rec.expectedBackDays) && typeof gpcAddDays === 'function') {
      const dt = (document.getElementById('gp-date') || {}).value || _gpnToday(); exp.value = gpcAddDays(dt, rec.expectedBackDays);
    }
  } catch (e) { }
};
window.gpnExpTouched = function (el) { try { if (el && el.dataset) el.dataset.touched = '1'; } catch (e) { } };
function gpnSettingsValues() { try { if (typeof gppSettings === 'function') return gppSettings(); } catch (e) { } return { backdateDays: 7, units: ['pcs', 'm', 'kg'] }; }
// The date rule, enforced in the form AND again at submit: anyone back to backdateDays, older only Abbas / Mustafa / Afnan / Ammar, never future (PKT days).
// Returns '' when allowed, else the sentence to show.
function gpnDateCheck(date, user, today) {
  const t = today || _gpnToday();
  if (typeof gpcBackdateCheck !== 'function') return '';
  const r = gpcBackdateCheck(String(date || ''), t, user == null ? _gpnMe() : user, gpnSettingsValues());
  if (r.ok) return '';
  if (r.code === 'bad-date') return 'Choose a valid date for the pass.';
  if (r.code === 'future') return 'A gate pass cannot be dated in the future.';
  return 'A pass can be dated up to ' + r.limit + ' day' + (r.limit === 1 ? '' : 's') + ' back (this one is ' + r.days + ' days back). Only Abbas, Mustafa, Afnan and Ammar can date it older.';
}
function gpnDateAttrs() {
  const t = _gpnToday(); let min = '';
  try { const set = gpnSettingsValues(); const mgr = typeof gpcCanEditParty === 'function' && gpcCanEditParty(_gpnMe()); if (!mgr && typeof gpcAddDays === 'function') min = gpcAddDays(t, -set.backdateDays); } catch (e) { }
  return ' max="' + t + '"' + (min ? ' min="' + min + '"' : '');
}
function gpnUnitOptionsHtml(sel) {
  let units = ['pcs', 'm', 'kg']; try { const u = gpnSettingsValues().units; if (Array.isArray(u) && u.length) units = u; } catch (e) { }
  if (units.indexOf('pcs') < 0) units = ['pcs'].concat(units);
  return units.map(u => '<option value="' + _gpnEsc(u) + '"' + (u === (sel || 'pcs') ? ' selected' : '') + '>' + _gpnEsc(u) + '</option>').join('');
}
// Trip: passes issued in one "add another article" run share a tripId.
function gpnTripId() {
  // Not consumed here: a refused write must not lose the trip. gpnAfterIssue makes it the last trip once the pass exists.
  const id = _gpn.reuseTrip || ('T' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5));
  _gpn.pendingTrip = id; return id;
}
function gpnDateHint() {
  try {
    const set = gpnSettingsValues(), mgr = typeof gpcCanEditParty === 'function' && gpcCanEditParty(_gpnMe());
    return '<div class="gpn-fieldhint">' + (mgr ? 'Never in the future. You can date a pass any number of days back.' : 'Never in the future. Up to ' + set.backdateDays + ' day' + (set.backdateDays === 1 ? '' : 's') + ' back.') + '</div>';
  } catch (e) { return ''; }
}
function gpnPartyIdFor(dest) {
  try {
    const parties = (typeof _gpp !== 'undefined' && _gpp.parties) || [];
    const am = typeof gpcAliasMap === 'function' ? gpcAliasMap(parties).map : {};
    const k = gpcResolveKey(gpcPartyKey(dest), am); return gpcKeyOk(k) ? k : '';
  } catch (e) { return ''; }
}
// Called by js/gatepass.js _gpSubmitRun once the pass is written. true = handled here (the form stays, the done panel shows).
function gpnAfterIssue(payload) {
  try {
    const pane = document.getElementById('gp-pane-outward') || document.getElementById('gp-tab-content'); if (!pane) return false;
    _gpn.lastTrip = _gpn.pendingTrip || payload.tripId || ''; _gpn.reuseTrip = ''; _gpn.lastDone = { id: payload.id, dest: payload.dest || '', trip: _gpn.lastTrip };
    let box = document.getElementById('gpn-done');
    if (!box) { box = document.createElement('div'); box.id = 'gpn-done'; const first = pane.firstChild; if (first && pane.insertBefore) pane.insertBefore(box, first); else pane.appendChild(box); }
    box.className = 'gpn-done'; box.setAttribute('role', 'status');
    const sid = _gpnSid(payload.id);
    box.innerHTML = '<div class="gpn-done-head">' + gpnIcon('check', 20) + '<span>' + _gpnEsc(payload.id) + ' issued</span></div>'
      + '<div class="gpn-done-btns">' + _gpnBtn('copy', 'Add another article' + (payload.dest ? ' for ' + payload.dest : ''), 'window.gpnAddAnother()', { cls: 'gpn-primary' })
      + _gpnBtn('list', 'View ' + payload.id, 'window.gpnOpen(\'' + sid + '\')') + _gpnBtn('printer', 'Print', 'window.generateGPPdf(\'' + sid + '\')') + _gpnBtn('check', 'Done', 'window.gpnDone()') + '</div>';
    try { if (box.scrollIntoView) box.scrollIntoView({ block: 'nearest' }); } catch (e) { }
    return true;
  } catch (e) { return false; }
}
// The pass this form has just issued while its done panel is on screen, else ''. The form cannot be sent again until Add another or Done.
function gpnIssuedOpen() { return _gpn.lastDone && document.getElementById('gpn-done') ? _gpn.lastDone.id : ''; }
function _gpnClearDone() { _gpn.lastDone = null; const b = document.getElementById('gpn-done'); if (b && b.remove) b.remove(); }
window.gpnAddAnother = function () {
  _gpnClearDone();
  _gpn.reuseTrip = _gpn.lastTrip || '';
  // keep: party, come-back answer, process, expected back, date, transport. clear: article, spec, lines, rolls.
  ['gp-article', 'gp-spec', 'gp-sale-rate'].forEach(id => { const e = document.getElementById(id); if (e) e.value = ''; });
  try { if (typeof _gpSizes !== 'undefined') { _gpSizes = _gpSizes.map(s => ({ size: s.size, bundles: '' })); if (typeof _gpRenderSizes === 'function') _gpRenderSizes(); } } catch (e) { }
  try { const b = document.getElementById('gp-item-body'); if (b) { b.innerHTML = ''; if (typeof window.addGPItemRow === 'function') { window.addGPItemRow(); window.addGPItemRow(); } } } catch (e) { }
  try { if (typeof window.onGPTypeChange === 'function') window.onGPTypeChange(); } catch (e) { }
  const sb = document.getElementById('gp-submit-btn'); if (sb) sb.disabled = false;
  const a = document.getElementById('gp-article'); if (a && a.focus) a.focus();
};
window.gpnDone = function () {
  _gpnClearDone(); _gpn.reuseTrip = ''; _gpn.lastTrip = '';
  try { const pane = document.getElementById('gp-pane-outward'); if (pane && pane.dataset) { pane.dataset.gplBuilt = ''; pane.innerHTML = ''; } } catch (e) { }
  window.switchGPTab('out');
};

/* ── All passes: the active filters as removable chips ──────────────────────────────────────────────────────────────────── */
function gpnRegChips() {
  const L = [];
  try {
    if (typeof _gpRegQ !== 'undefined' && String(_gpRegQ).trim()) L.push(['q', 'Search: ' + _gpRegQ.trim()]);
    if (_gpRegType !== 'all') L.push(['type', 'Type: ' + _gpRegType]);
    if (_gpRegReason !== 'all') L.push(['reason', 'Reason: ' + ((typeof GP_REASON_LABEL !== 'undefined' && GP_REASON_LABEL[_gpRegReason]) || _gpRegReason)]);
    if (_gpRegIssuer !== 'all') L.push(['issuer', 'Issued by: ' + _gpRegIssuer]);
    if (_gpRegFrom) L.push(['from', 'From ' + _gpRegFrom]);
    if (_gpRegTo) L.push(['to', 'To ' + _gpRegTo]);
  } catch (e) { }
  return L;
}
function gpnRegChipsHtml() {
  const L = gpnRegChips(); if (!L.length) return '';
  return '<div class="gpn-fchips" role="group" aria-label="Filters in use">' + L.map(c => '<button type="button" class="gpn-fchip on gpn-removable" onclick="window.gpnRegRemove(\'' + c[0] + '\')" aria-label="Remove filter ' + _gpnEsc(c[1]) + '" title="Remove this filter"><span>' + _gpnEsc(c[1]) + '</span>' + gpnIcon('close', 14) + '</button>').join('') + '</div>';
}
window.gpnRegRemove = function (k) {
  try {
    if (k === 'q') { _gpRegQ = ''; _gpRegPage = 1; const i = document.getElementById('gp-reg-search'); if (i) i.value = ''; _gpRegRender(); }
    else window.gpRegSet(k, (k === 'from' || k === 'to') ? '' : 'all');
  } catch (e) { }
};
function gpnOpenAttr(id) { return ' onclick="window.gpnOpen(\'' + _gpnSid(id) + '\')" role="button" tabindex="0" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();window.gpnOpen(\'' + _gpnSid(id) + '\')}"'; }

/* ── wiring (load time) ─────────────────────────────────────────────────────────────────────────────────────────────────── */
// startApp wrap: the same capture-then-call pattern js/boards.js uses for its deep links.
const _gpnOrigStartApp=window.startApp;
if (typeof _gpnOrigStartApp === 'function') {
  window.startApp = async function () {
    const out = await _gpnOrigStartApp.apply(this, arguments);
    try { gpnConsumeLink(); } catch (e) { console.warn('[gp-nav] link', e); }
    return out;
  };
}
(function gpnInit() {
  try {
    if (typeof document !== 'undefined' && document.addEventListener && !_gpn.wired) {
      _gpn.wired = true;
      document.addEventListener('keydown', function (ev) { _gpnSlash(ev); _gpnEsc2(ev); });
    }
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('hashchange', function () { try { gpnConsumeLink(); } catch (e) { console.warn('[gp-nav] link', e); } });
    }
  } catch (e) { console.warn('[gp-nav] init', e); }
})();
// Opening the page with a #gp= link: open the pass once the shell is up.
function gpnAfterRender() { try { if (typeof gpPaintUnposted === 'function') _gpnT(gpPaintUnposted, 0); } catch (e) { } try { if (gpnParseHash() && typeof session !== 'undefined' && session) _gpnT(function () { const id = gpnParseHash(); if (id) window.gpnOpen(id); }, 0); } catch (e) { } }
