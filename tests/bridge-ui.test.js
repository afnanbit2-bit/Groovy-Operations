/* Bridge courier front end (js/bridge.js): the pure helpers, the allow-list, the refusal wording, the wiring and the source guards.
   Plain node. Proves LOGIC and wiring; it does not prove how anything looks (tests/e2e/bridge.e2e.js walks the screens in Chromium
   against stubs) and nothing here talks to a real Bridge, a real function or real Firestore.
     1 ALLOW-LIST   who sees the screens; same five people as BRIDGE_USERS on the server
     2 FACTS/FORM   COD rule (paid 0, part paid unknown), pieces, validation, the body sent to bridge-book
     3 REFUSALS     every server refusal code has plain words; HTTP fallbacks; no em dashes
     4 PING VIEW    Connected / Stand-in / Not configured / Unknown
     5 TABLE        summary tiles, filters, rows (returns shown), time text in Pakistan time
     6 WIRING       script tag, precache, version bump, hooks marked, no window handlers, no secrets, prefixed names */
'use strict';
const fs = require('fs');
const path = require('path');
const { suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const brg = require(path.join(ROOT, 'js', 'bridge.js'));
const core = require(path.join(ROOT, 'netlify', 'lib', 'bridge-core.js'));

module.exports = async function () {
  const s = suite('bridge-ui');

  s.section('1 allow-list');
  ['afnan', 'ammar', 'mustafa', 'umair', 'sami'].forEach(u => s.ok(u + ' sees Bridge', brg.brgCanBook(u)));
  ['faizan', 'haris', 'arfat', 'claude', '', null, undefined, 'AFNANX'].forEach(u => s.ok(String(u) + ' does not', !brg.brgCanBook(u === undefined ? 'zzz' : u)));
  s.ok('case and spaces are tolerated', brg.brgCanBook(' Mustafa '));
  s.ok('QA is never a booker, even as a bare name or a qa session', !brg.brgCanBook('claude') && (() => { global.session = { u: 'afnan', qa: true }; try { return !brg.brgCanBook(); } finally { delete global.session; } })());
  s.section('1b look-only (QA test login, 29 Dec 2026)');
  {
    const asQa = fn => { global.session = { u: 'claude', role: 'qa', qa: true }; global.qaCanLook = () => true; try { return fn(); } finally { delete global.session; delete global.qaCanLook; } };
    const asUser = (u, fn) => { global.session = { u }; global.qaCanLook = () => false; try { return fn(); } finally { delete global.session; delete global.qaCanLook; } };
    s.ok('QA: brgCanLook true, brgCanBook false, brgLookOnly true', asQa(() => brg.brgCanLook() === true && brg.brgCanBook() === false && brg.brgLookOnly() === true));
    s.ok('a booker: brgCanLook true, brgLookOnly false', asUser('mustafa', () => brg.brgCanLook() === true && brg.brgLookOnly() === false));
    s.ok('a store login: brgCanLook false', asUser('faizan', () => brg.brgCanLook() === false && brg.brgLookOnly() === false));
    s.ok('no session and no qaCanLook: brgCanLook false', brg.brgCanLook() === false);
  }
  s.eq('same people as BRIDGE_USERS on the server', JSON.stringify(brg.BRG_USERS.map(u => u + '@groovy.op')), JSON.stringify(core.BRIDGE_USERS));

  s.section('2 facts and form');
  const model = { id: '9001', name: '#6482', number: '6482', cancelledMs: null };
  const lines = [{ quantity: 2, refunded_quantity: 0 }, { quantity: 1, refunded_quantity: 1 }];
  const f1 = brg.brgOrderFacts(model, { total_price: 4850, financial_status: 'pending' }, lines);
  s.eq('COD is the stored total when unpaid', f1.cod, 4850);
  s.eq('pieces net of refunds', f1.pieces, 2);
  s.eq('order key has no #', f1.key, '6482');
  s.eq('paid order: COD is 0', brg.brgOrderFacts(model, { total_price: 4850, financial_status: 'paid' }, lines).cod, 0);
  const pp = brg.brgOrderFacts(model, { total_price: 4850, financial_status: 'partially_paid' }, lines);
  s.ok('part paid: COD unknown and flagged', pp.cod === null && pp.partPaid);
  s.eq('no total stored: COD unknown', brg.brgOrderFacts(model, {}, lines).cod, null);
  s.ok('cancelled order flagged', brg.brgOrderFacts(model, { total_price: 1, cancelled_at: '2026-12-01' }, []).cancelled);
  s.eq('EX order key', brg.brgOrderFacts({ id: '5', name: 'EX224118' }, {}, []).key, 'EX224118');

  const good = { cityId: '2', cityName: 'Lahore', weight: '0.5', cod: '4850', pieces: '2', open: true, name: 'A Customer', phone: '0300 1234567', address: 'House 1', note: 'Call first' };
  const b = brg.brgBuildBook(good, f1);
  s.ok('valid form builds a body', !!b.body && !b.errors);
  s.eq('body: orderId from the order', b.body.orderId, '9001');
  s.eq('body: cod is a number', b.body.cod, 4850);
  s.eq('body: city id and name', b.body.cityId + '/' + b.body.cityName, '2/Lahore');
  s.eq('body: pieces and weight', b.body.pieces + '/' + b.body.weight, '2/0.5');
  s.eq('body: consignee', JSON.stringify(b.body.consignee), JSON.stringify({ name: 'A Customer', phone: '0300 1234567', address: 'House 1' }));
  s.ok('body: open parcel goes through as the openParcel flag only; remarks are just the rider note', b.body.remarks === 'Call first' && b.body.openParcel === true && !/OPEN PARCEL/i.test(JSON.stringify(b.body)));
  s.ok('body: toggle off sends openParcel false and an empty note stays empty', (() => { const x = brg.brgBuildBook(Object.assign({}, good, { open: false, note: '' }), f1).body; return x.remarks === '' && x.openParcel === false; })());
  s.eq('facts: details list SKU x net quantity', brg.brgOrderFacts(model, { total_price: 1 }, [{ sku: 'KT-1', quantity: 2 }, { sku: 'KT-2', quantity: 1, refunded_quantity: 1 }, { quantity: 1 }]).details, 'KT-1 x2');
  s.eq('body: details passed from the facts', brg.brgBuildBook(good, Object.assign({}, f1, { details: 'KT-1 x2' })).body.details, 'KT-1 x2');
  s.ok('body never carries the token or a mode', !('idToken' in b.body) && !('mode' in b.body) && !('expectMode' in b.body));
  const bad = brg.brgBuildBook({ weight: '0', cod: '', pieces: '0', name: '', phone: '123', address: '' }, f1);
  s.ok('bad form: no body, 6+ plain errors', !bad.body && bad.errors.length >= 6, JSON.stringify(bad.errors));
  s.ok('COD 0 is allowed (paid order)', !!brg.brgBuildBook(Object.assign({}, good, { cod: '0' }), f1).body);
  s.ok('negative COD refused', !brg.brgBuildBook(Object.assign({}, good, { cod: '-5' }), f1).body);
  s.ok('no Shopify id: refused', !brg.brgBuildBook(good, Object.assign({}, f1, { orderId: '' })).body);
  s.eq('rupees format', brg.brgFmtRs(4850), 'Rs 4,850');
  s.eq('rupees format 0', brg.brgFmtRs(0), 'Rs 0');
  s.eq('rupees format million', brg.brgFmtRs(1234567), 'Rs 1,234,567');

  s.section('3 refusals in plain words');
  const codes = ['other_courier', 'tu_still_booking', 'no_bridge_id', 'cod_mismatch', 'check_needed', 'courier_check_failed', 'already_booked', 'order_cancelled', 'cod_unknown', 'not_configured', 'too_late', 'status_unconfirmed', 'bridge_refused', 'label_unreadable'];
  codes.forEach(c => s.ok(c + ' has text', typeof brg.BRG_MSG[c] === 'string' && brg.BRG_MSG[c].length > 20));
  const e403 = brg.brgErrorText({ ok: false, status: 403, data: { error: 'You are not allowed to use Bridge.' } });
  s.ok('403: not allowed', /not allowed to use Bridge/.test(e403.text));
  s.ok('401: sign in again', /Sign in again/.test(brg.brgErrorText({ status: 401, data: { error: 'x' } }).text));
  s.ok('network: warns against booking twice', /do not book again/i.test(brg.brgErrorText({ status: 0, code: 'network', data: {} }).text));
  s.ok('500: check the parcel', /Check the parcel/.test(brg.brgErrorText({ status: 500, data: { error: 'x' } }).text));
  const oc = brg.brgErrorText({ status: 409, data: { code: 'other_courier', message: 'This order already has a parcel with a courier (PostEx parcel PX1).' } });
  s.ok('other_courier: our words plus the server detail', /Another courier/.test(oc.text) && /PostEx parcel PX1/.test(oc.detail));
  s.eq('cod_mismatch carries no detail', brg.brgErrorText({ status: 409, data: { code: 'cod_mismatch', message: 'x' } }).detail, '');
  s.ok('unknown code with a message shows the message', brg.brgErrorText({ status: 409, data: { code: 'zzz', message: 'Odd thing.' } }).text === 'Odd thing.');
  s.ok('no em dashes in any user text', !/\u2014/.test(Object.values(brg.BRG_MSG).join('') + read('js/bridge.js')));

  s.section('4 ping view');
  const v = d => brg.brgPingView({ ok: true, status: 200, data: d }, 0);
  s.eq('live + creds = connected', v({ bookingLive: true, credsConfigured: true }).status, 'connected');
  s.eq('test + creds = stand-in', v({ bookingLive: false, credsConfigured: true }).status, 'standin');
  s.eq('no creds = not configured (even in stand-in)', v({ bookingLive: false, credsConfigured: false, ok: false }).status, 'none');
  s.eq('live without creds = not configured', v({ bookingLive: true, credsConfigured: false }).status, 'none');
  s.eq('unreadable answer = unknown', brg.brgPingView({ ok: false, status: 502, data: { error: 'x' } }, 0).status, 'unknown');
  s.eq('a 404 (function not deployed) = unknown', brg.brgPingView({ ok: false, status: 404, data: {} }, 0).mode, 'unknown');
  s.eq('last sync from an object', v({ bookingLive: false, credsConfigured: true, lastSync: { at: 1700000000000 } }).lastSync, 1700000000000);
  s.eq('last sync falls back to the parcels', brg.brgPingView({ ok: true, status: 200, data: { bookingLive: false } }, 55).lastSync, 55);
  s.eq('booking switch read from live flag', v({ bookingLive: false }).bookingLive, false);
  s.eq('missing switch is null, never guessed', v({ credsConfigured: true }).bookingLive, null);
  s.eq('banner: stand-in is the yellow one', brg.brgModeBanner('standin').cls, 'standin');
  s.ok('banner: live says a real parcel', /real parcel/.test(brg.brgModeBanner('live').title));
  s.ok('banner: unknown warns', /could not be checked/.test(brg.brgModeBanner('unknown').title));

  s.section('5 parcel table');
  const DAY = 86400000, NOW = Date.UTC(2026, 11, 26, 11, 30);   // 26 Dec 16:30 PKT
  const docs = [
    { orderNumber: '6482', stage: 'booked', mode: 'test', cod: 4850, trackingNumber: 'TEST-6482-a', bookedAt: NOW - 3600000, lastSyncAt: NOW - 3600000 },
    { orderNumber: '6479', stage: 'transit', mode: 'test', cod: 2300, bookedAt: NOW - DAY },
    { orderNumber: '6471', stage: 'delivered', mode: 'test', cod: 6100, bookedAt: NOW - 2 * DAY },
    { orderNumber: '6466', stage: 'returned', mode: 'test', cod: 3450, bookedAt: NOW - 3 * DAY },
    { orderNumber: '6460', stage: 'cancelled', mode: 'test', cod: 1900, bookedAt: NOW - 4 * DAY },
    { orderNumber: '6455', stage: 'ofr', mode: 'test', cod: 100, bookedAt: NOW - 5 * DAY },
    { orderNumber: '6450', stage: 'check_needed', mode: 'live', cod: 700, bookedAt: NOW - 6 * DAY },
    { orderNumber: '6440', stage: 'something_new', mode: 'live', cod: 50, bookedAt: NOW - 7 * DAY },
  ];
  const rows = brg.brgRows(docs.map((d, i) => ({ id: 'd' + i, data: () => d })).reverse());
  s.eq('rows newest first', rows[0].orderNumber, '6482');
  const sm = brg.brgSummary(rows);
  s.eq('total', sm.total, 8);
  s.eq('moving = booked + transit', sm.moving, 2);
  s.eq('returned tile counts returned and out for return', sm.returned, 2);
  s.eq('delivered', sm.delivered, 1);
  s.eq('check needed counted', sm.needsCheck, 1);
  s.eq('an unmapped stage lands in unknown, never lost', sm.counts.unknown, 1);
  s.eq('COD still with moving parcels', sm.codMoving, 7150);
  s.eq('filter returns', brg.brgFilterParcels(rows, 'returns').length, 2);
  s.eq('filter moving', brg.brgFilterParcels(rows, 'moving').length, 2);
  s.eq('filter all', brg.brgFilterParcels(rows, 'all').length, 8);
  s.eq('filter check', brg.brgFilterParcels(rows, 'check').length, 1);
  s.ok('stage chips: delivered green, returned red, booked yellow, cancelled grey', brg.brgStage('delivered').cls === 'g' && brg.brgStage('returned').cls === 'r' && brg.brgStage('booked').cls === 'y' && brg.brgStage('cancelled').cls === 'n');
  s.ok('every server stage has a row in the table', ['unbooked', 'booked', 'warehouse', 'transit', 'ofd', 'attempted', 'delivered', 'ofr', 'returned', 'cancelled', 'unknown'].every(k => brg.BRG_STAGES.some(x => x.key === k)) && core.BRG_STAGES.every(k => brg.BRG_STAGES.some(x => x.key === k)));
  s.eq('cancel rule matches the server', JSON.stringify(brg.BRG_CANCELABLE), JSON.stringify(core.CANCELABLE));
  s.eq('time today', brg.brgFmtWhen(NOW - 3600000, NOW), '3:30 PM');
  s.eq('time today with word', brg.brgFmtWhen(NOW - 3600000, NOW, { withToday: true }), 'Today, 3:30 PM');
  s.eq('time earlier day', brg.brgFmtWhen(NOW - 2 * DAY, NOW), '24 Dec');
  s.eq('time earlier day with clock', brg.brgFmtWhen(NOW - 2 * DAY, NOW, { withTime: true }), '24 Dec, 4:30 PM');
  s.eq('no time = Never', brg.brgFmtWhen(0, NOW), 'Never');
  s.eq('who from email', brg.brgWho('mustafa@groovy.op'), 'Mustafa');

  s.section('6 wiring and source guards');
  const src = read('js/bridge.js'), idx = read('index.html'), sw = read('sw.js'), ful = read('js/fulfillment.js'), olk = read('js/order-lookup.js');
  s.ok('script tag in index.html', /<script src="\/js\/bridge\.js\?v=[^"]+"><\/script>/.test(idx));
  s.ok('loaded after order-lookup.js', idx.indexOf('/js/order-lookup.js') < idx.indexOf('/js/bridge.js'));
  s.ok('precached in sw.js', /'\/js\/bridge\.js'/.test(sw));
  s.ok('three hooks in order-lookup.js, each marked', (olk.match(/bridge hook/g) || []).length >= 3 && /brgPanelHtml/.test(olk) && /brgPanelMount/.test(olk));
  s.ok('hooks in fulfillment.js are marked and typeof-guarded', (ful.match(/bridge hook/g) || []).length >= 2 && /typeof brgCanSee==='function'/.test(ful) && /typeof brgScheduleConnectionCard==='function'/.test(ful) && /typeof brgMountHtml==='function'/.test(ful));
  s.ok('the connection card is one function taking a container', /async function brgRenderConnectionCard\(containerEl\)/.test(src));
  s.ok('no window.X handler (events are delegated)', !/window\.[A-Za-z_$]+\s*=/.test(src) && !/onclick=/.test(src));
  const tops = []; src.split('\n').forEach(l => { const m = /^(?:async )?(?:function|const|let|var|class) +([A-Za-z_$][\w$]*)/.exec(l); if (m) tops.push(m[1]); });
  s.ok('every top-level name is prefixed brg / _brg / BRG_', tops.length > 30 && tops.every(n => /^(brg|_brg|BRG_)/.test(n)), tops.filter(n => !/^(brg|_brg|BRG_)/.test(n)).join(','));
  s.ok('no credentials in the client file', !/BRIDGE_API_TOKEN|BRIDGE_CLIENT_ID|api[_-]?key|Bearer /i.test(src.replace(/BRIDGE_BOOKING_LIVE|BRIDGE_SYNC_WRITE/g, '')));
  s.ok('calls only the bridge-* functions', (src.match(/_brgCall\('([a-z-]+)'/g) || []).every(m => /bridge-(book|cancel|label|cities|ping|advise)'/.test(m)));
  s.ok('the ID token goes in the JSON body like admin-* calls', /Object\.assign\(\{\}, body \|\| \{\}, \{ idToken \}\)/.test(src));
  s.ok('the portal link is the dashboard', brg.BRG_PORTAL === 'https://beta.bridgecourier.com/dashboard' && /rel="noopener noreferrer"/.test(src));
  s.ok('confirm step shows the COD amount and needs a tick', /The amount above is correct/.test(src) && /brg-codbig/.test(src));
  s.ok('no blue or green info banner classes', !/info-banner|alert-info|alert-success/.test(src));
  s.ok('every visibility gate uses brgCanLook; booking paths keep brgCanBook', /const brgCanSee = \(\) => brgCanLook\(\)/.test(src) && /function brgPanelHtml\(r, a\) \{\n  if \(!brgCanLook\(\)/.test(src) && /function brgMountHtml\(\) \{ return brgCanLook\(\)/.test(src) && /if \(!containerEl \|\| !brgCanLook\(\)\) return;/.test(src));
  s.ok('_brgCall refuses before any fetch unless brgCanBook (look only makes zero function calls)', /async function _brgCall\(fn, body\) \{\n  if \(!brgCanBook\(\)\) return/.test(src) && /async function _brgLoadInfo\(force\) \{\n  if \(!brgCanBook\(\)\) return null;/.test(src));
  s.ok('the rule lets QA read bridge_parcels and nothing writes', /match \/bridge_parcels\/\{doc\} \{ allow read: if isQaRead\(\) \|\| \(signedIn\(\) && userEmail\(\) in \[[^\]]+\]\) \|\| hasRole\('own,opm,ffl,csl'\); allow write: if false; \}/.test(read('firestore.rules')));
  const ver = Number(/const CACHE_VERSION = 'v(\d+)'/.exec(sw)[1]);
  s.ok('CACHE_VERSION bumped past origin/main (v585)', ver >= 586, 'v' + ver);
  return s;
};
