/* Hub Today's summary record: order_lookup_summary/today, written by the sync (netlify/lib/hub-summary.js) and read by the screen with ONE read.
   Proves, with an in-memory Firestore that COUNTS READS (a document returned = 1, an empty query = 1): the generated CommonJS copy of the board logic is not stale; the summary read
   back through hubBoard gives exactly the rows the whole period give (fixture: 800 open orders among about 5,000); size per order and at 800 orders; reads per sync run (first
   build, then a 4-hour step); idempotent; safe on failure (a failed write never fails the sync); no customer field; the byte cap trims the courier column oldest first; the reader's
   missing / stale / overlay rules. Made-up orders only. NOT proven: real Firestore sizes and read bills, real Shopify or PostEx documents. */
'use strict';
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const J = JSON.stringify;

function makeDb(state) {
  state.reads = 0; state.queries = 0; state.sets = [];
  const col = (c) => state.docs[c] || (state.docs[c] = new Map());
  const snap = (id, data) => ({ id, exists: data !== undefined, data: () => data });
  const mkQuery = (c, filters, order, lim) => ({
    where(f, op, v) { return mkQuery(c, filters.concat([[f, op, v]]), order, lim); },
    orderBy(f, dir) { return mkQuery(c, filters, [f, dir || 'asc'], lim); },
    limit(n) { return mkQuery(c, filters, order, n); },
    async get() {
      if (state.failQueries) throw new Error('UNAVAILABLE: boom');
      state.queries++;
      let rows = Array.from(col(c), ([id, d]) => ({ id, d }));
      for (const [f, op, v] of filters) rows = rows.filter(({ d }) => op === '==' ? (Array.isArray(v) ? J(d[f]) === J(v) : d[f] === v) : op === '>=' ? typeof d[f] === typeof v && d[f] >= v : op === '>' ? typeof d[f] === typeof v && d[f] > v : op === 'in' ? v.indexOf(d[f]) > -1 : false);
      if (order) rows.sort((a, b) => (a.d[order[0]] < b.d[order[0]] ? -1 : a.d[order[0]] > b.d[order[0]] ? 1 : 0) * (order[1] === 'desc' ? -1 : 1));
      if (lim) rows = rows.slice(0, lim);
      state.reads += Math.max(1, rows.length);
      return { size: rows.length, forEach: (f) => rows.forEach((r) => f(snap(r.id, r.d))) };
    },
  });
  const ref = (c, id) => ({ id, path: c + '/' + id,
    async get() { if (state.failQueries) throw new Error('UNAVAILABLE: boom'); state.reads++; return snap(id, col(c).get(id)); },
    async set(data) { if (state.failSet) throw new Error('RESOURCE_EXHAUSTED: boom'); state.sets.push(c + '/' + id); col(c).set(id, JSON.parse(J(data))); },
  });
  return {
    collection: (c) => Object.assign(mkQuery(c, [], null, 0), { doc: (id) => ref(c, id) }),
    async getAll(...refs) { state.reads += refs.length; return refs.map((r) => { const [c, id] = r.path.split('/'); return snap(id, col(c).get(id)); }); },
  };
}

