/* ─────────────────────────────────────────────────────────────────────────
   js/gp-reports.js — Gate Pass: REPORTS, EXCEL EXPORTS and the DAILY OVERDUE DIGEST (Stage 8).
   Prefix gpr / _gpr / GPR_, CSS .gpr- (one `gate-pass-reports` block in css/main.css). Plain global classic script,
   loaded after js/gp-edit.js (it needs js/gp-core.js and js/gatepass.js, and uses js/gp-parties.js / js/gp-load.js when present).

   What it is:
   · gprBuild(input): ONE pure function that turns the passes and returns already in memory into every figure the Reports tab
     shows. It reads nothing from Firestore. Counting is NOT done here: outstanding / overdue come from gp-core's gpcPassFacts
     over js/gatepass.js's _gpBackState (the same facts the Parties tab shows), a return counts only through _gpRetCounts (void
     and old-shape returns never do), a void or cancelled pass is in no figure except the "void" counts, units are never added
     together. Every aggregate carries the ids behind it so a test (and the Excel export) can show the list for any figure.
   · The Reports tab (managers: abbas, mustafa, afnan, ammar; the same list as gpcCanEditParty).
   · Excel exports (the vendored SheetJS): registry (what is on screen, filters and range in the file name), outstanding register,
     returns, one party's statement, passes in a range. A failed library load is said, never a silent no-op.
   · The daily digest in the existing bell (hrm_notifications): one row per decider per PKT day when something is overdue,
     deterministic id, only-if-absent, escaped text, never throws, never blocks a render. Requests for an edit or a removal already
     tell the deciders (js/gp-edit.js _gpeNotify): this file does NOT raise a second row for them.
   Nothing here writes a gate pass, a return or any stock. firestore.rules is NOT changed (hrm_notifications is already signedIn()).
   ───────────────────────────────────────────────────────────────────────── */
'use strict';

const GPR_DECIDERS = ['abbas', 'mustafa', 'afnan', 'ammar'];          // who gets the daily digest (the gate pass managers)
const GPR_AGE_BUCKETS = [{ k: '0-7', lo: 0, hi: 7 }, { k: '8-14', lo: 8, hi: 14 }, { k: '15-30', lo: 15, hi: 30 }, { k: '31-60', lo: 31, hi: 60 }, { k: 'Over 60', lo: 61, hi: 1e9 }];
const GPR_DEFAULT_RANGE_DAYS = 30;
const GPR_DIGEST_KEY = 'groovy-gp-digest-day';
const GPR_SHOW = 15;                  // rows drawn per table before "Show all"
const GPR_TYPE_LABEL = { garments: 'Garments', fabric: 'Fabric', item: 'Item / asset', issue: 'Fabric issue (to cutting)' };

function _gprEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function _gprUser() { try { return (typeof session !== 'undefined' && session && session.u) ? String(session.u).trim().toLowerCase() : ''; } catch (e) { return ''; } }
function gprCanSee(u) { const x = String(u == null ? '' : u).trim().toLowerCase(); return !!x && (GPR_DECIDERS.indexOf(x) >= 0 || typeof gvUserHasRole === 'function' && gvUserHasRole(x, 'own', 'opm')); }
function _gprPktDay(ms) {            // the PKT day of an instant; the same maths as js/gp-load.js (UTC+5, no DST)
  if (typeof gplDayOfMs === 'function') return gplDayOfMs(ms);
  const n = Number(ms); if (!isFinite(n)) return '';
  return new Date(n + 5 * 3600000).toISOString().slice(0, 10);
}
function _gprToday() { return _gprPktDay(Date.now()); }
const _gprDayRe = /^(\d{4})-(\d{2})-(\d{2})$/;
function _gprDayNum(s) { const m = _gprDayRe.exec(String(s || '')); if (!m) return null; return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000); }
function _gprNumDay(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }
function _gprDaysBetween(a, b) { const x = _gprDayNum(a), y = _gprDayNum(b); return (x == null || y == null) ? null : y - x; }
function _gprAddDays(day, n) { const d = _gprDayNum(day); return d == null ? '' : _gprNumDay(d + n); }
const _gprR = n => +(+n || 0).toFixed(2);
function _gprAddU(map, unit, n) { if (!n) return; map[unit] = _gprR((map[unit] || 0) + n); }
function _gprArr(a) { return Array.isArray(a) ? a.filter(x => x) : []; }
function _gprMedian(xs) { if (!xs.length) return null; const s = xs.slice().sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : _gprR((s[m - 1] + s[m]) / 2); }
function _gprUnitText(m) { return (typeof gpcUnitText === 'function') ? gpcUnitText(m) : Object.keys(m || {}).map(k => m[k] + ' ' + k).join(', ') || '0'; }

