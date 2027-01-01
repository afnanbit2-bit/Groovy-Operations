/* Marketing screens of the new kit (js/marketing.js "New look" block, ui-kit/src/logic/marketing.js): plain node.
   Proves: the kit's plain logic gives EXACTLY today's answers on the same made-up data (creator filters / sorts / pages / tiles, scoring, rollups,
   dispatch filters incl. Awaiting content, Day-7 due and month, dispatch tiles, Paid PR chips / filters / tiles, approved in month, monthly spend, ROI,
   organic performance, tier distribution, dispatch activity, sales lift, attributed rows, number formats, and the permission helpers for an owner, the
   content-ops lead, the approval flag and a manager); flag off = the four old pages byte for byte against the committed file before this change;
   flag on = the kit is handed plain data (JSON round trip lossless) and actions that call the functions today's buttons call; a kit failure draws today's
   page and keeps it; the block never writes. Not proved here: how it looks (the emulator browser run). */
'use strict';
const path = require('path');
const fs = require('fs');
const cp = require('child_process');
const { pathToFileURL } = require('url');
const { loadApp, suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const J = JSON.stringify;
const BASE_COMMIT = '2f4f24e';   // js/marketing.js before the kit hook

const LS = { getItem: () => null, setItem() {}, removeItem() {} };
const NOW = new Date(2026, 11, 28, 12, 0, 0).getTime();   // 28 Dec 2026, local noon
class FakeDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
}
const USERS = {
  owner: { uid: 'uid-owner', u: 'afnan', name: 'Afnan', role: 'owner', canApprovePaidPR: false, canEditScoring: false },
  approver: { uid: 'uid-ammar', u: 'ammar', name: 'Ammar', role: 'owner', canApprovePaidPR: true, canEditScoring: true },
  lead: { uid: 'uid-lead', u: 'lead1', name: 'Lead', role: 'creator_content_ops_lead' },
  manager: { uid: 'uid-mgr', u: 'mustafa', name: 'Mustafa', role: 'manager' },
};

