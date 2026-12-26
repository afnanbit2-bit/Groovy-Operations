/* Gate Pass Stage 8: reports, Excel exports and the daily overdue digest (js/gp-reports.js over js/gp-core.js and js/gatepass.js).
   Plain node, the harness stubs and an in-memory Firestore. Fixtures use FAKE party names and fixed 2026 days (today = 2026-12-10).
   Held: every figure by a hand-computed fixture AND against the app's own predicates (_gpIsOutstanding, _gpReturnStatus, _gpRetCounts),
   each aggregate equal to the list behind it, void / cancelled / old-shape returns never counted, units never added across, PKT days,
   the tab and its audience, honest states (loading, failed read, empty), the exports (names carry the range, status column, filters
   sheet), the digest (deciders only, once a day, only-if-absent, escaped, never throws, nothing when nothing is overdue), the request
   bells are Stage 3's and are not raised twice, and the script plumbing.
   NOT proved: a real screen (smoke-layout fragments), real Firestore, a real Excel file opened in Excel. */
'use strict';
const fs = require('fs'), path = require('path');
const { loadApp, suite, ROOT } = require('./harness');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
const J = JSON.stringify;
const HOSTILE = '<img src=x onerror=alert(1)>';
const U = (u, role) => ({ u, name: u[0].toUpperCase() + u.slice(1), role: role || (u === 'afnan' || u === 'ammar' ? 'owner' : u === 'abbas' ? 'worker' : 'manager') });
const TODAY = '2026-12-10';
const ms = d => Date.parse(d + 'T12:00:00+05:00');
// The app reads the real clock for 'overdue'; the fixtures are written for 2026-12-10, so pin Date there (not the real day).
const FIXED_NOW = ms(TODAY);
class FakeDate extends Date { constructor(...x) { super(...(x.length ? x : [FIXED_NOW])); } static now() { return FIXED_NOW; } }
const P = (id, dest, date, o) => Object.assign({ id, dest, date, gpType: 'garments', gpReason: 'process', expectReturn: true, totalUnits: 100, ts: ms(date), article: 'Art ' + id }, o || {});
const R = (id, gp, date, qty, unit, o) => Object.assign({ id, gpNum: gp, date, ts: ms(date), returnedQty: qty, unit, status: 'Partial' }, o || {});

