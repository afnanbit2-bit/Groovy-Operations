/* Support order lookup (js/order-lookup.js): the pure logic, the flag, the navigation wiring and the source guards.
   Plain node. Proves LOGIC over fixture payloads written from the Shopify REST fulfillment shape and the postex_orders
   fields; it does not prove a live Shopify or PostEx payload, real Firestore, or how any screen looks (the browser walk in
   docs/claude/support-lookup.md does the latter against stubs).
     1 DUE DATE      before / at / after 14:00, Saturday, Sunday placed, Friday after 14:00, holiday skip, across Sunday
     2 PKT           created_at in UTC or with an offset is read as Pakistan time
     3 PARSING       "48213", "#48213", "EX224118", split parcels
     4 POSTEX        stages from statusCategory, status text and the pickup date
     5 BRIDGE        stages from shipment_status and events; no event = Booked; missing delivered = unknown
     6 PARCELS       cancelled hidden, dedupe against PostEx, tracking-less fulfilments are not parcels, Not booked
     7 ORDER STAGE   several parcels, least advanced wins, open until all are delivered or returned
     8 LATE LIST     open and past due only, oldest first, EX included, delivered/returned/cancelled excluded
     8b ITEMS CHECK  PostEx order text parsing, SKU set compare (case, spacing, quantity noise), partial overlap, unparsable = no flag, EX
     9 HOLD / SYNC   the hold document and the older sync time
    10 FLAG / NAV    default off for everyone but the pilot, no read when off, the three tabs, wiring in three places */
