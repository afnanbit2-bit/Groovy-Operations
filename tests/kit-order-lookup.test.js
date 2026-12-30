/* Order Lookup screen of the new kit (js/order-lookup.js PART 4, ui-kit/src/logic/order-lookup.js, ui-kit/src/screens/OrderLookup.tsx): plain node.
   Proves: the plain count / filter / part logic; the numbers and rows the kit shows EQUAL what today's late tab prints on the same data (one fixed
   day); a delivered or returned parcel is never late; the due-date rule table; the three-way PostEx stage table (olkPostexStage vs parcelStage);
   flag off = today's page, byte for byte against the committed version of the file; flag on = the kit is handed plain data and read-only
   actions (nothing is written); the hand-off to the old hold form; a kit failure gives the old page back; a 16,800-row list is cut into parts.
   Not proved here: how it looks (the emulator browser run, notes/order-lookup-test-results.md). */
'use strict';
const path = require('path');
const fs = require('fs');
const cp = require('child_process');
const { pathToFileURL } = require('url');
const { loadApp, suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const olk = require(path.join(ROOT, 'js', 'order-lookup.js'));
const ps = require(path.join(ROOT, 'js', 'parcel-stage.js'));
const _PS_TO_OLK = { unbooked: 'Not booked', booked: 'Booked', picked_up: 'Picked up', at_warehouse: 'In transit', in_transit: 'In transit', out_for_delivery: 'Out for delivery', attempted: 'In transit', delivered: 'Delivered', out_for_return: 'Returned', returned: 'Returned', cancelled: 'Cancelled', unknown: 'Not booked' };
const parcelStage = { stage: ps.psStage, toOrderLookup: st => _PS_TO_OLK[st] };   // 30 Dec 2026: the module is now js/parcel-stage.js psStage (one module, PR 259)
const J = JSON.stringify;
const LS = { getItem: () => null, setItem() {}, removeItem() {} };
const FILES = ['js/shared.js', 'js/auth.js', 'js/embellishments.js', 'js/hrm.js', 'js/store.js', 'js/store-accounts.js', 'js/purchases-core.js', 'js/purchases.js', 'js/warehouse-returns.js', 'js/order-lookup.js'];

const pkt = (d, h, m) => Date.UTC(2026, 11, d, h - 5, m || 0, 0);
const NOW = pkt(23, 9, 0);   // the one fixed day: Wed 23 Dec 2026, 09:00 PKT

/** Fixture: a day's orders with PostEx parcels. late = past due on NOW and open. */
function fixture() {
  const mk = (num, created, extra, px) => olk.olkAssemble(olk.olkOrderModel(String(num), Object.assign({ order_number: num, created_at: created, fulfillments: [] }, extra)), px || [], [], NOW);
  const pxd = (ref, cat, status, more) => [{ id: 'p' + ref, x: Object.assign({ orderRefNumber: ref, trackingNumber: 'T' + ref, statusCategory: cat, status, transactionDate: '2026-12-16T10:00:00' }, more || {}) }];
  const all = [
    mk(48007, '2026-12-15T10:20:00+05:00', {}, pxd('#48007', 'in_transit', 'En-Route', { orderPickupDate: '2026-12-16T12:00:00' })),   // late, in transit
    mk(48044, '2026-12-16T09:30:00+05:00', {}),                                                                                          // late, not booked
    mk(224118, '2026-12-19T15:00:00+05:00', { name: 'EX224118', exchange_of: '#48071', tags: ['Exchange_order'] }),                       // late exchange
    mk(48060, '2026-12-17T09:00:00+05:00', {}, pxd('#48060', 'pending', 'Booked')),                                                       // late, booked
    mk(48102, '2026-12-17T12:30:00+05:00', {}, pxd('#48102', 'delivered', 'Delivered', { orderDeliveryDate: '2026-12-19T16:20:00' })),    // delivered: never late
    mk(48076, '2026-12-14T10:00:00+05:00', {}, pxd('#48076', 'returned', 'Returned')),                                                    // returned: not late
    mk(48229, '2026-12-14T12:15:00+05:00', { cancelled_at: '2026-12-14T17:30:00+05:00' }),                                                // cancelled
    mk(48263, '2026-12-23T08:15:00+05:00', {}),                                                                                          // placed today
    mk(48250, '2026-12-22T10:00:00+05:00', {}),                                                                                          // due today, not yet late
    mk(48301, '2026-12-18T10:00:00+05:00', {}, pxd('#48301', 'in_transit', 'Out For Delivery', { orderPickupDate: '2026-12-18T15:00:00' })),
  ].filter(a => a.order.cancelledMs == null);
  const rows = olk.olkLateRows(all);
  rows[1].diff = true; rows[1].items = { state: 'mismatch', extra: ['ZZZ-1'] };   // one "different items sent" row
  const holds = { ok: true, list: [{ _id: '48007', order: '48007', reason: 'In production', expectedDate: '2026-12-29', note: 'n' }, { _id: '48060', order: '48060', reason: 'Waiting stock', expectedDate: '' }] };
  return { all, L: { rows, scanned: 16812, parcels: 8000, cutoff: '2026-11-08', at: NOW - 3 * 60000, holds, via: 'rest', loadMs: 5, ordersCut: false, parcelsCut: false, truncated: false, lastPlacedMs: null } };
}

function boot(o) {
  o = o || {};
  const calls = [], writes = [], reads = [];
  const doc = (col, id, data) => ({ id, data: () => data });
  const globals = Object.assign({
    localStorage: LS,
    getDoc: () => Promise.resolve({ exists: () => false, data: () => null }),
    getDocs: q => { reads.push(q.path); const c = (o.col && o.col[q.path]) || []; return Promise.resolve({ forEach: f => c.forEach(d => f(doc(q.path, d.id, d.d))), empty: !c.length, size: c.length, docs: c.map(d => doc(q.path, d.id, d.d)) }); },
    query: (c, ...x) => ({ path: c.path, x }), collection: (d, n) => ({ path: n }), doc: (d, c, i) => ({ col: c, id: i }), where: () => 0, orderBy: () => 0, limit: () => 0, startAfter: () => 0,
    setDoc: async (r, p) => { writes.push(p); }, addDoc: async (r, p) => { writes.push(p); }, updateDoc: async (r, p) => { writes.push(p); }, deleteDoc: async () => { writes.push('delete'); },
  }, o.globals || {});
  if (o.kit) { globals.kitEnabled = () => true; globals.kitMount = (host, n, p, fb) => { calls.push({ host, n, p, fb }); return Promise.resolve(true); }; globals.kitUnmount = h => { calls.push({ unmount: h }); }; }
  const app = loadApp({ files: o.files || FILES, currentPage: 'dashboard', globals });
  app.run('session=_gvSessionFrom(USER_DEFS.find(function(x){return x.u===' + J(o.user || 'afnan') + ';}),"u-' + (o.user || 'afnan') + '")');
  return { app, calls, writes, reads };
}
/* The harness DOM has no firstChild / real innerHTML tree, so the page's container is a small stand-in made inside the app: setting innerHTML gives
   it one root child that records its listeners and insertAdjacentHTML; appendChild keeps the nodes. */
const HOST = 'globalThis.__root={l:{},ins:"",addEventListener:function(t,f){(this.l[t]=this.l[t]||[]).push(f);},insertAdjacentHTML:function(p,h){this.ins+=h;}};'
  + 'globalThis.__m={_h:"",_fc:null,kids:[],isConnected:true,get innerHTML(){return this._h;},set innerHTML(v){this._h=v;this._fc=v?__root:null;},get firstChild(){return this._fc;},removeChild:function(){this._fc=null;},appendChild:function(n){this.kids.push(n);this._fc=n;return n;}};';
const mkHost = app => app.run(HOST);
const click = (app, act) => app.run('__root.l.click[0]({target:{closest:function(s){return s===\'[data-act="' + act + '"]\'?{}:null;}}})');

module.exports = async function () {
  const s = suite('kit-order-lookup');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/order-lookup.js')).href);

  s.section('1 plain logic: counts, filters, parts');
  const R = (name, o) => Object.assign({ name, exchangeOf: '', placed: 'p', due: 'd', daysLate: 2, courier: 'PostEx, Not booked', stage: 'Not booked', diff: false, diffExtra: '', hold: null }, o || {});
  const rows = [R('#1'), R('#2', { hold: { reason: 'Other', expected: '', note: '' } }), R('#3', { diff: true, stage: 'In transit' }), R('EX4', { stage: 'Booked', exchangeOf: '#9' }), R('#5', { stage: 'In transit', hold: { reason: 'Waiting stock', expected: '29 Dec', note: '' } })];
  s.eq('counts: past due, no reason (holds readable), different items', J(L.counts(rows, true)), J({ pastDue: 5, noReason: 3, diff: 1 }));
  s.eq('counts: no "no reason" number when holds are not readable', L.counts(rows, false).noReason, 0);
  s.eq('filter: no reason', L.filterRows(rows, { filter: 'noReason' }, true).map(r => r.name).join(), '#1,#3,EX4');
  s.eq('filter: has a reason', L.filterRows(rows, { filter: 'held' }, true).map(r => r.name).join(), '#2,#5');
  s.eq('filter: different items', L.filterRows(rows, { filter: 'diff' }, true).map(r => r.name).join(), '#3');
  s.eq('filter: stage', L.filterRows(rows, { stage: 'In transit' }, true).map(r => r.name).join(), '#3,#5');
  s.eq('search: order number, # optional, any case', L.filterRows(rows, { q: ' #ex4 ' }, true).map(r => r.name).join(), 'EX4');
  s.eq('search + stage + chip together', L.filterRows(rows, { q: '5', stage: 'In transit', filter: 'held' }, true).map(r => r.name).join(), '#5');
  s.eq('no filter returns the very same list (no copy of a large list)', L.filterRows(rows, {}, true) === rows, true);
  s.eq('filtering keeps the incoming (oldest first) order', L.filterRows(rows, { filter: 'noReason' }, true).map(r => r.name).join() === '#1,#3,EX4', true);
  s.eq('stage counts, least advanced first', J(L.stageCounts(rows)), J([{ stage: 'Not booked', n: 2 }, { stage: 'Booked', n: 1 }, { stage: 'In transit', n: 2 }]));
  s.eq('a part is the first N rows', L.pageOf(rows, 2).map(r => r.name).join(), '#1,#2');
  s.eq('a part never runs past the list', L.pageOf(rows, 99).length, 5);
  s.eq('"show more" grows by one part and stops at the total', L.nextShown(50, 120, 50) + ',' + L.nextShown(100, 120, 50), '100,120');
  s.eq('status colours (plan N3): delivered green, late or returned red, on its way yellow, cancelled none', [L.stageTone('Delivered', false), L.stageTone('In transit', true), L.stageTone('Returned', false), L.stageTone('In transit', false), L.stageTone('Not booked', false), L.stageTone('Cancelled', false)].join(), 'cleared,uncleared,uncleared,pending,pending,');
  s.eq('days text', L.daysLateText(1) + '|' + L.daysLateText(5), '1 day late|5 days late');
  s.eq('thousands', L.num(16812), '16,812');

  s.section('2 the late list on one fixed day: the kit\'s numbers and rows equal today\'s tab');
  const fx = fixture();
  s.eq('fixture: the late rows (oldest first)', fx.L.rows.map(a => a.order.name).join(), '#48007,#48044,#48060,#48301,EX224118');
  const lateNames = fx.L.rows.map(a => a.order.name);
  s.ok('fixture: delivered, returned, placed-today and due-today orders are not on the list', ['#48102', '#48076', '#48263', '#48250'].every(n => lateNames.indexOf(n) < 0));
  { const w = boot({ globals: { __L: fx.L } });
    const old = w.app.run('olkLateHtml(__L, ' + NOW + ')');
    const model = JSON.parse(w.app.run('JSON.stringify(olkKitLateModel(__L, ' + NOW + '))'));
    const c = L.counts(model.rows, model.holdsOk);
    s.eq('old tab summary: "5 past due, 3 with no reason, 1 with different items sent"', /<b>(\d+) past due<\/b>, <b>(\d+) with no reason<\/b>, (\d+) with different items sent/.exec(old).slice(1).join(), '5,3,1');
    s.eq('kit counts = old tab numbers', [c.pastDue, c.noReason, c.diff].join(), '5,3,1');
    const oldRows = [...old.matchAll(/<tr><td data-label="Order"><b>([^<]+)<\/b>/g)].map(m => m[1]);
    s.eq('same orders in the same order as the old table', model.rows.map(r => r.name).join(), oldRows.join());
    const oldDays = [...old.matchAll(/data-label="Days late" class="olk-latecell">(\d+)</g)].map(m => +m[1]);
    s.eq('same days late per row', model.rows.map(r => r.daysLate).join(), oldDays.join());
    const oldDue = [...old.matchAll(/<td data-label="Due">([^<]+)</g)].map(m => m[1]);
    s.eq('same due date per row', model.rows.map(r => r.due).join(), oldDue.join());
    const oldCour = [...old.matchAll(/data-label="Courier">([^<]+)</g)].map(m => m[1]);
    s.eq('same courier / stage text per row', model.rows.map(r => r.courier).join('|'), oldCour.join('|'));
    const oldReason = [...old.matchAll(/data-label="Hold reason">(?:<span class="olk-flag">[^<]*<svg[\s\S]*?<\/svg>(No reason given)<\/span>|([^<]*))</g)].map(m => m[1] || m[2]);
    s.eq('same hold reason per row ("No reason given" where none)', model.rows.map(r => (r.hold ? r.hold.reason : 'No reason given')).join('|'), oldReason.join('|'));
    const oldExp = [...old.matchAll(/data-label="Expected">([^<]*)</g)].map(m => m[1]);
    s.eq('same expected date per row', model.rows.map(r => (r.hold && r.hold.expected) || 'None').join('|'), oldExp.join('|'));
    s.eq('window line numbers: orders loaded and the window length', model.scannedText + '/' + model.days, (/<b>([\d,]+) orders loaded\.<\/b>/.exec(old) || [])[1] + '/' + (/last (\d+) days/.exec(old) || [])[1]);
    s.eq('the model holds plain strings and numbers only (JSON round trip is lossless)', J(JSON.parse(J(model))) === J(model), true);
    // holds not readable: the "no reason" number disappears, as on the old tab
    const w2 = boot({ globals: { __L: Object.assign({}, fx.L, { holds: { ok: false, list: [] } }) } });
    const old2 = w2.app.run('olkLateHtml(__L, ' + NOW + ')');
    const m2 = JSON.parse(w2.app.run('JSON.stringify(olkKitLateModel(__L, ' + NOW + '))'));
    s.ok('holds not enabled: old tab has no "with no reason" and says so; the kit counts none', !/with no reason/.test(old2) && /Holds are not enabled yet/.test(old2) && L.counts(m2.rows, m2.holdsOk).noReason === 0 && m2.holdsOk === false);
    // the safety-limit notes keep today's words
    const w3 = boot({ globals: { __L: Object.assign({}, fx.L, { ordersCut: true, parcelsCut: true, lastPlacedMs: NOW - 86400000 }) } });
    const old3 = w3.app.run('olkLateHtml(__L, ' + NOW + ')').replace(/<[^>]+>/g, '');
    const m3 = JSON.parse(w3.app.run('JSON.stringify(olkKitLateModel(__L, ' + NOW + '))'));
    s.ok('safety-limit notes say the same as the old tab', old3.indexOf(m3.ordersCut) > -1 && old3.indexOf(m3.parcelsCut) > -1); }

  s.section('3 a delivered or returned parcel never shows late');
  { const mk = (px, created) => olk.olkAssemble(olk.olkOrderModel('9', { order_number: 9, created_at: created || '2026-11-20T10:00:00+05:00', fulfillments: [] }), px, [], NOW);
    const d = mk([{ id: 'a', x: { orderRefNumber: '#9', statusCategory: 'delivered', status: 'Delivered', trackingNumber: 'x' } }]);
    s.ok('delivered, 33 days after it was placed: stage Delivered, daysLate 0, late false, not on the list', d.stage === 'Delivered' && d.daysLate === 0 && d.late === false && olk.olkLateRows([d]).length === 0);
    const r = mk([{ id: 'a', x: { orderRefNumber: '#9', statusCategory: 'returned', status: 'Returned', trackingNumber: 'x' } }]);
    s.ok('returned: not late, not on the list', r.late === false && olk.olkLateRows([r]).length === 0);
    const split = mk([{ id: 'a', x: { orderRefNumber: '#9_1', statusCategory: 'delivered', status: 'Delivered', trackingNumber: 'x' } }, { id: 'b', x: { orderRefNumber: '#9_2', statusCategory: 'delivered', status: 'Delivered', trackingNumber: 'y' } }]);
    s.ok('two delivered split parcels: not late', split.late === false);
    const ul = mk([{ id: 'a', x: { orderRefNumber: '#9_1', statusCategory: 'delivered', status: 'Delivered', trackingNumber: 'x' } }, { id: 'b', x: { orderRefNumber: '#9_2', statusCategory: 'in_transit', status: 'Transferred', orderPickupDate: '2026-11-21T10:00:00', trackingNumber: 'y' } }]);
    s.ok('one parcel delivered and one still moving: the order stays open and late (as today)', ul.late === true);
    s.eq('stage tone for a delivered order is green even if the caller passed late', L.stageTone('Delivered', true), 'cleared'); }

  s.section('4 due-date rule (as documented): table on fixed PKT times');
  const due = (d, h, m) => olk.olkDueOf(pkt(d, h, m), []).ymd;
  s.eq('Mon 10:00 -> Tue', due(21, 10, 0), '2026-12-22');
  s.eq('Mon 13:59 -> Tue (before 14:00)', due(21, 13, 59), '2026-12-22');
  s.eq('Mon 14:00 -> Wed (at 14:00 = after)', due(21, 14, 0), '2026-12-23');
  s.eq('Sat 10:00 -> Mon (Sunday skipped)', due(26, 10, 0), '2026-12-28');
  s.eq('Sun 11:00 counts as Monday morning -> Tue', due(27, 11, 0), '2026-12-29');
  s.eq('25 Dec holiday skipped: Thu 24 10:00 -> Sat 26', due(24, 10, 0), '2026-12-26');
  s.eq('a live HRM holiday is skipped (Tue 22)', olk.olkDueOf(pkt(21, 10, 0), ['2026-12-22']).ymd, '2026-12-23');
  s.eq('days late counts calendar days after the due date, not before', olk.olkDaysLate('2026-12-22', pkt(23, 9, 0)) + ',' + olk.olkDaysLate('2026-12-23', pkt(23, 9, 0)), '1,0');

  s.section('5 PostEx stage: olkPostexStage (today) vs parcelStage on a table of statuses');
  // The statuses seen live (docs/claude/support-lookup.md), plus the edge strings. A disagreement is reported, not hidden.
  const TABLE = [
    { status: 'Delivered', statusCategory: 'delivered' }, { status: 'Transferred', statusCategory: 'in_transit', orderPickupDate: '2026-12-01' }, { status: 'Attempted', statusCategory: 'in_transit', orderPickupDate: '2026-12-01' },
    { status: 'In Stock', statusCategory: 'in_transit', orderPickupDate: '2026-12-01' }, { status: 'Picked', statusCategory: 'in_transit', orderPickupDate: '2026-12-01' }, { status: 'Under Verification', statusCategory: 'in_transit', orderPickupDate: '2026-12-01' },
    { status: 'Delivery En-Route', statusCategory: 'in_transit', orderPickupDate: '2026-12-01' }, { status: 'Returned', statusCategory: 'returned' }, { status: 'Cancelled', statusCategory: 'cancelled' }, { status: 'Unbooked', statusCategory: 'pending' },
    { status: 'Booked', statusCategory: 'in_transit', transactionDate: '2026-12-01' }, { status: 'Out For Delivery', statusCategory: 'in_transit', orderPickupDate: '2026-12-01' },
    { status: 'Return In-Transit', statusCategory: 'returned' }, { status: 'Weird New Status', statusCategory: 'in_transit', orderPickupDate: '2026-12-01' }, { status: 'Booked' },
  ];
  const dis = [];
  TABLE.forEach(x => { const a = olk.olkPostexStage(x), b = parcelStage.toOrderLookup(parcelStage.stage(x)); if (a !== b) dis.push(x.status + (x.statusCategory ? '/' + x.statusCategory : '') + ': today "' + a + '", parcelStage "' + b + '"'); });
  const liveDis = TABLE.slice(0, 10).filter(x => olk.olkPostexStage(x) !== parcelStage.toOrderLookup(parcelStage.stage(x))).map(x => x.status);
  s.eq('of the 10 statuses seen live, parcelStage agrees with olkPostexStage on all but "Delivery En-Route" (20 live documents)', liveDis.join(), 'Delivery En-Route');
  s.eq('the whole table: the disagreements, pinned (a change in either function shows here)', dis.join(' | '),
    'Delivery En-Route/in_transit: today "In transit", parcelStage "Out for delivery" | Booked: today "Not booked", parcelStage "Booked"');
  s.ok('the new screen does NOT use parcelStage (the stage comes from olkPostexStage through the model): none of it is imported', !/parcel-stage|parcelStage/.test(read('ui-kit/src/screens/OrderLookup.tsx')) && !/parcelStage/.test(read('js/order-lookup.js')));
  s.ok('parcelStage and olkPostexStage disagree on at least "Delivery En-Route" (decision already listed in PST_DISAGREEMENTS), so it is not swapped in', dis.some(d => /^Delivery En-Route/.test(d)));

  s.section('6 flag off: today\'s page, byte for byte against the committed file');
  { // the file as committed before this change (HEAD of the parent commit that has no PART 4): render each tab with both and compare the whole HTML
    let base = null;
    try { base = cp.execSync('git show ab0d91fd:js/order-lookup.js', { cwd: ROOT, maxBuffer: 20e6 }).toString(); } catch (e) { base = null; }
    if (!base) s.ok('(skipped: the base commit is not in this checkout)', true);
    else {
      const col = { shopify_orders: [], postex_orders: [], order_holds: [{ id: '48007', d: { order: '48007', reason: 'In production', expectedDate: '2026-12-29', note: 'x', setAt: 1 } }] };
      const render = async (src) => {
        const w = boot({ col, files: FILES.slice(0, -1) });
        w.app.run(src);
        mkHost(w.app);
        w.app.run('olkRenderPage(__m)');
        const out = { shell: w.app.run('__m.innerHTML') };
        for (const t of ['lookup', 'late', 'hold']) { await w.app.run('olkShowTab(' + J(t) + ')'); out[t] = w.app.run('document.getElementById("olk-body").innerHTML').replace(/Loaded [^<]*\(\d+[^)]*\)/g, 'Loaded T').replace(/\d+:\d\d/g, 'H:M'); }
        return out;
      };
      const a = await render(base), b = await render(read('js/order-lookup.js'));
      s.ok('the page shell (brand, tabs): identical HTML', a.shell === b.shell && /olk-tabs/.test(b.shell));
      s.ok('Order lookup tab: identical HTML', a.lookup === b.lookup && a.lookup.length > 500);
      s.ok('Late orders tab: identical HTML (empty window)', a.late === b.late && /No late orders/.test(b.late));
      s.ok('Hold reasons tab: identical HTML (form and recent holds)', a.hold === b.hold && /olk-hold-form/.test(b.hold) && /In production/.test(b.hold));
      // a lookup result with items, a parcel, notes: the shared helpers (olkNotesOf, olkHiddenText) must print what the inline code printed
      const lookupHtml = async (src) => {
        const w = boot({ files: FILES.slice(0, -1) });
        w.app.run(src);
        const px = [{ id: 'a', x: { orderRefNumber: '#9', statusCategory: 'pending', status: 'Unbooked', trackingNumber: 'x' } }, { id: 'b', x: { orderRefNumber: '#9_1', statusCategory: 'cancelled', status: 'Cancelled', trackingNumber: 'y' } }, { id: 'c', x: { orderRefNumber: '#9_2', statusCategory: 'in_transit', status: 'Booked', transactionDate: '2026-12-16T10:00:00', trackingNumber: 'z' } }];
        w.app.run('globalThis.__r={kind:"ok",model:olkOrderModel("9",{order_number:9,created_at:"2026-12-15T10:00:00+05:00",fulfillments:[],fulfillment_status:"fulfilled"}),px:' + J(px) + ',lines:[{sku:"AAA-BBB",quantity:2}],hold:{hold:null},holidays:[]}');
        return w.app.run('olkLookupHtml(__r,' + NOW + ')');
      };
      const la = await lookupHtml(base), lb = await lookupHtml(read('js/order-lookup.js'));
      s.ok('a lookup result with hidden parcels and notes: identical HTML', la === lb && /unbooked/.test(lb) && /cancelled/.test(lb) && /olk-note/.test(lb));
    }
    const w = boot({ user: 'afnan' });
    s.ok('flag off (KIT_PILOT_USERS empty): the page is today\'s shell, no kit host, no kitMount call', await (async () => { mkHost(w.app); w.app.run('olkRenderPage(__m)'); return /class="olk"/.test(w.app.run('__m.innerHTML')) && !/olk-kit-host/.test(w.app.run('__m.innerHTML')) && w.calls.length === 0; })());
    s.ok('kit-mount ships the flag OFF for everyone', JSON.stringify(require(path.join(ROOT, 'js/kit-mount.js')).KIT_PILOT_USERS) === '[]');
    s.ok('Order Lookup\'s own audience is unchanged: pilot afnan, ammar, claude; rollout off', /const OLK_PILOT_USERS = \['afnan', 'ammar', 'claude'\];/.test(read('js/order-lookup.js')) && /const OLK_ROLLOUT = false;/.test(read('js/order-lookup.js')));
    const nope = boot({ user: 'sami', kit: true });
    mkHost(nope.app); nope.app.run('olkRenderPage(__m)');
    s.ok('a user outside the screen\'s own audience still gets "not available" and no kit mount, even with the kit flag on', /not available/.test(nope.app.run('__m.kids[0].textContent')) && nope.calls.length === 0 && nope.reads.length === 0); }

  s.section('7 flag on: the kit gets plain data and read-only actions');
  { const col = { order_holds: [{ id: '48007', d: { order: '48007', reason: 'In production', expectedDate: '2026-12-29', note: 'n', setAt: 5 } }], shopify_orders: [], postex_orders: [] };
    const w = boot({ kit: true, col });
    mkHost(w.app); w.app.run('olkRenderPage(__m)');
    s.ok('the page holds only the kit host', w.app.run('__m.innerHTML') === '<div id="olk-kit-host"></div>');
    s.ok('kitMount got the OrderLookup screen with {vm, actions} only', w.calls.length === 1 && w.calls[0].n === 'OrderLookup' && Object.keys(w.calls[0].p).sort().join() === 'actions,vm');
    s.eq('nothing was read just by opening the page', w.reads.length, 0);
    const { vm, actions } = w.calls[0].p;
    s.eq('vm: first tab, part size 50, 45 days, the viewer may set holds (owner)', [vm.tab, vm.page, vm.days, vm.canHold].join(), 'lookup,50,45,true');
    s.eq('actions are exactly the read-only set plus the one hand-off', Object.keys(actions).sort().join(), 'loadHolds,loadLate,lookup,openOld,setTab');
    const holds = await actions.loadHolds();
    s.eq('recent holds as plain data', J(holds), J({ ok: true, list: [{ order: '48007', reason: 'In production', expected: 'Tue 29 Dec', note: 'n' }] }));
    const r = await actions.loadLate(false, () => {});
    s.ok('the late list loads once, with a model (empty window: no rows, no error)', r.model && r.model.rows.length === 0 && !r.error);
    const n = w.reads.filter(x => x === 'shopify_orders').length;
    await actions.loadLate(false, () => {});
    s.eq('a second call reads nothing (session cache shared with the old tab)', w.reads.filter(x => x === 'shopify_orders').length, n);
    await actions.loadLate(true, () => {});
    s.ok('Refresh reads the window again', w.reads.filter(x => x === 'shopify_orders').length > n);
    const bad = await actions.lookup('abc');
    s.eq('a bad number says so (no read)', bad.kind, 'bad');
    const none = await actions.lookup('48999');
    s.eq('no such order', none.kind + ':' + none.shown, 'none:#48999');
    s.eq('tab and query are remembered for the next time the page opens', (actions.setTab('late'), w.app.run('_olk.tab + "|" + _olk.q')), 'late|48999');
    s.eq('NOTHING was written by any action', w.writes.length, 0);
    // hand-off to the old hold form
    actions.openOld('hold');
    const html = w.app.run('__m.innerHTML');
    await w.app.run('olkShowTab("hold")');
    s.ok('openOld shows today\'s shell with the Hold reasons tab and its form, and a way back', /olk-tabs/.test(html) && /olk-hold-form/.test(w.app.run('document.getElementById("olk-body").innerHTML')) && /data-act="newlook"/.test(w.app.run('__root.ins')) && w.calls.some(c => c.unmount));
    click(w.app, 'newlook');
    s.ok('"Back to the new look" mounts the kit again', w.calls.filter(c => c.n === 'OrderLookup').length === 2 && w.app.run('__m.innerHTML') === '<div id="olk-kit-host"></div>');
    s.eq('still nothing written', w.writes.length, 0); }
  { // a failed late read: error, no cache, and Refresh keeps the old list with a note
    let fail = false; const rowsDoc = [];
    const w = boot({ kit: true, globals: { getDocs: q => (fail ? Promise.reject({ code: 'permission-denied' }) : Promise.resolve({ forEach() {}, empty: true, size: 0, docs: [] })) } });
    mkHost(w.app); w.app.run('olkRenderPage(__m)');
    const a = w.calls[0].p.actions;
    fail = true;
    const e = await a.loadLate(false, () => {});
    s.ok('a refused read gives {error} (the screen shows its own error + Try again)', !!e.error && !e.model);
    fail = false;
    const ok = await a.loadLate(false, () => {});
    s.ok('after the failure the next call reads again and succeeds', !!ok.model);
    fail = true;
    const keep = await a.loadLate(true, () => {});
    s.ok('a failed Refresh keeps the last good list with a note', !!keep.model && /permission-denied/.test(keep.model.refreshError)); }

  s.section('8 the kit fails: today\'s page comes back');
  { const w = boot({ kit: true });
    w.app.run('kitMount=function(host,n,p,fb){fb();return Promise.resolve(false);}');
    mkHost(w.app); w.app.run('olkRenderPage(__m)');
    const h = w.app.run('__m.innerHTML');
    s.ok('old shell drawn (tabs) with the search form in its body, no kit host left', /class="olk"/.test(h) && /olk-tabs/.test(h) && /olk-search/.test(w.app.run('document.getElementById("olk-body").innerHTML')) && !/olk-kit-host/.test(h)); }

  s.section('9 a lookup result becomes plain data with the same words as the old card');
  { const w = boot({ kit: true });
    const px = [{ id: 'a', x: { orderRefNumber: '#48007', statusCategory: 'in_transit', status: 'En-Route', orderPickupDate: '2026-12-16T12:00:00', transactionDate: '2026-12-16T10:00:00', trackingNumber: 'T1', orderDetail: 'GRV-TEE-WHT-S x2' } }, { id: 'u', x: { orderRefNumber: '#48007', statusCategory: 'pending', status: 'Unbooked', trackingNumber: 'T0' } }];
    w.app.run('globalThis.__r={kind:"ok",model:olkOrderModel("48007",{order_number:48007,created_at:"2026-12-15T10:20:00+05:00",fulfillments:[]}),px:' + J(px) + ',lines:[{sku:"GRV-TEE-WHT-S",quantity:2,refunded_quantity:1}],hold:{hold:{reason:"In production",expectedDate:"2026-12-29",note:"stock Mon"}},holidays:[]}');
    const m = JSON.parse(w.app.run('JSON.stringify(olkKitLookupModel(__r,' + NOW + '))'));
    const old = w.app.run('olkLookupHtml(__r,' + NOW + ')');
    const txt = old.replace(/<[^>]+>/g, ' ');
    s.eq('order name, stage, late flag, days late', [m.name, m.stage, m.late, m.daysLate].join(), '#48007,In transit,true,' + (/(\d+) days? late/.exec(txt) || [])[1]);
    s.ok('due label and reason, items with the refunded count, hold, courier, tracking', txt.indexOf(m.due.label) > -1 && txt.indexOf(m.due.why) > -1 && m.items[0].label === 'GRV-TEE-WHT-S' && m.items[0].refunded === 1 && /GRV-TEE-WHT-S\s+x2 \(1 refunded\)/.test(txt) && m.hold.reason === 'In production' && m.hold.expected === 'Tue 29 Dec' && m.parcels[0].tracking === 'T1' && m.parcels[0].skus[0].sku === 'GRV-TEE-WHT-S');
    s.ok('the hidden Unbooked label has the old quiet line, word for word', m.hidden.length === 1 && txt.indexOf(m.hidden[0]) > -1 && /unbooked PostEx label hidden/.test(m.hidden[0]));
    s.ok('every note is printed by the old card too', m.notes.every(n => txt.replace(/\s+/g, ' ').indexOf(n) > -1));
    s.eq('timeline steps carry label, text and done', m.parcels[0].steps.every(t => typeof t.label === 'string' && typeof t.text === 'string' && typeof t.done === 'boolean') && m.parcels[0].steps.length > 0, true);
    s.eq('a not-found / error result is data too', J(JSON.parse(w.app.run('JSON.stringify(olkKitLookupModel({kind:"error",err:"boom"},1))'))), J({ kind: 'error', shown: '', err: 'boom' })); }

  s.section('10 16,800 rows are cut into parts (never all at once)');
  { const big = Array.from({ length: 16800 }, (_, i) => R('#' + (100000 + i), { stage: i % 3 ? 'Not booked' : 'In transit', diff: i % 997 === 0, hold: i % 5 ? null : { reason: 'Other', expected: '', note: '' } }));
    let t = Date.now();
    const c = L.counts(big, true), f = L.filterRows(big, { filter: 'noReason', stage: 'In transit', q: '1000' }, true), sc = L.stageCounts(big), part = L.pageOf(big, 50);
    const ms = Date.now() - t;
    s.eq('counts over 16,800 rows', J(c), J({ pastDue: 16800, noReason: 13440, diff: 17 }));
    s.eq('the part drawn is 50 rows, not 16,800', part.length, 50);
    s.eq('"show more" walks the whole list in 336 parts of 50', (() => { let shown = 50, n = 1; while (shown < big.length) { shown = L.nextShown(shown, big.length, 50); n++; } return n + ':' + shown; })(), '336:16800');
    s.ok('count + filter + stage counts + part over 16,800 rows take well under a second (' + ms + ' ms)', ms < 1000);
    s.eq('stage counts add up', sc.reduce((a, x) => a + x.n, 0), 16800);
    s.ok('the filter result is a subset in the same order', f.every((r, i) => i === 0 || f[i - 1].name < r.name)); }

  s.section('11 guards');
  { const tsx = read('ui-kit/src/screens/OrderLookup.tsx');
    s.ok('read-only: the screen has no write call, no Firebase, no fetch, no window handler, no localStorage', !/firebase|setDoc|addDoc|updateDoc|deleteDoc|fetch\(|window\.|localStorage/.test(tsx));
    s.ok('the screen only calls the six actions it is given (no other global)', [...tsx.matchAll(/\ba\.(\w+)\(|actions\.(\w+)\(/g)].map(m => m[1] || m[2]).every(n => ['lookup', 'loadLate', 'loadHolds', 'openOld', 'setTab'].indexOf(n) > -1));
    const lg = read('ui-kit/src/logic/order-lookup.js');
    s.ok('the logic touches no DOM, no Firebase', !/document\.|window\.|firebase|setDoc|addDoc|updateDoc|deleteDoc/.test(lg));
    const e = require('fs').readdirSync(path.join(ROOT, 'ui-kit/src/screens')).map(d => { try { return fs.readFileSync(path.join(ROOT, 'ui-kit/src/screens', d, 'register.ts'), 'utf8'); } catch (e) { return ''; } }).join('\n');
    s.ok('OrderLookup is registered in a kit group', /import OrderLookup/.test(e) && /screens: \{ OrderLookup \}/.test(e));
    const part4 = read('js/order-lookup.js').split('PART 4: the new look')[1].split("if (typeof module !== 'undefined'")[0];
    s.ok('PART 4 contains no write call (setDoc / addDoc / updateDoc / deleteDoc) and no fetch', !/\b(setDoc|addDoc|updateDoc|deleteDoc|writeBatch|runTransaction)\b|fetch\(/.test(part4));
    s.ok('the old hold write is still in the old function, once', (read('js/order-lookup.js').match(/await setDoc\(doc\(db, 'order_holds'/g) || []).length === 1);
    s.ok('the cached late list is shared: the kit loads through olkRunLate into _olk.late (no second cache)', /_olk\.late = L;/.test(part4) && /olkRunLate\(/.test(part4));
    s.ok('no new js file, so no new script tag or precache entry is needed', !fs.existsSync(path.join(ROOT, 'js/order-lookup-kit.js'))); }
  return s;
};
