/* netlify/lib/shopify-fulfil.js: the additive courier fields on shopify_orders (name, tags, exchange_of, fulfillments, fulfil_open).
   Fixtures are modelled on the Shopify REST order / fulfillment / fulfillment-event JSON. They were NOT checked against a live
   payload: no Shopify credentials exist in the build sandbox, so #222794 (Bridge, four events), #223822 (cancelled Bridge parcel
   plus a live PostEx one) and a real open EX order are still to be verified by someone with the store. Nothing here writes to
   Shopify: every fetch is scripted and the test fails on any non-GET. */
'use strict';
const path = require('path');
const { suite, ROOT } = require('./harness');
const f = require(path.join(ROOT, 'netlify', 'lib', 'shopify-fulfil.js'));
const J = JSON.stringify;

const bridge = (o) => Object.assign({ id: 9001, order_id: 222794, status: 'success', service: 'manual', shipment_status: 'in_transit', tracking_company: 'Bridge', tracking_number: 'BR-55120934', tracking_url: 'https://client.bridgecourier.com/track/BR-55120934', tracking_numbers: ['BR-55120934'], created_at: '2026-12-22T12:05:00+05:00', updated_at: '2026-12-23T06:40:00+05:00', line_items: [{ id: 1, sku: 'X', title: 'secret product title' }] }, o);
const order222794 = { id: 5550001, order_number: 222794, name: '#222794', created_at: '2026-12-21T10:00:00+05:00', cancelled_at: null, tags: 'VIP, repeat', note: 'Call before delivery on 0300-1234567', fulfillment_status: 'fulfilled', customer: { first_name: 'Ali', phone: '0300-1234567' }, shipping_address: { address1: 'House 1', phone: '0300' }, fulfillments: [bridge({})] };
const eventRows = [
  { id: 1, status: 'confirmed', happened_at: '2026-12-22T12:10:00+05:00' },
  { id: 2, status: 'carrier_picked_up', happened_at: '2026-12-22T17:10:00+05:00' },
  { id: 3, status: 'in_transit', happened_at: '2026-12-23T06:40:00+05:00' },
  { id: 4, status: 'out_for_delivery', happened_at: '2026-12-23T09:00:00+05:00', city: 'Lahore', message: 'x' }
];