'use strict';
const fs = require('fs');
const path = require('path');
const { loadApp, suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const olk = require(path.join(ROOT, 'js', 'order-lookup.js'));
const J = JSON.stringify;

/* 21 Dec 2026 is a Monday; 25 Dec a Friday (holiday); 26 Sat; 27 Sun. PKT = UTC+5. */
const pkt = (d, h, m, mon, yr) => Date.UTC(yr || 2026, (mon || 12) - 1, d, h - 5, m || 0, 0);
const dueOf = (d, h, m, hol, mon, yr) => olk.olkDueOf(pkt(d, h, m, mon, yr), hol).ymd;

module.exports = async function () {
  const s = suite('order-lookup');

  s.section('1 due date table (PKT, 14:00 cutoff)');
  s.eq('Mon 10:00 -> Tue 22', dueOf(21, 10, 0), '2026-12-22');
  s.eq('Mon 13:59 -> Tue 22 (before 14:00)', dueOf(21, 13, 59), '2026-12-22');
  s.eq('Mon 14:00 -> Wed 23 (exactly 14:00 counts as after)', dueOf(21, 14, 0), '2026-12-23');
  s.eq('Mon 14:01 -> Wed 23', dueOf(21, 14, 1), '2026-12-23');
  s.eq('Tue 15:00 -> Thu 24', dueOf(22, 15, 0), '2026-12-24');
  s.eq('Wed 10:00 -> Thu 24', dueOf(23, 10, 0), '2026-12-24');
  s.eq('Wed 14:30 -> Sat 26 (Fri 25 Dec skipped)', dueOf(23, 14, 30), '2026-12-26');
  s.eq('Thu 10:00 -> Sat 26 (the holiday is the next day)', dueOf(24, 10, 0), '2026-12-26');
  s.eq('Thu 15:00 -> Mon 28 (holiday and Sunday skipped)', dueOf(24, 15, 0), '2026-12-28');
  s.eq('placed ON the holiday, Fri 25 10:00 -> Sat 26', dueOf(25, 10, 0), '2026-12-26');
  s.eq('Sat 10:00 -> Mon 28 (Sunday skipped)', dueOf(26, 10, 0), '2026-12-28');
  s.eq('Sat 15:00 -> Tue 29', dueOf(26, 15, 0), '2026-12-29');
  s.eq('Sunday 09:00 counts as Monday morning -> Tue 29', dueOf(27, 9, 0), '2026-12-29');
  s.eq('Sunday 20:00 is still Monday morning -> Tue 29', dueOf(27, 20, 0), '2026-12-29');
  s.eq('Friday 15:10 (11 Dec) -> Mon 14 (across Sunday)', dueOf(11, 15, 10), '2026-12-14');
  s.eq('Friday 10:00 (11 Dec) -> Sat 12', dueOf(11, 10, 0), '2026-12-12');
  s.eq('Saturday 10:00 (12 Dec) -> Mon 14', dueOf(12, 10, 0), '2026-12-14');
  s.eq('2027 fixed holiday: Thu 4 Feb 10:00 -> Sat 6 Feb (5 Feb skipped)', dueOf(4, 10, 0, null, 2, 2027), '2027-02-06');
  s.eq('2027 fixed holiday: Fri 13 Aug 10:00 -> Sat 14 Aug is the holiday, Sunday too -> Mon 16', dueOf(13, 10, 0, null, 8, 2027), '2027-08-16');
  s.eq('a live HRM holiday is skipped too (Tue 22 Dec)', dueOf(21, 10, 0, ['2026-12-22']), '2026-12-23');
  s.eq('a bad holiday entry is ignored', dueOf(21, 10, 0, ['not a date', null, 5]), '2026-12-22');
  const w = olk.olkDueOf(pkt(24, 15, 0));
  s.eq('the why text names the rule and what was skipped', w.why, 'Placed Thu 15:00, after 14:00, due Mon (25 Dec holiday and Sunday skipped)');
  s.eq('Sunday why text', olk.olkDueOf(pkt(27, 11, 0)).why, 'Placed Sun 11:00, counted as Monday morning, due Tue');
  s.eq('due label', w.label, 'Mon 28 Dec');

  s.section('2 PKT conversion from Shopify created_at');
  const dz = z => olk.olkDueOf(olk.olkMs(z)).ymd;
  s.eq('08:59Z is 13:59 PKT -> Tue 22', dz('2026-12-21T08:59:00Z'), '2026-12-22');
  s.eq('09:00Z is 14:00 PKT -> Wed 23', dz('2026-12-21T09:00:00Z'), '2026-12-23');
  s.eq('an offset string reads the same instant (+05:00)', dz('2026-12-21T14:00:00+05:00'), '2026-12-23');
  s.eq('20:30Z on Mon is 01:30 PKT Tue -> due Wed 23 (the PKT day, not the UTC day)', dz('2026-12-21T20:30:00Z'), '2026-12-23');
  s.eq('21:00Z Sat is 02:00 PKT SUNDAY -> Monday morning -> Tue 29', dz('2026-12-26T21:00:00Z'), '2026-12-29');
  s.eq('PostEx naive time is read as Pakistan time', olk.olkMs('2026-12-22T14:05:00'), Date.UTC(2026, 11, 22, 9, 5, 0));
  s.eq('PKT parts of 21:00Z', olk.olkPkt(olk.olkMs('2026-12-26T21:00:00Z')).ymd + ' ' + olk.olkPkt(olk.olkMs('2026-12-26T21:00:00Z')).dow, '2026-12-27 0');
  s.eq('a Firestore Timestamp shape', olk.olkMs({ seconds: 1766383200 }), 1766383200000);
  s.eq('junk is null', olk.olkMs('hello'), null);
  s.eq('time text', olk.olkFmtTime(pkt(22, 14, 5)), 'Tue 22 Dec, 14:05');

  s.section('3 order number parsing');
  s.eq('48213', J(olk.olkParseOrder('48213')), J({ kind: 'num', n: '48213', name: '#48213' }));
  s.eq('#48213', olk.olkParseOrder('#48213').name, '#48213');
  s.eq('spaces and hash', olk.olkParseOrder('  # 48213 ').name, '#48213');
  s.eq('a split parcel #48213_1 is the order', olk.olkParseOrder('#48213_1').name, '#48213');
  s.eq('EX224118', J(olk.olkParseOrder('EX224118')), J({ kind: 'ex', n: '224118', name: 'EX224118' }));
  s.eq('lower case ex224118', olk.olkParseOrder('ex224118').name, 'EX224118');
  s.eq('#EX224118', olk.olkParseOrder('#EX224118').name, 'EX224118');
  s.eq('words are refused', olk.olkParseOrder('hello'), null);
  s.eq('empty is refused', olk.olkParseOrder(''), null);
  s.eq('a 15 digit number is refused', olk.olkParseOrder('123456789012345'), null);
  s.eq('postex refs for a normal order', J(olk.olkPostexRefs(olk.olkParseOrder('48213'))), J(['#48213', '#48213_1', '#48213_2']));
  s.eq('postex refs for an EX order stay under the 10-value limit', olk.olkPostexRefs(olk.olkParseOrder('EX224118')).length, 6);
  s.eq('base ref strips the split suffix', olk.olkBaseRef('#48213_2'), '#48213');
  s.eq('hold key for #48213', olk.olkHoldKey('#48213'), '48213');
  s.eq('hold key for ex224118', olk.olkHoldKey('ex224118'), 'EX224118');

  s.section('4 PostEx stages');
  const pxs = x => olk.olkPostexStage(x);
  s.eq('pending = Not booked', pxs({ statusCategory: 'pending', status: 'Unbooked' }), 'Not booked');
  s.eq('in_transit, booking, no pickup date = Booked', pxs({ statusCategory: 'in_transit', status: 'Booked', transactionDate: '2026-12-22T10:00:00' }), 'Booked');
  s.eq('a pickup date = Picked up', pxs({ statusCategory: 'in_transit', status: 'Booked', transactionDate: '2026-12-22T10:00:00', orderPickupDate: '2026-12-23T10:00:00' }), 'Picked up');
  s.eq('status Picked, no date = Picked up (status counts)', pxs({ statusCategory: 'in_transit', status: 'Picked By PostEx', transactionDate: 'x' }), 'Picked up');
  s.eq('En-Route = In transit', pxs({ statusCategory: 'in_transit', status: 'En-Route', orderPickupDate: 'x' }), 'In transit');
  s.eq('Out For Delivery', pxs({ statusCategory: 'in_transit', status: 'Out For Delivery', orderPickupDate: 'x' }), 'Out for delivery');
  s.eq('delivered', pxs({ statusCategory: 'delivered', status: 'Delivered' }), 'Delivered');
  s.eq('returned', pxs({ statusCategory: 'returned', status: 'Returned' }), 'Returned');
  s.eq('cancelled', pxs({ statusCategory: 'cancelled', status: 'Cancelled' }), 'Cancelled');
  const px1 = olk.olkPostexParcel('PX1', { orderRefNumber: '#48213_1', trackingNumber: 'PX1', statusCategory: 'in_transit', status: 'Booked', transactionDate: '2026-12-22T14:05:00', orderPickupDate: '2026-12-23T10:40:00', orderDetail: 'GRV-TEE x2' });
  s.eq('picked-up parcel: step times come from the dates', px1.steps.map(t => t.label + ':' + t.text).join('|'),
    'Booked:Tue 22 Dec, 14:05|Picked up:Wed 23 Dec, 10:40|In transit:Not yet|Out for delivery:Not yet|Delivered:Not yet');
  s.eq('items text kept', px1.items, 'GRV-TEE x2');
  s.eq('a Shopify "fulfilled" cannot make a PostEx booking picked up', olk.olkAssemble(olk.olkOrderModel('1', { order_number: 1, created_at: '2026-12-22T10:00:00+05:00', fulfillment_status: 'fulfilled', fulfillments: [] }),
    [{ id: 'PXB', x: { statusCategory: 'in_transit', status: 'Booked', transactionDate: '2026-12-22T12:00:00', trackingNumber: 'PXB' } }], [], pkt(23, 12, 0)).stage, 'Booked');

  s.section('5 Bridge stages (Shopify fulfilments)');
  const bf = (o) => Object.assign({ id: '9001', status: 'success', shipment_status: '', tracking_company: 'Bridge', tracking_number: 'BR-55120934', tracking_url: 'https://client.bridgecourier.com/track/BR-55120934', created_at: '2026-12-22T12:05:00+05:00', updated_at: '2026-12-22T12:05:00+05:00', events: [] }, o);
  const bp = f => olk.olkShopifyParcel(f, '#48190');
  s.eq('no event = Booked', bp(bf({})).stage, 'Booked');
  s.eq('no event says "No pickup update yet"', bp(bf({})).steps[1].text, 'No pickup update yet');
  s.eq('no event flags noPickupNote', bp(bf({})).noPickupNote, true);
  s.eq('carrier_picked_up event = Picked up', bp(bf({ events: [{ status: 'carrier_picked_up', at: '2026-12-22T17:10:00+05:00' }] })).stage, 'Picked up');
  const four = bf({ events: [{ status: 'confirmed', at: '2026-12-22T12:10:00+05:00' }, { status: 'carrier_picked_up', at: '2026-12-22T17:10:00+05:00' }, { status: 'in_transit', at: '2026-12-23T06:40:00+05:00' }, { status: 'out_for_delivery', at: '2026-12-23T09:00:00+05:00' }] });
  s.eq('four events, no delivered: Out for delivery', bp(four).stage, 'Out for delivery');
  s.eq('and delivery is "unknown", not late', bp(four).unknownDelivery, true);
  s.eq('picked-up time comes from the event', bp(four).steps[1].text, 'Tue 22 Dec, 17:10');
  s.eq('a delivered event = Delivered, no unknown flag', bp(bf({ shipment_status: 'delivered' })).stage + '/' + bp(bf({ shipment_status: 'delivered' })).unknownDelivery, 'Delivered/false');
  s.eq('shipment_status in_transit alone = In transit', bp(bf({ shipment_status: 'in_transit' })).stage, 'In transit');
  s.eq('events are not required to be sorted', bp(bf({ events: [{ status: 'in_transit', at: '2026-12-23T06:40:00+05:00' }, { status: 'carrier_picked_up', at: '2026-12-22T17:10:00+05:00' }] })).stage, 'In transit');
  s.eq('Bridge is recognised from the tracking URL when the company is blank', olk.olkShopifyParcel(bf({ tracking_company: '' })).courier, 'Bridge');
  s.eq('tracking text is the URL without the scheme', bp(bf({})).tracking, 'client.bridgecourier.com/track/BR-55120934');
  s.eq('shipment word map: label_printed is only Booked', olk.olkShipStage('label_printed'), 'Booked');
  s.eq('shipment word map: unknown word says nothing', olk.olkShipStage('weird'), null);

  s.section('6 parcels: cancelled hidden, dedupe, tracking-less fulfilments, Not booked');
  const mdl = (extra, name, num) => olk.olkOrderModel(String(num || 1), Object.assign({ order_number: num || 223822, name: name || '#223822', created_at: '2026-12-21T10:00:00+05:00', fulfillments: [], fulfillment_status: null, cancelled_at: null }, extra));
  const pxLive = { id: 'PX9', x: { orderRefNumber: '#223822', trackingNumber: 'PX9', statusCategory: 'in_transit', status: 'Picked', transactionDate: '2026-12-22T10:00:00', orderPickupDate: '2026-12-22T15:00:00' } };
  const cancelledBridge = bf({ status: 'cancelled', id: '77', tracking_number: 'BR-1' });
  let ps = olk.olkParcels(mdl({ fulfillments: [cancelledBridge] }), [pxLive]);
  s.eq('#223822: only the live PostEx parcel is shown', ps.live.length + ':' + ps.live[0].courier, '1:PostEx');
  s.eq('#223822: "1 cancelled Bridge parcel hidden"', J(ps.hidden), J([{ courier: 'Bridge', n: 1 }]));
  ps = olk.olkParcels(mdl({ fulfillments: [bf({ tracking_company: 'PostEx', tracking_number: 'PX9' })] }), [pxLive]);
  s.eq('a Shopify fulfilment that is the same PostEx parcel is not repeated', ps.live.length, 1);
  ps = olk.olkParcels(mdl({ fulfillments: [{ id: '5', status: 'success', tracking_company: '', tracking_number: '', tracking_url: '' }] }), []);
  s.eq('an auto-fulfilment with no tracking is not a parcel', ps.live.length, 0);
  const nb = olk.olkAssemble(mdl({ fulfillment_status: 'fulfilled', fulfillments: [{ id: '5', status: 'success' }] }), [], [], pkt(23, 12, 0));
  s.eq('Shopify fulfilled with no courier data = Not booked', nb.stage, 'Not booked');
  s.eq('Not booked row text', olk.olkCourierStageText(nb), 'None yet, Not booked');
  const unv = olk.olkAssemble(olk.olkOrderModel('2', { order_number: 5, created_at: '2026-12-21T10:00:00+05:00' }), [], [], pkt(23, 12, 0));
  s.eq('an order never synced with courier fields is flagged, not claimed as "none"', unv.unverified + ' ' + olk.olkCourierStageText(unv), 'true Unknown, courier data not synced yet');
  s.eq('a cancelled PostEx doc is hidden, not a parcel', olk.olkParcels(mdl({}), [{ id: 'C1', x: { statusCategory: 'cancelled', trackingNumber: 'C1' } }]).live.length, 0);
  s.eq('EX order is detected from the name', mdl({}, 'EX224118', 224118).isEx, true);
  s.eq('EX order is detected from the Exchange_order tag', mdl({ tags: ['Return_Prime', 'Exchange_order'] }, '#9', 9).isEx, true);
  s.eq('a normal order is not EX', mdl({}).isEx, false);
  s.eq('exchange_of is kept', mdl({ exchange_of: '#48102' }, 'EX224118', 224118).exchangeOf, '#48102');

  s.section('7 order stage with several parcels');
  const P = (stage, extra) => Object.assign({ stage }, extra);
  s.eq('picked up + booked = Booked (least advanced)', olk.olkOrderStage(mdl({}), [P('Picked up'), P('Booked')]), 'Booked');
  s.eq('delivered + in transit = In transit (still open)', olk.olkOrderStage(mdl({}), [P('Delivered'), P('In transit')]), 'In transit');
  s.eq('all delivered = Delivered', olk.olkOrderStage(mdl({}), [P('Delivered'), P('Delivered')]), 'Delivered');
  s.eq('delivered + returned = Returned', olk.olkOrderStage(mdl({}), [P('Delivered'), P('Returned')]), 'Returned');
  s.eq('cancelled order beats parcels', olk.olkOrderStage(mdl({ cancelled_at: '2026-12-21T17:30:00+05:00' }), [P('Booked')]), 'Cancelled');
  s.eq('no parcels = Not booked', olk.olkOrderStage(mdl({}), []), 'Not booked');
  const split = olk.olkAssemble(mdl({ order_number: 48213, name: '#48213' }), [
    { id: 'S1', x: { orderRefNumber: '#48213_1', trackingNumber: 'S1', statusCategory: 'in_transit', status: 'Picked', transactionDate: '2026-12-20T10:00:00', orderPickupDate: '2026-12-21T10:00:00' } },
    { id: 'S2', x: { orderRefNumber: '#48213_2', trackingNumber: 'S2', statusCategory: 'in_transit', status: 'Booked', transactionDate: '2026-12-20T10:00:00' } }], [], pkt(23, 12, 0));
  s.eq('split order: shows each parcel and stays late until BOTH are picked up', split.parcels.map(p => p.stage).join(',') + ' ' + split.stage + ' late=' + split.late, 'Picked up,Booked Booked late=true');

  s.section('8 late list');
  const NOW = pkt(23, 9, 0);   // Wed 23 Dec 2026, 09:00 PKT
  const mk = (num, h, extra, px) => olk.olkAssemble(olk.olkOrderModel(String(num), Object.assign({ order_number: num, created_at: h, fulfillments: [] }, extra)), px || [], [], NOW);
  const lateA = mk(48007, '2026-12-15T10:20:00+05:00', {}, [{ id: 'A', x: { orderRefNumber: '#48007', trackingNumber: 'A', statusCategory: 'in_transit', status: 'En-Route', transactionDate: '2026-12-16T10:00:00', orderPickupDate: '2026-12-16T15:00:00' } }]);
  const lateB = mk(48044, '2026-12-16T09:30:00+05:00', {});
  const exL = mk(224118, '2026-12-19T15:00:00+05:00', { name: 'EX224118', exchange_of: '#48071', tags: ['Exchange_order'], fulfillments: [] });
  const done = mk(48102, '2026-12-17T12:30:00+05:00', {}, [{ id: 'D', x: { orderRefNumber: '#48102', trackingNumber: 'D', statusCategory: 'delivered', status: 'Delivered', orderDeliveryDate: '2026-12-19T16:20:00' } }]);
  const ret = mk(48076, '2026-12-14T10:00:00+05:00', {}, [{ id: 'R', x: { orderRefNumber: '#48076', trackingNumber: 'R', statusCategory: 'returned', status: 'Returned' } }]);
  const can = mk(48229, '2026-12-14T12:15:00+05:00', { cancelled_at: '2026-12-14T17:30:00+05:00' });
  const fresh = mk(48263, '2026-12-23T08:15:00+05:00', {});
  const dueToday = mk(48250, '2026-12-22T10:00:00+05:00', {});   // due Wed 23: today is not yet late
  const rows = olk.olkLateRows([fresh, can, ret, done, exL, lateB, dueToday, lateA]);
  s.eq('only open and past due, oldest first, EX included', rows.map(a => a.order.name).join(','), '#48007,#48044,EX224118');
  s.eq('Delivered is not listed', rows.some(a => a.order.name === '#48102'), false);
  s.eq('Returned is not listed', rows.some(a => a.order.name === '#48076'), false);
  s.eq('Cancelled is not listed', rows.some(a => a.order.name === '#48229'), false);
  s.eq('due today is not late yet', dueToday.late, false);
  s.eq('days late counts calendar days', lateA.daysLate, 7);   // placed Tue 15 10:20, due Wed 16 -> 23 Dec is 7 days after
  s.eq('EX row text (courier data present, nothing booked)', olk.olkCourierStageText(exL), 'None yet, Not booked');
  s.eq('late row text with a courier', olk.olkCourierStageText(lateA), 'PostEx, In transit');
  s.eq('Bridge Booked row text', olk.olkCourierStageText(mk(48226, '2026-12-17T12:00:00+05:00', { fulfillments: [bf({})] })), 'Bridge, Booked (no pickup update yet)');
  s.eq('PostEx Booked row text', olk.olkCourierStageText(mk(48238, '2026-12-17T09:50:00+05:00', { fulfillments: [] }, [{ id: 'B', x: { orderRefNumber: '#48238', trackingNumber: 'B', statusCategory: 'in_transit', status: 'Booked', transactionDate: '2026-12-18T09:00:00' } }])), 'PostEx, Booked (not picked up)');
  s.eq('an order with a parcel that is picked up but not delivered stays on the list', rows[0].open, true);

  s.section('8b items check (different items sent, check)');
  const psk = d => olk.olkParcelSkus(d).map(x => x.sku + 'x' + x.qty).join(',');
  s.eq('parse: PostEx order text with title, SKU in brackets and Qty', psk('Classic Hoodie | Mocha Brown / XL (GH052-XL), Qty=1'), 'GH052-XLx1');
  s.eq('parse: several items one after another', psk('Tee | Black / M (grv-tee-blk-m), Qty=2, Cap | Black (GRV-CAP-BLK-OS), Qty=1'), 'GRV-TEE-BLK-Mx2,GRV-CAP-BLK-OSx1');
  s.eq('parse: bare SKU', psk('GST073-M'), 'GST073-Mx1');
  s.eq('parse: bare list with x2 and Qty= noise, any case and spacing', psk(' grv-tee-blk-m X2 ; GRV-CAP-BLK-OS (Qty=3)'), 'GRV-TEE-BLK-Mx2,GRV-CAP-BLK-OSx3');
  s.eq('parse: the same SKU twice is summed', psk('GRV-TEE-BLK-M x1, GRV-TEE-BLK-M x2'), 'GRV-TEE-BLK-Mx3');
  s.eq('parse: plain words are unparsable', psk('Classic Hoodie Mocha Brown'), '');
  s.eq('parse: empty, null', psk('') + '|' + psk(null), '|');
  s.eq('parse: one non-SKU part makes the whole text unparsable', psk('GRV-TEE-BLK-M x1, Black'), '');
  s.eq('parse: a bracket that is not a SKU (colour) is unparsable', psk('Tee (Black), Qty=1'), '');
  const L = (sku, q) => ({ sku, quantity: q == null ? 1 : q, refunded_quantity: 0 });
  const PXP = detail => olk.olkPostexParcel('P', { orderRefNumber: '#1', trackingNumber: 'P', statusCategory: 'in_transit', status: 'Booked', orderDetail: detail });
  const chk = (lines, details) => olk.olkItemCheck(lines, [].concat(details).map(PXP));
  s.eq('same SKUs = ok', chk([L('GRV-TEE-BLK-M', 2), L('GRV-CAP-BLK-OS')], 'GRV-TEE-BLK-M x2, GRV-CAP-BLK-OS x1').state, 'ok');
  s.eq('case and spacing are ignored', chk([L('grv-tee-blk-m')], 'GRV-TEE-BLK-M x1').state, 'ok');
  s.eq('different SKU = mismatch, names the extra SKU', (r => r.state + ' ' + r.extra.join(','))(chk([L('GRV-TEE-BLK-M')], 'GRV-CAP-BLK-OS x1')), 'mismatch GRV-CAP-BLK-OS');
  s.eq('partial overlap (parcel has one order SKU and one that is not on the order) = mismatch', (r => r.state + ' ' + r.extra.join(','))(chk([L('GRV-TEE-BLK-M'), L('GRV-HOOD-ASH-L')], 'GRV-TEE-BLK-M x1, GRV-CAP-BLK-OS x1')), 'mismatch GRV-CAP-BLK-OS');
  s.eq('different quantity only is NOT a mismatch', chk([L('GRV-TEE-BLK-M', 3)], 'GRV-TEE-BLK-M x1').state, 'ok');
  s.eq('quantity formatting noise only is NOT a mismatch', chk([L('GRV-TEE-BLK-M', 2)], 'Tee (GRV-TEE-BLK-M), Qty=2').state, 'ok');
  s.eq('a split parcel carrying part of the order is not flagged', chk([L('GRV-TEE-BLK-M'), L('GRV-HOOD-ASH-L')], 'GRV-HOOD-ASH-L x1').state, 'ok');
  s.eq('two split parcels, one of them swapped, flags the order', chk([L('GRV-TEE-BLK-M'), L('GRV-HOOD-ASH-L')], ['GRV-TEE-BLK-M x1', 'GRV-CAP-BLK-OS x1']).state, 'mismatch');
  s.eq('unparsable parcel text = unknown, no flag', chk([L('GRV-TEE-BLK-M')], 'Classic Tee').state, 'unknown');
  s.eq('no parcel text = unknown', chk([L('GRV-TEE-BLK-M')], '').state, 'unknown');
  s.eq('an order line with no SKU = unknown, no flag', chk([L('GRV-TEE-BLK-M'), L('')], 'GRV-CAP-BLK-OS x1').state, 'unknown');
  s.eq('no order lines (not read / failed) = unknown, no flag', chk([], 'GRV-CAP-BLK-OS x1').state + '/' + chk(undefined, 'GRV-CAP-BLK-OS x1').state, 'unknown/unknown');
  s.eq('a removed line (quantity 0) is not counted', chk([L('GRV-TEE-BLK-M'), L('GRV-OLD-X', 0)], 'GRV-TEE-BLK-M x1').state, 'ok');
  s.eq('a Bridge parcel carries no item text: unknown', olk.olkItemCheck([L('GRV-TEE-BLK-M')], [olk.olkShopifyParcel(bf({}), '#1')]).state, 'unknown');
  s.eq('a cancelled PostEx document is not a live parcel: its items are not compared', olk.olkAssemble(mdl({ order_number: 1, name: '#1' }), [{ id: 'C', x: { orderRefNumber: '#1', trackingNumber: 'C', statusCategory: 'cancelled', orderDetail: 'GRV-CAP-BLK-OS x1' } }], [], NOW, [L('GRV-TEE-BLK-M')]).diff, false);
  const asm = (det, lines, extra) => olk.olkAssemble(olk.olkOrderModel('7', Object.assign({ order_number: 7, created_at: '2026-12-15T10:20:00+05:00', fulfillments: [] }, extra)), [{ id: 'Q', x: { orderRefNumber: '#7', trackingNumber: 'Q', statusCategory: 'in_transit', status: 'Booked', transactionDate: '2026-12-16T10:00:00', orderDetail: det } }], [], NOW, lines);
  const mm = asm('GRV-CAP-BLK-OS x1', [L('GRV-TEE-BLK-M')]);
  s.eq('assembled: flagged, still late, still open (never dropped from the list)', mm.diff + ' ' + mm.late + ' ' + mm.open + ' ' + olk.olkLateRows([mm]).length, 'true true true 1');
  s.eq('assembled without lines: no flag', asm('GRV-CAP-BLK-OS x1').diff, false);
  s.eq('EX order, parcel carries other items: flagged', asm('GRV-TEE-BLK-L x1', [L('GRV-TEE-WHT-L')], { name: 'EX224118', exchange_of: '#48071', tags: ['Exchange_order'] }).diff, true);
  s.eq('EX order, parcel matches: not flagged', asm('GRV-TEE-WHT-L x1', [L('GRV-TEE-WHT-L')], { name: 'EX224118', exchange_of: '#48071', tags: ['Exchange_order'] }).diff, false);
  s.eq('the courier text of the row is unchanged by the flag', olk.olkCourierStageText(mm), 'PostEx, Booked (not picked up)');
  s.eq('the stored parcel keeps the parsed SKUs', J(PXP('GRV-TEE-BLK-M x2').skus), J([{ sku: 'GRV-TEE-BLK-M', qty: 2 }]));

  s.section('9 hold document and sync time');
  const hb = (o, r, e, n) => olk.olkHoldBuild(o, r, e, n, 'Umair', 1766000000000);
  s.eq('a valid hold', J(hb('#48207', 'Waiting stock', '2026-12-26', 'stock due Fri')), J({ ok: true, id: '48207', doc: { order: '48207', reason: 'Waiting stock', expectedDate: '2026-12-26', note: 'stock due Fri', setBy: 'Umair', setAt: 1766000000000 } }));
  s.eq('the expected date is optional', hb('48207', 'Other', '', '').ok, true);
  s.eq('an EX order id', hb('ex219845', 'In production', '', '').id, 'EX219845');
  s.eq('a reason outside the four is refused', hb('48207', 'Because', '', '').ok, false);
  s.eq('the four reasons', J(olk.OLK_REASONS), J(['Waiting stock', 'In production', 'Address or confirmation', 'Other']));
  s.eq('a fake date is refused', hb('48207', 'Other', '2026-02-31', '').ok, false);
  s.eq('a bad order is refused', hb('abc', 'Other', '', '').ok, false);
  s.eq('a long note is refused', hb('48207', 'Other', '', 'x'.repeat(201)).ok, false);
  s.eq('sync time is the OLDER of the two', olk.olkSyncMs({ lastSuccessAt: 2000000 }, { last_success_at: '1970-01-01T00:00:01Z' }), 1000);
  s.eq('one source only', olk.olkSyncMs({ lastSuccessAt: 5000 }, null), 5000);
  s.eq('neither', olk.olkSyncMs(null, null), null);

  s.section('10 flag, navigation, no extra reads when off');
  const FILES = ['js/shared.js', 'js/auth.js', 'js/embellishments.js', 'js/hrm.js', 'js/store.js', 'js/store-accounts.js', 'js/purchases-core.js', 'js/purchases.js', 'js/warehouse-returns.js', 'js/order-lookup.js'];
  const LS = { getItem: () => null, setItem() {}, removeItem() {} };
  const boot = (u, pilot, extra) => {
    const a = loadApp(Object.assign({ files: (extra && extra.noOlk) ? FILES.slice(0, -1) : FILES, currentPage: 'dashboard', globals: Object.assign({ localStorage: LS }, (extra && extra.globals) || {}) }, {}));
    if (pilot) a.run('OLK_PILOT_USERS.push(' + J(u) + ')');
    a.run('session=_gvSessionFrom(USER_DEFS.find(function(x){return x.u===' + J(u) + ';}),"u-' + u + '")');
    return a;
  };
  const gate = (u, fn) => boot(u, false).run(fn);
  ['afnan', 'ammar', 'claude'].forEach(u => s.eq(u + ' sees it (pilot)', gate(u, 'olkEnabled()'), true));
  ['mustafa', 'umair', 'sami', 'arfat', 'haris'].forEach(u => s.eq(u + ' sees nothing while the flag is off', gate(u, 'olkEnabled()') + '/' + gate(u, 'olkCanSee()'), 'false/false'));
  s.eq('the flag is shipped OFF', /const OLK_ROLLOUT = false;/.test(read('js/order-lookup.js')), true);
  ['afnan', 'ammar'].forEach(u => s.eq(u + ' may set holds', gate(u, 'olkCanHold()'), true));
  s.eq('the QA account may not set holds', gate('claude', 'olkCanHold()'), false);
  {   // with the rollout on: audience only, hold writers are owners + Mustafa + Umair
    const a = boot('afnan', false, { noOlk: true });
    a.run(read('js/order-lookup.js').replace('const OLK_ROLLOUT = false;', 'const OLK_ROLLOUT = true;'));
    const can = (u, f) => { a.run('session=_gvSessionFrom(USER_DEFS.find(function(x){return x.u===' + J(u) + ';}),"u-' + u + '")'); return a.run(f); };
    s.eq('rollout: Sami sees it but cannot set a hold', can('sami', 'olkEnabled()') + '/' + can('sami', 'olkCanHold()'), 'true/false');
    s.eq('rollout: Mustafa and Umair set holds', can('mustafa', 'olkCanHold()') + '/' + can('umair', 'olkCanHold()'), 'true/true');
    s.eq('rollout: Arfat and Haris are not in the audience', can('arfat', 'olkEnabled()') + '/' + can('haris', 'olkEnabled()'), 'false/false');
  }
  {   // flag OFF: the page makes no Firestore call at all
    const boom = () => { throw new Error('READ'); };
    const a = boot('sami', false, { globals: { getDoc: boom, getDocs: boom, query: boom, collection: boom, doc: boom } });
    a.run('globalThis.__m=document.createElement("div");olkRenderPage(globalThis.__m)');
    s.ok('flag off: rendering the page reads nothing and says it is not available', /not available/.test(String(a.run('__m.children[0]&&__m.children[0].textContent')) || ''));
  }
  {   // navigation wiring: flag off = no entry; flag on = one Order Lookup entry
    const nav = (u, on) => { const a = boot(u, on); a.run('buildNav()'); return a.el('sidebar').innerHTML; };
    ['mustafa', 'umair', 'sami', 'arfat'].forEach(u => s.eq(u + ': flag off, no Order Lookup in the sidebar', /order-lookup/.test(nav(u, false)), false));
    s.eq('afnan (pilot): sidebar has the entry', /showPage\('order-lookup'\)/.test(nav('afnan', false)), true);
    ['mustafa', 'umair', 'sami'].forEach(u => s.eq(u + ': pilot flag on, sidebar has the entry', /showPage\('order-lookup'\)/.test(nav(u, true)), true));
  }
  {   // showPage scope
    const go = (u, id) => {
      const a = boot(u, false);
      a.run('renderPage=function(id){globalThis.__got=id;}');
      a.run('globalThis.__got=null;window.showPage(' + J(id) + ')');
      return a.run('__got');
    };
    s.eq('Sami reaches order-lookup (the scope lists it; the page itself is flag-gated)', go('sami', 'order-lookup'), 'order-lookup');
    s.eq('Umair reaches order-lookup', go('umair', 'order-lookup'), 'order-lookup');
    s.eq('Sami is still sent home from a page outside her scope', go('sami', 'po-registry'), 'dashboard');
    s.eq('Umair is still sent to fulfilment from a page outside his scope', go('umair', 'po-registry'), 'fulfillment');
  }
  {   // phone More sheets
    const sheet = (u) => {
      const a = boot(u, true);
      a.run('globalThis.__t=[];window.openMobSheet=function(t,items){globalThis.__t=items.map(function(i){return i.pageId||i.label;});}');
      a.run(u === 'sami' ? 'window.openCsrMoreSheet()' : (u === 'umair' ? 'window.openFulfillMoreSheet()' : 'window.openMoreSheet()'));
      return a.run('__t.join(",")');
    };
    ['sami', 'umair', 'mustafa', 'afnan'].forEach(u => s.eq(u + ': the phone More sheet lists Order Lookup', /order-lookup/.test(sheet(u)), true));
  }

  s.section('10b paging the late-list window (olkPageAll)');
  {
    const mk = (n, keyOf) => Array.from({ length: n }, (_, i) => ({ id: 'd' + i, key: keyOf(i), d: { i } }));
    const server = docs => { const log = []; const f = (after, size) => { log.push(after); return Promise.resolve(docs.filter(x => after == null || x.key >= after).slice(0, size)); }; f.log = log; return f; };
    const uniq = i => 'k' + String(i).padStart(6, '0');
    const run = (docs, o) => { const f = server(docs); return olkP(f, o).then(r => Object.assign(r, { calls: f.log.length })); };
    const olkP = olk.olkPageAll;
    let r = await run([], { pageSize: 1000, ceiling: 15000 });
    s.eq('empty window: no items, one read, not cut', r.items.length + '/' + r.pages + '/' + r.truncated, '0/1/false');
    r = await run(mk(999, uniq), { pageSize: 1000, ceiling: 15000 });
    s.eq('one short page: all items, one read', r.items.length + '/' + r.pages + '/' + r.truncated, '999/1/false');
    r = await run(mk(1000, uniq), { pageSize: 1000, ceiling: 15000 });
    s.eq('exactly one page: all 1000, a second read proves the end (1 doc), not cut', r.items.length + '/' + r.pages + '/' + r.truncated, '1000/2/false');
    r = await run(mk(3000, uniq), { pageSize: 1000, ceiling: 15000 });
    s.eq('exactly 3 page-size multiples: all 3000 once each, not cut', r.items.length + '/' + new Set(r.items.map(x => x.id)).size + '/' + r.truncated, '3000/3000/false');
    s.eq('3000 = 4 reads (the last is a 1 doc probe)', r.pages, 4);
    s.eq('items stay oldest first (ascending keys)', r.items.every((x, i) => i === 0 || r.items[i - 1].key <= x.key), true);
    r = await run(mk(8819, uniq), { pageSize: 1000, ceiling: 15000 });
    s.eq('8,819 orders (the real window) all come back', r.items.length + '/' + r.truncated, '8819/false');
    s.eq('...including the oldest and the newest', r.items[0].id + '/' + r.items[8818].id, 'd0/d8818');
    r = await run(mk(9000, i => 'k' + String(Math.floor(i / 3)).padStart(6, '0')), { pageSize: 1000, ceiling: 15000 });
    s.eq('three documents share every key (ties across page boundaries): none lost, none doubled', r.items.length + '/' + new Set(r.items.map(x => x.id)).size, '9000/9000');
    r = await run(mk(16000, uniq), { pageSize: 1000, ceiling: 15000 });
    s.eq('ceiling hit (16,000 docs): stops at the first page past 15,000, says it is cut, 16 reads', r.truncated + '/' + (r.items.length >= 15000 && r.items.length < 16000) + '/' + r.pages, 'true/true/16');
    s.eq('ceiling hit: what was read is the OLDEST part (d0 first, the newest are missing)', r.items[0].id + '/' + (r.items[r.items.length - 1].id !== 'd15999'), 'd0/true');
    r = await run(mk(15000, uniq), { pageSize: 1000, ceiling: 15000 });
    s.eq('exactly 15,000 docs: the last page is short, so all are read and it is not reported as cut', r.items.length + '/' + r.truncated, '15000/false');
    r = await run(mk(2500, () => 'same'), { pageSize: 1000, ceiling: 15000 });
    s.eq('one key fills a whole page: cannot move on, reported as cut, no endless loop', r.truncated + '/' + r.pages, 'true/2');
    r = await run(mk(2500, () => undefined), { pageSize: 1000, ceiling: 15000 });
    s.eq('documents without a key stop the paging safely', r.truncated, true);
    const seen = []; await olkP(server(mk(2500, uniq)), { pageSize: 1000, ceiling: 15000, onPage: n => seen.push(n) });
    s.eq('onPage reports the running count', seen.join(','), '1000,1999,2500');
    s.eq('olkNum groups thousands', olk.olkNum(8819) + '|' + olk.olkNum(15000) + '|' + olk.olkNum(7), '8,819|15,000|7');
    const mod = read('js/order-lookup.js');
    s.ok('the ceilings are at least 15,000 for orders and for PostEx documents', Number((/const OLK_LATE_LIMIT = (\d+)/.exec(mod) || [])[1]) >= 15000 && Number((/const OLK_PX_LIMIT = (\d+)/.exec(mod) || [])[1]) >= 15000);
    s.ok('no query filters on Shopify fulfilment status', !/where\(\s*'(fulfillment_status|fulfil_open)'/.test(mod));
    s.ok('the late window pages by created_at and transactionDate with limit(size), not one big limit', /pageOf\('shopify_orders', 'created_at'\)/.test(mod) && /pageOf\('postex_orders', 'transactionDate'\)/.test(mod) && /limit\(size\)/.test(mod));
    s.ok('the late list is cached for the session: render does not clear it, a Refresh button reloads', !/_olk\.late = null/.test(mod) && /data-act="refresh"/.test(mod) && /olkLoadLate\(true\)/.test(mod));
  }
  {   // the cached list is not re-read when the tab is shown again; Refresh reads again
    const calls = [];
    const a = boot('afnan', false, { globals: { getDoc: () => Promise.resolve({ exists: () => false, data: () => null }), getDocs: q => { calls.push(q.path); return Promise.resolve({ forEach() {}, empty: true, size: 0 }); }, query: (c, ...x) => ({ path: c.path, x }), collection: (d, n) => ({ path: n }), doc: (d, c, i) => ({ col: c, id: i }), where: () => 0, orderBy: () => 0, limit: () => 0 } });
    await a.run('olkShowTab("late")');
    const n1 = calls.filter(c => c === 'shopify_orders').length;
    await a.run('olkShowTab("hold")'); await a.run('olkShowTab("late")');
    s.eq('first open reads the orders window once (one empty page)', n1, 1);
    s.eq('showing the tab again reads no orders', calls.filter(c => c === 'shopify_orders').length, 1);
    await a.run('olkLoadLate(true)');
    s.eq('Refresh reads the window again', calls.filter(c => c === 'shopify_orders').length, 2);
  }

  s.section('11 source guards');
  const src = read('js/order-lookup.js');
  s.ok('no em dash in the module', src.indexOf('\u2014') < 0);
  s.ok('no customer field is read', !/\.customer|customer_|phone|\.address|billing_address|shipping_address|\bemail\b/i.test(src.replace(/Address or confirmation/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
  s.ok('the only write is order_holds', (src.match(/setDoc\(|updateDoc\(|addDoc\(|deleteDoc\(|writeBatch\(|runTransaction\(/g) || []).length === 1 && /setDoc\(doc\(db, 'order_holds'/.test(src));
  s.ok('no window.X= assignment named after a top-level function', !/window\.[A-Za-z_]+\s*=/.test(src));
  s.ok('script tag in index.html', /<script src="\/js\/order-lookup\.js\?v=/.test(read('index.html')));
  s.ok('precache entry in sw.js', /'\/js\/order-lookup\.js'/.test(read('sw.js')));
  s.ok('showPage dispatch, typeof-guarded', /id==='order-lookup'\)\{if\(typeof olkRenderPage==='function'\)/.test(read('js/shared.js')));
  s.ok('csr_lead scope lists the page', /CSR_LEAD_PAGES=\[[^\]]*'order-lookup'/.test(read('js/auth.js')));
  const fx = read('netlify/lib/shopify-fulfil.js') + read('netlify/lib/shopify-order-refresh.js');
  s.ok('no Shopify write verb in the order functions I touched', !/method:\s*["'](POST|PUT|DELETE|PATCH)/i.test(read('netlify/lib/shopify-fulfil.js')));
  s.ok('no customer field is stored by the fulfilment mapper', !/customer|phone|address|email/i.test(read('netlify/lib/shopify-fulfil.js').replace(/\/\*[\s\S]*?\*\//g, '')));
  s.ok('fulfilment code is wired into sync, backfill and refresh', ['netlify/functions/shopify-order-sync.js', 'netlify/functions/shopify-order-backfill.js', 'netlify/lib/shopify-order-refresh.js'].every(f => /shopify-fulfil\.js/.test(read(f))) && !!fx);

  return s;
};