module.exports = async function () {
  const s = suite('hub-summary');
  const O = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/hub-orders.js')).href);
  const G = await import(pathToFileURL(path.join(ROOT, 'scripts/gen-hub-orders-core.mjs')).href);
  const core = require(path.join(ROOT, 'netlify/lib/hub-orders-core.js'));
  const W = require(path.join(ROOT, 'netlify/lib/hub-summary.js'));
  const pkt = (d, h, m, mon, yr) => Date.UTC(yr || 2026, (mon || 12) - 1, d, h - 5, m || 0, 0);
  const NOW = pkt(28, 15, 41);
  const iso = (ms) => { const d = new Date(ms + 5 * 3600000); return d.toISOString().slice(0, 19) + '+05:00'; };
  const HOUR = 3600000, DAY = 24 * HOUR;
  const log = console.log; const err = console.error;

  s.section('1 one definition: the generated CommonJS copy is not stale');
  { const src = fs.readFileSync(path.join(ROOT, 'ui-kit/src/logic/hub-orders.js'), 'utf8');
    s.ok('netlify/lib/hub-orders-core.js equals what scripts/gen-hub-orders-core.mjs makes from ui-kit/src/logic/hub-orders.js (run the script when this fails)', fs.readFileSync(path.join(ROOT, 'netlify/lib/hub-orders-core.js'), 'utf8') === G.generate(src));
    s.eq('the sync copy and the kit copy give the same due day and board on a spot check', J([core.hubDueOf(pkt(26, 15, 0)).ymd, core.hubPostexStage({ statusCategory: 'in_transit', status: 'Transferred', orderPickupDate: 1 })]), J([O.hubDueOf(pkt(26, 15, 0)).ymd, O.hubPostexStage({ statusCategory: 'in_transit', status: 'Transferred', orderPickupDate: 1 })])); }

  // ---- the world: 800 open orders among about 5,000 ----
  const world = { shop: new Map(), px: new Map(), holds: new Map() };
  let seq = 0;
  // main_item as the sync stores it (made-up products; some titles longer than 40 characters on purpose; line_item_count is the sync's own field)
  const MAINS = [['Oversized Heavyweight Hoodie | Washed Black / L', 'Hoodies'], ['Relaxed Utility Cargo Pants | Olive / 32', 'Pants'], ['Boxy Graphic Tee | White / M', 'T-Shirts'], ['Quilted Bomber Jacket | Navy / XL', 'Outerwear'], ['Gift Card Sleeve', '']];
  const addOrder = (created, extra) => { const n = 40000 + (++seq); const id = String(900000 + n); const mm = MAINS[seq % MAINS.length]; world.shop.set(id, Object.assign({ main_item: { title: mm[0], product_type: mm[1], qty: 1 + (seq % 3 === 0 ? 1 : 0) }, line_item_count: 1 + (seq % 4 === 0 ? 1 : 0) + (seq % 10 === 0 ? 1 : 0), order_number: n, name: '#' + n, created_at: iso(created), financial_status: 'pending', cancelled_at: null, tags: [], exchange_of: '', fulfillments: [], fulfil_open: false, payment_gateway_names: ['Cash on Delivery (COD)'] }, extra || {})); return { id, n }; };
  const addPx = (n, status, cat, extra) => { const id = 'TRK' + n + (extra && extra.suffix || ''); world.px.set(id, Object.assign({ orderRefNumber: '#' + n, status, statusCategory: cat, transactionDate: iso(NOW - 2 * DAY).slice(0, 19), trackingNumber: id }, extra || {})); };
  const rnd = (() => { let x = 7; return () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff; }; })();
  const recent = () => NOW - Math.floor(rnd() * 10 * DAY) - HOUR;
  for (let i = 0; i < 300; i++) addOrder(recent());                                                                                       // waiting to go out
  for (let i = 0; i < 40; i++) addOrder(recent(), { payment_gateway_names: ['Bank Deposit'] });                                            // bank payment pending
  for (let i = 0; i < 60; i++) { const o = addOrder(recent()); world.holds.set(String(o.n), { order: String(o.n), reason: i % 2 ? 'Waiting stock' : 'In production', expectedDate: '', note: 'made up note ' + i, setBy: 'umair', setAt: NOW - 8 * HOUR - i * 1000 }); }   // on hold
  for (let i = 0; i < 250; i++) { const o = addOrder(recent(), { financial_status: 'paid' }); addPx(o.n, 'Transferred', 'in_transit', { orderPickupDate: iso(NOW - 3 * DAY).slice(0, 19) }); }   // with PostEx
  for (let i = 0; i < 150; i++) addOrder(recent(), { fulfil_open: true, fulfillments: [{ id: 'F' + i, status: 'success', shipment_status: 'in_transit', tracking_company: 'Bridge', tracking_number: 'BR' + i, tracking_url: 'https://track.bridgecourier.example/t/' + 'x'.repeat(120) + i, created_at: iso(NOW - 2 * DAY), updated_at: iso(NOW - DAY), events: [{ status: 'confirmed', at: iso(NOW - 2 * DAY) }, { status: 'in_transit', at: iso(NOW - DAY) }, { status: 'in_transit', at: iso(NOW - HOUR) }] }] });
  const OPEN = seq;
  for (let i = 0; i < 1500; i++) { const o = addOrder(recent(), { financial_status: 'paid' }); addPx(o.n, 'Delivered', 'delivered', { orderPickupDate: iso(NOW - 6 * DAY).slice(0, 19) }); }   // delivered, last 14 days
  for (let i = 0; i < 100; i++) addOrder(recent(), { cancelled_at: iso(NOW - DAY) });
  for (let i = 0; i < 100; i++) addOrder(recent(), { financial_status: 'refunded' });
  for (let i = 0; i < 60; i++) { const o = addOrder(recent(), { name: 'EX' + (40000 + seq + 1) }); }
  for (let i = 0; i < 2500; i++) { const o = addOrder(NOW - (15 + Math.floor(rnd() * 28)) * DAY, { financial_status: 'paid' }); addPx(o.n, 'Delivered', 'delivered'); }   // older than 14 days, delivered
  s.eq('the fixture: ' + OPEN + ' open orders among ' + world.shop.size + ' orders and ' + world.px.size + ' parcels', OPEN, 800);

  const load = (state) => { for (const [id, d] of world.shop) (state.docs.shopify_orders || (state.docs.shopify_orders = new Map())).set(id, JSON.parse(J(d))); for (const [id, d] of world.px) (state.docs.postex_orders || (state.docs.postex_orders = new Map())).set(id, JSON.parse(J(d))); for (const [id, d] of world.holds) (state.docs.order_holds || (state.docs.order_holds = new Map())).set(id, JSON.parse(J(d)));
    (state.docs.hrm_policy_public = new Map()).set('leave', { leaveHolidays: ['2026-12-31'] });
    (state.docs.shopify_sync_meta = new Map()).set('order_sync', { last_success_at: { toDate: () => new Date(NOW - 2 * HOUR) } });
    (state.docs.postex_sync_meta = new Map()).set('last_run', { lastSuccessAt: NOW - 3 * HOUR }); };
  const state = { docs: {} }; load(state);
  const db = makeDb(state);
  console.log = () => {}; console.error = () => {};
  let r1;
  try { r1 = await W.writeTodaySummary({ db, now: NOW }); } finally { console.log = log; console.error = err; }

  s.section('2 first build (no previous summary): reads, size');
  const doc1 = JSON.parse(J(state.docs.order_lookup_summary.get('today')));
  s.eq('mode and open count', J([r1.mode, r1.open]), J(['rebuild', 800]));
  s.ok('reads for the first build: ' + r1.reads + ' (counted by the fake: ' + state.reads + '); the whole period would read about ' + (world.shop.size + world.px.size), r1.reads === state.reads && r1.reads < 9000);
  const bytes = O.hubBytes(doc1);
  s.ok('summary size at 800 open orders: ' + bytes + ' B (' + Math.round(bytes / 800) + ' B per order incl. parcels, holds, holidays); limit 1,048,576, our cap 700,000', bytes < 600000 && bytes === r1.bytes);
  s.ok('one document written, to order_lookup_summary/today', J(state.sets) === J(['order_lookup_summary/today']));
  s.eq('no trimming at this size', r1.trimmed, 0);
  console.log('    [numbers] first build reads=' + r1.reads + ' bytes=' + bytes + ' perOrder=' + Math.round(bytes / 800) + ' parcels=' + doc1.postex.length + ' holds=' + Object.keys(doc1.holds).length);

  s.section('2b main_item in the summary: compact, kind code + trimmed title, the garment survives the round trip');
  { const rows = doc1.orders.slice(0, 5);
    s.ok('every order row carries main_item {k,t} only (one-byte kind code, title at most 40)', doc1.orders.every((o) => o.d.main_item && Object.keys(o.d.main_item).sort().join() === 'k,t' && /^[hcjtg]$/.test(o.d.main_item.k) && o.d.main_item.t.length <= 40));
    s.ok('line_item_count is kept only when more than 1', doc1.orders.every((o) => o.d.line_item_count === undefined || (o.d.line_item_count > 1 && o.d.line_item_count < 100)) && doc1.orders.some((o) => o.d.line_item_count > 1));
    s.eq('the long hoodie title is cut to 40 and keeps its kind code', J(doc1.orders.filter((o) => o.d.main_item.k === 'h').slice(0, 1).map((o) => [o.d.main_item.k, o.d.main_item.t])), J([['h', 'Oversized Heavyweight Hoodie | Washed Bl']]));
    const back = O.hubBoard(O.hubSummaryToData(doc1, {}, NOW));
    const kinds = {}; back.rows.forEach((r) => { const k = r.main ? r.main.kind : 'none'; kinds[k] = (kinds[k] || 0) + 1; });
    s.ok('read back through hubBoard every row has a garment kind and all five kinds appear: ' + J(kinds), !kinds.none && ['hoodie', 'cargo', 'tee', 'jacket', 'generic'].every((k) => kinds[k] > 0));
    const full = O.hubBoard({ orders: Array.from(world.shop, ([id, d]) => ({ id, d })), postex: Array.from(world.px, ([id, x]) => ({ id, x })), holds: Object.fromEntries(world.holds), holidays: ['2026-12-31'], stamps: {}, now: NOW });
    const kf = new Map(full.rows.map((r) => [r.key, r.main && r.main.kind + '|' + r.lineCount])); const bad = back.rows.filter((r) => kf.get(r.key) !== r.main.kind + '|' + r.lineCount);
    s.eq('the kind and the line count read from the summary equal the ones read from the full documents', bad.length, 0);
    const per = (b) => Math.round(b / 800);
    const stripped = JSON.parse(J(doc1)); stripped.orders.forEach((o) => { delete o.d.main_item; delete o.d.line_item_count; });
    const delta = O.hubBytes(doc1) - O.hubBytes(stripped);
    s.ok('main_item adds about ' + Math.round(delta / 800) + ' B per order (' + delta + ' B at 800 orders), total ' + O.hubBytes(doc1) + ' B', delta / 800 < 90);
    console.log('    [numbers] main_item adds ' + delta + ' B at 800 orders (' + (delta / 800).toFixed(1) + ' B per order); total ' + O.hubBytes(doc1) + ' B = ' + (O.hubBytes(doc1) / 800).toFixed(1) + ' B per order; without main_item ' + O.hubBytes(stripped)); }

  s.section('3 the summary read back through hubBoard = the full windows through hubBoard');
  { const full = { orders: Array.from(world.shop, ([id, d]) => ({ id, d })), postex: Array.from(world.px, ([id, x]) => ({ id, x })), holds: Object.fromEntries(world.holds), holidays: ['2026-12-31'], now: NOW, stamps: { orderSyncMs: NOW - 2 * HOUR, postexMs: NOW - 3 * HOUR } };
    const a = O.hubBoard(full);
    const data = O.hubSummaryToData(doc1, {}, NOW);
    const b = O.hubBoard(data);
    a.rows.forEach((r) => { if (r.main) r.main.title = r.main.title.slice(0, 40); });   // the one intended difference: the summary keeps the title cut to 40 (kind, tone and line count are equal)
    s.eq('the same rows, field for field (' + a.rows.length + ' rows)', J(b.rows), J(a.rows));
    for (const v of ['all', 'sami', 'umair']) { const x = O.hubToday(a, v), y = O.hubToday(b, v); s.eq('view ' + v + ': headline and column counts agree', J([x.h1, x.h2, x.cols.map((c) => c.count), x.bank.n]), J([y.h1, y.h2, y.cols.map((c) => c.count), y.bank.n])); }
    s.ok('Bridge parcels keep their courier name and get no stage (nobody tracks them for us)', b.rows.filter((r) => r.courier === 'Bridge' && !r.tracked && r.ship === '').length === 150);
    s.eq('the summary says the holds it knows', Object.keys(doc1.holds).length, 60);
    // later time: the due day moves with the READER's clock, not the writer's
    const later = O.hubBoard(O.hubSummaryToData(doc1, {}, NOW + 2 * DAY)), laterFull = O.hubBoard(Object.assign({}, full, { now: NOW + 2 * DAY }));
    laterFull.rows.forEach((r) => { if (r.main) r.main.title = r.main.title.slice(0, 40); });
    s.eq('two days later the reader computes the same rows as the full windows would', J(later.rows), J(laterFull.rows)); }

  s.section('4 no customer data in the document');
  { const keys = new Set(); const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.keys(v).forEach((k) => { if (!/^\d+$/.test(k)) keys.add(k); walk(v[k]); }); };
    const top = Object.assign({}, doc1, { orders: doc1.orders, postex: doc1.postex, holds: {} }); walk(top);
    const allowed = new Set('version generatedAt orders postex holds holidays stamps counts id d x order_number name created_at financial_status payment_gateway_names main_item k t line_item_count fulfillments confirmed status shipment_status tracking_company tracking_number tracking_url events orderRefNumber statusCategory trackingNumber transactionDate orderPickupDate orderSyncMs postexMs open trimmed from older n atLeast ms'.split(' '));
    const extra = Array.from(keys).filter((k) => !allowed.has(k));
    s.eq('every field name is on the allowed list (no name, phone, address, email, note, tags, urls)', J(extra), '[]');
    s.ok('no tracking URL address is stored, only a marker', !/https?:/.test(J(doc1))); }

  s.section('5 a 4-hour step: reads per run (steady state), idempotent');
  { for (let i = 0; i < 35; i++) { const n = 40000 + (++seq); const id = String(900000 + n); state.docs.shopify_orders.set(id, { order_number: n, name: '#' + n, created_at: iso(NOW + 4 * HOUR - Math.floor(rnd() * 3 * HOUR)), financial_status: 'pending', cancelled_at: null, tags: [], exchange_of: '', fulfillments: [], fulfil_open: false, payment_gateway_names: ['Cash on Delivery (COD)'] }); }
    for (let i = 0; i < 30; i++) { const id = String(900000 + 40001 + i); const d = state.docs.shopify_orders.get(id); if (d) d.cancelled_at = iso(NOW + 3 * HOUR); }   // 30 waiting orders cancelled since
    state.reads = 0; state.queries = 0; state.sets = [];
    console.log = () => {}; console.error = () => {};
    let r2, r3, first, second, q2;
    try { r2 = await W.writeTodaySummary({ db, now: NOW + 4 * HOUR }); q2 = state.queries; first = JSON.parse(J(state.docs.order_lookup_summary.get('today'))); r3 = await W.writeTodaySummary({ db, now: NOW + 4 * HOUR }); second = JSON.parse(J(state.docs.order_lookup_summary.get('today')));
    } finally { console.log = log; console.error = err; }
    s.eq('mode', r2.mode, 'incremental');
    s.eq('open: 800 + 35 new - 30 cancelled', r2.open, 805);
    s.ok('reads per run: ' + r2.reads + ' (limit 4,000; the whole period would read about ' + (world.shop.size + world.px.size) + ')', r2.reads < 4000 && r2.reads + r3.reads === state.reads);
    s.eq('running the same step twice writes the same document (idempotent)', J(second), J(first));
    s.ok('a second run in the same minute reads the same: ' + r3.reads, r3.reads < 4000 && Math.abs(r3.reads - r2.reads) < 50);
    console.log('    [numbers] steady-state reads per run=' + r2.reads + ' (' + q2 + ' queries), second identical run=' + r3.reads + ', open=' + r2.open + ', bytes=' + r2.bytes); }

  s.section('5b the first day and the older orders: a daily count, nothing else about them');
  { const st = { docs: {} }; load(st); st.docs.shopify_orders = new Map(); st.docs.postex_orders = new Map(); st.docs.order_holds = new Map();
    const put = (n, created, extra) => st.docs.shopify_orders.set(String(900000 + n), Object.assign({ order_number: n, name: '#' + n, created_at: iso(created), financial_status: 'pending', cancelled_at: null, tags: [], exchange_of: '', fulfillments: [], fulfil_open: false, payment_gateway_names: ['Cash on Delivery (COD)'] }, extra || {}));
    const OLD = pkt(20, 10, 0, 10);
    put(1001, OLD); put(1002, OLD, { financial_status: 'paid' });                                  // the two that count
    put(1003, OLD, { cancelled_at: iso(OLD + DAY) }); put(1004, OLD, { financial_status: 'refunded' }); put(1005, OLD, { name: 'EX1005' });
    put(1006, OLD); st.docs.postex_orders.set('X6', { orderRefNumber: '#1006', status: 'Booked', statusCategory: 'in_transit', transactionDate: '2026-10-21T10:00:00', trackingNumber: 'X6' });          // booked
    put(1007, OLD, { name: '' }); st.docs.postex_orders.set('X7', { orderRefNumber: 'EX1007_1', status: 'Unbooked', statusCategory: 'pending', trackingNumber: 'X7' });                                       // a nameless exchange
    put(1008, OLD, { fulfillments: undefined });                                                    // stored before the field existed: not found, so the count says "at least"
    put(1010, NOW - 25 * DAY);                                                                      // inside the period, older than the 14 days a rebuild reads
    put(1011, NOW - DAY);
    const d = makeDb(st); const get = () => st.docs.order_lookup_summary.get('today');
    console.log = () => {}; console.error = () => {};
    let a, b2, c, e, again;
    try { await W.writeTodaySummary({ db: d, now: NOW }); a = JSON.parse(J(get()));
      put(1012, OLD); st.reads = 0; await W.writeTodaySummary({ db: d, now: NOW + 4 * HOUR }); b2 = JSON.parse(J(get()));
      again = b2; for (let h = 8; h <= 24; h += 4) { await W.writeTodaySummary({ db: d, now: NOW + h * HOUR }); again = JSON.parse(J(get())); } c = again;
      (st.docs.settings = new Map()).set('hub_today', { from: '2026-12-20' }); await W.writeTodaySummary({ db: d, now: NOW + 25 * HOUR }); e = JSON.parse(J(get()));
    } finally { console.log = log; console.error = err; }
    s.eq('the default first day is stored', a.from, '2026-11-01');
    s.eq('counted: open, not booked, not cancelled, not refunded, not an exchange; always "at least"', J([a.older.n, a.older.atLeast]), J([2, true]));
    s.eq('the document holds the count only: none of the older orders is in it', J(a.orders.map((o) => o.d.name).sort()), J(['#1010', '#1011']));
    s.eq('an unbooked order from 25 days ago is on the board even after a rebuild', a.orders.some((o) => o.d.name === '#1010'), true);
    s.eq('four hours later the count is carried, not read again', J([b2.older.n, b2.older.ms]), J([2, NOW]));
    s.eq('a day later it is counted again', J([c.older.n, c.older.ms]), J([3, NOW + 24 * HOUR]));
    s.eq('the owners move the first day: the board and the count follow at once', J([e.from, e.orders.map((o) => o.d.name), e.older.n]), J(['2026-12-20', ['#1011'], 4]));
    s.eq('the screen reads both back', J([O.hubSummaryToData(e, {}, NOW + 25 * HOUR).from, O.hubToday(O.hubBoard(O.hubSummaryToData(e, {}, NOW + 25 * HOUR)), 'all').olderText]), J(['2026-12-20', 'At least 4 older orders are still open in Shopify. They are not in these columns.'])); }

  s.section('6 failure never throws out of the sync');
  { const st = { docs: {} }; load(st); const d2 = makeDb(st);
    st.failSet = true; console.log = () => {}; console.error = () => {};
    let r; try { r = await W.safeWriteTodaySummary({ db: d2, now: NOW }); } finally { console.log = log; console.error = err; }
    s.ok('a failed write is reported, not thrown', r && r.ok === false && /RESOURCE_EXHAUSTED/.test(r.error));
    s.ok('and the summary document was not touched', !st.docs.order_lookup_summary || st.docs.order_lookup_summary.size === 0);
    const st2 = { docs: {} }; load(st2); const d3 = makeDb(st2); st2.failQueries = true; console.log = () => {}; console.error = () => {};
    let r2; try { r2 = await W.safeWriteTodaySummary({ db: d3, now: NOW }); } finally { console.log = log; console.error = err; }
    s.ok('a failed read is reported, not thrown', r2 && r2.ok === false);
    // an old summary with 50+ orders is never replaced by an empty one
    const st3 = { docs: {} }; load(st3); const d4 = makeDb(st3);
    console.log = () => {}; console.error = () => {};
    let r3; try { await W.writeTodaySummary({ db: d4, now: NOW }); st3.docs.shopify_orders = new Map(); st3.docs.postex_orders = new Map(); r3 = await W.safeWriteTodaySummary({ db: d4, now: NOW + HOUR }); } finally { console.log = log; console.error = err; }
    s.ok('refuses to replace a summary of 800 orders with none (a broken read must not blank the board)', r3.ok === false && /refused/.test(r3.error));
    s.eq('the stored summary is still the 800-order one', st3.docs.order_lookup_summary.get('today').orders.length, 800); }

  s.section('7 an old or foreign summary is not carried: rebuild');
  { const st = { docs: {} }; load(st); const d = makeDb(st);
    (st.docs.order_lookup_summary = new Map()).set('today', { version: 99, generatedAt: NOW - HOUR, orders: [{ id: '1', d: {} }] });
    console.log = () => {}; console.error = () => {};
    let a, b; try { a = await W.writeTodaySummary({ db: d, now: NOW });
      st.docs.order_lookup_summary.set('today', Object.assign({}, st.docs.order_lookup_summary.get('today'), { generatedAt: NOW - 30 * HOUR }));
      b = await W.writeTodaySummary({ db: d, now: NOW }); } finally { console.log = log; console.error = err; }
    s.eq('another version is rebuilt', a.mode, 'rebuild'); s.eq('a summary older than 24 hours is rebuilt', b.mode, 'rebuild'); }

  s.section('8 the byte cap trims the courier column, oldest first, and nothing else');
  { const orders = Array.from(world.shop, ([id, d]) => ({ id, d })), postex = Array.from(world.px, ([id, x]) => ({ id, x }));
    const input = { orders, postex, holds: Object.fromEntries(world.holds), holidays: [], now: NOW, stamps: {} };
    const full = O.hubSummaryBuild(input);
    const capped = O.hubSummaryBuild(input, { maxBytes: Math.floor(full.bytes * 0.8) });
    s.ok('under the cap after trimming (' + capped.bytes + ' <= ' + Math.floor(full.bytes * 0.8) + ')', capped.bytes <= Math.floor(full.bytes * 0.8) && capped.trimmed > 0);
    const keptKeys = new Set(capped.doc.orders.map((o) => o.d.name));
    const lost = full.board.rows.filter((r) => !keptKeys.has(r.name));
    s.ok('only courier orders were dropped (' + lost.length + ' of them)', lost.length === capped.trimmed && lost.every((r) => r.col === 'courier'));
    const keptCourier = full.board.rows.filter((r) => r.col === 'courier' && keptKeys.has(r.name)).map((r) => r.createdMs), lostCourier = lost.map((r) => r.createdMs);
    s.ok('the dropped ones are the oldest', Math.max.apply(null, lostCourier) <= Math.min.apply(null, keptCourier));
    s.eq('the document says how many it left out', capped.doc.counts.trimmed, capped.trimmed); }

  s.section('9 the reader: missing, stale, overlay');
  { const d = O.hubSummaryToData(null, {}, NOW);
    s.eq('missing summary: calm text and nothing to show, never a fallback read', J([d.notice, d.orders.length]), J(['Order data is out of date. No update has been saved yet.', 0]));
    const fresh = O.hubSummaryToData(doc1, {}, NOW + HOUR);
    s.eq('a fresh summary has no notice', fresh.notice, '');
    const stale = O.hubSummaryToData(doc1, {}, NOW + 13 * HOUR);
    s.eq('older than 12 hours: the stamp is the writer time on the Karachi clock', stale.notice, 'Order data is out of date. Showing the last update from 15:41.');
    s.ok('and the last update is still shown', stale.orders.length === 800);
    s.eq('exactly 12 hours is still fresh', O.hubSummaryToData(doc1, {}, NOW + 12 * HOUR).notice, '');
    const key = O.hubBoard(fresh).rows.filter((r) => r.col === 'wait')[0].key;
    const over = O.hubSummaryToData(doc1, { [key]: { order: key, reason: 'Waiting stock', expectedDate: '', note: '', setBy: 'umair', setAt: NOW + 10 * 60000 } }, NOW + HOUR);
    s.eq('an overlay hold moves the order to On hold at once', O.hubBoard(over).rows.filter((r) => r.key === key)[0].col, 'hold');
    const older = O.hubSummaryToData(doc1, { [Object.keys(doc1.holds)[0]]: { order: 'x', reason: 'Other', expectedDate: '', note: '', setBy: 'x', setAt: 5 } }, NOW);
    s.ok('an overlay entry older than the stored hold never replaces it', older.holds[Object.keys(doc1.holds)[0]].reason !== 'Other');
    s.eq('a summary of another version is treated as missing', O.hubSummaryToData({ version: 7, orders: [] }, {}, NOW).notice, 'Order data is out of date. No update has been saved yet.'); }

  s.section('10 wording of the notices');
  { const words = /\b(overdue|late|escalat|enforce|none)\b|\u2014|\u2013/i;
    s.ok('no blaming words, no dash characters', ![O.HUB_SUMMARY_MISSING, O.hubSummaryStaleText(NOW)].some((t) => words.test(t))); }

  s.section('11 the hooks: a refresh run keeps its own result when the summary fails');
  { const refresh = fs.readFileSync(path.join(ROOT, 'netlify/lib/shopify-order-refresh.js'), 'utf8'), px = fs.readFileSync(path.join(ROOT, 'netlify/lib/postex-core.js'), 'utf8');
    s.ok('the order refresh calls the safe writer after its own result is saved, gated on todaySummary !== false', /safeWriteTodaySummary/.test(refresh) && refresh.indexOf('last_success_at: TS') < refresh.indexOf('safeWriteTodaySummary'));
    s.ok('the PostEx sync calls the safe writer after its meta and health writes, only on a successful run', /if \(ok\) await require\("\.\/hub-summary"\)\.safeWriteTodaySummary/.test(px) && px.indexOf('writeHealth(db, hf)') < px.indexOf('safeWriteTodaySummary'));
    s.ok('the summary writer is never required by the 10-second order sync (it has a 9 s deadline)', !/hub-summary/.test(fs.readFileSync(path.join(ROOT, 'netlify/functions/shopify-order-sync.js'), 'utf8')));
    s.ok('netlify.toml has no schedule for it (the two existing schedules carry it)', !/hub-summary/.test(fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8'))); }
  return s.done ? s.done() : s;
};