// The grouping of the "went out" table: a short range by day, a medium one by week (Monday start), a long one by month.
function gprGranFor(from, to) { const n = _gprDaysBetween(from, to); if (n == null || n <= 31) return 'day'; return n <= 150 ? 'week' : 'month'; }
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
function _gprTypeOf(p) { return (typeof gpcIsIssue === 'function' && gpcIsIssue(p)) ? 'issue' : (p.gpType || 'garments'); }
function _gprStatusWords(p, f) {     // the status column of the exports, in words
  if (p.voided) return 'Void' + (p.voided.reason ? ': ' + p.voided.reason : '');
  if (p.cancelled) return 'Cancelled';
  if (typeof gpWhyNotOutstanding === 'function') {
    const w = gpWhyNotOutstanding(p);
    if (w.code === 'outstanding') return f && f.overdue ? 'Overdue' : 'Out (waiting for a return)';
    return ({ returned: 'Returned', 'returned-old': 'Returned (old record, unverified)', 'closed-short': 'Closed short', 'not-tracked': 'Not tracked', 'stopped-partial': 'Tracking stopped after a partial return',
      'fabric-issue': 'Fabric issue (to cutting)', sale: 'Sale', 'zero-qty': 'Quantity 0', 'no-returnable': 'No returnable items' })[w.code] || w.code;
  }
  return '';
}

/* ═══ the model ═══════════════════════════════════════════════════════════════════════════════════════════
   input: {passes, returns, requests, parties, settings, aliases, adapter, today, from, to, gran, pos}
   Never throws on bad data (a null entry is skipped); throws one clear Error when js/gatepass.js is not loaded, because counting a
   second way would be worse than refusing. */