function fixture(hostile) {
  const A = hostile ? HOSTILE : 'Mill A';
  const passes = [
    P('GP-1', A, '2026-11-01', { expectedBack: '2026-11-15' }),                                           // out 100, overdue, age 39
    P('GP-2', A, '2026-12-05', { totalUnits: 50, expectedBack: '2026-12-20' }),                           // out 30 after a return of 20
    P('GP-3', 'Dye B', '2026-09-01', { gpType: 'fabric', fabricQty: 40, fabricUnit: 'kg', totalUnits: 0, expectedBack: '2026-09-20' }),   // out 40 kg, overdue, age 100
    P('GP-4', A, '2026-12-01', { totalUnits: 10, expectedBack: '2026-12-10', expectReturn: false, returnStatus: 'Complete' }),                           // fully back in 3 days
    P('GP-5', A, '2026-12-02', { totalUnits: 99, voided: { at: ms('2026-12-03'), byName: 'Afnan', reason: 'wrong' } }),
    P('GP-6', A, '2026-12-09', { gpType: 'item', totalUnits: 2, assetItems: [{ name: 'Frame', qty: 2, returnable: true }] }),   // out 2 qty, no expectedBack
    P('GP-7', 'Dye B', '2026-12-02', { totalUnits: 80, expectReturn: false, closedShort: true, closedAt: ms('2026-12-08'), closeReason: 'lost', returnStatus: 'Closed short' }),
    P('GP-8', '', '2026-12-02', { gpType: 'fabric', gpReason: undefined, poId: '125', cutMaster: 'Master X', fabricQty: 25, fabricUnit: 'kg', totalUnits: 0, expectReturn: false }),
    P('GP-9', '', '2026-12-03', { gpType: 'fabric', gpReason: undefined, poId: 'PO-125', cutMaster: 'Master X', fabricQty: 15, fabricUnit: 'kg', totalUnits: 0, expectReturn: false }),
    P('GP-10', A, '2026-12-06', { totalUnits: 7, expectReturn: false, purpose: 'dyeing' }),               // not tracked, looks like process work
    P('GP-11', 'Cust C', '2026-12-07', { totalUnits: 5, expectReturn: false, gpReason: 'sale', sale: true }),
    P('GP-12', '', '2026-12-04', { gpType: 'fabric', gpReason: undefined, poId: 'PO-999', cutMaster: 'Master Y', fabricQty: 10, fabricUnit: 'kg', totalUnits: 0, expectReturn: false }),
    P('GP-13', '', '2026-10-01', { totalUnits: 10, expectReturn: false, gpReason: 'other' }),             // no destination, not tracked
    P('GP-14', 'Mill A', '2026-10-02', { totalUnits: 0, expectReturn: false, gpReason: 'other' })          // quantity 0
  ];
  const returns = [
    R('RET-1', 'GP-1', '2026-12-01', 100, undefined, { unit: undefined }),                                // OLD SHAPE: never counted
    R('RET-2', 'GP-2', '2026-12-08', 20, 'pcs'),
    R('RET-4', 'GP-4', '2026-12-04', 10, 'pcs', { status: 'Complete' }),
    R('RET-7', 'GP-7', '2026-12-06', 60, 'pcs'),
    R('RET-9', 'GP-2', '2026-12-09', 5, 'pcs', { voided: { at: ms('2026-12-09'), reason: 'typo' } }),     // void: never counted
    R('RET-0', 'GP-NONE', '2026-12-02', 3, undefined, { unit: undefined })                                // old shape naming no pass
  ];
  return { passes, returns };
}
function makeFs() {
  const store = new Map(), stats = { plain: [], reads: [] };
  const fail = { setDoc: null, getDoc: null };
  const api = {
    db: { __db: 1 }, collection: (_d, n) => ({ __coll: n }), doc: (a, ...segs) => ({ path: segs.join('/'), id: segs[segs.length - 1] }),
    setDoc: async (r, d) => { if (fail.setDoc) throw fail.setDoc; stats.plain.push(r.path); store.set(r.path, clone(d)); },
    getDoc: async r => { stats.reads.push(r.path); if (fail.getDoc) throw fail.getDoc; return { exists: () => store.has(r.path), data: () => clone(store.get(r.path)) }; },
    getDocs: async c => { stats.reads.push(c.__coll); return { metadata: { fromCache: false }, docs: [] }; }
  };
  return { store, stats, fail, api };
}
function xlsxStub() {
  const log = { files: [], books: [] };
  return { log, XLSX: { utils: { book_new: () => ({ sheets: [] }), aoa_to_sheet: a => ({ aoa: a }), book_append_sheet: (wb, ws, n) => wb.sheets.push({ n, aoa: ws.aoa }) }, writeFile: (wb, f) => { log.files.push(f); log.books.push(wb); } } };
}
function app(user, o) {
  o = o || {};
  const f = o.fixture || fixture(o.hostile), fs0 = makeFs(), ls = new Map();
  const a = loadApp({ files: ['js/ph-core.js', 'js/gp-core.js', 'js/gatepass.js', 'js/gp-reports.js'], session: user, globals: Object.assign({}, fs0.api, { Date: FakeDate,
    allPasses: [], allReturns: [], allFabricInventory: [], allFabricMovements: [], allGPEditRequests: [], allFabricIn: [], allHRMNotifs: [], gpActiveTab: 'reports', gpPage: 1, gpRowIdx: 0,
    loadData: async () => {}, _posLoadFailed: o.posFailed === undefined ? [] : o.posFailed, logActivity: () => {},
    localStorage: { getItem: k => ls.has(k) ? ls.get(k) : null, setItem: (k, v) => ls.set(k, String(v)) }, _renderHRMNotifBadge: () => {}
  }, o.globals || {}) });
  a.fs = fs0; a.ls = ls;
  f.passes.forEach(p => a.ctx.allPasses.push(clone(p))); f.returns.forEach(r => a.ctx.allReturns.push(clone(r)));
  (o.requests || []).forEach(r => a.ctx.allGPEditRequests.push(clone(r)));
  return a;
}
const build = (a, extra) => a.run('gprBuild(' + J(Object.assign({ passes: a.ctx.allPasses, returns: a.ctx.allReturns, today: TODAY, from: '2026-11-11', to: TODAY }, extra || {})) + ')');
const sorted = x => x.slice().sort();
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };

