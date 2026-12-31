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
  const BOTH = J(['#48213', '#48213_1', '#48213_2', 'EX48213', 'EX48213_1', 'EX48213_2']);
  s.eq('postex refs for a normal number: "#N" and "EXN" (a nameless order cannot say which)', J(olk.olkPostexRefs(olk.olkParseOrder('48213'))), BOTH);
  s.eq('postex refs for an EX name: the same two forms (PostEx holds "EX224278" exactly, live)', J(olk.olkPostexRefs(olk.olkParseOrder('EX48213'))), BOTH);
  s.eq('postex refs: 6 values, inside the 30-value `in` limit', olk.olkPostexRefs(olk.olkParseOrder('EX224118')).length, 6);
  s.eq('base ref strips the split suffix', olk.olkBaseRef('#48213_2'), '#48213');
  s.eq('hold key for #48213', olk.olkHoldKey('#48213'), '48213');
  s.eq('hold key for ex224118', olk.olkHoldKey('ex224118'), 'EX224118');

  s.section('4 PostEx stages');
  const pxs = x => olk.olkStageOfPostex(x);
  s.eq('pending = Not booked', pxs({ statusCategory: 'pending', status: 'Unbooked' }), 'Not booked');
  s.eq('in_transit, booking, no pickup date = Booked', pxs({ statusCategory: 'in_transit', status: 'Booked', transactionDate: '2026-12-22T10:00:00' }), 'Booked');
  s.eq('a pickup date = Picked up', pxs({ statusCategory: 'in_transit', status: 'Booked', transactionDate: '2026-12-22T10:00:00', orderPickupDate: '2026-12-23T10:00:00' }), 'Picked up');
  s.eq('status Picked, no date = Picked up (status counts)', pxs({ statusCategory: 'in_transit', status: 'Picked By PostEx', transactionDate: 'x' }), 'Picked up');
  s.eq('En-Route = In transit', pxs({ statusCategory: 'in_transit', status: 'En-Route', orderPickupDate: 'x' }), 'In transit');
  s.eq('Out For Delivery', pxs({ statusCategory: 'in_transit', status: 'Out For Delivery', orderPickupDate: 'x' }), 'Out for delivery');
  // live PostEx statuses (7,991 documents, 45 days): Transferred, In Stock, Attempted, Under Verification, Delivery En-Route are all in_transit WITH a pickup date
  ['Transferred', 'In Stock', 'Attempted', 'Under Verification'].forEach(st => s.eq('#223822 style: in_transit "' + st + '" with a pickup date = In transit', pxs({ statusCategory: 'in_transit', status: st, orderPickupDate: '2026-12-21T20:43:00.000+0500', dispatched: true }), 'In transit'));
  // 28 Dec 2026: "Delivery En-Route" is PostEx's live out-for-delivery status (docs/claude/parcel-stage.md); it now reads Out for delivery, as it does on the PostEx tab. Was "In transit".
  s.eq('"Delivery En-Route" with a pickup date = Out for delivery', pxs({ statusCategory: 'in_transit', status: 'Delivery En-Route', orderPickupDate: '2026-12-21T20:43:00.000+0500', dispatched: true }), 'Out for delivery');
  s.eq('"Picked" with a pickup date stays Picked up', pxs({ statusCategory: 'in_transit', status: 'Picked', orderPickupDate: '2026-12-21T20:43:00.000+0500' }), 'Picked up');
  s.eq('an unknown in_transit status after pickup = In transit, not Picked up', pxs({ statusCategory: 'in_transit', status: 'Some New Status', orderPickupDate: 'x' }), 'In transit');
  s.eq('Unbooked / pending = Not booked', pxs({ statusCategory: 'pending', status: 'Unbooked', transactionDate: '2026-12-23T15:21:01.000+0500' }), 'Not booked');
  s.eq('delivered', pxs({ statusCategory: 'delivered', status: 'Delivered' }), 'Delivered');
  s.eq('returned', pxs({ statusCategory: 'returned', status: 'Returned' }), 'Returned');
  s.eq('Return In-Transit = On the way back (not Returned)', pxs({ statusCategory: 'returned', status: 'Return In-Transit' }), 'On the way back');
  s.eq('On the way back parcel steps end with that step, not Returned', olk.olkPostexParcel('B1', { orderRefNumber: '#1', trackingNumber: 'B1', statusCategory: 'returned', status: 'Return In-Transit', transactionDate: '2026-12-01T10:00:00' }).steps.map(t => t.label).join(','), 'Booked,Picked up,In transit,Out for delivery,Delivered,On the way back');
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
  s.eq('#223822: "1 cancelled Bridge parcel hidden"', J(ps.hidden), J([{ courier: 'Bridge', n: 1, kind: 'cancelled' }]));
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

  {   // 6b: live shapes found in postex_orders (Dec 2026)
    const U = (ref, tn) => ({ id: tn, x: { orderRefNumber: ref, trackingNumber: tn, statusCategory: 'pending', status: 'Unbooked', finality: 'open', dispatched: false, transactionDate: '2026-11-24T16:49:18.000+0500' } });
    const D = (ref, tn) => ({ id: tn, x: { orderRefNumber: ref, trackingNumber: tn, statusCategory: 'delivered', status: 'Delivered', finality: 'final', dispatched: true, transactionDate: '2026-11-24T16:49:34.000+0500', orderPickupDate: '2026-11-25T11:00:00.000+0500', orderDeliveryDate: '2026-11-27T16:00:00.000+0500' } });
    const m215 = mdl({}, '#215862', 215862);
    ps = olk.olkParcels(m215, [U('#215862', 'U1'), U('#215862', 'U2'), D('#215862_2', 'D1')]);
    s.eq('#215862: two Unbooked leftovers next to a delivered split are hidden, one live parcel', ps.live.length + ' ' + J(ps.hidden), '1 ' + J([{ courier: 'PostEx', n: 2, kind: 'unbooked' }]));
    const a215 = olk.olkAssemble(m215, [U('#215862', 'U1'), U('#215862', 'U2'), D('#215862_2', 'D1')], [], pkt(23, 12, 0));
    s.eq('#215862: Delivered, not open, not late, off the late list', a215.stage + ' ' + a215.open + ' ' + a215.late + ' ' + olk.olkLateRows([a215]).length, 'Delivered false false 0');
    const a216 = olk.olkAssemble(mdl({}, '#216020', 216020), [U('#216020', 'U3'), { id: 'C', x: { orderRefNumber: '#216020', trackingNumber: 'C', statusCategory: 'cancelled', status: 'Cancelled' } }, D('#216020', 'D2')], [], pkt(23, 12, 0));
    s.eq('#216020: unbooked + cancelled + delivered = Delivered', a216.stage + ' ' + a216.late, 'Delivered false');
    const a223 = olk.olkAssemble(mdl({}, '#223717', 223717), [U('#223717', 'U4')], [], pkt(23, 12, 0));
    s.eq('#223717: a lone Unbooked label is not a parcel, the order is honestly Not booked (still late)', a223.stage + ' ' + a223.parcels.length + ' ' + olk.olkCourierStageText(a223) + ' ' + a223.late, 'Not booked 0 None yet, Not booked true');
    const aSplit = olk.olkAssemble(mdl({}, '#1', 1), [U('#1', 'U5'), D('#1_1', 'D3'), { id: 'T', x: { orderRefNumber: '#1_2', trackingNumber: 'T', statusCategory: 'in_transit', status: 'Transferred', orderPickupDate: '2026-12-21T20:43:00.000+0500', transactionDate: '2026-12-21T15:13:08.000+0500' } }], [], pkt(23, 12, 0));
    s.eq('a delivered split + an in-transit split stays open as In transit (the Unbooked one is ignored)', aSplit.stage + ' ' + aSplit.open, 'In transit true');
    const a223822 = olk.olkAssemble(mdl({}, '#223822', 223822), [{ id: 'X', x: { orderRefNumber: '#223822', trackingNumber: 'X', statusCategory: 'in_transit', status: 'Transferred', dispatched: true, transactionDate: '2026-12-21T15:13:08.000+0500', orderPickupDate: '2026-12-21T20:43:00.000+0500' } }], [], pkt(23, 12, 0));
    s.eq('#223822 (Transferred, in_transit): the order says In transit and the In transit step is done', a223822.stage + ' ' + a223822.parcels[0].steps.filter(t => t.label === 'In transit')[0].done, 'In transit true');
    // EX naming: PostEx holds "EX224278"; a nameless (unsynced) order must still find it and show as EX
    const nameless = olk.olkOrderModel('19156626145516', { order_number: 224278, created_at: '2026-12-22T10:36:09+05:00' });
    const exPx = [{ id: '22550870059437', x: { orderRefNumber: 'EX224278', trackingNumber: '22550870059437', statusCategory: 'in_transit', status: 'Transferred', orderPickupDate: '2026-12-22T20:00:00.000+0500', transactionDate: '2026-12-22T15:00:00.000+0500' } }];
    const byRef = new Map(); exPx.forEach(d => { const k = olk.olkBaseRef(d.x.orderRefNumber); if (!byRef.has(k)) byRef.set(k, []); byRef.get(k).push(d); });
    s.eq('EX224278: a nameless order finds its "EX224278" parcel through the late-list map', olk.olkParcelsOf(byRef, nameless).length, 1);
    olk.olkNameFromParcels(nameless, olk.olkParcelsOf(byRef, nameless));
    s.eq('EX224278: it is then named EX224278 and flagged exchange', nameless.name + ' ' + nameless.isEx, 'EX224278 true');
    s.eq('EX224278: In transit, not "Not booked"', olk.olkAssemble(nameless, olk.olkParcelsOf(byRef, nameless), [], pkt(23, 12, 0)).stage, 'In transit');
    const plain = olk.olkOrderModel('9', { order_number: 222794, created_at: '2026-12-13T23:23:16+05:00' });
    olk.olkNameFromParcels(plain, olk.olkParcelsOf(byRef, plain));
    s.eq('#222794 style: an order whose parcels are "#222794" keeps its name and is not EX', plain.name + ' ' + plain.isEx, '#222794 false');
    const byHash = new Map([['#222794', [D('#222794', 'H1')]]]);
    s.eq('#222794 style: found under "#N"', olk.olkParcelsOf(byHash, plain).length, 1);
    s.eq('a named order keeps its name (no override from a parcel)', (o => { olk.olkNameFromParcels(o, [{ x: { orderRefNumber: 'EX5' } }]); return o.name; })(olk.olkOrderModel('5', { order_number: 5, name: '#5', created_at: '2026-12-22T10:00:00+05:00' })), '#5');
    // items chip: never on Delivered / Returned / Cancelled
    const L = (sku) => ({ sku, quantity: 1, refunded_quantity: 0 });
    const swapD = (cat, st) => olk.olkAssemble(mdl({}, '#219220', 219220), [{ id: 'S', x: { orderRefNumber: '#219220', trackingNumber: 'S', statusCategory: cat, status: st, orderDetail: 'GRV-CAP-BLK-OS x1' } }], [], pkt(23, 12, 0), [L('GRV-TEE-BLK-M')]);
    s.eq('#219220: Delivered with another item = no "Different items sent" chip', swapD('delivered', 'Delivered').diff, false);
    s.eq('Returned with another item = no chip', swapD('returned', 'Return').diff, false);
    s.eq('an open parcel with another item still gets the chip', swapD('in_transit', 'Transferred').diff, true);
    const cancelledOrder = olk.olkAssemble(mdl({ cancelled_at: '2026-12-22T10:00:00+05:00' }, '#7', 7), [{ id: 'S', x: { orderRefNumber: '#7', trackingNumber: 'S', statusCategory: 'in_transit', status: 'Transferred', orderDetail: 'GRV-CAP-BLK-OS x1' } }], [], pkt(23, 12, 0), [L('GRV-TEE-BLK-M')]);
    s.eq('a Cancelled order = no chip', cancelledOrder.stage + ' ' + cancelledOrder.diff, 'Cancelled false');
  }

  s.section('7 order stage with several parcels');
  const P = (stage, extra) => Object.assign({ stage }, extra);
  s.eq('picked up + booked = Booked (least advanced)', olk.olkOrderStage(mdl({}), [P('Picked up'), P('Booked')]), 'Booked');
  s.eq('delivered + in transit = In transit (still open)', olk.olkOrderStage(mdl({}), [P('Delivered'), P('In transit')]), 'In transit');
  s.eq('all delivered = Delivered', olk.olkOrderStage(mdl({}), [P('Delivered'), P('Delivered')]), 'Delivered');
  s.eq('delivered + returned = Returned', olk.olkOrderStage(mdl({}), [P('Delivered'), P('Returned')]), 'Returned');
  // On the way back is neither Delivered nor Returned: the box is not here yet, so it wins over both when nothing else is open
  s.eq('delivered + on the way back = On the way back', olk.olkOrderStage(mdl({}), [P('Delivered'), P('On the way back')]), 'On the way back');
  s.eq('returned + on the way back = On the way back', olk.olkOrderStage(mdl({}), [P('Returned'), P('On the way back')]), 'On the way back');
  s.eq('in transit + on the way back = In transit (open parcel decides)', olk.olkOrderStage(mdl({}), [P('In transit'), P('On the way back')]), 'In transit');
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
  const back = mk(48077, '2026-12-14T10:00:00+05:00', {}, [{ id: 'B', x: { orderRefNumber: '#48077', trackingNumber: 'B', statusCategory: 'returned', status: 'Return In-Transit' } }]);
  const can = mk(48229, '2026-12-14T12:15:00+05:00', { cancelled_at: '2026-12-14T17:30:00+05:00' });
  const fresh = mk(48263, '2026-12-23T08:15:00+05:00', {});
  const dueToday = mk(48250, '2026-12-22T10:00:00+05:00', {});   // due Wed 23: today is not yet late
  const rows = olk.olkLateRows([fresh, can, ret, back, done, exL, lateB, dueToday, lateA]);
  s.eq('only open and past due, oldest first, EX included', rows.map(a => a.order.name).join(','), '#48007,#48044,EX224118');
  s.eq('Delivered is not listed', rows.some(a => a.order.name === '#48102'), false);
  s.eq('Returned is not listed', rows.some(a => a.order.name === '#48076'), false);
  s.eq('On the way back is not listed (closed for lateness, as Returned was)', rows.some(a => a.order.name === '#48077'), false);
  s.eq('On the way back order stage', back.stage, 'On the way back');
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
  const FILES = ['js/shared.js', 'js/auth.js', 'js/embellishments.js', 'js/hrm.js', 'js/store-stock-core.js','js/store.js', 'js/store-accounts.js', 'js/purchases-core.js', 'js/purchases.js', 'js/warehouse-returns.js', 'js/parcel-stage.js', 'js/order-lookup.js'];
  const LS = { getItem: () => null, setItem() {}, removeItem() {} };
  const boot = (u, pilot, extra) => {
    const a = loadApp(Object.assign({ files: (extra && extra.noOlk) ? FILES.slice(0, -1) : FILES, currentPage: 'dashboard', globals: Object.assign({ localStorage: LS }, (extra && extra.globals) || {}) }, {}));
    if (pilot) a.run('OLK_PILOT_ROLES.push(USER_DEFS.find(function(x){return x.u===' + J(u) + ';}).role)');
    a.run('session=_gvSessionFrom(USER_DEFS.find(function(x){return x.u===' + J(u) + ';}),"u-' + u + '")');
    return a;
  };
  const gate = (u, fn) => boot(u, false).run(fn);
  ['afnan', 'ammar', 'claude', 'sami', 'umair', 'mustafa'].forEach(u => s.eq(u + ' sees it (pilot, flag off)', gate(u, 'olkEnabled()') + '/' + gate(u, 'olkCanSee()'), 'true/true'));
  ['arfat', 'haris'].forEach(u => s.eq(u + ' sees nothing while the flag is off', gate(u, 'olkEnabled()') + '/' + gate(u, 'olkCanSee()'), 'false/false'));
  s.eq('the flag is shipped OFF', /const OLK_ROLLOUT = false;/.test(read('js/order-lookup.js')), true);
  s.eq('the flag line is on its own line, exactly (the e2e suites string-replace it)', /^const OLK_ROLLOUT = false;$/m.test(read('js/order-lookup.js')), true);
  s.eq('the pilot gate is a list of roles', /^const OLK_PILOT_ROLES = \['owner', 'qa', 'csr_lead', 'fulfillment'\];/m.test(read('js/order-lookup.js')), true);
  s.eq('the hold list holds the one name entry only', J(boot('afnan', false).run('OLK_HOLD_USERS')), J(['mustafa']));
  s.eq('the manager role is not in the pilot roles', boot('afnan', false).run('OLK_PILOT_ROLES.indexOf("manager")'), -1);
  ['afnan', 'ammar', 'umair', 'mustafa'].forEach(u => s.eq(u + ' may set holds', gate(u, 'olkCanHold()'), true));
  ['claude', 'sami', 'arfat', 'haris'].forEach(u => s.eq(u + ' may not set holds', gate(u, 'olkCanHold()'), false));
  s.eq('the QA account may not set holds', gate('claude', 'olkCanHold()'), false);
  s.eq('no login name sami or umair appears as a name in js/order-lookup.js (roles, not names)', /\b(sami|umair)\b/i.test(read('js/order-lookup.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), false);
  {   // with the rollout on: audience only, hold writers are owners, Fulfilment and the one name
    const a = boot('afnan', false, { noOlk: true });
    a.run(read('js/order-lookup.js').replace('const OLK_ROLLOUT = false;', 'const OLK_ROLLOUT = true;'));
    const can = (u, f) => { a.run('session=_gvSessionFrom(USER_DEFS.find(function(x){return x.u===' + J(u) + ';}),"u-' + u + '")'); return a.run(f); };
    s.eq('rollout: Sami sees it but cannot set a hold', can('sami', 'olkEnabled()') + '/' + can('sami', 'olkCanHold()'), 'true/false');
    s.eq('rollout: Mustafa and Umair set holds', can('mustafa', 'olkCanHold()') + '/' + can('umair', 'olkCanHold()'), 'true/true');
    s.eq('rollout: the QA account sees it but never holds', can('claude', 'olkEnabled()') + '/' + can('claude', 'olkCanHold()'), 'true/false');
    s.eq('rollout: Arfat and Haris are not in the audience', can('arfat', 'olkEnabled()') + '/' + can('haris', 'olkEnabled()'), 'false/false');
  }
  {   // flag OFF: the page makes no Firestore call at all
    const boom = () => { throw new Error('READ'); };
    const a = boot('arfat', false, { globals: { getDoc: boom, getDocs: boom, query: boom, collection: boom, doc: boom } });
    a.run('globalThis.__m=document.createElement("div");olkRenderPage(globalThis.__m)');
    s.ok('flag off: rendering the page reads nothing and says it is not available', /not available/.test(String(a.run('__m.children[0]&&__m.children[0].textContent')) || ''));
  }
  {   // navigation wiring: flag off = no entry; flag on = one Order Lookup entry
    const nav = (u, on) => { const a = boot(u, on); a.run('buildNav()'); return a.el('sidebar').innerHTML; };
    ['arfat', 'haris'].forEach(u => s.eq(u + ': flag off, no Order Lookup in the sidebar', /order-lookup/.test(nav(u, false)), false));
    ['afnan', 'ammar', 'claude', 'mustafa', 'umair', 'sami'].forEach(u => s.eq(u + ': sidebar has the entry', /showPage\('order-lookup'\)/.test(nav(u, false)), true));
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

  s.section('10a holds ask about unusual input; a returned parcel has no delivery date');
  {
    const st = olk.olkPostexParcel('R1', { orderRefNumber: '#1', trackingNumber: 'R1', statusCategory: 'returned', status: 'Returned', transactionDate: '2026-12-01T10:00:00', orderDeliveryDate: '2026-12-09T10:00:00' }).steps.filter(x => x.label === 'Delivered')[0];
    s.ok('returned parcel: Delivered is not ticked', !st.done && st.text === 'Not yet', J(st));
    const dl = olk.olkPostexParcel('D1', { orderRefNumber: '#1', trackingNumber: 'D1', statusCategory: 'delivered', status: 'Delivered', orderDeliveryDate: '2026-12-09T10:00:00' }).steps.filter(x => x.label === 'Delivered')[0];
    s.ok('delivered parcel: the date stays', dl.done && /9 Dec|09|Dec 9/.test(dl.text), J(dl));
    const sets = [], asked = []; let yes = false, found = [], fail = false;
    const a = boot('afnan', false, { globals: { confirm: m => { asked.push(m); return yes; }, doc: (d, c, id) => c + '/' + id, setDoc: async (r, d) => { sets.push(r); }, collection: () => 0, query: () => 0, where: () => 0, limit: () => 0,
      getDocs: async () => { if (fail) throw new Error('x'); return { empty: !found.length, forEach: f => found.forEach(f) }; } } });
    const save = async (o, d) => { a.el('olk-h-order').value = o; a.el('olk-h-reason').value = olk.OLK_REASONS[0]; a.el('olk-h-date').value = d; a.el('olk-h-note').value = ''; asked.length = 0; sets.length = 0; await a.run('olkSaveHold()'); return asked.length + '/' + sets.length; };
    s.eq('unknown order: asked, "no" saves nothing', await save('99999999', ''), '1/0');
    yes = true;
    s.eq('unknown order: "yes" saves it', await save('99999999', ''), '1/1');
    found = [{ id: '1', data: () => ({}) }];
    s.eq('a known order with a later date saves without a question', await save('48213', '2099-01-01'), '0/1');
    s.eq('a past date is asked', await save('48213', '2020-01-01') + (/already past/.test(asked[0]) ? ' past' : ''), '1/1 past');
    fail = true;
    s.eq('a failed read never blocks a hold', await save('48213', ''), '0/1');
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
    s.ok('the late window loads by created_at and transactionDate, paged with limit(size), not one big limit', /olkLoadWindow\('shopify_orders', 'created_at'/.test(mod) && /olkLoadWindow\('postex_orders', 'transactionDate'/.test(mod) && /limit\(size\)/.test(mod) && /olkPageAll\(/.test(mod));
    s.ok('the REST fast path filters on the date field only (no composite index) and never on status', !/fieldPath: '(statusCategory|status|cancelled_at|fulfil_open)'\s*\}\s*,\s*op/.test(mod) && /GREATER_THAN_OR_EQUAL/.test(mod) && /LESS_THAN/.test(mod));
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

  s.section('10c REST window loader (fast path) and its fallback');
  {
    s.eq('REST value decode: string, integer, bool, null, array, map, timestamp', J(olk.olkFsValue({ mapValue: { fields: { a: { stringValue: 'x' }, n: { integerValue: '7' }, b: { booleanValue: true }, z: { nullValue: null }, t: { arrayValue: { values: [{ stringValue: 'p' }] } }, ts: { timestampValue: '2026-12-23T00:00:00Z' } } } })),
      J({ a: 'x', n: 7, b: true, z: null, t: ['p'], ts: '2026-12-23T00:00:00Z' }));
    s.eq('an empty array value decodes to []', J(olk.olkFsValue({ arrayValue: {} })), '[]');
    s.eq('runQuery answer: documents decoded, the trailing readTime-only row skipped, id = last path segment', J(olk.olkFsDocs([{ document: { name: 'projects/p/databases/(default)/documents/shopify_orders/123', fields: { name: { stringValue: 'EX1' } } } }, { readTime: 'x' }])), J([{ id: '123', d: { name: 'EX1' } }]));
    s.ok('a REST error object throws (so the loader falls back)', (() => { try { olk.olkFsDocs([{ error: { status: 'PERMISSION_DENIED' } }]); return false; } catch (e) { return /PERMISSION_DENIED/.test(e.message); } })());
    const sl = olk.olkSlices('2026-11-08', pkt(23, 12, 0), 3);
    s.eq('slices: 3-day windows from the cutoff, contiguous, the last one open-ended', sl.length + ' ' + sl[0].from + '>' + sl[0].to + ' ' + sl[1].from + ' ' + J(sl[sl.length - 1].to), '16 2026-11-08>2026-11-11 2026-11-11 null');
    s.ok('slices tile the window: each to = the next from', sl.every((x, i) => i === sl.length - 1 || x.to === sl[i + 1].from));
    // a fake Firestore REST endpoint over seeded documents (one per day per collection, 3 at the end), counting requests
    const mkDocs = (col, field, n) => Array.from({ length: n }, (_, i) => { const day = 8 + Math.floor(i / 8), dd = new Date(Date.UTC(2026, 10, day)); return { id: col[0] + i, fields: { [field]: { stringValue: dd.toISOString().slice(0, 10) + 'T10:' + String(i % 60).padStart(2, '0') + ':00+05:00' }, name: { stringValue: '#' + (1000 + i) }, order_number: { integerValue: String(1000 + i) } } }; });
    const SEED = { shopify_orders: mkDocs('o', 'created_at', 200), postex_orders: mkDocs('p', 'transactionDate', 100) };
    const reqs = [];
    const fakeFetch = (url, init) => {
      if (!/firestore\.googleapis\.com/.test(String(url))) return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve(''), json: () => Promise.resolve({}) });   // the app's own update poll
      const b = JSON.parse(init.body).structuredQuery, col = b.from[0].collectionId, field = b.orderBy[0].field.fieldPath;
      const fl = b.where.compositeFilter ? b.where.compositeFilter.filters : [b.where];
      reqs.push({ col, auth: init.headers.Authorization, select: b.select.fields.map(f => f.fieldPath), url });
      let docs = SEED[col].filter(d => fl.every(f => { const v = d.fields[field].stringValue, c = f.fieldFilter.value.stringValue; return f.fieldFilter.op === 'GREATER_THAN_OR_EQUAL' ? v >= c : v < c; }))
        .sort((x, y) => (x.fields[field].stringValue < y.fields[field].stringValue ? -1 : 1)).slice(0, b.limit);
      const keep = b.select.fields.map(f => f.fieldPath);
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(docs.map(d => ({ document: { name: 'projects/p/databases/(default)/documents/' + col + '/' + d.id, fields: Object.fromEntries(Object.entries(d.fields).filter(([k]) => keep.indexOf(k) >= 0)) } })).concat([{ readTime: 't' }])) });
    };
    const mk2 = (extra) => { const a = boot('claude', false, { globals: Object.assign({ getDoc: () => Promise.resolve({ exists: () => false, data: () => null }), getDocs: () => Promise.resolve({ forEach() {}, empty: true, size: 0 }), query: (c) => ({ path: c.path }), collection: (d, n) => ({ path: n }), where: () => ({}), orderBy: () => ({}), limit: () => ({}), doc: () => ({}) }, extra) });
      // the REST base is the app's own switch (js/env.js): the live-style base for the project the stub db names, none when the stub has no db
      const pid = extra && extra.db && extra.db.app && extra.db.app.options && extra.db.app.options.projectId;
      if (pid) a.run('window.__GV_ENV = { mode: "live", restBase: "https://firestore.googleapis.com/v1/projects/' + pid + '/databases/(default)/documents" }');
      return a; };
    const NOWX = pkt(23, 12, 0);
    const a = mk2({ auth: { currentUser: { getIdToken: () => Promise.resolve('TOK') } }, db: { app: { options: { projectId: 'groovy-test' } } }, fetch: fakeFetch });
    // the harness hands the HOST Date to the sandbox, so this freeze would leak into every later suite in the same
    // process (qc-dept-receiving's settle() loops on Date.now() and hung in CI): restore it in the finally below
    const realNow = Date.now;
    try {
    a.run('Date.now = function(){ return ' + NOWX + '; }');
    const out = await a.run('olkLoadWindow("shopify_orders", "created_at", "2026-11-08", ' + NOWX + ', OLK_ORDER_FIELDS, 20000, null).then(function(r){ return JSON.stringify({ n: r.items.length, uniq: new Set(r.items.map(function(x){return x.id;})).size, via: r.via, cut: r.truncated, sorted: r.items.every(function(x, i){ return i === 0 || r.items[i-1].key <= x.key; }), first: r.items[0].id, last: r.items[r.items.length-1].id }); })');
    const o1 = JSON.parse(await out);
    s.eq('REST window: all 200 orders once, ascending, via rest, not cut', J(o1), J({ n: 200, uniq: 200, via: 'rest', cut: false, sorted: true, first: 'o0', last: 'o199' }));
    s.ok('REST window: one parallel request per 3-day slice, bearer token of the signed-in user, project from db.app', reqs.length === 16 && reqs.every(q => q.auth === 'Bearer TOK' && /projects\/groovy-test\/databases\/\(default\)\/documents:runQuery$/.test(q.url)));
    s.ok('REST window: only the screen fields plus the date key are requested (no customer field, no whole document)', reqs.every(q => q.select.indexOf('created_at') >= 0 && q.select.indexOf('fulfillments') >= 0 && !q.select.some(f => /customer|phone|address|email/i.test(f))));
    s.ok('REST window: the fields asked for are exactly the ones the module declares', J(reqs[0].select.slice().sort()) === J(OLK_ORDER_FIELDS_SORTED()));
    function OLK_ORDER_FIELDS_SORTED() { return ['created_at', 'cancelled_at', 'order_number', 'name', 'exchange_of', 'tags', 'fulfillments', 'fulfillment_status'].sort(); }
    // the full late list through REST: counts, parcels, cut flags, via
    reqs.length = 0;
    const late = JSON.parse(await a.run('olkRunLate().then(function(r){ return JSON.stringify({ scanned: r.scanned, parcels: r.parcels, via: r.via, cut: r.truncated }); })'));
    s.eq('olkRunLate over REST: 200 orders + 100 parcels, via rest, not cut', J(late), J({ scanned: 200, parcels: 100, via: 'rest', cut: false }));
    s.ok('olkRunLate over REST made no SDK window read', reqs.length === 32);
    // order lines over REST: 30 ids a query, only order_id/sku/quantity, results reach the right rows; a failed chunk falls back to the SDK
    {
      const lineReqs = [];
      const LF = (url, init) => {
        if (!/firestore\.googleapis\.com/.test(String(url))) return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
        const q = JSON.parse(init.body).structuredQuery, ids = q.where.fieldFilter.value.arrayValue.values.map(v => Number(v.integerValue));
        lineReqs.push({ col: q.from[0].collectionId, op: q.where.fieldFilter.op, n: ids.length, select: q.select.fields.map(f => f.fieldPath) });
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(ids.map(id => ({ document: { name: 'projects/p/databases/(default)/documents/shopify_line_items/' + id, fields: { order_id: { integerValue: String(id) }, sku: { stringValue: 'GRV-TEE-BLK-M' }, quantity: { integerValue: '1' } } } }))) });
      };
      const la = mk2({ auth: { currentUser: { getIdToken: () => Promise.resolve('TOK') } }, db: { app: { options: { projectId: 'p' } } }, fetch: LF });
      const res = JSON.parse(await la.run('(function(){ var rows = []; for (var i = 0; i < 65; i++) rows.push({ order: { id: String(9000 + i) }, stage: "In transit", parcels: [{ source: "postex", skus: [{ sku: "GRV-CAP-BLK-OS", qty: 1 }] }] }); return olkReadLateLines(rows).then(function(){ return JSON.stringify({ items: rows.filter(function(r){ return r.items && r.items.state; }).length, diff: rows.filter(function(r){ return r.diff; }).length }); }); })()'));
      s.eq('order lines over REST: 65 rows = 3 queries of 30/30/5 ids, every row gets its lines and the swapped SKU is flagged', J([lineReqs.length, lineReqs.map(r => r.n).join('/'), res.items, res.diff]), J([3, '30/30/5', 65, 65]));
      s.ok('order lines over REST: IN filter on order_id, only order_id, sku, quantity requested', lineReqs.every(r => r.col === 'shopify_line_items' && r.op === 'IN' && r.select.join() === 'order_id,sku,quantity'));
    }
    // a REST failure falls back to the SDK paging (the list is never worse than before)
    const sdkCalls = [];
    const b = mk2({ auth: { currentUser: { getIdToken: () => Promise.resolve('TOK') } }, db: { app: { options: { projectId: 'groovy-test' } } }, fetch: () => Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve([]) }),
      getDocs: q => { sdkCalls.push(q.path); return Promise.resolve({ forEach() {}, empty: true, size: 0 }); } });
    const fb = JSON.parse(await b.run('olkRunLate().then(function(r){ return JSON.stringify({ via: r.via, scanned: r.scanned }); })'));
    s.eq('REST answers 403: falls back to the SDK, via sdk', J(fb), J({ via: 'sdk', scanned: 0 }));
    s.ok('the fallback read the orders and parcels windows through getDocs', sdkCalls.filter(c => c === 'shopify_orders').length >= 1 && sdkCalls.filter(c => c === 'postex_orders').length >= 1);
    const c = mk2({ fetch: fakeFetch });   // no auth.currentUser: stubs and signed-out pages never use REST
    const via = await c.run('olkRunLate().then(function(r){ return r.via; })');
    s.eq('no signed-in user: SDK path, REST untouched', via, 'sdk');
    const em = mk2({ auth: { currentUser: { getIdToken: () => Promise.resolve('T') } }, db: { app: { options: { projectId: 'x' } } }, fetch: fakeFetch });
    s.eq('with a user, a project and fetch, REST is available', await em.run('olkRestAvailable()'), true);
    em.run('window.__GV_ENV = { mode: "emulator", restBase: "http://127.0.0.1:8080/v1/projects/demo-groovy-ops/databases/(default)/documents" }');
    s.eq('emulator mode: REST base follows the switch (emulator host, demo project)', await em.run('olkRestBase()'), 'http://127.0.0.1:8080/v1/projects/demo-groovy-ops/databases/(default)/documents');
    s.eq('emulator mode: REST is available against that base', await em.run('olkRestAvailable()'), true);
    em.run('window.__GV_ENV = { mode: "live" }');
    s.eq('no restBase in the switch: no REST (SDK paging), nothing is guessed', await em.run('olkRestAvailable() + "|" + olkRestBase()'), 'false|null');
    em.run('delete window.__GV_ENV');
    s.eq('no switch at all: no REST', await em.run('olkRestAvailable()'), false);
    } finally { Date.now = realNow; }
    s.ok('the host clock is restored after the frozen-time REST section (no leak into later suites)', Math.abs(Date.now() - new Date().getTime()) < 1000 && Date.now() > Date.UTC(2026, 0, 1) && Date.now() !== pkt(23, 12, 0));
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