module.exports = async function () {
  const s = suite('shopify-fulfil');

  s.section('mapping an order (REST orders.json shape)');
  const m = f.orderFulfilFields(order222794);
  s.eq('name', m.name, '#222794');
  s.eq('tags become a list', J(m.tags), J(['VIP', 'repeat']));
  s.eq('one fulfilment kept', m.fulfillments.length, 1);
  const fl = m.fulfillments[0];
  s.eq('fulfilment keeps only the small fields', Object.keys(fl).sort().join(','), 'created_at,events,id,shipment_status,status,tracking_company,tracking_number,tracking_url,updated_at');
  s.eq('id is a string', fl.id, '9001');
  s.eq('tracking url kept', fl.tracking_url, 'https://client.bridgecourier.com/track/BR-55120934');
  s.eq('not delivered: fulfil_open', m.fulfil_open, true);
  const all = J(m);
  s.ok('no customer, phone, address, note or line-item text is stored', !/Ali|0300|House 1|Call before|secret product|customer|line_items/.test(all));
  s.eq('"fulfilled" in Shopify does not change anything: no stage field exists', Object.keys(m).sort().join(','), 'exchange_of,fulfil_open,fulfillments,name,tags');

  s.section('payment gateway names (Hub Today)');
  s.eq('a payload with the field: names only, trimmed list', J(f.orderFulfilFields(Object.assign({}, order222794, { payment_gateway_names: ['Cash on Delivery', 'Bank Deposit'] })).payment_gateway_names), J(['Cash on Delivery', 'Bank Deposit']));
  s.ok('a payload without the field has NO key (a narrow read never wipes the stored list)', !('payment_gateway_names' in f.orderFulfilFields(order222794)));
  s.eq('an empty list is stored as empty', J(f.orderFulfilFields(Object.assign({}, order222794, { payment_gateway_names: [] })).payment_gateway_names), '[]');
  s.eq('at most five, each cut to 60', f.orderFulfilFields(Object.assign({}, order222794, { payment_gateway_names: ['a', 'b', 'c', 'd', 'e', 'f', 'x'.repeat(90)] })).payment_gateway_names.length, 5);
  // Hub Today (Dec 2026): main_item = the first line item by position, product fields only.
  { const li = (title, q, extra) => Object.assign({ id: 1, title, quantity: q, price: '9.00', variant_id: 5, sku: 'SK', name: title + ' - XL' }, extra || {});
    const mi = (lines, opts) => f.orderFulfilFields(Object.assign({}, order222794, { line_items: lines }), undefined, opts).main_item;
    s.eq('first line by position: title, empty type (the payload has none), qty', J(mi([li('Black Hoodie', 2), li('White Tee', 1)])), J({ title: 'Black Hoodie', product_type: '', qty: 2 }));
    s.eq('itemOf supplies the product type and the product title (the sync product map / the stored line doc)', J(mi([li('x', 1)], { itemOf: () => ({ title: 'Black Hoodie', product_type: 'Hoodies' }) })), J({ title: 'Black Hoodie', product_type: 'Hoodies', qty: 1 }));
    s.eq('itemOf returning null falls back to the payload title', mi([li('Olive Cargo', 1)], { itemOf: () => null }).title, 'Olive Cargo');
    s.eq('title cut to 80, type cut to 40', mi([li('x'.repeat(200), 1)], { itemOf: (l) => ({ title: l.title, product_type: 'y'.repeat(90) }) }).title.length + ':' + mi([li('x', 1)], { itemOf: () => ({ product_type: 'y'.repeat(90) }) }).product_type.length, '80:40');
    s.eq('a bad quantity is 0, a string quantity is read', mi([li('a', 'nope')]).qty + ':' + mi([li('a', '3')]).qty, '0:3');
    s.ok('no line_items key (the narrow read), an empty list and a null first line: NO key, so nothing is ever wiped', !('main_item' in f.orderFulfilFields(order222794)) && !('main_item' in f.orderFulfilFields(Object.assign({}, order222794, { line_items: [] }))) && !('main_item' in f.orderFulfilFields(Object.assign({}, order222794, { line_items: [null] }))));
    s.ok('no customer field leaks into main_item', Object.keys(mi([li('a', 1, { customer: { email: 'x@y.z' }, properties: [{ name: 'n', value: 'v' }] })])).sort().join() === 'product_type,qty,title');
    s.eq('diff: same main_item with its keys in another order writes nothing (Firestore returns sorted keys)', J(f.diffFulfil({ main_item: { qty: 1, title: 'A', product_type: 'B' } }, { main_item: { title: 'A', product_type: 'B', qty: 1 } })), '{}');
    s.ok('diff: a missing main_item is written, a changed one too', 'main_item' in f.diffFulfil({ order_number: 1 }, { main_item: { title: 'A', product_type: '', qty: 1 } }) && 'main_item' in f.diffFulfil({ main_item: { title: 'A', product_type: '', qty: 1 } }, { main_item: { title: 'B', product_type: '', qty: 1 } })); }
  s.eq('diff: same list twice writes nothing', J(f.diffFulfil({ payment_gateway_names: ['Bank Deposit'] }, { payment_gateway_names: ['Bank Deposit'] })), '{}');
  s.ok('diff: a missing field is written', 'payment_gateway_names' in f.diffFulfil({ order_number: 1 }, { payment_gateway_names: ['Bank Deposit'] }));

  s.section('events and the delivered / cancelled cases');
  const withEv = f.orderFulfilFields(Object.assign({}, order222794, { fulfillments: [bridge({ events: eventRows })] }));
  s.eq('events mapped, sorted, small', J(withEv.fulfillments[0].events.map(e => e.status)), J(['confirmed', 'carrier_picked_up', 'in_transit', 'out_for_delivery']));
  s.eq('an event keeps only status and time', J(Object.keys(withEv.fulfillments[0].events[0]).sort()), J(['at', 'status']));
  s.eq('no delivered event: still open', withEv.fulfil_open, true);
  const deliv = f.orderFulfilFields(Object.assign({}, order222794, { fulfillments: [bridge({ shipment_status: 'delivered' })] }));
  s.eq('delivered shipment status closes it', deliv.fulfil_open, false);
  const delEv = f.orderFulfilFields(Object.assign({}, order222794, { fulfillments: [bridge({ events: eventRows.concat([{ status: 'delivered', happened_at: '2026-12-23T12:00:00+05:00' }]) })] }));
  s.eq('a delivered event closes it', delEv.fulfil_open, false);
  const o223822 = { id: 5550002, order_number: 223822, name: '#223822', created_at: '2026-12-20T10:00:00+05:00', tags: '', fulfillments: [bridge({ id: 77, status: 'cancelled', shipment_status: null }), { id: 78, status: 'success', tracking_company: 'PostEx', tracking_number: 'PX7730412251', tracking_url: '', shipment_status: null, created_at: '2026-12-21T09:00:00+05:00', updated_at: '2026-12-21T09:00:00+05:00' }] };
  const c = f.orderFulfilFields(o223822);
  s.eq('#223822: both fulfilments are stored with their status (the app hides the cancelled one)', c.fulfillments.map(x => x.status).join(','), 'cancelled,success');
  s.eq('#223822: the live one keeps the order open', c.fulfil_open, true);
  s.eq('a cancelled order is never open', f.orderFulfilFields(Object.assign({}, order222794, { cancelled_at: '2026-12-22T10:00:00+05:00' })).fulfil_open, false);
  s.eq('only cancelled fulfilments: not open', f.orderFulfilFields({ id: 1, tags: '', fulfillments: [bridge({ status: 'cancelled' })] }).fulfil_open, false);
  s.eq('events fetched earlier are kept when a later payload has none', f.orderFulfilFields(order222794, withEv.fulfillments).fulfillments[0].events.length, 4);
  s.eq('events from the payload replace the kept ones', f.orderFulfilFields(Object.assign({}, order222794, { fulfillments: [bridge({ events: [{ status: 'delivered', happened_at: '2026-12-24T10:00:00+05:00' }] })] }), withEv.fulfillments).fulfillments[0].events.length, 1);
  s.eq('no fulfilments = empty list', J(f.orderFulfilFields({ id: 1, name: '#1', tags: '' }).fulfillments), '[]');

  s.section('exchange (EX) orders');
  const ex = f.orderFulfilFields({ id: 5550003, order_number: 224118, name: 'EX224118', tags: 'Exchange_order, Return_Prime, Associated order:#48102', note: 'free text with a phone 0300', fulfillments: [] });
  s.eq('EX name', ex.name, 'EX224118');
  s.eq('exchange_of parsed from the tag', ex.exchange_of, '#48102');
  s.eq('tags kept', ex.tags.length, 3);
  s.ok('the free-text note is not stored', !/phone|0300/.test(J(ex)));
  s.eq('tag variants parse', [f.exchangeOf(['associated order: 48102']), f.exchangeOf(['Associated order:#48102 ']), f.exchangeOf(['other'])].join('|'), '#48102|#48102|');

  s.section('diff: empty counts as missing so nothing is rewritten for nothing');
  const empty = f.orderFulfilFields({ id: 1, tags: '', name: '', fulfillments: [] });
  s.eq('a doc that never had the fields and has nothing to say: no write', J(f.diffFulfil({ order_number: 1 }, empty)), '{}');
  s.eq('same data twice: no write', J(f.diffFulfil(Object.assign({}, m), m)), '{}');
  s.ok('a changed shipment status is a write', 'fulfillments' in f.diffFulfil(Object.assign({}, m), f.orderFulfilFields(Object.assign({}, order222794, { fulfillments: [bridge({ shipment_status: 'out_for_delivery' })] }))));
  s.ok('a fulfilment that vanished is written as empty', 'fulfillments' in f.diffFulfil(Object.assign({}, m), empty));

  s.section('open-order refresh pass: GET only, reads Shopify, writes Firestore');
  const writes = [], calls = [];
  const docs = { '5550001': Object.assign({ order_number: 222794 }, m), '5550002': Object.assign({ order_number: 223822 }, c), '5550009': Object.assign({ order_number: 1 }, f.orderFulfilFields({ id: 9, tags: '', fulfillments: [bridge({ id: 5, order_id: 9 })] })) };
  const db = {
    collection: () => ({ where: (fld, op, v) => { if (fld !== 'fulfil_open' || op !== '==' || v !== true) throw new Error('unexpected query'); return { limit: () => ({ async get() { return { forEach: fn => Object.keys(docs).forEach(id => fn({ id, data: () => docs[id] })) }; } }) }; }, doc: id => ({ path: 'shopify_orders/' + id }) }),
    bulkWriter: () => ({ update: (r, d) => writes.push([r.path, d]), async close() {} })
  };
  const shopifyOrders = [
    Object.assign({}, order222794, { fulfillments: [bridge({ shipment_status: 'out_for_delivery' })] }),
    o223822,
    { id: 5550009, order_number: 1, name: '#1', tags: '', fulfillments: [bridge({ id: 5, order_id: 9, shipment_status: 'delivered' })] }
  ];
  const fetchFn = async (url, opts) => {
    calls.push([url, opts]);
    if (opts && opts.method && opts.method !== 'GET') throw new Error('NON-GET to Shopify');
    if (/\/orders\.json\?/.test(url)) return { ok: true, status: 200, async json() { return { orders: shopifyOrders }; } };
    const mm = /\/orders\/(\d+)\/fulfillments\/(\d+)\/events\.json$/.exec(url);
    if (mm) return { ok: true, status: 200, async json() { return { fulfillment_events: mm[2] === '9001' ? eventRows : [] }; } };
    throw new Error('unexpected url ' + url);
  };
  const out = await f.refreshOpenFulfilments({ db, token: 't', store: 'x.myshopify.com', apiVersion: '2026-04', fetchFn, ts: 'TS' });
  s.eq('three open orders were selected', out.open_seen, 3);
  s.eq('one list call, narrow fields, ids given', calls.filter(c => /orders\.json/.test(c[0])).length + ':' + /fields=id,name,tags,cancelled_at,fulfillments/.test(calls[0][0]) + ':' + /ids=5550001,5550002,5550009/.test(calls[0][0]), '1:true:true');
  s.ok('every call is a plain GET with only the access-token header', calls.every(c => !c[1].method && Object.keys(c[1].headers).join() === 'X-Shopify-Access-Token'));
  s.eq('events were requested for the live undelivered Bridge parcel only (not cancelled, not PostEx, not delivered)', calls.filter(c => /events\.json/.test(c[0])).map(c => c[0].split('/orders/')[1]).join(','), '5550001/fulfillments/9001/events.json');
  s.eq('two documents changed (the Bridge one gained events, the delivered one closed)', out.open_changed, 2);
  const w1 = writes.filter(w => w[0] === 'shopify_orders/5550001')[0];
  s.eq('events written for #222794', w1 && w1[1].fulfillments[0].events.length, 4);
  s.eq('the delivered order is closed', J(writes.filter(w => w[0] === 'shopify_orders/5550009')[0][1].fulfil_open), 'false');
  s.ok('every write carries fulfil_synced_at and only the additive fields', writes.every(w => w[1].fulfil_synced_at === 'TS' && Object.keys(w[1]).every(k => ['name', 'tags', 'exchange_of', 'fulfillments', 'fulfil_open', 'fulfil_synced_at', 'payment_gateway_names', 'main_item'].indexOf(k) > -1)));
  const w2 = [];
  const before = calls.length;
  const out2 = await f.refreshOpenFulfilments({ db: Object.assign({}, db, { bulkWriter: () => ({ update: (r, d) => w2.push([r, d]), async close() {} }) }), token: 't', store: 'x', apiVersion: '2026-04', fetchFn, ts: 'TS', maxEventCalls: 0, leftMs: () => 1 });
  s.eq('out of time budget: stops before any Shopify call', out2.stopped + ':' + (calls.length - before), 'time_budget:0');
  const out3 = await f.refreshOpenFulfilments({ db, token: 't', store: 'x', apiVersion: '2026-04', fetchFn: async () => ({ ok: false, status: 429 }), ts: 'TS' });
  s.eq('a Shopify error stops the pass without throwing', out3.stopped, 'shopify_429');

  return s;
};