module.exports = async function () {
  const s = suite('gp-reports');
  const a = app(U('afnan'));
  const m = build(a);

  s.section('out now, by party: hand-computed, and equal to the app\'s own predicates');
  {
    const o = m.outstanding;
    s.eq('passes out = 4 (GP-1, GP-2, GP-3, GP-6)', o.totals.passes, 4);
    s.eq('overdue = 2 (GP-1, GP-3)', o.totals.overdue, 2);
    s.eq('oldest out = 100 days (GP-3)', o.totals.oldestDays, 100);
    s.eq('oldest OVERDUE = 100 days', o.totals.oldestOverdueDays, 100);
    s.eq('units are kept apart: 130 pcs, 40 kg, 2 qty (never added)', J(Object.keys(o.totals.units).sort().map(k => k + ':' + o.totals.units[k])), J(['kg:40', 'pcs:130', 'qty:2']));
    s.eq('Mill A: 3 passes, 1 overdue, 130 pcs + 2 qty out, oldest 2026-11-01', J([o.byParty[0].name, o.byParty[0].passes, o.byParty[0].overdue, o.byParty[0].out.pcs, o.byParty[0].out.qty, o.byParty[0].oldest]), J(['Mill A', 3, 1, 130, 2, '2026-11-01']));
    s.eq('Dye B second: 1 pass, 1 overdue, 40 kg', J([o.byParty[1].name, o.byParty[1].passes, o.byParty[1].overdue, o.byParty[1].out.kg]), J(['Dye B', 1, 1, 40]));
    s.eq('the pass ids equal the app\'s _gpIsOutstanding over live passes', J(sorted(o.ids)), J(sorted(a.run('allPasses.filter(p=>!p.cancelled&&_gpIsOutstanding(p)).map(p=>p.id)'))));
    s.eq('the overdue ids equal the Returns tab\'s Overdue status (for passes with an expected-back day)', J(sorted(o.overdueIds)), J(sorted(a.run("allPasses.filter(p=>!p.cancelled&&p.expectedBack&&_gpIsOutstanding(p)&&_gpReturnStatus(p)==='Overdue').map(p=>p.id)"))));
    s.eq('every party row\'s count equals its id list', J(o.byParty.map(e => e.passes === e.ids.length && e.overdue === e.overdueIds.length)), J([true, true]));
    s.eq('the party rows add up to the total', o.byParty.reduce((n, e) => n + e.passes, 0), o.totals.passes);
    s.ok('a void pass (GP-5, 99 pcs) is in no figure', o.ids.indexOf('GP-5') < 0 && o.totals.units.pcs === 130);
    s.ok('the old-shape return RET-1 (100 pcs) did NOT close GP-1', o.ids.indexOf('GP-1') >= 0);
    s.ok('the voided return RET-9 (5 pcs) did not reduce GP-2: 50 - 20 = 30 left', (o.byParty[0].ids.indexOf('GP-2') >= 0) && m.outstanding.ageing[0].units.pcs === 30);
  }

  s.section('ageing of what is out');
  {
    const g = m.outstanding.ageing, by = {}; g.forEach(b => by[b.k] = b);
    s.eq('0-7: GP-2 and GP-6 (30 pcs, 2 qty)', J([by['0-7'].passes, by['0-7'].units.pcs, by['0-7'].units.qty]), J([2, 30, 2]));
    s.eq('8-14, 15-30: nothing', J([by['8-14'].passes, by['15-30'].passes]), J([0, 0]));
    s.eq('31-60: GP-1 (100 pcs)', J([by['31-60'].passes, by['31-60'].units.pcs, by['31-60'].ids]), J([1, 100, ['GP-1']]));
    s.eq('Over 60: GP-3 (40 kg)', J([by['Over 60'].passes, by['Over 60'].units.kg]), J([1, 40]));
    s.eq('the buckets add up to the passes out', g.reduce((n, b) => n + b.passes, 0), m.outstanding.totals.passes);
    s.ok('no "No date" row when every pass has a date', !by['No date']);
    const edge = build(app(U('afnan'), { fixture: { passes: [P('E1', 'X', '2026-12-03', { expectedBack: '2026-12-30' }), P('E2', 'X', '2026-12-02', { expectedBack: '2026-12-30' }), P('E3', 'X', '2026-11-10', { expectedBack: '2026-12-30' }), P('E4', 'X', '2026-10-11', { expectedBack: '2026-12-30' }), P('E5', 'X', '2026-10-10', { expectedBack: '2026-12-30' })], returns: [] } }));
    const eb = {}; edge.outstanding.ageing.forEach(b => eb[b.k] = b.ids.join());
    s.eq('edges: 7 days is 0-7, 8 is 8-14, 30 is 15-30, 60 is 31-60, 61 is Over 60', J([eb['0-7'], eb['8-14'], eb['15-30'], eb['31-60'], eb['Over 60']]), J(['E1', 'E2', 'E3', 'E4', 'E5']));
  }

  s.section('what went out (range 2026-11-11 to 2026-12-10, by day)');
  {
    const w = m.went;
    s.eq('grouped by day (30 days)', w.gran, 'day');
    s.eq('9 passes: 6 outward (GP-2,4,6,7,10,11) + 3 fabric issues; void GP-5 excluded', w.total, 9);
    const t = {}; w.byType.forEach(e => t[e.type] = e);
    s.eq('garments 5 passes, 152 pcs', J([t.garments.count, t.garments.units.pcs]), J([5, 152]));
    s.eq('item 1 pass, 2 qty', J([t.item.count, t.item.units.qty]), J([1, 2]));
    s.eq('fabric issues 3, 50 kg', J([t.issue.count, t.issue.units.kg]), J([3, 50]));
    s.ok('fabric pass GP-3 (September) is outside the range', !w.byType.some(e => e.ids.indexOf('GP-3') >= 0));
    s.eq('8 days have passes; 2026-12-02 holds two (GP-7 and the issue GP-8)', J([w.periods.length, w.periods.find(p => p.key === '2026-12-02').count]), J([8, 2]));
    s.eq('periods are in date order', J(w.periods.map(p => p.key)), J(w.periods.map(p => p.key).sort()));
    s.eq('by party: Mill A 4 passes (67 pcs + 2 qty), Cust C 1, Dye B 1; issues are not a party', J(w.byParty.map(e => [e.name, e.count])), J([['Mill A', 4], ['Cust C', 1], ['Dye B', 1]]));
    s.eq('Mill A\'s units are separate', J([w.byParty[0].units.pcs, w.byParty[0].units.qty]), J([67, 2]));
    s.eq('the periods add up to the total, the types add up, the parties + issues add up', J([w.periods.reduce((n, p) => n + p.count, 0), w.byType.reduce((n, e) => n + e.count, 0), w.byParty.reduce((n, e) => n + e.count, 0) + 3]), J([9, 9, 9]));
    s.eq('week grouping starts on Monday (2026-12-09 is a Wednesday: week of 2026-12-07)', build(a, { gran: 'week' }).went.periods.some(p => p.key === '2026-12-07' && p.label === 'Week of 2026-12-07'), true);
    s.eq('month grouping is YYYY-MM', build(a, { gran: 'month' }).went.periods.map(p => p.key).join(), '2026-12');
    s.eq('auto grouping: 31 days day, 150 days week, over that month', J([a.run("gprGranFor('2026-11-10','2026-12-10')"), a.run("gprGranFor('2026-07-14','2026-12-10')"), a.run("gprGranFor('2026-06-01','2026-12-10')")]), J(['day', 'week', 'month']));
  }

  s.section('returns, shortages, turnaround');
  {
    const r = m.returns;
    s.eq('3 counted loads in the period (RET-2, RET-4, RET-7)', r.loads, 3);
    s.eq('1 void and 1 old-shape return in the period are said, not counted', J([r.voided, r.legacy]), J([1, 2]));
    s.eq('Mill A 2 loads 30 pcs; Dye B 1 load 60 pcs', J(r.byParty.map(e => [e.name, e.loads, e.units.pcs])), J([['Mill A', 2, 30], ['Dye B', 1, 60]]));
    s.eq('shortages: Dye B closed short 20 pcs (80 sent, 60 back); nobody over-returned', J(r.shortOver.map(e => [e.name, e.closedShort, e.short.pcs || 0, e.over])), J([['Dye B', 1, 20, 0]]));
    s.eq('turnaround: Mill A one completed pass, 3 days (GP-4)', J(m.turnaround.map(e => [e.name, e.completed, e.median, e.longest])), J([['Mill A', 1, 3, 3]]));
    const over = build(app(U('afnan'), { fixture: { passes: [P('O1', 'Z', '2026-12-01', { totalUnits: 10, expectedBack: '2026-12-10' })], returns: [R('RT1', 'O1', '2026-12-03', 14, 'pcs')] } }));
    s.eq('an over-return is counted by the app\'s tolerance (14 back of 10: 4 over)', J(over.returns.shortOver.map(e => [e.over, e.overQty.pcs])), J([[1, 4]]));
    s.eq('the return ids behind a party row equal its loads', J(r.byParty.map(e => e.ids.length === e.loads)), J([true, true]));
  }

  s.section('fabric issues per cutting master and per PO');
  {
    const f = m.fabricIssues;
    s.eq('3 issues in the period', f.total, 3);
    s.eq('Master X: 2 issues, 40 kg, one PO (125 and PO-125 are the same PO)', J(f.byMaster.map(e => [e.master, e.issues, e.units.kg, e.pos])), J([['Master X', 2, 40, ['PO-125']], ['Master Y', 1, 10, ['PO-999']]]));
    s.eq('by PO: PO-125 2 issues 40 kg (Master X), PO-999 1', J(f.byPo.map(e => [e.po, e.issues, e.units.kg, e.masters])), J([['PO-125', 2, 40, ['Master X']], ['PO-999', 1, 10, ['Master Y']]]));
    s.ok('a fabric issue is never "out" and never a party pass', m.outstanding.ids.indexOf('GP-8') < 0 && !m.went.byParty.some(e => e.ids.indexOf('GP-8') >= 0));
  }

  s.section('counts and data checks');
  {
    const q = [{ id: 'q1', ts: ms('2026-12-05'), status: 'pending' }, { id: 'q2', ts: ms('2026-12-06'), status: 'approved' }, { id: 'q3', ts: ms('2026-12-07'), status: 'rejected' }, { id: 'q4', ts: ms('2026-10-01'), status: 'pending' }];
    const c = build(a, { requests: q });
    s.eq('closed short 1, void passes 1, void returns 1', J([c.counts.closedShort, c.counts.voidPasses, c.counts.voidReturns]), J([1, 1, 1]));
    s.eq('void passes in the period: GP-5 voided 2026-12-03', c.counts.voidPassesInRange, 1);
    s.eq('requests in the period: 3 (the October one is outside)', J([c.counts.requests.total, c.counts.requests.pending, c.counts.requests.approved, c.counts.requests.rejected]), J([3, 1, 1, 1]));
    s.eq('requests that could not be read are null, not zero', build(a, { requests: null }).counts.requests, null);
    const k = m.checks;
    s.eq('no tracking decision: GP-10 and GP-13; GP-10 looks like process work', J([k.noDecision, k.processLike]), J([['GP-10', 'GP-13'], ['GP-10']]));
    s.eq('quantity 0: GP-14', J(k.zeroQty), J(['GP-14']));
    s.eq('old-shape returns 2, one naming no pass (RET-0)', J([k.legacyReturns, k.legacyNoPass]), J([2, ['RET-0']]));
    s.eq('out with no expected-back day: GP-6', J(k.outstandingNoExpectedBack), J(['GP-6']));
    s.eq('no destination: GP-13', J(k.noDestination), J(['GP-13']));
    s.eq('issues naming a missing PO are NOT checked when the PO list is not loaded (null, never 0)', k.issuesNoPo, null);
    const withPo = build(a, { pos: [{ id: 'PO-125' }] });
    s.eq('with the PO list: PO-999 is missing (GP-12); 125 and PO-125 match', J(withPo.checks.issuesNoPo), J(['GP-12']));
  }

  s.section('PKT days are the same under every device clock');
  s.eq('20:00 UTC on 10 Dec is already 11 Dec in Pakistan', a.run("_gprPktDay(Date.parse('2026-12-10T20:00:00Z'))"), '2026-12-11');
  s.eq('18:59 UTC is still 10 Dec; 19:00 UTC is 11 Dec', J([a.run("_gprPktDay(Date.parse('2026-12-10T18:59:00Z'))"), a.run("_gprPktDay(Date.parse('2026-12-10T19:00:00Z'))")]), J(['2026-12-10', '2026-12-11']));

  s.section('the tab: audience, states, escaping');
  for (const u of ['abbas', 'mustafa', 'afnan', 'ammar']) {
    const x = app(U(u)); x.run("gprRenderTab(document.getElementById('gp-tab-content'))");
    s.ok(u + ' sees the report', /Passes out now/.test(x.el('gp-tab-content').innerHTML) && /gptab-reports/.test(x.run('gprTabButton()')));
  }
  for (const u of ['arfat', 'raees', 'umair', 'uzaib']) {
    const x = app(U(u, 'manager')); x.run("gprRenderTab(document.getElementById('gp-tab-content'))");
    s.ok(u + ' gets a refusal note, no figure, and no tab button', !/Passes out now/.test(x.el('gp-tab-content').innerHTML) && /Reports are for/.test(x.el('gp-tab-content').innerHTML) && x.run('gprTabButton()') === '');
  }
  {
    const x = app(U('afnan'), { posFailed: null }); x.run("gprRenderTab(document.getElementById('gp-tab-content'))");
    s.ok('still loading: a message, no tiles', /still loading/.test(x.el('gp-tab-content').innerHTML) && !/gpr-tile/.test(x.el('gp-tab-content').innerHTML));
    const y = app(U('afnan'), { posFailed: ['gatepasses'] }); y.run("gprRenderTab(document.getElementById('gp-tab-content'))");
    s.ok('a failed read names the collection and shows NO zeros', /Could not read gatepasses/.test(y.el('gp-tab-content').innerHTML) && !/gpr-tile/.test(y.el('gp-tab-content').innerHTML) && /nothing here is a zero/.test(y.el('gp-tab-content').innerHTML));
    const z = app(U('afnan'), { fixture: { passes: [], returns: [] } }); z.run("gprRenderTab(document.getElementById('gp-tab-content'))");
    s.ok('an empty book says so in words, never an empty table', /Nothing is out\./.test(z.el('gp-tab-content').innerHTML) && /No passes in this period\./.test(z.el('gp-tab-content').innerHTML));
    const h = app(U('afnan'), { hostile: true }); h.run("gprRenderTab(document.getElementById('gp-tab-content'))");
    s.ok('a hostile party name is text, never markup', !/<img src=x/.test(h.el('gp-tab-content').innerHTML) && /&lt;img src=x/.test(h.el('gp-tab-content').innerHTML));
    s.ok('every user string goes through _gprEsc (no raw name interpolation)', !/\$\{[^}]*\.(name|master|po)\b[^}]*\}/.test(read('js/gp-reports.js')));
    const w = app(U('afnan')); w.run("window.switchGPTab('reports')");
    s.ok('switchGPTab("reports") routes to the report', /Passes out now/.test(w.el('gp-tab-content').innerHTML) || /Passes out now/.test((w.el('gp-pane-other') || {}).innerHTML || ''));
    w.run("window.gprPreset('7')");
    s.ok('a period chip repaints with that period', /Last 7 days/.test((w.el('gp-pane-other') || {}).innerHTML + w.el('gp-tab-content').innerHTML) && /2026|\d{4}-\d{2}-\d{2} to/.test(w.el('gp-pane-other').innerHTML + w.el('gp-tab-content').innerHTML));
    const t = a.run("renderGatePass()");
    s.ok('the page head carries the Reports tab for a manager', /id="gptab-reports"/.test(t));
    const t2 = app(U('arfat', 'manager')).run('renderGatePass()');
    s.ok('...and not for Arfat', !/gptab-reports/.test(t2));
  }

  s.section('Excel: names, status column, filters, empty');
  {
    const x = xlsxStub();
    const b = app(U('afnan'), { globals: { XLSX: x.XLSX } });
    b.run("_gpRegFrom='2026-12-01';_gpRegTo='2026-12-07'");
    b.run('window.gprExportRegistry()');
    s.eq('registry export: the range is in the file name', x.log.files[0], 'gate-pass-registry_2026-12-01_to_2026-12-07.xlsx');
    const wb = x.log.books[0], passes = wb.sheets[0].aoa;
    const stIdx = passes[0].indexOf('Status');
    s.ok('a Status column exists and says Void for the void pass (GP-5)', stIdx > 0 && passes.some(r => r[2] === 'GP-5' && /^Void: wrong/.test(r[stIdx])), J(passes.map(r => r[2] + '=' + r[stIdx])));
    s.ok('the rows are exactly the on-screen filtered list', passes.length - 1 === b.run('_gpRegFiltered().length'));
    s.ok('overdue / returned / closed short are said in words', (() => { const bb = xlsxStub(); const c = app(U('afnan'), { globals: { XLSX: bb.XLSX } }); c.run('window.gprExportRegistry()'); const r = bb.log.books[0].sheets[0].aoa; const st = r[0].indexOf('Status'); const by = {}; r.slice(1).forEach(q => by[q[2]] = q[st]); return by['GP-1'] === 'Overdue' && by['GP-4'] === 'Returned' && by['GP-7'] === 'Closed short' && by['GP-2'] === 'Out (waiting for a return)'; })());
    s.ok('a Filters sheet records what was on screen', wb.sheets[1].n === 'Filters' && wb.sheets[1].aoa.some(r => r[0] === 'From' && r[1] === '2026-12-01'));
    s.ok('window.gpRegExport now IS the Stage 8 export', b.run('window.gpRegExport===window.gprExportRegistry'));
    b.run("_gpRegQ='zzzz-nothing'"); const n0 = x.log.files.length; b.run('window.gprExportRegistry()');
    s.ok('an empty filter exports nothing and says so', x.log.files.length === n0 && /Nothing to export/.test(b.state.toasts[b.state.toasts.length - 1]));
    b.run("_gpRegQ='';_gpRegFrom='';_gpRegTo=''"); b.run('window.gprExportRegistry()');
    s.ok('no range typed: the name uses the dates actually exported', /^gate-pass-registry_2026-09-01_to_2026-12-09\.xlsx$/.test(x.log.files[x.log.files.length - 1]), x.log.files[x.log.files.length - 1]);
    b.run('window.gprExportOutstanding()');
    s.eq('outstanding export: as-of date in the name; two sheets', J([x.log.files[x.log.files.length - 1], x.log.books[x.log.books.length - 1].sheets.map(q => q.n)]), J(['gate-pass-outstanding_as-of_' + b.run('_gprToday()') + '.xlsx', ['Outstanding', 'Passes out']]));
    const os = b.run('gprSheetOutstanding(gprBuild({passes:allPasses,returns:allReturns,today:"' + TODAY + '"}))');
    s.eq('the outstanding sheet is one row per party with the unit text', J(os.aoa.slice(0, 2).map(r => r.slice(0, 5))), J([['Party', 'Passes out', 'Overdue', 'Oldest pass date', 'Quantity still out'], ['Mill A', 3, 1, '2026-11-01', '130 pcs, 2 qty']]));
    b.run('window.gprExportReturns()');
    const rs = x.log.books[x.log.books.length - 1].sheets[0].aoa, ci = rs[0].indexOf('Counted?');
    s.ok('returns export: RET-1 says old record, RET-9 says void, RET-2 Yes; range in the name', /^gate-pass-returns_/.test(x.log.files[x.log.files.length - 1]) && rs.some(r => r[0] === 'RET-1' && /old record/.test(r[ci])) && rs.some(r => r[0] === 'RET-9' && /void/.test(r[ci])) && rs.some(r => r[0] === 'RET-2' && r[ci] === 'Yes'));
    b.run("window.gprPickParty('mill_a');window.gprExportParty()");
    const ps = x.log.books[x.log.books.length - 1];
    s.ok('party statement: summary + passes + returns, named by party and day', /^gate-pass-party_mill_a_as-of_/.test(x.log.files[x.log.files.length - 1]) && J(ps.sheets.map(q => q.n)) === J(['Summary', 'Passes', 'Returns']) && ps.sheets[0].aoa.some(r => r[0] === 'Out now' && r[1] === '130 pcs, 2 qty'));
    const f0 = x.log.files.length; b.run("window.gprPickParty('');window.gprExportParty()");
    s.ok('no party chosen: nothing exported', x.log.files.length === f0);
    const nolib = app(U('afnan')); await nolib.run('window.gprExportRegistry()');
    s.ok('no Excel library: said in words, nothing thrown', /Excel library did not load/.test(nolib.state.toasts[nolib.state.toasts.length - 1]));
  }

  s.section('the digest: who, when, once, escaped, never throws');
  {
    const plan = a.run('gprDigestPlan(gprBuild({passes:allPasses,returns:allReturns,today:"' + TODAY + '"}),"' + TODAY + '")');
    s.eq('one row per decider, deterministic ids', J(plan.map(p => p.id)), J(['abbas', 'mustafa', 'afnan', 'ammar'].map(u => 'gp_digest_2026-12-10_' + u)));
    s.eq('title and message say the numbers', J([plan[0].title, /oldest 100 days/.test(plan[0].message), /1 at Mill A, 1 at Dye B/.test(plan[0].message), /4 passes are out/.test(plan[0].message)]), J(['Gate Pass: 2 overdue', true, true, true]));
    s.eq('priority is high', plan[0].priority, 'high');
    const hp = app(U('afnan'), { hostile: true }).run('gprDigestPlan(gprBuild({passes:allPasses,returns:allReturns,today:"' + TODAY + '"}),"' + TODAY + '")');
    s.ok('a hostile party name is escaped in the bell text (the bell prints it raw)', !/<img/.test(hp[0].message + hp[0].title) && /&lt;img/.test(hp[0].message));
    s.eq('nothing overdue: no rows', a.run('gprDigestPlan(gprBuild({passes:[],returns:[],today:"' + TODAY + '"}),"' + TODAY + '")').length, 0);

    // the live run uses the real clock: build relative dates
    const pk = n => new Date(FIXED_NOW + 5 * 3600000 + n * 86400000).toISOString().slice(0, 10);
    const live = { passes: [P('L1', 'Mill A', pk(-40), { expectedBack: pk(-20) }), P('L2', 'Mill A', pk(-5), { expectedBack: pk(10) })], returns: [] };
    const d = app(U('mustafa'), { fixture: live });
    const r1 = await d.run('gprRunDigest()');
    s.eq('a decider opening the app raises one row for each of the four deciders', J([r1.raised, d.fs.stats.plain.length, d.fs.store.size]), J([4, 4, 4]));
    const row = d.fs.store.get('hrm_notifications/gp_digest_' + pk(0) + '_abbas');
    s.ok('the row is addressed to a person, not a role, and links to the page', row && row.forUser === 'abbas' && row.forRole === '' && row.actionUrl === 'gatepass' && row.priority === 'high' && Array.isArray(row.readBy) && row.readBy.length === 0, J(row));
    s.eq('the same page load does not run twice', (await d.run('gprRunDigest()')).skipped, 'already ran');
    s.eq('the day is remembered on the device', d.ls.get('groovy-gp-digest-day'), pk(0));
    const d2 = app(U('afnan'), { fixture: live });
    d2.ls.set('groovy-gp-digest-day', pk(0));
    s.eq('a second load the same PKT day does nothing', (await d2.run('gprRunDigest()')).skipped, 'ran today');
    d2.ls.clear();
    d2.fs.store.set('hrm_notifications/gp_digest_' + pk(0) + '_abbas', { id: 'x', readBy: ['abbas'] });
    const r2 = await d2.run('gprRunDigest()');
    s.eq('only-if-absent: a row that exists (even a dismissed one) is never raised again', J([r2.raised, d2.fs.store.get('hrm_notifications/gp_digest_' + pk(0) + '_abbas').id]), J([3, 'x']));
    const d3 = app(U('afnan'), { fixture: live });
    d3.ctx.allHRMNotifs.push({ _id: 'gp_digest_' + pk(0) + '_ammar' });
    const r3 = await d3.run('gprRunDigest({force:true})');
    s.ok('a row already in the bell list costs no read', r3.raised === 3 && d3.fs.stats.reads.indexOf('hrm_notifications/gp_digest_' + pk(0) + '_ammar') < 0);
    for (const u of ['arfat', 'raees', 'umair', 'uzaib']) {
      const e = app(U(u, 'manager'), { fixture: live });
      const r = await e.run('gprRunDigest()');
      s.ok(u + ' opening the app raises nothing and reads nothing', r.skipped === 'not a decider' && e.fs.stats.plain.length === 0 && e.fs.stats.reads.length === 0);
    }
    const none = app(U('afnan'), { fixture: { passes: [P('N1', 'Mill A', pk(-5), { expectedBack: pk(10) })], returns: [] } });
    const rn = await none.run('gprRunDigest()');
    s.ok('nothing overdue: nothing is written (and the day is remembered)', rn.raised === 0 && none.fs.stats.plain.length === 0 && none.ls.get('groovy-gp-digest-day') === pk(0));
    const ld = app(U('afnan'), { fixture: live, posFailed: null });
    const rl = await ld.run('gprRunDigest()');
    s.ok('data still loading: skipped, nothing written, the day is NOT marked (it tries again)', rl.skipped === 'loading' && ld.fs.stats.plain.length === 0 && !ld.ls.has('groovy-gp-digest-day'));
    const fl = app(U('afnan'), { fixture: live, posFailed: ['returns'] });
    s.ok('a failed read of passes or returns: no digest from half the data', (await fl.run('gprRunDigest()')).skipped === 'unread' && fl.fs.stats.plain.length === 0);
    const wf = app(U('afnan'), { fixture: live }); wf.fs.fail.setDoc = new Error('permission denied');
    const rw = await wf.run('gprRunDigest()');
    s.ok('a refused write never throws, never blocks, and the day is not marked (tries again next load)', rw.raised === 0 && rw.failed === 4 && !wf.ls.has('groovy-gp-digest-day'));
    const gf = app(U('afnan'), { fixture: live }); gf.fs.fail.getDoc = new Error('offline');
    s.ok('a failed existence check never throws', (await gf.run('gprRunDigest()')).failed === 4);
    const lim = app(U('afnan'), { fixture: { passes: Array.from({ length: 60 }, (_, i) => P('M' + i, 'Party ' + i, pk(-40), { expectedBack: pk(-20) })), returns: [] } });
    const rr = await lim.run('gprRunDigest()');
    s.ok('60 overdue passes at 60 parties still make ONE row per decider (never a row per pass)', rr.raised === 4 && lim.fs.stats.plain.length === 4);
    s.ok('the message names at most 3 parties and counts the rest', /and 57 other parties/.test(lim.fs.store.get('hrm_notifications/gp_digest_' + pk(0) + '_afnan').message));
    s.ok('the digest never raises the request rows (Stage 3 owns them)', !/gp_edit_request|gp_void_request|gp_return_void_request/.test(read('js/gp-reports.js')) && /_gpeNotify\(who2,/.test(read('js/gp-edit.js')) && /_gpeNotify\(GPE_OWNERS, \{ type: 'gp_return_void_request'/.test(read('js/gp-edit.js')));
    s.ok('the open-the-app hook wraps startApp and never awaits the digest', /window\.startApp = async function[\s\S]*?gprDigestSoon\(0\)/.test(read('js/gp-reports.js')) && !/await gprRunDigest|await _gprDigest/.test(read('js/gp-reports.js').split('window.startApp = async function')[1] || ''));
  }

  s.section('the files: plumbing, no Urdu, no dialogs, tokens only, ONE counting rule');
  {
    const src = read('js/gp-reports.js'), idx = read('index.html'), sw = read('sw.js'), css = read('css/main.css');
    s.ok('no Urdu / Arabic-script character', !/[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/.test(src + (css.split('gate-pass-reports START')[1] || '').split('gate-pass-reports END')[0]));
    s.ok('no browser dialog and no emoji', !/\b(alert|confirm|prompt)\s*\(/.test(src) && !/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(src));
    s.ok('the script tag follows js/gp-nav.js (Stage 7 integration) and precedes js/fabric.js', /gp-nav\.js[^\n]*\n<script src="\/js\/gp-reports\.js[^\n]*\n(?:<script src="\/js\/gp-extras\.js[^\n]*\n)?<script src="\/js\/fabric\.js/.test(idx));
    s.ok('it is precached', /'\/js\/gp-reports\.js'/.test(sw));
    s.ok('CACHE_VERSION is v384 or later', (m2 => !!m2 && +m2[1] >= 384)(/CACHE_VERSION = 'v(\d+)'/.exec(sw)));
    const tags = [...idx.matchAll(/(gatepass|gp-reports|gp-load|main)\.(?:js|css)\?v=([A-Za-z0-9]+)/g)].map(q => q[2]);
    s.ok('every changed served file has its own ?v= tag', tags.length === 4 && new Set(tags).size === 4, J(tags));
    const blk = (css.match(/\/\* gate-pass-reports START[\s\S]*?gate-pass-reports END \*\//) || [''])[0];
    s.ok('the stylesheet block is one tagged block of .gpr- classes only', !!blk && (blk.match(/^[^@\/\n][^{]*\{/gm) || []).every(r => /\.gpr-/.test(r)));
    s.ok('the block has no literal colour (tokens only)', !/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(blk));
    s.ok('it counts through the app\'s rule: _gpRetCounts, gpcPassFacts, _gpBackState; it defines no sum of returns for outstanding', /_gpRetCounts/.test(src) && /gpcPassFacts/.test(src) && /_gpBackState/.test(src) && !/function _gpr\w*Back\w*|returnedQty[^;\n]*reduce[^;\n]*left/.test(src));
    s.ok('it never writes a gate pass, a return or stock (only hrm_notifications)', !/updateDoc|runTransaction|writeBatch|deleteDoc/.test(src) && (src.match(/setDoc\(/g) || []).length === 1 && /doc\(db, 'hrm_notifications'/.test(src));
    s.ok('every date is PKT: no toISOString().slice on a bare instant outside the PKT helper', (src.match(/toISOString\(\)\.slice/g) || []).length === 2 && /5 \* 3600000/.test(src));
    s.ok('the three hooks in the existing files are typeof-guarded one-liners', /gprTabButton==='function'\?gprTabButton\(\)/.test(read('js/gatepass.js')) && /tab==='reports'&&typeof gprRenderTab==='function'/.test(read('js/gatepass.js')) && /t==='reports'&&typeof gprPaint==='function'/.test(read('js/gp-load.js')));
  }
  return s;
};