function gprBuild(inp) {
  inp = inp || {};
  if (typeof _gpRetCounts !== 'function' || typeof _gpBackState !== 'function' || typeof gpcDirectory !== 'function') {
    throw new Error('gp-reports: js/gatepass.js and js/gp-core.js must be loaded: the figures are counted by their one rule, never a second one');
  }
  const passes = _gprArr(inp.passes), returns = _gprArr(inp.returns), requests = _gprArr(inp.requests);
  const today = inp.today || _gprToday();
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
    const p = i.p, type = _gprTypeOf(p), q = _gprWentQty(p), unit = i.f ? i.f.unit : (typeof gpcUnitLabel === 'function' ? gpcUnitLabel(p) : 'kg');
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
  const retCounted = retAll.filter(r => _gpRetCounts(r));
  const retVoid = retAll.filter(r => r.voided);
  const retLegacy = retAll.filter(r => !r.voided && !_gpRetCounts(r));
  const retPartyM = Object.create(null);
  retCounted.forEach(r => {
    const pt = partyOf[r.gpNum] || (livePassById[r.gpNum] ? { key: '', name: '(no destination)' } : { key: '', name: '(pass not on file)' });
    const e = retPartyM[pt.key + '|' + pt.name] || (retPartyM[pt.key + '|' + pt.name] = { key: pt.key, name: pt.name, loads: 0, units: {}, ids: [] });
    const rp = livePassById[r.gpNum];   // goods counted in kg or metres keep their own unit (the return stores its tolerance key)
    e.loads++; _gprAddU(e.units, rp && typeof gpcUnitLabel === 'function' ? gpcUnitLabel(rp) : r.unit, parseFloat(r.returnedQty) || 0); e.ids.push(r.id);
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
    const rs = returns.filter(r => r.gpNum === p.id && _gpRetCounts(r)).sort((a, b) => (a.ts || 0) - (b.ts || 0));
    if (!rs.length) return;
    let cum = 0, done = '';
    for (const r of rs) { cum = _gprR(cum + (parseFloat(r.returnedQty) || 0)); if (_gpBackState(p, cum).full) { done = retDay(r); break; } }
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
  const poName = p => { const raw = String(p.poId == null ? '' : p.poId).trim(); if (!raw) return '(no PO)'; return (typeof phPoKey === 'function' && phPoKey(raw)) || raw; };
  issueRange.forEach(p => {
    const unit = typeof gpcUnitLabel === 'function' ? gpcUnitLabel(p) : (p.fabricUnit || 'kg'), q = _gprWentQty(p);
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
  const why = p => (typeof gpWhyNotOutstanding === 'function') ? gpWhyNotOutstanding(p) : { code: '' };
  const noDecision = live.filter(i => why(i.p).code === 'not-tracked');
  const processLike = noDecision.filter(i => typeof gpLooksLikeProcess === 'function' && gpLooksLikeProcess(i.p));
  const zeroQty = live.filter(i => why(i.p).code === 'zero-qty');
  const legacyAll = returns.filter(r => !r.voided && !_gpRetCounts(r));
  const legacyNoPass = legacyAll.filter(r => !r.gpNum || !livePassById[r.gpNum]);
  const noExpected = outItems.filter(i => !i.p.expectedBack);
  const posArr = Array.isArray(inp.pos) ? inp.pos : null;
  let issuesNoPo = null;
  if (posArr && posArr.length) {
    const have = Object.create(null);
    posArr.forEach(o => { if (o && o.id) have[(typeof phPoKey === 'function' && phPoKey(o.id)) || String(o.id)] = 1; });
    issuesNoPo = issues.filter(p => !p.voided && !p.cancelled && p.poId && !have[(typeof phPoKey === 'function' && phPoKey(p.poId)) || String(p.poId)]).map(p => p.id);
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

/* ═══ the daily digest ═════════════════════════════════════════════════════════════════════════════════════ */
// Pure: the rows to raise. [] when nothing is overdue. Titles and messages are ESCAPED because the bell prints them raw.
function gprDigestPlan(model, day, deciders) {
  const o = model && model.outstanding; if (!o || !o.totals || !o.totals.overdue) return [];
  const n = o.totals.overdue, parties = o.byParty.filter(p => p.overdue > 0);
  const top = parties.slice(0, 3).map(p => p.overdue + ' at ' + _gprEsc(p.name));
  const more = parties.length > 3 ? ', and ' + (parties.length - 3) + ' other ' + (parties.length - 3 === 1 ? 'party' : 'parties') : '';
  const oldest = o.totals.oldestOverdueDays;
  const msg = 'Gate Pass: ' + n + ' overdue' + (oldest != null ? ', oldest ' + oldest + ' days out' : '') + '. ' + top.join(', ') + more + '. ' + o.totals.passes + ' passes are out in total. Open the Gate Pass page, Returns.';
  const dayId = String(day || '').replace(/[^0-9-]/g, '');
  return (deciders || GPR_DECIDERS).map(u => String(u).replace(/[^a-z0-9_]/gi, '')).filter(Boolean).map(u => ({
    id: 'gp_digest_' + dayId + '_' + u, forUser: u, type: 'gp_overdue_digest', priority: 'high',
    title: 'Gate Pass: ' + n + ' overdue', message: msg, relatedTo: ''
  }));
}
function _gprDataReady() {
  const st = typeof gplPassState === 'function' ? gplPassState() : null;
  const failed = st ? (st.state === 'loading' ? null : st.names) : (typeof _posLoadFailed !== 'undefined') ? _posLoadFailed : null;
  if (failed === null || failed === undefined) return { ok: false, why: 'Gate passes are still loading. Open this tab again in a moment.', loading: true };
  const bad = failed.filter(n => n === 'gatepasses' || n === 'returns');
  if (bad.length) return { ok: false, why: 'Could not read ' + bad.join(' and ') + '. No figure is shown until it loads: nothing here is a zero. Press Refresh above.', failed: bad };
  return { ok: true, why: '' };
}
function _gprModel(o) {
  o = o || {};
  const poArr = (typeof allPOs !== 'undefined' && Array.isArray(allPOs) && allPOs.length) ? allPOs : null;
  const failed = (typeof _posLoadFailed !== 'undefined' && Array.isArray(_posLoadFailed)) ? _posLoadFailed : [];
  return gprBuild({
    passes: typeof allPasses !== 'undefined' ? allPasses : [], returns: typeof allReturns !== 'undefined' ? allReturns : [],
    requests: (typeof allGPEditRequests !== 'undefined' && failed.indexOf('gatepass_edit_requests') < 0) ? allGPEditRequests : null,
    parties: (typeof _gpp !== 'undefined' && _gpp && Array.isArray(_gpp.parties)) ? _gpp.parties : [],
    settings: (typeof gppSettings === 'function') ? gppSettings() : null,
    pos: poArr && failed.indexOf('pos') < 0 ? poArr : null,
    from: o.from, to: o.to, gran: o.gran, today: _gprToday()
  });
}
let _gprDigestRan = false;
// Raise today's digest rows. opts.force skips the once-per-day gates (tests). Resolves {raised, planned, skipped?}. Never throws.
async function gprRunDigest(opts) {
  const o = opts || {};
  try {
    const me = _gprUser();
    if (!gprCanSee(me)) return { raised: 0, skipped: 'not a decider' };
    const day = _gprToday();
    if (!o.force) {
      if (_gprDigestRan) return { raised: 0, skipped: 'already ran' };
      try { if (localStorage.getItem(GPR_DIGEST_KEY) === day) return { raised: 0, skipped: 'ran today' }; } catch (e) { /* silent */ }
    }
    const ready = _gprDataReady();
    if (!ready.ok) return { raised: 0, skipped: ready.loading ? 'loading' : 'unread' };
    _gprDigestRan = true;
    const plan = gprDigestPlan(_gprModel(), day, GPR_DECIDERS);
    const known = new Set((typeof allHRMNotifs !== 'undefined' ? allHRMNotifs : []).map(n => n && (n._id || n.id)));
    let raised = 0, failedWrites = 0;
    for (const n of plan) {
      if (known.has(n.id)) continue;
      try {
        const ref = doc(db, 'hrm_notifications', n.id);
        const snap = await getDoc(ref);
        if (snap && snap.exists && snap.exists()) continue;          // raised before, maybe dismissed: never again
        const data = { id: n.id, type: n.type, title: n.title, message: n.message, forUser: n.forUser, forRole: '', relatedTo: n.relatedTo, createdAt: Date.now(), readBy: [], priority: n.priority, actionRequired: false, actionUrl: 'gatepass' };
        await setDoc(ref, data);
        raised++;
        if (typeof allHRMNotifs !== 'undefined') allHRMNotifs.unshift(Object.assign({}, data, { _id: n.id }));
      } catch (e) { failedWrites++; try { console.warn('[gp-reports] digest row failed', n.id, e && e.message); } catch (x) { /* silent */ } }
    }
    if (!failedWrites) { try { localStorage.setItem(GPR_DIGEST_KEY, day); } catch (e) { /* silent */ } }
    if (raised && typeof _renderHRMNotifBadge === 'function') { try { _renderHRMNotifBadge(); } catch (e) { /* silent */ } }
    return { raised, planned: plan.length, failed: failedWrites };
  } catch (e) { try { console.warn('[gp-reports] digest skipped', e && e.message); } catch (x) { /* silent */ } return { raised: 0, error: String(e && e.message || e) }; }
}
// Opening the app (a startApp wrap, below) and opening the Gate Pass page both ask. Data may still be loading: try a few times.
function gprDigestSoon(n) {
  if (_gprDigestRan) return null;
  const t = setTimeout(async () => {
    const r = await gprRunDigest();
    if (r && r.skipped === 'loading' && (n || 0) < 6) gprDigestSoon((n || 0) + 1);
  }, (n || 0) === 0 ? 4000 : 5000);
  if (t && t.unref) t.unref();
  return t;
}

/* ═══ Excel ═══════════════════════════════════════════════════════════════════════════════════════════════ */
async function gprXlsx(sheets, fileBase) {            // sheets: [{name, aoa}]
  if (typeof XLSX === 'undefined' && !await gvLib('xlsx').catch(() => null)) { try { showToast('The Excel library did not load. Reload the page and try again.', true); } catch (e) { /* silent */ } return false; }
  const wb = XLSX.utils.book_new();
  sheets.forEach(s => { XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s.aoa), String(s.name).slice(0, 31)); });
  XLSX.writeFile(wb, fileBase + '.xlsx');
  return true;
}
function _gprRangeName(from, to, rows, field) {
  let a = from, b = to;
  if (!a && !b) { const ds = (rows || []).map(r => field(r)).filter(Boolean).sort(); if (ds.length) { a = ds[0]; b = ds[ds.length - 1]; } }
  return (a || b) ? (a || 'start') + '_to_' + (b || 'today') : 'all-dates';
}
function _gprPassRow(p, f, name) {
  const unit = f ? f.unit : (typeof gpcUnitLabel === 'function' ? gpcUnitLabel(p) : '');
  const sent = f ? f.sent : _gprWentQty(p);
  return [p.date || '', p.time || '', p.id || '', GPR_TYPE_LABEL[_gprTypeOf(p)] || p.gpType || '', (typeof GP_REASON_LABEL !== 'undefined' && GP_REASON_LABEL[p.gpReason]) || p.gpReason || '', p.article || '', p.spec || '', p.poId || '', p.dest || '',
    name || '', sent, unit, f ? f.back : '', f ? f.left : '', p.expectedBack || '', _gprStatusWords(p, f), p.issuer || p.name || '', p.closedShort ? (p.closeReason || 'Closed short') : '', (typeof p.rev === 'number' ? p.rev : '')];
}
const GPR_PASS_HEAD = ['Date', 'Time', 'GP', 'Type', 'Reason', 'Article', 'Specification', 'PO', 'Destination', 'Party', 'Sent', 'Unit', 'Back so far', 'Left', 'Expected back', 'Status', 'Issued by', 'Closed short note', 'Rev'];
// facts for any list of passes with the app's own counting (the directory), so every export reads the same numbers as the screens
function _gprFactsFor(passes) {
  const ret = typeof allReturns !== 'undefined' ? allReturns : [];
  const dir = gpcDirectory(passes, ret, (typeof _gpp !== 'undefined' && _gpp && Array.isArray(_gpp.parties)) ? _gpp.parties : [], { today: _gprToday(), settings: (typeof gppSettings === 'function') ? gppSettings() : null });
  const f = Object.create(null), n = Object.create(null);
  dir.list.forEach(e => { e.rows.forEach(r => { f[r.id] = r; n[r.id] = e.name; }); });
  return { f, n };
}
// pure sheet builders (tested): each returns {name, aoa}
function gprSheetPasses(passes, name) {
  const fx = _gprFactsFor(passes);
  return { name: name || 'Passes', aoa: [GPR_PASS_HEAD].concat(passes.map(p => _gprPassRow(p, fx.f[p.id] || null, fx.n[p.id] || ''))) };
}
function gprSheetOutstanding(model) {
  const rows = [['Party', 'Passes out', 'Overdue', 'Oldest pass date', 'Quantity still out', 'Pass ids']];
  model.outstanding.byParty.forEach(e => rows.push([e.name, e.passes, e.overdue, e.oldest || '', _gprUnitText(e.out), e.ids.join(' ')]));
  return { name: 'Outstanding', aoa: rows };
}
function gprSheetReturns(returns, passes, from, to) {
  const byId = Object.create(null); (passes || []).forEach(p => { if (p) byId[p.id] = p; });
  const head = ['Return', 'Pass', 'Date', 'Party', 'Quantity', 'Unit', 'Return status', 'Total back so far', 'Sent', 'Counted?', 'Recorded by', 'Void reason'];
  const day = r => r.date || _gprPktDay(r.ts);
  const list = (returns || []).filter(r => r && (!from || day(r) >= from) && (!to || day(r) <= to)).sort((a, b) => (a.ts || 0) - (b.ts || 0));
  return { name: 'Returns', aoa: [head].concat(list.map(r => {
    const p = byId[r.gpNum], counted = r.voided ? 'No - void' : (_gpRetCounts(r) ? 'Yes' : 'No - old record');
    return [r.id || '', r.gpNum || '', day(r), p ? (p.dest || '') : '(pass not on file)', parseFloat(r.returnedQty) || 0, r.unit && p && typeof gpcUnitLabel === 'function' ? gpcUnitLabel(p) : (r.unit || ''), r.status || '', r.cumulative == null ? '' : r.cumulative, r.sentQty == null ? '' : r.sentQty, counted, r.byName || r.by || r.receivedBy || '', r.voided ? (r.voided.reason || '') : ''];
  })) };
}
function gprPartyStatement(model, passes, returns, key) {   // {sheets, summary}
  const fx = _gprFactsFor(passes);
  const dir = gpcDirectory(passes, returns, (typeof _gpp !== 'undefined' && _gpp && Array.isArray(_gpp.parties)) ? _gpp.parties : [], { today: model.today, settings: (typeof gppSettings === 'function') ? gppSettings() : null });
  const e = dir.byKey[key]; if (!e) return null;
  const ps = e.passes.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || String(a.id).localeCompare(String(b.id)));
  const sum = [['Party', e.name], ['As of', model.today], ['Passes (not void)', e.rows.filter(r => r.live).length], ['Out now', _gprUnitText(e.out)], ['Overdue passes', e.overdueCount], ['Sent', _gprUnitText(e.sent)], ['Returned (counted)', _gprUnitText(e.back)]];
  const ids = new Set(ps.map(p => p.id));
  return { name: e.name, sheets: [{ name: 'Summary', aoa: sum }, gprSheetPasses(ps, 'Passes'), gprSheetReturns((returns || []).filter(r => r && ids.has(r.gpNum)), ps, '', '')] };
}

window.gprExportRegistry = async function () {       // replaces the Registry's own export: same rows (what is on screen), range in the name
  if (typeof _gpRegFiltered !== 'function') return;
  const rows = _gpRegFiltered();
  if (!rows.length) { showToast('Nothing to export.', true); return; }
  const filt = [['Search', _gpRegQ || ''], ['Type', _gpRegType], ['Reason', _gpRegReason], ['Issued by', _gpRegIssuer], ['From', _gpRegFrom || ''], ['To', _gpRegTo || ''], ['Rows', rows.length], ['Exported on', _gprToday()]];
  const ok = await gprXlsx([gprSheetPasses(rows, 'Gate Passes'), { name: 'Filters', aoa: [['Filter', 'Value']].concat(filt) }], 'gate-pass-registry_' + _gprRangeName(_gpRegFrom, _gpRegTo, rows, p => p.date));
  if (ok) showToast('Exported ' + rows.length + ' passes');
};
window.gprExportOutstanding = async function () {
  try {
    const m = _gprModel(_gpr.range());
    if (!m.outstanding.totals.passes) { showToast('Nothing is out.', true); return; }
    const out = (typeof allPasses !== 'undefined' ? allPasses : []).filter(p => m.outstanding.ids.indexOf(p.id) >= 0);
    if (await gprXlsx([gprSheetOutstanding(m), gprSheetPasses(out, 'Passes out')], 'gate-pass-outstanding_as-of_' + m.today)) showToast('Exported');
  } catch (e) { showToast('Could not export: ' + (e && e.message || e), true); }
};
window.gprExportReturns = async function () {
  try {
    const r = _gpr.range();
    const sh = gprSheetReturns(allReturns, allPasses, r.from, r.to);
    if (sh.aoa.length < 2) { showToast('No returns in this range.', true); return; }
    if (await gprXlsx([sh], 'gate-pass-returns_' + _gprRangeName(r.from, r.to, [], () => ''))) showToast('Exported ' + (sh.aoa.length - 1) + ' returns');
  } catch (e) { showToast('Could not export: ' + (e && e.message || e), true); }
};
window.gprExportPasses = async function () {
  try {
    const r = _gpr.range();
    const list = allPasses.filter(p => p && p.date && p.date >= r.from && p.date <= r.to).sort((a, b) => (a.date || '').localeCompare(b.date || '') || String(a.id).localeCompare(String(b.id)));
    if (!list.length) { showToast('No passes in this range.', true); return; }
    if (await gprXlsx([gprSheetPasses(list, 'Passes'), gprSheetReturns(allReturns, list, '', '')], 'gate-pass-passes_' + _gprRangeName(r.from, r.to, [], () => ''))) showToast('Exported ' + list.length + ' passes');
  } catch (e) { showToast('Could not export: ' + (e && e.message || e), true); }
};
window.gprExportParty = async function () {
  try {
    const key = _gpr.party;
    if (!key) { showToast('Choose a party first.', true); return; }
    const m = _gprModel(_gpr.range());
    const st = gprPartyStatement(m, allPasses, allReturns, key);
    if (!st) { showToast('That party has no passes.', true); return; }
    if (await gprXlsx(st.sheets, 'gate-pass-party_' + (key || 'party') + '_as-of_' + m.today)) showToast('Exported');
  } catch (e) { showToast('Could not export: ' + (e && e.message || e), true); }
};

/* ═══ the Reports tab ═════════════════════════════════════════════════════════════════════════════════════ */
const _gpr = {
  preset: '30', from: '', to: '', party: '', open: Object.create(null),
  range() {
    const today = _gprToday();
    if (this.preset === 'custom' && this.from && this.to && this.from <= this.to) return { from: this.from, to: this.to };
    if (this.preset === 'month') return { from: today.slice(0, 8) + '01', to: today };
    const n = this.preset === '7' ? 7 : (this.preset === '90' ? 90 : 30);
    return { from: _gprAddDays(today, -(n - 1)), to: today };
  }
};
function gprTabButton() { return (gprCanSee(_gprUser()) || (typeof qaCanLook === 'function' && qaCanLook())) ? '<button class="gp-tab" id="gptab-reports" onclick="window.switchGPTab(\'reports\')">Reports</button>' : ''; }
function _gprHost() { return document.getElementById('gp-tab-content'); }
function gprRenderTab(host) {
  if (host && host !== _gprHost()) { /* the pane the tab switcher gave us is used when it is the content host's child */ }
  _gprPaintInto(host || _gprHost());
}
function gprPaint() { _gprPaintInto(document.getElementById('gp-pane-other') || _gprHost()); }
function _gprPaintInto(el) {
  if (!el) return;
  let h;
  try {
    if (!gprCanSee(_gprUser()) && !(typeof qaCanLook === 'function' && qaCanLook())) h = '<div class="gpr-note">Reports are for Abbas, Mustafa, Afnan and Ammar.</div>';
    else {
      const ready = _gprDataReady();
      if (!ready.ok) h = '<div class="gpr-alert" role="alert">' + _gprEsc(ready.why) + '</div>';
      else h = _gprHtml(_gprModel(_gpr.range()));
    }
  } catch (e) { h = '<div class="gpr-alert" role="alert">Reports could not be drawn: ' + _gprEsc(e && e.message || e) + '</div>'; }
  el.innerHTML = '<div class="gpr-wrap">' + h + '</div>';
}
function _gprTiles(m) {
  const o = m.outstanding.totals, c = m.counts, k = m.checks;
  const t = (v, l, cls) => '<div class="gpr-tile' + (cls ? ' ' + cls : '') + '"><div class="gpr-tile-v">' + _gprEsc(v) + '</div><div class="gpr-tile-l">' + _gprEsc(l) + '</div></div>';
  return '<div class="gpr-tiles">' + t(o.passes, 'Passes out now') + t(o.overdue, 'Overdue', o.overdue ? 'bad' : '') + t(o.oldestDays == null ? 'none' : o.oldestDays + ' days', 'Oldest out')
    + t(k.noDecision.length, 'No tracking decision', k.noDecision.length ? 'warn' : '') + t(c.closedShort, 'Closed short') + t(c.voidPasses + ' / ' + c.voidReturns, 'Void passes / returns') + '</div>';
}
function _gprRows(key, list, draw, empty) {
  if (!list.length) return '<div class="gpr-empty">' + _gprEsc(empty) + '</div>';
  const all = !!_gpr.open[key], shown = all ? list : list.slice(0, GPR_SHOW);
  return '<div class="gpr-list">' + shown.map(draw).join('') + '</div>'
    + (list.length > GPR_SHOW ? '<button type="button" class="gpr-btn" onclick="window.gprToggle(\'' + key + '\')">' + (all ? 'Show fewer' : 'Show all ' + list.length) + '</button>' : '');
}
function _gprRow(name, vals, meta) {
  return '<div class="gpr-row"><div class="gpr-rn">' + _gprEsc(name) + '</div><div class="gpr-rv">' + vals.map(v => '<span class="gpr-rvp">' + _gprEsc(v) + '</span>').join('') + '</div>' + (meta ? '<div class="gpr-rm">' + _gprEsc(meta) + '</div>' : '') + '</div>';
}
function _gprHtml(m) {
  const r = _gpr.range(), pre = (k, l) => '<button type="button" class="gpr-chip' + (_gpr.preset === k ? ' on' : '') + '" onclick="window.gprPreset(\'' + k + '\')">' + l + '</button>';
  const parties = m.outstanding.byParty;
  let h = '<div class="gpr-head"><div class="gpr-title">Gate pass reports</div><div class="gpr-sub">Figures are worked out from the passes and returns on this page, as of ' + _gprEsc(m.today) + ' (Pakistan time). Void and cancelled passes, void returns and old-shape returns are never counted. Quantities are shown per unit and never added across units.</div></div>';
  h += _gprTiles(m);
  h += '<div class="gpr-h">Out now, by party</div><div class="gpr-sub">Overdue means the expected-back day is before today. A pass with no expected-back day uses the party\'s days, as on the Parties tab.</div>';
  h += _gprRows('outParty', parties, e => _gprRow(e.name, [e.passes + (e.passes === 1 ? ' pass' : ' passes'), e.overdue ? e.overdue + ' overdue' : 'none overdue', _gprUnitText(e.out) + ' out'], e.oldest ? 'Oldest pass ' + e.oldest : ''), 'Nothing is out.');
  h += '<div class="gpr-h">Age of what is out</div>';
  h += _gprRows('age', m.outstanding.ageing.filter(b => b.passes > 0 || b.k.indexOf('No') < 0), b => _gprRow(b.k + (b.k === 'No date' ? '' : ' days'), [b.passes + (b.passes === 1 ? ' pass' : ' passes'), _gprUnitText(b.units)], ''), 'Nothing is out.');
  h += '<div class="gpr-h">Period</div><div class="gpr-tools"><div class="gpr-chips">' + pre('7', 'Last 7 days') + pre('30', 'Last 30 days') + pre('month', 'This month') + pre('90', 'Last 90 days') + pre('custom', 'Custom') + '</div>';
  if (_gpr.preset === 'custom') h += '<div class="gpr-dates"><label>From <input type="date" id="gpr-from" class="gpr-input" value="' + _gprEsc(_gpr.from || r.from) + '" onchange="window.gprCustom()"></label><label>To <input type="date" id="gpr-to" class="gpr-input" value="' + _gprEsc(_gpr.to || r.to) + '" onchange="window.gprCustom()"></label></div>';
  h += '<div class="gpr-sub">' + _gprEsc(r.from) + ' to ' + _gprEsc(r.to) + ', grouped by ' + (m.gran === 'day' ? 'day' : m.gran === 'week' ? 'week' : 'month') + '. The sections below this line follow this period, except "Short and over".</div></div>';
  h += '<div class="gpr-h">What went out (' + m.went.total + ' passes)</div>';
  h += _gprRows('wType', m.went.byType, e => _gprRow(e.label, [e.count + (e.count === 1 ? ' pass' : ' passes'), _gprUnitText(e.units)], ''), 'No passes in this period.');
  h += '<div class="gpr-h2">By ' + m.gran + '</div>' + _gprRows('wPer', m.went.periods, e => _gprRow(e.label, [e.count + (e.count === 1 ? ' pass' : ' passes'), _gprUnitText(e.units)], Object.keys(e.types).map(t => (GPR_TYPE_LABEL[t] || t) + ' ' + e.types[t]).join(', ')), 'No passes in this period.');
  h += '<div class="gpr-h2">By party</div>' + _gprRows('wParty', m.went.byParty, e => _gprRow(e.name, [e.count + (e.count === 1 ? ' pass' : ' passes'), _gprUnitText(e.units)], ''), 'No passes in this period.');
  h += '<div class="gpr-h">Returns in this period (' + m.returns.loads + ' loads)</div>';
  if (m.returns.voided || m.returns.legacy) h += '<div class="gpr-note">Not counted: ' + m.returns.voided + ' void and ' + m.returns.legacy + ' old-shape returns in this period.</div>';
  h += _gprRows('rParty', m.returns.byParty, e => _gprRow(e.name, [e.loads + (e.loads === 1 ? ' load' : ' loads'), _gprUnitText(e.units) + ' back'], ''), 'No counted returns in this period.');
  h += '<div class="gpr-h2">Turnaround, new-shape returns only</div>' + _gprRows('turn', m.turnaround, e => _gprRow(e.name, [e.completed + ' completed', 'median ' + e.median + ' days', 'longest ' + e.longest + ' days'], ''), 'No pass has been completed by a counted return yet.');
  h += '<div class="gpr-h">Short and over (all time)</div>' + _gprRows('short', m.returns.shortOver, e => _gprRow(e.name, [e.closedShort ? e.closedShort + ' closed short (' + _gprUnitText(e.short) + ' short)' : 'no closed short', e.over ? e.over + ' over-returned (' + _gprUnitText(e.overQty) + ' over)' : 'none over'], ''), 'No pass was closed short or over-returned.');
  h += '<div class="gpr-h">Fabric issues to cutting (' + m.fabricIssues.total + ')</div>';
  h += _gprRows('fMaster', m.fabricIssues.byMaster, e => _gprRow(e.master, [e.issues + (e.issues === 1 ? ' issue' : ' issues'), _gprUnitText(e.units)], 'POs: ' + (e.pos.join(', ') || 'none')), 'No fabric was issued in this period.');
  h += '<div class="gpr-h2">By PO</div>' + _gprRows('fPo', m.fabricIssues.byPo, e => _gprRow(e.po, [e.issues + (e.issues === 1 ? ' issue' : ' issues'), _gprUnitText(e.units)], 'Cutting master: ' + (e.masters.join(', ') || 'none')), 'No fabric was issued in this period.');
  const c = m.counts;
  h += '<div class="gpr-h">Closed, void and requests</div><div class="gpr-list">'
    + _gprRow('Closed short (all time)', [String(c.closedShort)], '') + _gprRow('Void passes', [c.voidPasses + ' in total', c.voidPassesInRange + ' in this period'], '') + _gprRow('Void returns', [String(c.voidReturns)], '')
    + (c.requests ? _gprRow('Edit and removal requests in this period', [c.requests.total + ' filed', c.requests.pending + ' waiting', c.requests.approved + ' approved', c.requests.rejected + ' rejected'], '') : '<div class="gpr-note">Requests could not be read, so they are not counted here.</div>') + '</div>';
  const k = m.checks;
  const chk = (n, l) => _gprRow(l, [String(n)], '');
  h += '<div class="gpr-h">Data checks</div><div class="gpr-list">'
    + chk(k.noDecision.length, 'Passes with no tracking decision (' + k.processLike.length + ' look like process work)') + chk(k.zeroQty.length, 'Passes with a quantity of 0') + chk(k.legacyReturns, 'Old-shape returns (shown, never counted)')
    + chk(k.legacyNoPass.length, 'Old-shape returns that name no pass on file') + chk(k.outstandingNoExpectedBack.length, 'Passes out with no expected-back day') + chk(k.noDestination.length, 'Passes with no destination')
    + (k.issuesNoPo == null ? '<div class="gpr-note">Fabric issues naming a missing PO were not checked: the PO list is not loaded.</div>' : chk(k.issuesNoPo.length, 'Fabric issues naming a PO that is not on file'))
    + chk(k.saleLikeOther.length, 'Passes saved as "Other" that read like a sale') + chk(k.partyConflicts, 'Party spellings that clash with a saved party') + '</div>';
  h += '<div class="gpr-h">Excel</div><div class="gpr-sub">Each file is named with its range or date.</div><div class="gpr-actions">'
    + '<button type="button" class="gpr-btn" onclick="window.gprExportOutstanding()">Out now (as of today)</button>'
    + '<button type="button" class="gpr-btn" onclick="window.gprExportPasses()">Passes in this period</button>'
    + '<button type="button" class="gpr-btn" onclick="window.gprExportReturns()">Returns in this period</button></div>'
    + '<div class="gpr-actions"><select id="gpr-party" class="gpr-input" onchange="window.gprPickParty(this.value)" aria-label="Party for the statement"><option value="">Party statement: choose a party</option>'
    + gpcDirectory(allPasses, allReturns, (typeof _gpp !== 'undefined' && _gpp && Array.isArray(_gpp.parties)) ? _gpp.parties : [], { today: m.today, settings: (typeof gppSettings === 'function') ? gppSettings() : null }).list.map(e => '<option value="' + _gprEsc(e.key) + '"' + (_gpr.party === e.key ? ' selected' : '') + '>' + _gprEsc(e.name) + '</option>').join('')
    + '</select><button type="button" class="gpr-btn" onclick="window.gprExportParty()">Download statement</button></div>';
  return h;
}
window.gprToggle = function (k) { _gpr.open[k] = !_gpr.open[k]; gprPaint(); };
window.gprPreset = function (k) { _gpr.preset = ['7', '30', 'month', '90', 'custom'].indexOf(k) >= 0 ? k : '30'; gprPaint(); };
window.gprCustom = function () {
  const a = document.getElementById('gpr-from'), b = document.getElementById('gpr-to');
  _gpr.from = a ? a.value : ''; _gpr.to = b ? b.value : '';
  if (_gpr.from && _gpr.to && _gpr.from > _gpr.to) { try { showToast('The start day is after the end day.', true); } catch (e) { /* silent */ } return; }
  gprPaint();
};
window.gprPickParty = function (k) { _gpr.party = String(k || ''); };

// The Registry's Export button already calls window.gpRegExport: hand it to the version that names the range and adds the Filters sheet.
if (typeof window !== 'undefined' && typeof window.gpRegExport === 'function') window.gpRegExport = window.gprExportRegistry;

// Opening the app: wrap startApp (the js/boards.js pattern), never awaited, never blocking the first render.
if (typeof window !== 'undefined' && typeof window.startApp === 'function' && !window.startApp.__gpr) {
  const _gprOrig = window.startApp;
  window.startApp = async function () {
    const r = await _gprOrig.apply(this, arguments);
    try { gprDigestSoon(0); } catch (e) { /* silent */ }
    return r;
  };
  window.startApp.__gpr = true;
}
// Opening the Gate Pass page also asks (cheap: once a day, a decider, loaded data).
if (typeof window !== 'undefined' && typeof window.switchGPTab === 'function' && !window.switchGPTab.__gpr) {
  const _gprSw = window.switchGPTab;
  window.switchGPTab = function () { const r = _gprSw.apply(this, arguments); try { gprDigestSoon(1); } catch (e) { /* silent */ } return r; };
  window.switchGPTab.__gpr = true;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { GPR_DECIDERS, GPR_AGE_BUCKETS, gprCanSee, gprGranFor, gprBuild, gprDigestPlan, gprRunDigest, gprSheetPasses, gprSheetOutstanding, gprSheetReturns, gprPartyStatement };
}