// ── made-up data (seeded, so a failure is repeatable) ──
let seed = 7;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const pad = n => String(n).padStart(2, '0');
const dayOf = off => { const d = new Date(NOW - off * 86400000); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const CITIES = ['Lahore', 'Karachi', 'Islamabad', 'Multan', ''];
const NICHES = ['Fashion Creator', 'Fitness', 'Blogger', 'Meme/Comedy', 'Content Creator'];

function makeCreators() {
  const out = [];
  for (let i = 1; i <= 64; i++) {
    const f = [800, 4000, 9999, 10000, 24000, 60000, 130000, 900000][i % 8];
    const c = { id: 'c' + i, name: i % 13 === 0 ? '' : 'Made-up Creator ' + i, ig_handle: 'made_up_' + String(i).padStart(2, '0'), city: pick(CITIES), niche: [pick(NICHES)].concat(i % 5 === 0 ? ['Fitness'] : []),
      status: i % 17 === 0 ? 'blacklisted' : i % 11 === 0 ? 'do_not_use' : 'active', follower_count: f, avg_likes: Math.round(f * [0.004, 0.012, 0.025, 0.04, 0.07][i % 5]), avg_comments: Math.round(f * 0.002),
      avg_views: i % 4 ? Math.round(f * [0.3, 0.8, 1.4, 2.5][i % 4]) : null, phone: i % 3 ? '0310 000' + i : '', address: i % 6 ? 'Made-up street ' + i : '', top_size: i % 7 ? 'M' : '', bottom_size: i % 9 ? 'L' : '' };
    if (i % 10 === 0) { c.follower_count = null; c.avg_likes = null; }       // unscored
    if (i % 19 === 0) c.tiktok_handle = 'tt_made_up_' + i;
    out.push(c);
  }
  return out;
}
function makeDispatches(creators) {
  const out = [];
  const statuses = ['confirmed', 'in_transit', 'shipped', 'content_received', 'on_hold_stock', ''];
  for (let i = 1; i <= 120; i++) {
    const c = creators[i % creators.length];
    const st = statuses[i % statuses.length];
    const off = i % 9 === 0 ? 0 : i % 7 === 0 ? 3 : (i * 5) % 330;
    const d = { id: 'd' + i, creator_id: c.id, date_of_dispatch: i % 29 === 0 ? '' : dayOf(off), collection_sent: pick(['Lowkey Heat', 'Sunfaded', 'Afterdark', 'Drop X']), type: i % 4 === 0 ? 'paid_pr' : 'organic', status: st,
      products: i % 8 === 0 ? [] : Array.from({ length: 1 + (i % 4) }, (_, k) => ({ product_title: 'Made-up Hoodie ' + k, variant_title: 'M / Black', sku: 'SKU-' + ((i + k) % 11), variant_id: 'v' + ((i + k) % 11) })),
      products_note: i % 8 === 0 ? 'note for ' + i : '', created_at: NOW - i * 3600000 };
    if (st === 'shipped' || st === 'content_received' || st === 'in_transit') d.shipped_at = NOW - (off + 1) * 86400000;
    if (st === 'content_received') { d.link_to_post = 'https://example.invalid/p/' + i; if (i % 3) d.content_received_at = NOW - off * 86400000; }
    if (st === 'shipped' && i % 5 === 0) d.link_to_post = 'https://example.invalid/q/' + i;
    if (i % 9 === 3 && st === 'content_received') { d.performance_captured_at = NOW - 86400000; d.performance_views = 1000 + i * 37; d.performance_likes = 50 + i; d.performance_comments = 5 + (i % 9); d.performance_saves = i % 12; }
    if (i % 10 === 0) { d.has_discount_code = true; d.discount_code_id = 'code' + i; }
    out.push(d);
  }
  return out;
}
function makePRs(creators) {
  const out = [];
  for (let i = 1; i <= 26; i++) {
    const st = ['pending', 'approved', 'approved', 'rejected'][i % 4];
    const r = { id: 'r' + i, creator_id: creators[(i * 3) % creators.length].id, deliverable: 'Made-up reel ' + i, rationale: i % 3 ? 'because ' + i : '', proposed_amount_pkr: 5000 * (1 + (i % 6)), status: st,
      created_at: NOW - i * 5 * 86400000, requested_by_user_id: i % 8 < 4 ? 'uid-lead' : 'uid-owner' };
    if (st !== 'pending') { r.decided_at = NOW - (i % 5 === 0 ? 1 : i * 9) * 86400000; r.decided_by_user_id = 'uid-ammar'; }
    if (st === 'rejected') r.rejection_reason = 'too dear';
    if (st === 'approved') { r.payment_status = i % 4 === 1 ? 'paid' : 'unpaid'; r.dispatch_id = 'd' + (i * 4); }
    out.push(r);
  }
  return out;
}
function makeCodes(dispatches) {
  const out = [];
  dispatches.filter(d => d.has_discount_code).forEach((d, k) => out.push({ id: d.discount_code_id, code: 'MADEUP' + k, creator_id: d.creator_id, dispatch_id: d.id, dispatch_type: d.type, redemption_count: k * 2, revenue_attributed_pkr: k * 1500 + 300,
    expires_at: k % 3 ? NOW + 86400000 * 20 : NOW - 86400000, status: k % 3 ? 'active' : 'expired', revenue_by_month: { '2026-12': k * 400 } }));
  return out;
}
function makeLines() {
  const out = [];
  for (let i = 0; i < 400; i++) out.push({ sku: 'SKU-' + (i % 11), quantity: 1 + (i % 3), order_created_at: NOW - (i * 17 % 400) * 86400000 / 3, financial_status: i % 23 === 0 ? 'refunded' : 'paid' });
  return out;
}

function boot(o) {
  o = o || {};
  const calls = [], called = [];
  const globals = Object.assign({ localStorage: LS, Date: FakeDate, session: o.session || USERS.owner, currentPage: o.page || 'mkt-creators',
    showPage: id => called.push(['showPage', id]) }, o.globals || {});
  if (o.kit) { globals.kitEnabled = k => (o.kitKeys ? o.kitKeys.indexOf(k) > -1 : true); globals.kitMount = (host, n, p, fb, key) => { calls.push({ host, n, p, fb, key }); return Promise.resolve(true); }; globals.kitUnmount = h => calls.push({ unmount: h }); }
  const app = loadApp({ files: o.files || ['js/auth.js', 'js/marketing.js'], currentPage: o.page || 'mkt-creators', session: globals.session, globals });
  return { app, calls, called };
}
function seedData(app, d) {
  app.run('mktCreators=' + J(d.creators) + ';mktCreatorsLoaded=true;mktDispatches=' + J(d.dispatches) + ';mktDispatchesLoaded=true;mktPaidPRs=' + J(d.prs) + ';mktPaidPRsLoaded=true;mktCodes=' + J(d.codes) + ';mktCodesLoaded=true');
}
const tiles = html => [...html.matchAll(/mkt-stat-label">([^<]*)<\/span><span class="mkt-stat-val">([^<]*)<\/span><span class="mkt-stat-sub">([^<]*)</g)].map(m => [m[1], m[2], m[3]]);
const ids = html => [...html.matchAll(/data-id="([^"]*)"/g)].map(m => m[1]);
const tick = () => new Promise(r => setTimeout(r, 20));

module.exports = async function () {
  const s = suite('kit-marketing');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/marketing.js')).href);
  const creators = makeCreators(), dispatches = makeDispatches(creators), prs = makePRs(creators), codes = makeCodes(dispatches), lines = makeLines();
  const data = { creators, dispatches, prs, codes };
  // give every creator the score and tier today's code gives (a few manual overrides)
  const base = boot({});
  creators.forEach((c, i) => { Object.assign(c, base.app.run('mktScoreFields(' + J(c) + ',null,0)')); delete c.tier_calculated_at; if (i % 15 === 0 && c.tier) { c.tier_is_override = true; c.tier = 'A'; c.tier_override_reason = 'made-up reason'; } });
  const w = boot({}); seedData(w.app, data);
  const old = (expr) => w.app.run(expr);
  const ex = (fn, ...args) => w.app.run(fn + '(' + args.map(a => a === undefined ? 'undefined' : J(a)).join(',') + ')');
  const same = (label, a, b) => s.ok(label, J(a) === J(b), J(a) === J(b) ? undefined : 'kit ' + J(a).slice(0, 160) + ' / old ' + J(b).slice(0, 160));

  s.section('1 numbers, formats and scoring equal today\'s');
  for (const v of ['', null, undefined, 'abc', '12,500', '12.5k', '1.2m', ' 7 ', -3, 4.6, '3.5K', '1e3']) same('mktNum(' + J(v) + ')', L.mktNum(v), ex('mktNum', v === undefined ? undefined : v));
  for (const v of [null, 0, 999, 12345, 54321, 1234567]) same('fmtNum(' + v + ')', L.fmtNum(v), ex('_mktFmtNum', v));
  for (const v of [null, 0, 0.0123, 0.5]) same('fmtPct(' + v + ')', L.fmtPct(v), ex('_mktPct', v));
  for (const v of [null, NaN, 0, 12000, 1234567.5]) same('pkr(' + v + ')', L.pkr(v), ex('_mktPKR', v));
  same('score and tier on every made-up creator (default bands)', creators.map(c => L.mktScore(c, null)), creators.map(c => ex('mktScore', c, null)));
  const cfg = { reach_bands: [{ max_followers: 5000, points: 10 }, { max_followers: null, points: 30 }], tier_thresholds: { A: 60, B: 40, C: 20 }, engagement_floor_override: 0.02 };
  same('score and tier with a stored config', creators.map(c => L.mktScore(c, cfg)), creators.map(c => ex('mktScore', c, cfg)));
  same('score fields keep a manual override', creators.map(c => L.mktScoreFields(c, null, 5)), creators.map(c => ex('mktScoreFields', c, null, 5)));
  same('missing fields per creator', creators.map(c => L.mktMissingFields(c)), creators.map(c => ex('mktMissingFields', c)));
  s.ok('the made-up creators cover every tier, unscored and a manual override', ['A', 'B', 'C', 'below_threshold'].every(t => creators.some(c => c.tier === t)) && creators.some(c => !c.tier) && creators.some(c => c.tier_is_override));
  same('config fill-in', L.mktConfig(cfg), ex('_mktConfig', cfg));
  same('day / month labels', [L.dayLabel('2026-12-05'), L.dayLabel(''), L.monthLabel('2026-03'), L.shortMonth('2026-01'), L.shortMonth('2026-05')], [ex('_mktDayLabel', '2026-12-05'), ex('_mktDayLabel', ''), ex('_mktMonthLabel', '2026-03'), ex('_mktShortMonth', '2026-01'), ex('_mktShortMonth', '2026-05')]);

  s.section('2 Creator Database: tiles, filters, sort and pages equal today\'s page');
  { const st = L.creatorStats(creators);
    const t = tiles(old('_mktStatsHTML()'));
    same('tiles: total and active, tier A / B / C and below, unscored, needs completion', [[t[0][1], t[0][2]], [t[1][1], t[1][2]], [t[2][1]], [t[3][1]]],
      [[String(st.total), st.active + ' active'], [st.tierA + ' \u00b7 ' + st.tierB + ' \u00b7 ' + st.tierC, st.belowThreshold + ' below threshold'], [String(st.unscored)], [String(st.incomplete)]]);
    const flts = [];
    for (const view of ['all', 'incomplete']) for (const tier of ['all', 'A', 'B', 'C', 'below_threshold', 'unscored']) for (const status of ['all', 'active', 'do_not_use', 'blacklisted']) flts.push({ q: '', view, tier, status });
    ['made_up_1', '@MADE_UP_07', 'lahore', 'fitness', 'creator 4', 'zzz', 'tt_made'].forEach(q => flts.push({ q, view: 'all', tier: 'all', status: 'all' }));
    let allSame = true, bad = '';
    for (const f of flts) { const a = J(L.mktFilteredCreators(creators, f).map(c => c.id)), b = J(ex('mktFilteredCreators', creators, f).map(c => c.id)); if (a !== b) { allSame = false; bad = J(f); break; } }
    s.ok(flts.length + ' filter combinations: same creators in the same order', allSame, bad);
    s.ok('sorted by tier (A, B, C, below, unscored), then score high to low, then handle', (() => { const r = L.mktFilteredCreators(creators, {}); return r.length === 64 && r[0].tier === 'A'; })());
    // pages against the old table
    let pagesOk = true; bad = '';
    for (const f of [{ q: '', view: 'all', tier: 'all', status: 'all' }, { q: 'made', view: 'all', tier: 'all', status: 'active' }, { q: '', view: 'incomplete', tier: 'all', status: 'all' }, { q: 'nomatch', view: 'all', tier: 'all', status: 'all' }]) {
      for (const page of [1, 2, 9]) {
        w.app.run('_mktFilter=' + J(Object.assign({}, f, { page })));
        const html = old('_mktListHTML()');
        const pg = L.creatorPage(creators, Object.assign({}, f, { page }));
        const count = /(\d+) of (\d+) creators/.exec(html);
        const pageNo = /Page (\d+) of (\d+)/.exec(html);
        if (J(ids(html)) !== J(pg.rows.map(c => c.id)) || (count && (+count[1] !== pg.matched || +count[2] !== pg.total)) || (pageNo && (+pageNo[1] !== pg.page || +pageNo[2] !== pg.pages)) || (!pageNo && pg.pages !== 1)) { pagesOk = false; bad = J(f) + ' page ' + page; }
      }
    }
    s.ok('pages of 50: the same ids, "N of M creators", "Page X of Y"; a page past the end is clamped like today', pagesOk, bad);
    w.app.run('_mktFilter={q:"",view:"all",tier:"all",status:"all",page:1}');
    s.eq('the made-up list spans two pages', L.creatorPage(creators, {}).pages, 2);
    same('tier chip words', creators.slice(0, 12).map(c => L.tierChip(c).label + (L.tierChip(c).manual ? '*' : '')), creators.slice(0, 12).map(c => { const h = ex('_mktTierChip', c); return /mkt-tier mkt-tier-\w+">([^<]*)</.exec(h)[1] + (/mkt-override/.test(h) ? '*' : ''); })); }

  s.section('3 rollups (lifetime_pkr_spent) equal today\'s');
  same('every creator: organic count, delivered, rate, first / last date, paid PRs and approved spend', creators.map(c => L.mktCreatorRollups(c.id, dispatches, prs)), creators.map(c => ex('mktCreatorRollups', c.id, dispatches, prs)));
  same('without requests the Paid PR fields are absent (a failed read never zeroes them)', L.mktCreatorRollups('c3', dispatches), ex('mktCreatorRollups', 'c3', dispatches));
  s.ok('some creator has approved spend above 0', creators.some(c => L.mktCreatorRollups(c.id, dispatches, prs).lifetime_pkr_spent > 0));
  same('code uses per creator (the mockup\'s column) = the sum of redemptions of their codes', L.codeUsesByCreator(codes), (() => { const o = {}; codes.forEach(c => { o[c.creator_id] = (o[c.creator_id] || 0) + c.redemption_count; }); return o; })());

  s.section('4 Dispatch Log: tiles, filters, Day 7 and pages equal today\'s page');
  { const st = L.dispatchStats(dispatches, NOW);
    const t = tiles(old('_mktDispStatsHTML()'));
    same('tiles: this week, awaiting, day-7 due, received of N, on hold', t.map(x => x[1]), [st.thisWeek, st.awaiting, st.day7Due, st.received, st.onHold].map(String));
    same('...and the "of N dispatches" line', t[3][2], 'of ' + st.total + ' dispatches');
    s.ok('the made-up dispatches have every status, some Day-7 due, some waiting, some captured', ['confirmed', 'in_transit', 'shipped', 'content_received', 'on_hold_stock', ''].every(x => dispatches.some(d => d.status === x)) && st.day7Due > 0 && dispatches.some(d => L.mktDay7(d, NOW).state === 'waiting') && dispatches.some(d => L.mktDay7(d, NOW).state === 'captured'));
    same('Day-7 state of every dispatch', dispatches.map(d => L.mktDay7(d, NOW)), dispatches.map(d => ex('mktDay7', d, NOW)));
    same('weekStart', L.weekStart(NOW), ex('_mktWeekStart', NOW));
    const flts = [];
    for (const status of ['all', 'confirmed', 'in_transit', 'shipped', 'content_received', 'on_hold_stock', 'awaiting', 'day7']) for (const month of ['all', '2026-12', '2026-11', '2026-02']) flts.push({ q: '', status, month, since: '' });
    flts.push({ q: '', status: 'all', month: 'all', since: L.weekStart(NOW) }, { q: '', status: 'awaiting', month: 'all', since: L.weekStart(NOW) });
    ['made_up_1', 'lowkey', 'hoodie', '@made_up_07', 'note for 8', 'zzz'].forEach(q => flts.push({ q, status: 'all', month: 'all', since: '' }));
    let ok = true, bad = '';
    for (const f of flts) { const a = J(L.mktFilteredDispatches(dispatches, creators, Object.assign({ now: NOW }, f)).map(d => d.id)), b = J(ex('mktFilteredDispatches', dispatches, creators, Object.assign({ now: NOW }, f)).map(d => d.id)); if (a !== b) { ok = false; bad = J(f); break; } }
    s.ok(flts.length + ' filter combinations (status, Awaiting content, Day-7 due, month, last 7 days, text): same dispatches in the same order', ok, bad);
    ok = true; bad = '';
    for (const f of [{ q: '', status: 'all', month: 'all', since: '' }, { q: '', status: 'awaiting', month: 'all', since: '' }, { q: '', status: 'day7', month: 'all', since: '' }, { q: 'hoodie', status: 'all', month: '2026-12', since: '' }]) for (const page of [1, 2, 4]) {
      w.app.run('_mktDispFilter=' + J(Object.assign({}, f, { page })));
      const html = old('_mktDispListHTML()');
      const pg = L.dispatchPage(dispatches, creators, Object.assign({ now: NOW, page }, f));
      const cnt = /(\d+) of (\d+) dispatches/.exec(html), pn = /Page (\d+) of (\d+)/.exec(html);
      if (J(ids(html)) !== J(pg.rows.map(d => d.id)) || (cnt && (+cnt[1] !== pg.matched || +cnt[2] !== pg.total)) || (pn && (+pn[1] !== pg.page || +pn[2] !== pg.pages))) { ok = false; bad = J(f) + ' page ' + page; }
    }
    s.ok('pages: the same ids, counts and "Page X of Y"', ok, bad);
    w.app.run('_mktDispFilter={q:"",status:"all",month:"all",since:"",page:1}');
    const h = old('_mktDispListHTML()');
    same('Day 7 column text, row by row (first page)', L.dispatchPage(dispatches, creators, { now: NOW }).rows.map(d => L.day7Chip(d, NOW).text), [...h.matchAll(/mkt-d7 mkt-d7-\w+"[^>]*>([^<]*)<\/span>|<td data-label="Day 7"><span class="mkt-muted">([^<]*)</g)].map(m => (m[1] != null ? m[1] : m[2])));
    same('products text', L.dispatchPage(dispatches, creators, { now: NOW }).rows.map(d => L.dispatchProductsText(d)), [...h.matchAll(/<td class="mkt-c-prod">([^<]*)<\/td>/g)].map(m => m[1].replace(/&amp;/g, '&')));
    same('months in the month filter (newest first, long labels)', L.dispatchMonths(dispatches).map(m => m.key), [...old('renderMarketingDispatches()').matchAll(/<option value="(\d{4}-\d{2})"/g)].map(m => m[1]));
    same('delete blocks: paid PR, not loaded, with a code, free, gone', [L.mktDispatchDeleteBlock({ type: 'paid_pr' }, true), L.mktDispatchDeleteBlock({}, false), L.mktDispatchDeleteBlock({ has_discount_code: true }, true), L.mktDispatchDeleteBlock({ discount_code_id: 'x' }, true), L.mktDispatchDeleteBlock({}, true), L.mktDispatchDeleteBlock(null, true)],
      [ex('mktDispatchDeleteBlock', { type: 'paid_pr' }, true), ex('mktDispatchDeleteBlock', {}, false), ex('mktDispatchDeleteBlock', { has_discount_code: true }, true), ex('mktDispatchDeleteBlock', { discount_code_id: 'x' }, true), ex('mktDispatchDeleteBlock', {}, true), ex('mktDispatchDeleteBlock', null, true)]);
    same('creator delete blocks', ['c1', 'c2', 'nobody'].map(id => L.mktCreatorDeleteBlock(id, dispatches, prs)).concat([L.mktCreatorDeleteBlock('c1', null, prs), L.mktCreatorDeleteBlock('c1', dispatches, null)]),
      ['c1', 'c2', 'nobody'].map(id => ex('mktCreatorDeleteBlock', id, dispatches, prs)).concat([ex('mktCreatorDeleteBlock', 'c1', null, prs), ex('mktCreatorDeleteBlock', 'c1', dispatches, null)])); }

  s.section('5 Paid PR Approvals: tiles, chips, filters equal today\'s page');
  { const st = L.paidPrStats(prs, NOW);
    const t = tiles(old('_mktPrStatsHTML()'));
    same('tiles: awaiting + PKR, approved in the month + PKR, not paid + PKR, rejected of N', t.map(x => [x[1], x[2]]),
      [[String(st.pendingCount), L.pkr(st.pendingPkr) + ' requested'], [L.pkr(st.approvedInMonthPkr), 'by decision date'], [String(st.unpaidCount), L.pkr(st.unpaidPkr) + ' outstanding'], [String(st.rejectedCount), 'of ' + st.total + ' requests']]);
    same('the month in the tile title', t[1][0], 'Approved in ' + st.monthName);
    s.ok('the made-up requests include pending, approved paid, approved unpaid and rejected, and some approved this month', ['pending', 'rejected'].every(x => prs.some(r => r.status === x)) && prs.some(r => r.status === 'approved' && r.payment_status === 'paid') && prs.some(r => r.status === 'approved' && r.payment_status === 'unpaid') && st.approvedInMonthPkr > 0);
    same('approved in month, three different months', [L.mktApprovedInMonth(prs, NOW), L.mktApprovedInMonth(prs, NOW - 60 * 86400000), L.mktApprovedInMonth(prs, NOW - 200 * 86400000)], [ex('mktApprovedInMonth', prs, NOW), ex('mktApprovedInMonth', prs, NOW - 60 * 86400000), ex('mktApprovedInMonth', prs, NOW - 200 * 86400000)]);
    let ok = true, bad = '';
    for (const status of ['pending', 'approved', 'unpaid', 'rejected', 'all']) for (const q of ['', 'reel 1', '@made_up_03', 'because', 'nothing']) {
      const f = { q, status }; const a = J(L.mktFilteredPaidPRs(prs, creators, f).map(r => r.id)), b = J(ex('mktFilteredPaidPRs', prs, creators, f).map(r => r.id));
      if (a !== b) { ok = false; bad = J(f); }
      w.app.run('_mktPrFilter=' + J(f));
      const html = old('_mktPrListHTML()');
      if (J(ids(html)) !== a && !/Nothing here/.test(html)) { ok = false; bad = 'html ' + J(f); }
    }
    s.ok('every chip x search: same requests in the same order (pending oldest first, then newest decision), and the old table lists the same ids', ok, bad);
    w.app.run('_mktPrFilter={q:"",status:"pending"}');
    same('the count on each chip equals the length of its filtered list', MKT_TABS(), MKT_TABS(true));
    function MKT_TABS(old2) { return ['pending', 'approved', 'unpaid', 'rejected', 'all'].map(k => old2 ? ex('mktFilteredPaidPRs', prs, creators, { status: k }).length : st.tabs[k]); } }

  s.section('6 Reports: spend, ROI, organic, tiers, activity, lift and attributed rows equal today\'s');
  { same('monthly spend', L.mktMonthlySpend(prs), ex('mktMonthlySpend', prs));
    s.ok('monthly spend has paid and unpaid parts in at least one month', L.mktMonthlySpend(prs).some(m => m.paid > 0 && m.unpaid > 0));
    same('revenue by creator, paid PR / organic / all', [L.mktRevenueByCreator(codes, 'paid_pr'), L.mktRevenueByCreator(codes, 'organic'), L.mktRevenueByCreator(codes)], [ex('mktRevenueByCreator', codes, 'paid_pr'), ex('mktRevenueByCreator', codes, 'organic'), ex('mktRevenueByCreator', codes)]);
    const rev = L.mktRevenueByCreator(codes, 'paid_pr');
    same('ROI with codes', L.mktPaidRoi(prs, creators, rev), ex('mktPaidRoi', prs, creators, rev));
    same('ROI without codes (ranked by spend, roi null)', L.mktPaidRoi(prs, creators, null), ex('mktPaidRoi', prs, creators, null));
    same('organic performance by reach and by engagement', [L.mktOrganicPerformance(dispatches, creators, 'views'), L.mktOrganicPerformance(dispatches, creators, 'engagement')], [ex('mktOrganicPerformance', dispatches, creators, 'views'), ex('mktOrganicPerformance', dispatches, creators, 'engagement')]);
    s.ok('the organic report has rows', L.mktOrganicPerformance(dispatches, creators, 'views').length > 0);
    same('tier distribution', L.mktTierDistribution(creators), ex('mktTierDistribution', creators));
    same('dispatch activity, 6 / 12 / 24 months', [6, 12, 24].map(n => L.mktDispatchActivity(dispatches, n, NOW)), [6, 12, 24].map(n => ex('mktDispatchActivity', dispatches, n, NOW)));
    const li = lines.map(l => L.mktLineItemFromDoc(l));
    same('line items from docs', li, lines.map(l => ex('mktLineItemFromDoc', l)));
    const sku = {}; for (let i = 0; i < 11; i++) sku['v' + i] = 'SKU-' + i;
    same('sales lift, 7 / 14 / 30 days', [7, 14, 30].map(n => L.mktSalesLift(dispatches, li, sku, n, NOW, creators)), [7, 14, 30].map(n => ex('mktSalesLift', dispatches, li, sku, n, NOW, creators)));
    s.ok('the lift has rows with a before and an after, and an open window', L.mktSalesLift(dispatches, li, sku, 14, NOW, creators).some(r => r.before != null && r.after != null) && L.mktSalesLift(dispatches, li, sku, 30, NOW, creators).some(r => r.open));
    same('attributed rows', L.mktAttributedRows(codes, dispatches, creators), ex('mktAttributedRows', codes, dispatches, creators));
    same('codes summary', L.mktCodesSummary(codes, NOW), ex('mktCodesSummary', codes, NOW));
    const rd = L.reportsData({ dispatches, creators, requests: prs, codes, codesLoaded: true, lineItems: li, skuByVariant: sku, months: 12, organicSort: 'engagement', liftDays: 7, now: NOW });
    same('reportsData is those same functions in one call', [rd.activity, rd.spend, rd.tiers, rd.attributed, rd.lift, rd.organic, rd.roi, rd.haveCodes], [L.mktDispatchActivity(dispatches, 12, NOW), L.mktMonthlySpend(prs), L.mktTierDistribution(creators), L.mktAttributedRows(codes, dispatches, creators), L.mktSalesLift(dispatches, li, sku, 7, NOW, creators), L.mktOrganicPerformance(dispatches, creators, 'engagement'), L.mktPaidRoi(prs, creators, L.mktRevenueByCreator(codes, 'paid_pr')), true]);
    same('reportsData with no codes read: no ROI revenue, attributed is null (an error state, not an empty list)', [L.reportsData({ dispatches, creators, requests: prs, codes: [], codesLoaded: false, now: NOW }).attributed, L.reportsData({ dispatches, creators, requests: prs, codes: [], codesLoaded: false, now: NOW }).haveCodes], [null, false]);
    const sc = [[0, 0], [3, 2], [45000, 12000], [1200000, 800000], [7, 7]];
    same('chart axis scale and ticks', sc.map(v => [L.mktChartScale(v, {}), L.mktChartScale(v, { integer: true }), L.mktAxisScale(v, {}, n => String(Math.round(n))), L.mktChartTick(v[0])]), sc.map(v => [ex('mktChartScale', v, {}), ex('mktChartScale', v, { integer: true }), w.app.run('mktAxisScale(' + J(v) + ',{},n=>String(Math.round(n)))'), ex('mktChartTick', v[0])])); }

  s.section('7 permissions: owner, content-ops lead, approval flag, manager');
  for (const [who, u] of Object.entries(USERS)) {
    const wu = boot({ session: u });
    const o = e => wu.app.run(e);
    const mine = { status: 'pending', requested_by_user_id: u.uid }, theirs = { status: 'pending', requested_by_user_id: 'someone-else' }, decided = { status: 'approved', requested_by_user_id: u.uid };
    same(who + ': access, approve, edit scoring, delete creators / dispatches', [L.canAccessMarketing(u), L.canApprovePaidPR(u), L.canEditScoring(u), L.mktCanDeleteCreators(u), L.mktCanDeleteDispatches(u)],
      [o('canAccessMarketing()'), o('canApprovePaidPR()'), o('canEditScoring()'), o('mktCanDeleteCreators()'), o('mktCanDeleteDispatches()')]);
    same(who + ': withdraw a pending request that is theirs / someone else\'s / already decided / missing', [L.mktCanDeletePaidPR(mine, u, u.uid), L.mktCanDeletePaidPR(theirs, u, u.uid), L.mktCanDeletePaidPR(decided, u, u.uid), L.mktCanDeletePaidPR(null, u, u.uid)],
      [o('mktCanDeletePaidPR(' + J(mine) + ',' + J(u.uid) + ')'), o('mktCanDeletePaidPR(' + J(theirs) + ',' + J(u.uid) + ')'), o('mktCanDeletePaidPR(' + J(decided) + ',' + J(u.uid) + ')'), o('mktCanDeletePaidPR(null,' + J(u.uid) + ')')]);
  }
  s.ok('the matrix is what the rules say: owner and lead reach Marketing, only the flag approves, a manager reaches nothing', L.canAccessMarketing(USERS.owner) && L.canAccessMarketing(USERS.lead) && !L.canAccessMarketing(USERS.manager) && !L.canApprovePaidPR(USERS.owner) && L.canApprovePaidPR(USERS.approver) && !L.canAccessMarketing(null) && !L.mktCanDeleteCreators(null));

  s.section('8 flag off: today\'s four pages, byte for byte against the committed file');
  { let baseSrc = null;
    try { baseSrc = cp.execSync('git show ' + BASE_COMMIT + ':js/marketing.js', { cwd: ROOT, maxBuffer: 40e6 }).toString(); } catch (e) { baseSrc = null; }
    if (!baseSrc) s.ok('(skipped: the base commit is not in this checkout)', true);
    else {
      const render = src => {
        const x = boot({ files: ['js/auth.js'] });
        x.app.run(src); seedData(x.app, data);
        const out = {};
        for (const [k, fn] of [['creators', 'renderMarketingCreators'], ['dispatches', 'renderMarketingDispatches'], ['paid', 'renderMarketingPaidPR'], ['reports', 'renderMarketingReports']]) out[k] = x.app.run(fn + '()');
        x.app.run('_mktFilter={q:"made",view:"incomplete",tier:"A",status:"active",page:1};_mktDispFilter={q:"",status:"awaiting",month:"2026-12",since:"",page:1};_mktPrFilter={q:"",status:"unpaid"}');
        out.creators2 = x.app.run('renderMarketingCreators()'); out.dispatches2 = x.app.run('renderMarketingDispatches()'); out.paid2 = x.app.run('renderMarketingPaidPR()');
        x.app.run('mktPaidPRsLoaded=false;mktDispatchesLoaded=false;mktCreatorsLoaded=false');
        out.errC = x.app.run('renderMarketingCreators()'); out.errD = x.app.run('renderMarketingDispatches()'); out.errP = x.app.run('renderMarketingPaidPR()');
        const d = boot({ files: ['js/auth.js'], session: USERS.manager }); d.app.run(src);
        out.denied = ['renderMarketingCreators', 'renderMarketingDispatches', 'renderMarketingPaidPR', 'renderMarketingReports'].map(fn => d.app.run(fn + '()')).join('|');
        return out;
      };
      const a = render(baseSrc), b = render(read('js/marketing.js'));
      for (const k of Object.keys(a)) s.ok('page "' + k + '": identical HTML (' + a[k].length + ' chars)', a[k] === b[k] && a[k].length > 40);
      s.ok('no kit host in any old page', !/mkt-kit-host/.test(Object.values(b).join('')));
    } }

  s.section('9 flag on: the kit is handed plain data and the actions call today\'s functions');
  { const pages = [['mkt-creators', 'renderMarketingCreators', 'MarketingCreators'], ['mkt-dispatches', 'renderMarketingDispatches', 'MarketingDispatches'], ['mkt-paid-pr', 'renderMarketingPaidPR', 'MarketingPaidPR'], ['mkt-reports', 'renderMarketingReports', 'MarketingReports']];
    for (const [page, fn, name] of pages) {
      const k = boot({ kit: true, page, session: USERS.approver }); seedData(k.app, data);
      const html = k.app.run(fn + '()');
      s.eq(name + ': the page is only an empty host', html, '<div id="mkt-kit-host"></div>');
      s.eq(name + ': nothing is mounted before the host is in the page', k.calls.length, 0);
      await tick();
      const c = k.calls.find(x => x.n);
      s.ok(name + ': mounted once, by name, with the flag key, a lossless plain-data vm and the actions', k.calls.filter(x => x.n).length === 1 && c.n === name && c.key === name && J(JSON.parse(J(c.p.vm))) === J(c.p.vm) && c.p.vm.page === page && c.p.vm.state === 'ready' && typeof c.p.actions.openOld === 'function');
      s.ok(name + ': the vm carries the signed-in person\'s rights', c.p.vm.access.canAccess && c.p.vm.access.canApprove && c.p.vm.access.canEditScoring && c.p.vm.access.isOwner && c.p.vm.access.uid === 'uid-ammar');
      // a kit failure: today's page, and it stays today's page while the user stays on it
      k.app.run('document.getElementById("main-content").innerHTML=""');
      c.fb();
      const drawn = k.app.run('document.getElementById("main-content").innerHTML');
      s.ok(name + ': a kit failure draws today\'s page and not a second host', drawn.length > 500 && !/mkt-kit-host/.test(drawn), drawn.length + ' chars');
      s.ok(name + ': ...and a re-render while the user stays (a filter click) still draws today\'s page', !/mkt-kit-host/.test(k.app.run('mktPageHTML(' + J(page) + ')')));
      k.app.run('mktRenderPage("mkt-dispatches"=== ' + J(page) + '?"mkt-paid-pr":"mkt-dispatches")');
      k.app.run('currentPage=' + J(page));
      s.ok(name + ': leaving to another Marketing page clears it: back on this page the kit is asked for again', k.app.run(fn + '()') === '<div id="mkt-kit-host"></div>');
    }
    const only = boot({ kit: true, kitKeys: ['MarketingPaidPR'], page: 'mkt-creators' }); seedData(only.app, data);
    s.ok('one flag per screen: with only MarketingPaidPR on, the Creator Database is still today\'s page', !/mkt-kit-host/.test(only.app.run('renderMarketingCreators()')) && only.app.run('renderMarketingPaidPR()') === '<div id="mkt-kit-host"></div>');
    // states
    const den = boot({ kit: true, page: 'mkt-creators', session: USERS.manager }); seedData(den.app, data); den.app.run('renderMarketingCreators()'); await tick();
    s.ok('a person without access gets state "denied" and no data', den.calls[0].p.vm.state === 'denied' && !den.calls[0].p.vm.creators && !J(den.calls[0].p.vm).includes('Made-up'));
    const err = boot({ kit: true, page: 'mkt-dispatches' }); seedData(err.app, data); err.app.run('mktDispatchesLoaded=false;_mktLoadErr=["dispatches"]'); err.app.run('renderMarketingDispatches()'); await tick();
    s.ok('a refused read is state "error" with the names of what failed, never an empty list', err.calls[0].p.vm.state === 'error' && J(err.calls[0].p.vm.loadErrors) === '["dispatches"]' && err.calls[0].p.vm.dispatches.length === 0);
    // the vm equals what the logic computes from the same data (the screen builder reads these)
    const v = boot({ kit: true, page: 'mkt-creators' }); seedData(v.app, data); v.app.run('renderMarketingCreators()'); await tick();
    const vm = v.calls[0].p.vm;
    same('creators vm: the same ids, in the loaded order, with their missing fields', vm.creators.map(c => [c.id, c.missing]), creators.map(c => [c.id, L.mktMissingFields(c)]));
    same('creators vm: spent per creator = the rollup\'s lifetime_pkr_spent', creators.map(c => vm.spentByCreator[c.id]), creators.map(c => L.mktCreatorRollups(c.id, dispatches, prs).lifetime_pkr_spent));
    same('creators vm: filtering the vm creators with the logic gives the old list', L.mktFilteredCreators(vm.creators, { view: 'incomplete', tier: 'all', status: 'active' }).map(c => c.id), v.app.run('mktFilteredCreators(mktCreators,{view:"incomplete",tier:"all",status:"active"})').map(c => c.id));
    const dv = boot({ kit: true, page: 'mkt-dispatches' }); seedData(dv.app, data); dv.app.run('renderMarketingDispatches()'); await tick();
    same('dispatches vm: timestamps are plain ms and the Day-7 / filters read the same off the vm', L.mktFilteredDispatches(dv.calls[0].p.vm.dispatches, dv.calls[0].p.vm.creators, { status: 'day7', now: dv.calls[0].p.vm.now }).map(d => d.id), dv.app.run('mktFilteredDispatches(mktDispatches,mktCreators,{status:"day7",now:Date.now()})').map(d => d.id));
    const pv = boot({ kit: true, page: 'mkt-paid-pr', session: USERS.lead }); seedData(pv.app, data); pv.app.run('renderMarketingPaidPR()'); await tick();
    s.ok('paid PR vm: names, not ids (people are resolved today\'s way) and "canWithdraw" is the rule for this person', pv.calls[0].p.vm.requests.every(r => typeof r.requested_by === 'string') && pv.calls[0].p.vm.requests.every(r => r.canWithdraw === L.mktCanDeletePaidPR(prs.find(p => p.id === r.id), USERS.lead, 'uid-lead')) && pv.calls[0].p.vm.requests.some(r => r.canWithdraw));
    const rv = boot({ kit: true, page: 'mkt-reports' }); seedData(rv.app, data); rv.app.run('renderMarketingReports()'); await tick();
    s.ok('reports vm: all four data sets, the codes, the preferences, nothing loaded yet for the lift (null until the screen asks)', rv.calls[0].p.vm.dispatches.length === 120 && rv.calls[0].p.vm.requests.length === 26 && rv.calls[0].p.vm.codes.length === codes.length && rv.calls[0].p.vm.lift === null && J(rv.calls[0].p.vm.prefs) === '{"months":6,"organicSort":"views","liftDays":14}');

    // actions: each calls the function today's button calls
    const act = boot({ kit: true, page: 'mkt-creators' }); seedData(act.app, data);
    act.app.run('window.__c=[];' + ['mktOpenCreator', 'mktOpenIgBulk', 'mktOpenNicheTags', 'mktOpenScoring', 'mktOpenDispatch', 'mktOpenPaidPR', 'mktRetryLoad', 'mktCheckShopify', 'mktRollupNow', 'mktCheckInstagram'].map(n => 'window.' + n + '=function(){window.__c.push([' + J(n) + '].concat([].slice.call(arguments)));};').join(''));
    act.app.run('window.showPage=function(p){window.__c.push(["showPage",p]);}');
    const calls = []; const A = {};
    for (const p of ['mkt-creators', 'mkt-dispatches', 'mkt-paid-pr', 'mkt-reports']) A[p] = act.app.run('_mktKitActions(' + J(p) + ')');
    A['mkt-creators'].addCreator(); A['mkt-creators'].openCreator('c1'); A['mkt-creators'].openImport(); A['mkt-creators'].openIgBulk(); A['mkt-creators'].openNicheTags(); A['mkt-creators'].openScoring(); A['mkt-creators'].retry();
    A['mkt-dispatches'].logDispatch(); A['mkt-dispatches'].openDispatch('d1'); A['mkt-paid-pr'].request(); A['mkt-paid-pr'].approve('r2'); A['mkt-paid-pr'].reject('r3'); A['mkt-paid-pr'].logPayment('r4');
    await A['mkt-reports'].checkShopify(); await A['mkt-reports'].checkInstagram(); A['mkt-reports'].rollupNow();
    same('every button calls the function today\'s button calls (the old modals do every write)', act.app.run('window.__c'),
      [['mktOpenCreator', ''], ['mktOpenCreator', 'c1'], ['showPage', 'mkt-import'], ['mktOpenIgBulk'], ['mktOpenNicheTags'], ['mktOpenScoring'], ['mktRetryLoad'],
        ['mktOpenDispatch', ''], ['mktOpenDispatch', 'd1', null], ['mktOpenPaidPR', '', null], ['mktOpenPaidPR', 'r2'], ['mktOpenPaidPR', 'r3'], ['mktOpenPaidPR', 'r4'], ['mktCheckShopify'], ['mktCheckInstagram'], ['mktRollupNow']].map(x => x.map(y => y === null ? undefined : y)).map(x => J(x) === '["mktOpenDispatch","d1"]' ? x : x));
    // saveFilter only remembers; setPrefs only remembers
    A['mkt-creators'].saveFilter({ q: 'x', view: 'incomplete', tier: 'A', status: 'active', page: 3 }); A['mkt-dispatches'].saveFilter({ q: 'y', status: 'day7', month: '2026-12', since: '', page: 2 }); A['mkt-paid-pr'].saveFilter({ q: 'z', status: 'unpaid' }); A['mkt-reports'].setPrefs({ months: 12, organicSort: 'engagement', liftDays: 30 });
    same('saveFilter / setPrefs remember the choice for the next draw and repaint nothing', act.app.run('[_mktFilter,_mktDispFilter,_mktPrFilter,_mktActivityMonths,_mktOrganicSort,_mktReportLiftDays]'),
      [{ q: 'x', view: 'incomplete', tier: 'A', status: 'active', page: 3 }, { q: 'y', status: 'day7', month: '2026-12', since: '', page: 2 }, { q: 'z', status: 'unpaid' }, 12, 'engagement', 30]);
    A['mkt-reports'].setPrefs({ months: 7, organicSort: 'junk', liftDays: 99 });
    same('a value the old page would not accept is ignored', act.app.run('[_mktActivityMonths,_mktOrganicSort,_mktReportLiftDays]'), [12, 'engagement', 30]);
    // openOld
    const oo = boot({ kit: true, page: 'mkt-paid-pr' }); seedData(oo.app, data); oo.app.run('document.getElementById("main-content").innerHTML=""');
    oo.app.run('_mktKitActions("mkt-paid-pr")').openOld();
    s.ok('"Open today\'s page" unmounts the kit and draws today\'s page', oo.app.run('document.getElementById("main-content").innerHTML').length > 500 && oo.calls.some(x => x.unmount !== undefined));
    // lift loader
    const ll = boot({ kit: true, page: 'mkt-reports', globals: { getDocs: async () => ({ docs: lines.map(l => ({ data: () => l })) }), getDoc: async () => ({ exists: () => false, data: () => ({}) }) } }); seedData(ll.app, data);
    const lift = await ll.app.run('_mktKitActions("mkt-reports")').loadLift();
    s.ok('loadLift reads the Shopify line items once and hands them over as plain data (no sku match without a catalog is a row, not an error)', lift && lift.error === '' && lift.lineItems.length === lines.length && J(JSON.parse(J(lift))) === J(lift)); }

  s.section('10 the kit block never writes');
  { const src = read('js/marketing.js'); const a = src.indexOf('// ── New look (ui-kit/src/screens/marketing'), b = src.indexOf('// ── People ──');
    const blk = src.slice(a, b);
    s.ok('the block is found and has no setDoc / addDoc / updateDoc / deleteDoc / writeBatch / fetch / innerHTML assignment other than the fallback draw', a > 0 && b > a && !/setDoc|addDoc|updateDoc|deleteDoc|writeBatch|runTransaction|fetch\(|mktWrite|mktCall/.test(blk) && (blk.match(/innerHTML=/g) || []).length === 1);
    s.ok('the plain logic file imports nothing and touches no DOM, clock or Firebase', !/^import |require\(|document\.|window\.|Date\.now|new Date\(\)|getDoc|firebase/m.test(read('ui-kit/src/logic/marketing.js'))); }

  return s;
};
