/* Hub Today, the orders (ui-kit/src/logic/hub-orders.js): the three columns, the bank-payment line, due days, per-person views, the headline wording, the hold document,
   and that the kit's copy of the old app's rules AGREES with js/order-lookup.js on a table. Plain node, made-up orders only (#48190 ...), no customer data.
   What it does NOT prove: real Shopify / PostEx documents, real Firestore (the emulator suites do the adapter; section 15 here checks its write gate), how it looks. */
'use strict';
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { suite } = require('./harness');
const ROOT = path.join(__dirname, '..');

module.exports = async function () {
  const s = suite('kit-hub-orders');
  const O = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/hub-orders.js')).href);
  const T = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/hub-today.js')).href);
  const olk = require(path.join(ROOT, 'js/order-lookup.js'));
  const J = JSON.stringify;
  const pkt = (d, h, m, mon, yr) => Date.UTC(yr || 2026, (mon || 12) - 1, d, h - 5, m || 0, 0);
  const NOW = pkt(28, 15, 41);                       // Mon 28 Dec 2026, 15:41 Karachi
  const iso = (d, h, m, mon, yr) => new Date(pkt(d, h, m, mon, yr)).toISOString();

  // ---- fixtures: raw documents as the adapter hands them over ----
  const ord = (num, created, extra) => ({ id: String(900000 + num), d: Object.assign({ order_number: num, name: '#' + num, created_at: created, financial_status: 'pending', cancelled_at: null, tags: [], exchange_of: '', fulfillments: [], payment_gateway_names: ['Cash on Delivery'] }, extra || {}) });
  const px = (id, ref, status, cat, extra) => ({ id, x: Object.assign({ orderRefNumber: ref, status, statusCategory: cat, transactionDate: '2026-12-26T12:00:00', trackingNumber: id }, extra || {}) });
  const board = (orders, o) => O.hubBoard(Object.assign({ orders, postex: [], holds: {}, holidays: [], now: NOW, stamps: { orderSyncMs: pkt(28, 12, 20), postexMs: pkt(28, 12, 5) } }, o || {}));
  const names = (rows) => rows.map((r) => r.name);
  const colOf = (b, name) => (b.rows.filter((r) => r.name === name)[0] || {}).col;

  s.section('1 the due day: kit copy vs js/order-lookup.js on a table');
  { const holidays = ['2026-12-22', '2027-01-04'];
    const table = [];
    for (let day = 1; day <= 31; day++) for (const hm of [[0, 5], [9, 30], [13, 59], [14, 0], [14, 1], [18, 45], [23, 59]]) table.push(pkt(day, hm[0], hm[1], 12, 2026));
    for (let day = 1; day <= 28; day++) for (const hm of [[10, 0], [15, 0]]) { table.push(pkt(day, hm[0], hm[1], 2, 2027)); table.push(pkt(day, hm[0], hm[1], 8, 2027)); table.push(pkt(day, hm[0], hm[1], 3, 2027)); }
    let bad = 0, first = '';
    table.forEach((ms) => { const a = O.hubDueOf(ms, holidays), b = olk.olkDueOf(ms, holidays); if (a.ymd !== b.ymd || a.dayMs !== b.dayMs || a.label !== b.label || a.kind !== b.kind) { bad++; if (!first) first = new Date(ms).toISOString() + ' ' + a.ymd + ' vs ' + b.ymd; } });
    s.eq('the two implementations agree on ' + table.length + ' instants (' + (bad ? first : 'Dec 2026, Feb/Mar/Aug 2027, with and without extra holidays') + ')', bad, 0);
    let bad2 = 0; table.forEach((ms) => { if (O.hubDueOf(ms).ymd !== olk.olkDueOf(ms).ymd) bad2++; });
    s.eq('and with no holiday list at all (fixed holidays only)', bad2, 0);
    s.eq('constants: cutoff 14:00 = OLK_CUTOFF_MIN, fixed holidays the same', J([O.HUB_CUTOFF_MIN, O.HUB_FIXED_HOLIDAYS]), J([840, olk.OLK_FIXED_HOLIDAYS])); }

  s.section('2 the due day by hand (Sunday, holiday, cut-off)');
  { const d = (day, h, m, hol, mon, yr) => O.hubDueOf(pkt(day, h, m, mon, yr), hol).ymd;
    s.eq('Mon 21 Dec 10:00 -> Tue 22', d(21, 10, 0), '2026-12-22');
    s.eq('Mon 21 Dec 14:00 (at the cut-off) -> Wed 23', d(21, 14, 0), '2026-12-23');
    s.eq('Mon 21 Dec 13:59 -> Tue 22', d(21, 13, 59), '2026-12-22');
    s.eq('Sat 26 Dec 11:00: Sunday skipped -> Mon 28', d(26, 11, 0), '2026-12-28');
    s.eq('Sat 26 Dec 15:00 -> Tue 29', d(26, 15, 0), '2026-12-29');
    s.eq('Sunday 27 Dec 11:00 counts as Monday morning -> Tue 29', d(27, 11, 0), '2026-12-29');
    s.eq('Thu 24 Dec 15:00: Fri 25 is a fixed holiday, Sunday skipped -> Mon 28', d(24, 15, 0), '2026-12-28');
    s.eq('a live HRM holiday is skipped (Tue 22)', d(21, 10, 0, ['2026-12-22']), '2026-12-23');
    s.eq('garbage holidays are ignored', d(21, 10, 0, ['x', null, 5]), '2026-12-22'); }

  s.section('3 Waiting to go out: what is in, what is out');
  { const orders = [
      ord(48190, iso(26, 11, 0), { financial_status: 'paid', payment_gateway_names: ['Shopify Payments'] }),        // due today, paid
      ord(48213, iso(26, 10, 0)),                                                                                    // COD pending: included, due today
      ord(48177, iso(28, 9, 0)),                                                                                     // COD, due later
      ord(48300, iso(25, 9, 0), { payment_gateway_names: [] }),                                                      // pending, no gateway recorded = COD
      ord(48301, iso(25, 9, 0), { payment_gateway_names: undefined }),                                               // written before the field existed
      ord(48310, iso(26, 11, 0), { payment_gateway_names: ['Bank Deposit'] }),                                       // bank, pending: excluded, counted
      ord(48311, iso(26, 11, 0), { payment_gateway_names: ['Bank Deposit'], financial_status: 'authorized' }),       // authorized too
      ord(48312, iso(26, 11, 0), { payment_gateway_names: ['Bank Deposit'], financial_status: 'paid' }),             // bank but PAID: ready
      ord(48320, iso(26, 11, 0), { financial_status: 'refunded' }),
      ord(48321, iso(26, 11, 0), { financial_status: 'voided' }),
      ord(48322, iso(26, 11, 0), { cancelled_at: iso(27, 9, 0) }),
      ord(48323, iso(26, 11, 0), { name: 'EX48323' }),                                                               // exchange by name
      ord(48324, iso(26, 11, 0), { tags: ['VIP', 'Exchange_order'] }),                                               // exchange by tag
      ord(48325, iso(26, 11, 0), { exchange_of: '#48102' }),                                                         // exchange by field
      ord(40001, iso(31, 11, 0, 10)),                                                                                // placed before the 1st of last month
    ];
    const b = board(orders);
    s.eq('Waiting to go out', J(names(b.rows.filter((r) => r.col === 'wait')).sort()), J(['#48177', '#48190', '#48213', '#48300', '#48301', '#48312']));
    s.eq('Bank deposit pending (pending AND authorized) is not in any column, it is the bank list', J(names(b.rows.filter((r) => r.col === 'bank')).sort()), J(['#48310', '#48311']));
    s.eq('a PAID order of a bank gateway is ready to ship', colOf(b, '#48312'), 'wait');
    s.ok('refunded, voided, cancelled, the three exchanges and the order from before the first day are nowhere', ['#48320', '#48321', '#48322', '#48323', '#48324', '#48325', '#40001'].every((x) => colOf(b, x) === undefined));
    s.eq('a missing gateway on a pending order is COD', J(b.rows.filter((r) => r.name === '#48300' || r.name === '#48301').map((r) => r.pay)), J(['cod', 'cod']));
    s.eq('diagnostic: documents without the gateway field are counted (NOTES only, never the UI)', b.diag.gatewayMissing, 1);
    s.eq('wait rows are COD for pending', b.rows.filter((r) => r.name === '#48213')[0].payText, 'Pay on delivery');
    s.eq('paid is "Paid online"', b.rows.filter((r) => r.name === '#48190')[0].payText, 'Paid online');
    s.eq('bank pending says "Payment pending"', b.rows.filter((r) => r.name === '#48310')[0].payText, 'Payment pending');
    const t = O.hubToday(b, 'all');
    s.eq('the quiet fourth line', t.bank.text, '2 orders are waiting for a bank payment');
    s.eq('the column counts exclude the bank orders', J(t.cols.map((c) => c.count)), J([6, 0, 0])); }

  s.section('4 payment rule on its own');
  { const m = (fin, gw) => O.hubOrderModel('1', { created_at: iso(26, 9, 0), financial_status: fin, payment_gateway_names: gw });
    s.eq('pending + COD', O.hubPayment(m('pending', ['Cash on Delivery'])), 'cod');
    s.eq('pending + cod (any case)', O.hubPayment(m('pending', ['cash on delivery'])), 'cod');
    s.eq('pending + Bank Deposit', O.hubPayment(m('pending', ['Bank Deposit'])), 'pending');
    s.eq('authorized + Bank Deposit', O.hubPayment(m('authorized', ['Bank Deposit'])), 'pending');
    s.eq('pending + two gateways, one is COD', O.hubPayment(m('pending', ['Bank Deposit', 'Cash on Delivery'])), 'cod');
    s.eq('pending + no list at all', O.hubPayment(m('pending', undefined)), 'cod');
    s.eq('pending + empty list', O.hubPayment(m('pending', [])), 'cod');
    s.eq('paid + Bank Deposit', O.hubPayment(m('paid', ['Bank Deposit'])), 'online');
    s.eq('partially_paid is not waiting for the bank', O.hubPayment(m('partially_paid', ['Bank Deposit'])), 'online'); }

  s.section('5 On hold and With the courier');
  { const orders = [ord(48151, iso(26, 10, 0)), ord(48088, iso(20, 9, 0)), ord(48072, iso(20, 9, 0)), ord(47955, iso(24, 10, 0)), ord(48061, iso(20, 10, 0)), ord(48045, iso(24, 10, 0)), ord(48011, iso(24, 10, 0)), ord(48012, iso(24, 10, 0), { fulfillments: [{ id: '1', status: 'success', tracking_company: 'Bridge', tracking_number: 'BR1', shipment_status: 'in_transit', events: [] }] })];
    const holds = { '48151': { order: '48151', reason: 'Address or confirmation', expectedDate: '', note: 'needs one more call', setBy: 'sami', setAt: pkt(27, 11, 0) }, '48088': { order: '48088', reason: 'Waiting stock', expectedDate: '2026-12-29', note: '', setBy: 'umair', setAt: pkt(27, 12, 0) } };
    const pxs = [px('P1', '#47955', 'Transferred', 'in_transit', { orderPickupDate: '2026-12-25T15:00:00' }), px('P2', '#48061', 'Delivered', 'delivered'), px('P3', '#48045', 'Unbooked', 'pending'), px('P4', '#48011', 'Cancelled', 'cancelled'), px('P5', '#48072', 'Booked', 'in_transit')];
    const b = board(orders, { postex: pxs, holds });
    s.eq('held orders are On hold, even when due today', J(names(b.rows.filter((r) => r.col === 'hold'))), J(['#48151', '#48088']));
    s.eq('hold reason, date, who and when come from the hold document', J(b.rows.filter((r) => r.name === '#48088').map((r) => [r.reason, r.expected, r.by])), J([['Waiting stock', '2026-12-29', 'umair']]));
    s.eq('a booked PostEx parcel moves the order to the courier column (also #48072: not held here, but booked)', J(names(b.rows.filter((r) => r.col === 'courier')).sort()), J(['#47955', '#48012', '#48072']));
    s.eq('courier and stage of a PostEx parcel', J(b.rows.filter((r) => r.name === '#47955').map((r) => [r.courier, r.ship])), J([['PostEx', 'In transit']]));
    s.eq('a Bridge fulfilment is a parcel too, but Shopify saying "in transit" is not shown as its stage', J(b.rows.filter((r) => r.name === '#48012').map((r) => [r.courier, r.ship, r.tracked, r.moving])), J([['Bridge', '', false, false]]));
    s.ok('a delivered order is gone from every column', colOf(b, '#48061') === undefined);
    s.eq('an Unbooked label is not a parcel: still waiting', colOf(b, '#48045'), 'wait');
    s.eq('a cancelled parcel is not a parcel: still waiting', colOf(b, '#48011'), 'wait');
    s.ok('a booked order never shows a due chip', b.rows.filter((r) => r.col === 'courier').every((r) => r.due === 'none'));
    const t = O.hubToday(b, 'all');
    s.eq('counts: only the picked-up parcel is "With the courier"', J(t.cols.map((c) => c.count)), J([2, 2, 1]));
    s.eq('the booked one and the Bridge one have their own groups there', J(t.cols[2].groups.map((g) => [g.title, g.count, names(g.rows)])), J([['Booked, not picked up yet', 1, ['#48072']], ['Bridge, status not tracked here', 1, ['#48012']]])); }

  s.section('6 the stage rule agrees with js/order-lookup.js olkAssemble on a table');
  { const cases = [
      ['no parcels', {}, []],
      ['unbooked label only', {}, [px('a', '#1', 'Unbooked', 'pending')]],
      ['booked', {}, [px('a', '#1', 'Booked', 'in_transit')]],
      ['picked', {}, [px('a', '#1', 'Picked', 'in_transit', { orderPickupDate: '2026-12-26T10:00:00' })]],
      ['transferred after pickup', {}, [px('a', '#1', 'Transferred', 'in_transit', { orderPickupDate: '2026-12-26T10:00:00' })]],
      ['out for delivery', {}, [px('a', '#1', 'Out for Delivery', 'in_transit')]],
      ['delivered', {}, [px('a', '#1', 'Delivered', 'delivered')]],
      ['returned', {}, [px('a', '#1', 'Returned', 'returned')]],
      ['cancelled', {}, [px('a', '#1', 'Cancelled', 'cancelled')]],
      ['split: delivered + in transit', {}, [px('a', '#1_1', 'Delivered', 'delivered'), px('b', '#1_2', 'Attempted', 'in_transit')]],
      ['delivered next to an unbooked leftover', {}, [px('a', '#1_2', 'Delivered', 'delivered'), px('b', '#1', 'Unbooked', 'pending')]],
      ['bridge in transit', { fulfillments: [{ id: '9', status: 'success', tracking_company: 'Bridge', tracking_number: 'BR9', shipment_status: 'in_transit', events: [] }] }, []],
      ['bridge no tracking at all (auto-fulfilled)', { fulfillments: [{ id: '9', status: 'success' }] }, []],
      ['bridge delivered event', { fulfillments: [{ id: '9', status: 'success', tracking_company: 'Bridge', tracking_number: 'BR9', events: [{ status: 'delivered', at: iso(27, 9, 0) }] }] }, []],
      ['cancelled order', { cancelled_at: iso(27, 9, 0) }, []],
      ['shopify fulfilment that is the same PostEx parcel', { fulfillments: [{ id: '9', status: 'success', tracking_company: 'PostEx', tracking_number: 'T1' }] }, [px('T1', '#1', 'Booked', 'in_transit')]],
    ];
    cases.forEach(([label, extra, pxs]) => {
      const raw = { order_number: 1, name: '#1', created_at: iso(26, 10, 0), fulfillments: [], tags: [] };
      Object.assign(raw, extra);
      const kitOrder = O.hubOrderModel('1', raw);
      const kit = O.hubOrderStage(kitOrder, O.hubParcels(kitOrder, pxs));
      const oldOrder = olk.olkOrderModel('1', raw);
      const old = olk.olkAssemble(oldOrder, pxs, [], NOW).stage;
      s.eq(label + ': kit stage = old stage (' + old + ')', kit, old);
    }); }

  s.section('7 due-first ordering, chips and Sunday / holiday handling');
  { const orders = [ord(50001, iso(28, 9, 0)), ord(50002, iso(23, 9, 0)), ord(50003, iso(26, 10, 0)), ord(50004, iso(21, 9, 0)), ord(50005, iso(27, 9, 0)), ord(50006, iso(25, 10, 0))];
    const b = board(orders);
    const w = b.rows.filter((r) => r.col === 'wait');
    s.eq('today first, then past ideal time (oldest first), then the rest', J(w.map((r) => r.name + ':' + r.due)), J(['#50003:today', '#50004:past', '#50002:past', '#50006:past', '#50005:none', '#50001:none']));
    s.eq('the Sunday order (#50005, Sun 27 -> Tue 29) is not due yet', w.filter((r) => r.name === '#50005')[0].dueYmd, '2026-12-29');
    s.eq('Fri 25 Dec (a holiday) 10:00: the next working day is Saturday 26 (Saturday works)', w.filter((r) => r.name === '#50006')[0].dueYmd, '2026-12-26');
    const b2 = board(orders, { holidays: ['2026-12-28'] });
    s.eq('a holiday Monday moves the due day: #50003 is no longer due today', b2.rows.filter((r) => r.name === '#50003')[0].due, 'none');
    s.eq('headline counts those due today', O.hubToday(b, 'all').h1, '1 order due today, not booked yet.'); }

  s.section('8 headline wording per view');
  { const orders = [ord(48190, iso(26, 11, 0), { financial_status: 'paid' }), ord(48213, iso(26, 10, 0)), ord(48151, iso(26, 10, 0)), ord(48133, iso(23, 10, 0)), ord(48177, iso(28, 9, 0))];
    const holds = { '48151': { order: '48151', reason: 'Address or confirmation', setBy: 'sami', setAt: NOW - 1000 } };
    const b = board(orders, { holds });
    const a = O.hubToday(b, 'all'), sm = O.hubToday(b, 'sami'), um = O.hubToday(b, 'umair');
    s.eq('everything h1', a.h1, '3 orders due today, not booked yet.');
    s.eq('everything h2 (waiting on a customer among them)', a.h2, '1 is waiting on a customer.');
    s.eq('sami h1', sm.h1, '1 order is waiting on a customer.');
    s.eq('sami h2', sm.h2, '1 of them is due today.');
    s.eq('sami column holds only that order', J([sm.cols.length, sm.cols[0].count, names(sm.cols[0].rows)]), J([1, 1, ['#48151']]));
    s.eq('sami rest line', sm.restNote, 'The other 4 orders: 4 waiting to go out, 0 on hold for stock or production, 0 with the courier. Umair has these.');
    s.eq('umair h1', um.h1, '2 orders have to leave today.');
    s.eq('umair h2', um.h2, '1 more is due today but waiting on a customer.');
    s.eq('umair columns', J(um.cols.map((c) => c.title)), J(['Has to leave', 'On hold', 'With the courier']));
    s.eq('umair first column = what has to leave TODAY (the headline count), without the customer-waiting order', J([um.cols[0].count, names(um.cols[0].rows)]), J([2, ['#48213', '#48190']]));
    s.eq('the rest of the unbooked list is a second group, "Not due today", with its own count', J([um.cols[0].more.title, um.cols[0].more.count, names(um.cols[0].more.rows)]), J(['Not due today', 2, ['#48133', '#48177']]));
    s.eq('everything has the three columns', J(a.cols.map((c) => c.title)), J(['Waiting to go out', 'On hold', 'With the courier']));
    // singular / plural
    const one = O.hubToday(board([ord(48190, iso(26, 11, 0))]), 'all');
    s.eq('one order: singular', one.h1, '1 order due today, not booked yet.');
    s.eq('nobody waiting on a customer: no second line at all (never a "none" clause)', one.h2, ''); }

  s.section('9 zero states are calm');
  { const b = board([]);
    const a = O.hubToday(b, 'all'), sm = O.hubToday(b, 'sami'), um = O.hubToday(b, 'umair');
    s.eq('everything: nothing due', J([a.h1, a.h2]), J(['Nothing due today is waiting to be booked.', 'Nice.']));
    s.eq('sami: nothing waiting', J([sm.h1, sm.h2]), J(['Nothing is waiting on a customer.', 'Nice.']));
    s.eq('umair: nothing to leave', J([um.h1, um.h2]), J(['Nothing has to leave today.', 'Nice.']));
    s.eq('no bank line when there is none', a.bank.text, '');
    s.eq('three empty columns', J(a.cols.map((c) => c.count)), J([0, 0, 0]));
    s.eq('one bank order, singular', O.hubToday(board([ord(1, iso(26, 10, 0), { payment_gateway_names: ['Bank Deposit'] })]), 'all').bank.text, '1 order is waiting for a bank payment'); }

  s.section('10 per-person views and who may add a reason');
  { s.eq('afnan sees everything', O.hubDefaultView('afnan', 'owner'), 'all');
    s.eq('ammar sees everything', O.hubDefaultView('ammar', 'owner'), 'all');
    s.eq('sami (csr_lead)', O.hubDefaultView('sami', 'csr_lead'), 'sami');
    s.eq('umair (fulfilment)', O.hubDefaultView('umair', 'fulfillment'), 'umair');
    s.eq('everyone else: everything', O.hubDefaultView('haris', 'worker'), 'all');
    s.eq('mustafa: everything', O.hubDefaultView('mustafa', 'manager'), 'all');
    s.ok('only owners get the Viewing as switch', O.hubCanSwitch('afnan') && O.hubCanSwitch('ammar') && !O.hubCanSwitch('sami') && !O.hubCanSwitch('umair') && !O.hubCanSwitch('haris'));
    s.ok('owners, Mustafa and Umair may add a reason', ['afnan', 'ammar', 'mustafa', 'umair'].every((u) => O.hubCanHold(u, false)));
    s.ok('Sami, Haris and everyone else may not', ['sami', 'haris', 'faizan', ''].every((u) => !O.hubCanHold(u, false)));
    s.ok('the read-only (QA) login never may, even as an owner', !O.hubCanHold('afnan', true) && !O.hubCanHold('claude', true));
    s.eq('an unknown view falls back to everything', O.hubToday(board([]), 'bogus').view, 'all'); }

  s.section('11 freshness stamps');
  { const st = { orderSyncMs: pkt(28, 12, 20), postexMs: pkt(28, 12, 5) };
    s.eq('orders column: the order sync stamp', O.hubUpdated(O.hubStampMs(st, 'orders')), 'Updated 12:20');
    s.eq('courier column: the older of the two', O.hubUpdated(O.hubStampMs(st, 'courier')), 'Updated 12:05');
    s.eq('older is the order sync when it is older', O.hubUpdated(O.hubStampMs({ orderSyncMs: pkt(28, 8, 0), postexMs: pkt(28, 12, 5) }, 'courier')), 'Updated 08:00');
    s.eq('nothing known yet', O.hubUpdated(O.hubStampMs({}, 'orders')), 'Updated --:--');
    s.eq('courier stays unknown until BOTH are known', O.hubUpdated(O.hubStampMs({ orderSyncMs: pkt(28, 8, 0) }, 'courier')), 'Updated --:--');
    s.eq('the time is the Pakistan clock', O.hubClock(Date.UTC(2026, 11, 28, 7, 5)), '12:05');
    const t = O.hubToday(board([]), 'all');
    s.eq('the columns carry the stamps', J(t.cols.map((c) => c.updated)), J(['Updated 12:20', 'Updated 12:20', 'Updated 12:05']));
    s.eq('no stamps: all three say --:--', J(O.hubToday(board([], { stamps: {} }), 'all').cols.map((c) => c.updated)), J(['Updated --:--', 'Updated --:--', 'Updated --:--']));
    s.eq('the refresh note is said once', O.HUB_REFRESH_NOTE, 'Refreshes about every 4 hours'); }

  s.section('12 the hold document is the one olkHoldBuild writes');
  { const cases = [['#48190', 'Waiting stock', '2026-12-30', 'back Tuesday'], ['48190', 'In production', '', ''], ['EX224118', 'Other', '', 'x'], ['#48190', 'Address or confirmation', '2026-02-30', ''], ['#48190', 'Nope', '', ''], ['', 'Other', '', ''], ['#48190', 'Other', '', 'y'.repeat(201)]];
    cases.forEach((c) => {
      const a = O.hubHoldBuild(c[0], c[1], c[2], c[3], 'umair', 123), b = olk.olkHoldBuild(c[0], c[1], c[2], c[3], 'umair', 123);
      s.eq('same result for ' + J(c.map((x) => String(x).slice(0, 14))), J(a), J(b));
    });
    s.eq('the key is the order name without the hash', O.hubHoldKey('#48190'), '48190');
    s.eq('an EX key is upper case', O.hubHoldKey('ex224118'), 'EX224118');
    s.eq('the stored reason for stock stays "Waiting stock", the screen says "Waiting for stock"', J([O.HUB_REASONS[0], O.HUB_REASON_LABEL['Waiting stock']]), J(['Waiting stock', 'Waiting for stock']));
    s.eq('the four reasons are olk\'s', J(O.HUB_REASONS), J(olk.OLK_REASONS)); }

  s.section('13 sheet lines in plain words');
  { const b = board([ord(48213, iso(26, 10, 0)), ord(48133, iso(23, 10, 0)), ord(48177, iso(28, 9, 0)), ord(47955, iso(24, 10, 0))], { postex: [px('P1', '#47955', 'Booked', 'in_transit')] });
    const r = (n) => b.rows.filter((x) => x.name === n)[0];
    s.eq('due today', O.hubDueLine(r('#48213')), 'Due today (ideal handover is today)');
    s.eq('past ideal time', O.hubDueLine(r('#48133')), 'Past ideal time (ideal handover was Mon 28 Dec)'.replace('Mon 28 Dec', r('#48133').dueLabel));
    s.eq('later', O.hubDueLine(r('#48177')), 'Ideal handover ' + r('#48177').dueLabel);
    s.eq('courier line', O.hubShipLine(r('#47955')).replace(/, booked.*/, ''), 'PostEx · Booked, not picked up yet');
    s.eq('not booked line', O.hubShipLine(r('#48213')), 'Not booked with a courier yet');
    s.eq('hold line: date and note', O.hubHoldLine({ expected: '2026-12-29', note: 'stock lands' }), 'expected Tue 29 Dec, stock lands');
    s.eq('the no-reason text', O.HUB_NO_REASON, 'No reason added yet. Umair or Mustafa can add one.');
    s.eq('garment from a product title', J([O.hubGarment('Classic Hoodie | Navy / XL'), O.hubGarment('Mystery thing')]), J([{ kind: 'hoodie', tone: 'navy' }, { kind: 'generic', tone: 'black' }])); }

  s.section('13b garment kind of the main item (product type first, then the title; case-insensitive; unknown = generic)');
  { const k = (t, ty) => O.hubGarmentKind(ty, t);
    s.eq('product type wins when it is known', J([k('Mystery', 'Hoodies'), k('Mystery', 'Pants'), k('Mystery', 'T-Shirts'), k('Mystery', 'Outerwear')]), J(['hoodie', 'cargo', 'tee', 'jacket']));
    s.eq('title keywords when there is no product type', J([k('Black Hoodie | L'), k('Olive CARGO Pants'), k('Boxy Graphic Tee'), k('Puffer Coat'), k('Denim Jeans'), k('Polo Shirt')]), J(['hoodie', 'cargo', 'tee', 'jacket', 'cargo', 'tee']));
    s.eq('case-insensitive', J([k('BLACK HOODIE'), k('black hoodie', 'HOODIES'), k('x', 'pants')]), J(['hoodie', 'hoodie', 'cargo']));
    s.eq('a product type that says nothing falls through to the title', k('Navy Bomber Jacket', 'Accessories'), 'jacket');
    s.eq('unknown, empty, null and undefined all give the generic tile', J([k('Gift Card Sleeve'), k(''), k(null, null), k(undefined), k('Steel bottle')]), J(['generic', 'generic', 'generic', 'generic', 'generic']));
    s.eq('"tee" is a word: steel and teen are not tees', J([k('Steel Mug'), k('Teen Pack')]), J(['generic', 'generic']));
    s.eq('hubGarment keeps its tone and now takes the product type', J([O.hubGarment('Classic Hoodie | Navy / XL'), O.hubGarment('Mystery', 'Pants'), O.hubGarment('Mystery thing')]), J([{ kind: 'hoodie', tone: 'navy' }, { kind: 'cargo', tone: 'black' }, { kind: 'generic', tone: 'black' }]));
    const m = (x) => O.hubMainItem(x);
    s.eq('main item, full form', J(m({ title: 'Olive Cargo Pants | 32', product_type: 'Pants', qty: 2 })), J({ kind: 'cargo', tone: 'olive', title: 'Olive Cargo Pants | 32' }));
    s.eq('main item, compact form from the summary', J(m({ k: 'j', t: 'Navy Bomber' })), J({ kind: 'jacket', tone: 'navy', title: 'Navy Bomber' }));
    s.eq('a bad compact code is generic', m({ k: 'z', t: 'x' }).kind, 'generic');
    s.eq('missing / null / not an object: null (the card shows the generic tile)', J([m(undefined), m(null), m('hoodie'), m(5)]), J([null, null, null, null]));
    s.eq('a very long title is cut to 80 in the full form and to 40 in the compact form', m({ title: 'x'.repeat(300) }).title.length + ':' + O.hubMainItemCompact({ title: 'x'.repeat(300) }).t.length, '80:40');
    s.eq('compact form is a one-byte code and a title', J(O.hubMainItemCompact({ title: 'Black Hoodie', product_type: 'Hoodies', qty: 3 })), J({ k: 'h', t: 'Black Hoodie' }));
    s.eq('compact of nothing is null', O.hubMainItemCompact(null), null);
    const mod = O.hubOrderModel('1', { order_number: 5, main_item: { title: 'Black Hoodie', product_type: 'Hoodies', qty: 1 }, line_item_count: 3 });
    s.eq('the order model: main, line count', J([mod.main.kind, mod.lineCount]), J(['hoodie', 3]));
    const old = O.hubOrderModel('2', { order_number: 6 });
    s.eq('a document written before the field: no main, 0 lines (generic tile, no badge)', J([old.main, old.lineCount]), J([null, 0]));
    s.eq('a main item with no count is 1 line', O.hubOrderModel('3', { main_item: { title: 'Tee' } }).lineCount, 1);
    const t0 = Date.UTC(2026, 11, 28, 10, 41);
    const b = O.hubBoard({ orders: [{ id: '1', d: { order_number: 7, name: '#7', created_at: new Date(t0 - 3600000).toISOString(), financial_status: 'pending', main_item: { title: 'Black Hoodie', product_type: 'Hoodies', qty: 1 }, line_item_count: 2 } }], postex: [], holds: {}, holidays: [], stamps: {}, now: t0 });
    s.eq('the board row carries main and the line count', J([b.rows[0].main.kind, b.rows[0].lineCount]), J(['hoodie', 2])); }

  s.section('14 no blaming word, no red, no personal data, no globals');
  { const src = fs.readFileSync(path.join(ROOT, 'ui-kit/src/logic/hub-orders.js'), 'utf8');
    const strings = []; src.replace(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g, (m, a, b) => { strings.push(a || b || ''); return m; });
    const bad = strings.filter((x) => T.hasBlameWord(x));
    s.eq('no string of hub-orders.js has overdue, late, escalate or enforce', J(bad), '[]');
    const outs = []; ['all', 'sami', 'umair'].forEach((v) => { const t = O.hubToday(board([ord(1, iso(21, 10, 0)), ord(2, iso(26, 10, 0))]), v); outs.push(t.h1, t.h2, t.restNote, t.bank.text); t.cols.forEach((c) => outs.push(c.title, c.sub)); });
    s.eq('nothing it says has a blaming word', J(outs.filter((x) => T.hasBlameWord(x))), '[]');
    s.ok('the file reads no global (window, document, localStorage, firebase, session)', !/\b(window|document|localStorage|firebase|session)\b/.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')));
    s.ok('no phone-like number or e-mail in the file', !/\b0?3\d{2}[- ]?\d{7}\b/.test(src) && !/[\w.]+@[\w.]+\.\w+/.test(src)); }

  s.section('13c Booked is not gone, Bridge is not tracked');
  { const ship = (co, st, extra) => ({ fulfillments: [Object.assign({ id: co, status: 'success', tracking_company: co, tracking_number: 'T' + co, shipment_status: st, events: [] }, extra || {})] });
    const words = ['confirmed', 'label_printed', 'label_purchased'];
    const orders = words.map((w, i) => ord(70000 + i, iso(24, 10, 0), ship('Leopards', w)))
      .concat([ord(70010, iso(24, 10, 0), ship('Leopards', 'carrier_picked_up')), ord(70011, iso(24, 10, 0), ship('Leopards', 'in_transit')), ord(70012, iso(24, 10, 0), ship('Leopards', 'out_for_delivery'))])
      .concat(['confirmed', 'in_transit', 'out_for_delivery', ''].map((w, i) => ord(70020 + i, iso(24, 10, 0), ship('Bridge', w))))
      .concat([ord(70030, iso(24, 10, 0), ship('', 'in_transit', { tracking_url: 'https://bridgecourier.example/x' })), ord(70031, iso(24, 10, 0), ship('Bridge', 'delivered')),
        ord(70040, iso(24, 10, 0)), ord(70041, iso(24, 10, 0)), ord(70042, iso(24, 10, 0), ship('Bridge', 'in_transit'))]);
    const b = board(orders, { postex: [px('B1', '#70040', 'Booked', 'in_transit'), px('B2', '#70041', 'Booked', 'in_transit'), px('B3', '#70041_1', 'Transferred', 'in_transit', { orderPickupDate: '2026-12-25T15:00:00' }), px('B4', '#70042', 'Transferred', 'in_transit', { orderPickupDate: '2026-12-25T15:00:00' })] });
    const r = (n) => b.rows.filter((x) => x.name === '#' + n)[0];
    const gone = /handed over|picked up(?! yet)|in transit|out for delivery|with the courier|\bleft\b|\bgone\b/i;
    const says = (x) => [O.hubDueLine(x), O.hubShipLine(x), O.hubShipShort(x)].join(' | ').replace(/not picked up yet/g, '');
    s.ok('every Shopify word for a label only, and a PostEx parcel with no pickup, is Booked and never moving', [70000, 70001, 70002, 70040].every((n) => r(n).ship === 'Booked' && !r(n).moving && r(n).tracked));
    s.ok('picked up, in transit and out for delivery are moving', [70010, 70011, 70012].every((n) => r(n).moving && O.hubDueLine(r(n)) === 'Handed over'));
    s.eq('Booked in the sheet', O.hubDueLine(r(70040)), 'Booked, waiting for the courier to collect it');
    s.eq('two parcels, one still only booked: the least advanced one speaks for the order', J([r(70041).ship, r(70041).moving]), J(['Booked', false]));
    s.ok('Bridge never gets a stage from Shopify words, by name or by link', [70020, 70021, 70022, 70023, 70030].every((n) => !r(n).tracked && !r(n).moving && O.hubShipShort(r(n)) === 'Bridge, status not tracked here'));
    s.ok('a Bridge parcel next to a picked-up PostEx parcel: the order is not shown as gone', !r(70042).moving && r(70042).courier === 'Bridge');
    s.ok('an order Shopify calls delivered leaves the board, Bridge too', r(70031) === undefined);
    s.eq('nothing said about a booked or a Bridge order can be read as "it left"', J(b.rows.filter((x) => !x.moving).map(says).filter((t) => gone.test(t))), '[]');
    ['all', 'umair'].forEach((v) => { const c = O.hubToday(b, v).cols[2]; s.eq(v + ': the column counts moving parcels only and the groups hold the rest', J([c.count, c.rows.every((x) => x.moving), c.groups.map((g) => g.count)]), J([3, true, [5, 6]])); });
    s.eq('Sami: the rest line names them apart', O.hubToday(b, 'sami').restNote, 'The other 14 orders: 0 waiting to go out, 0 on hold for stock or production, 5 booked but not picked up yet, 6 with Bridge (status not tracked here), 3 with the courier. Umair has these.');
    s.eq('no booked and no Bridge parcels: no empty groups', J(O.hubToday(board([]), 'all').cols[2].groups), '[]');
    s.eq('a hold with a date says it on the card', O.hubExpected({ expected: '2026-12-29' }), 'expected Tue 29 Dec'); s.eq('a hold without one adds nothing', O.hubExpected({ expected: '' }), ''); }

  s.section('13d the first day of the board and the older orders');
  { s.eq('default: the 1st of the previous month', O.hubFromDay(undefined, NOW), '2026-11-01');
    s.eq('in January it goes back to December of the year before', O.hubFromDay('', pkt(1, 0, 5, 1, 2027)), '2026-12-01');
    s.eq('the month is the Pakistan month (23:30 UTC on 30 Nov is already December)', O.hubFromDay('', Date.UTC(2026, 10, 30, 23, 30)), '2026-11-01');
    s.eq('a real day in the setting wins', O.hubFromDay('2026-12-10', NOW), '2026-12-10');
    s.eq('a day that does not exist, a future day and rubbish fall back', J(['2026-11-31', '2027-01-05', '10 Dec', 5, null].map((x) => O.hubFromDay(x, NOW))), J(Array(5).fill('2026-11-01')));
    const list = [ord(71001, iso(9, 23, 59)), ord(71002, iso(10, 0, 0)), ord(71003, iso(28, 9, 0))];
    s.eq('the board starts at midnight of that day, Pakistan time', J(names(board(list, { from: '2026-12-10' }).rows).sort()), J(['#71002', '#71003']));
    s.eq('the sync asks the same question', J(list.map((x) => O.hubMayBeOpen(x.id, x.d, NOW, '2026-12-10'))), J([false, true, true]));
    const line = (older) => O.hubToday(board([], { older }), 'all').olderText;
    s.eq('the quiet line', line({ n: 34 }), '34 older orders are still open in Shopify. They are not in these columns.');
    s.eq('when the store may not hold them all', line({ n: 34, atLeast: true }), 'At least 34 older orders are still open in Shopify. They are not in these columns.');
    s.eq('one', line({ n: 1 }), '1 older order is still open in Shopify. It is not in these columns.');
    s.eq('none, or not known: no line', J([line({ n: 0, atLeast: true }), line(null)]), J(['', ''])); }

  s.section('15b headlines: no "none" clauses; the tab count is the headline count; the same for Sami');
  { const words = /\bnone\b|\bno one\b/i;
    const mk = (n, w) => { const orders = []; for (let i = 0; i < n; i++) orders.push(ord(60000 + i, iso(26, 10, 0))); for (let i = 0; i < w; i++) orders.push(ord(61000 + i, iso(28, 9, 0))); return orders; };
    const holdsOf = (k) => { const h = {}; for (let i = 0; i < k; i++) h[String(60000 + i)] = { order: String(60000 + i), reason: 'Address or confirmation', setBy: 'sami', setAt: NOW - 1000 }; return h; };
    let bad = [], seen = 0, mism = [];
    for (const n of [0, 1, 2, 5]) for (const w of [0, 1, 3]) for (const k of [0, 1, 2]) {
      if (k > n) continue;
      const b = board(mk(n, w), { holds: holdsOf(k) });
      for (const v of ['all', 'sami', 'umair']) {
        const t = O.hubToday(b, v); seen++;
        if (words.test(t.h1) || words.test(t.h2)) bad.push(v + ' ' + n + '/' + w + '/' + k + ': ' + t.h1 + ' | ' + t.h2);
        const first = Number((/^(\d+) /.exec(t.h1) || [0, 0])[1]);
        if (v === 'umair' && first !== t.cols[0].count) mism.push('umair ' + n + '/' + w + '/' + k + ' headline ' + first + ' tab ' + t.cols[0].count);
        if (v === 'sami' && first !== t.cols[0].count) mism.push('sami ' + n + '/' + w + '/' + k + ' headline ' + first + ' tab ' + t.cols[0].count);
      } }
    s.eq('no headline line says "none" or "no one" in ' + seen + ' scenarios (' + (bad[0] || 'all clear') + ')', bad.length, 0);
    s.eq('Umair: "To leave N" equals the first headline line in every scenario (' + (mism[0] || 'all agree') + ')', mism.length, 0);
    const b = board(mk(2, 3), { holds: holdsOf(1) }); const um = O.hubToday(b, 'umair'), sm = O.hubToday(b, 'sami'), al = O.hubToday(b, 'all');
    s.eq('Umair with 1 order due today, 1 waiting on a customer, 3 not due today', J([um.h1, um.h2, um.cols[0].count, um.cols[0].more.count]), J(['1 order has to leave today.', '1 more is due today but waiting on a customer.', 1, 3]));
    s.eq('Sami: first line and tab are the same number (1) and the second line only when something is due today', J([sm.h1, sm.h2, sm.cols[0].count]), J(['1 order is waiting on a customer.', '1 of them is due today.', 1]));
    s.eq('Everything: second line only when somebody is waiting on a customer', J([al.h1, al.h2]), J(['2 orders due today, not booked yet.', '1 is waiting on a customer.']));
    const calm = O.hubToday(board(mk(1, 0)), 'all'); s.eq('nothing waiting on a customer: the second line is left out', calm.h2, '');
    s.eq('nothing due: "Nothing due today is waiting to be booked. Nice."', J([O.hubToday(board(mk(0, 2)), 'all').h1, O.hubToday(board(mk(0, 2)), 'all').h2]), J(['Nothing due today is waiting to be booked.', 'Nice.'])); }

  s.section('15 the adapter refuses a hold from anyone who may not write one');
  { const A = require(path.join(ROOT, 'js/hub-orders-data.js'));
    s.eq('adapter list = owners + HUB_HOLD_USERS (the two lists cannot drift)', J(A.HUBORD_HOLD_USERS.slice().sort()), J(O.HUB_OWNERS.concat(O.HUB_HOLD_USERS).sort()));
    const wrote = []; const fsx = { doc: (d, c, id) => c + '/' + id, setDoc: (r) => { wrote.push(r); return Promise.resolve(); }, getDocs: () => Promise.resolve({ forEach() {} }), collection: () => ({}), query: () => ({}), orderBy: () => ({}), where: () => ({}), limit: () => ({}), getDoc: () => Promise.resolve({ exists: () => false, data: () => null }) };
    const b = O.hubHoldBuild('#48190', 'Waiting stock', '', '', 'x', 1);
    const tryAs = async (me, ro) => { try { await A.hubordersMake({ readOnly: ro, db: {}, fs: fsx, now: () => NOW }, me).saveHold({ id: b.id, doc: b.doc }); return 'wrote'; } catch (e) { return 'refused'; } };
    s.eq('Umair, Mustafa and an owner write', J([await tryAs('umair'), await tryAs('mustafa'), await tryAs('afnan')]), J(['wrote', 'wrote', 'wrote']));
    s.eq('Sami, a stranger and a read-only login are refused', J([await tryAs('sami'), await tryAs('zed'), await tryAs('afnan', true)]), J(['refused', 'refused', 'refused']));
    s.eq('exactly three documents were written', wrote.length, 3); }

  s.section('16 the adapter reads the summary and a small overlay, nothing else');
  { const A = require(path.join(ROOT, 'js/hub-orders-data.js'));
    const mkFs = (state) => ({
      collection: (_d, c) => ({ c }), doc: (_d, c, id) => ({ c, id }), where: (f, op, v) => ({ where: [f, op, v] }), orderBy: (f, d) => ({ orderBy: [f, d] }), limit: (n) => ({ limit: n }),
      query: (col, ...parts) => Object.assign({ col: col.c }, ...parts),
      getDoc: (r) => { state.reads++; state.calls.push('doc ' + r.c + '/' + r.id); const d = state.docs[r.c + '/' + r.id]; if (state.failSummary && r.c === 'order_lookup_summary') return Promise.reject(new Error('unavailable')); return Promise.resolve({ exists: () => !!d, data: () => d }); },
      getDocs: (q) => { state.calls.push('query ' + q.col + ' ' + JSON.stringify(q.where || []) + ' lim ' + (q.limit || 0)); if (state.failOverlay) return Promise.reject(new Error('x')); const rows = (state.overlay || []).slice(0, q.limit || 1e9); state.reads += Math.max(1, rows.length); return Promise.resolve({ forEach: (f) => rows.forEach((r) => f({ id: r.id, data: () => r.d })) }); },
      setDoc: () => Promise.resolve(),
    });
    const gen = NOW - 3 * 3600000;
    const sumDoc = O.hubSummaryBuild({ orders: [ord(48190, iso(26, 11, 0)), ord(48213, iso(26, 10, 0))], postex: [], holds: {}, holidays: [], now: gen, stamps: {} }).doc;
    const st = { reads: 0, calls: [], docs: { 'order_lookup_summary/today': sumDoc }, overlay: [] };
    const src = A.hubordersMake({ readOnly: false, db: {}, fs: mkFs(st), now: () => NOW }, 'afnan');
    const r = await src.load();
    s.eq('a cold open reads ONE summary document and ONE (empty) overlay query: 2 reads', st.reads, 2);
    s.eq('nothing else is touched (no orders window, no PostEx window, no holds list, no holidays or stamps doc)', J(st.calls), J(['doc order_lookup_summary/today', 'query order_holds ' + J(['setAt', '>', gen]) + ' lim 100']));
    s.eq('the overlay is bounded: limit 100, only holds newer than the summary', J(st.calls[1].indexOf('lim 100') > -1), 'true');
    await src.load(); s.eq('the second open in the same page session reads nothing', st.reads, 2);
    const st2 = { reads: 0, calls: [], docs: { 'order_lookup_summary/today': sumDoc }, overlay: Array.from({ length: 250 }, (_, i) => ({ id: 'h' + i, d: { order: 'h' + i, reason: 'Other', setAt: gen + 1000 + i } })) };
    await A.hubordersMake({ readOnly: false, db: {}, fs: mkFs(st2), now: () => NOW }, 'afnan').load();
    s.ok('worst case: the summary + a full overlay = ' + st2.reads + ' reads (limit: 1 + 100 = 101, under 110)', st2.reads === 101 && st2.reads < 110);
    const data = O.hubSummaryToData(r.summary, r.overlay, r.now);
    s.eq('the screen turns it into the board: both orders, no notice (3 hours old)', J([O.hubBoard(data).rows.length, data.notice]), J([2, '']));
    const st3 = { reads: 0, calls: [], docs: {}, overlay: [] };
    const miss = await A.hubordersMake({ readOnly: false, db: {}, fs: mkFs(st3), now: () => NOW }, 'afnan').load();
    s.eq('no summary: ONE read, no overlay query, and NO fallback to the old windows', J([st3.reads, st3.calls, miss.summary]), J([1, ['doc order_lookup_summary/today'], null]));
    const st4 = { reads: 0, calls: [], docs: { 'order_lookup_summary/today': sumDoc }, failSummary: true };
    let failed = false; try { await A.hubordersMake({ readOnly: false, db: {}, fs: mkFs(st4), now: () => NOW }, 'afnan').load(); } catch (e) { failed = true; }
    s.ok('a failed summary read rejects (the screen says "Tap to retry") and still reads nothing else', failed && st4.calls.length === 1);
    const st5 = { reads: 0, calls: [], docs: { 'order_lookup_summary/today': sumDoc }, failOverlay: true };
    const q5 = await A.hubordersMake({ readOnly: false, db: {}, fs: mkFs(st5), now: () => NOW }, 'afnan').load();
    s.eq('a failed overlay read is quiet: the summary still shows', J([Object.keys(q5.overlay).length, !!q5.summary]), J([0, true]));
    const js = fs.readFileSync(path.join(ROOT, 'js/hub-orders-data.js'), 'utf8');
    s.ok('the old 16,800-read path is gone from the adapter (no window paging, no loadWindow, no summary hook)', !/hubordPageAll|loadWindow|olkLoadWindow|hubordersSetSummary|HUBORD_CEILING|shopify_orders|postex_orders/.test(js.replace(/\/\*[\s\S]*?\*\//g, ''))); }

  return s;
};
