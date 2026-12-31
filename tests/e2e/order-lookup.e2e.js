#!/usr/bin/env node
/* tests/e2e/order-lookup.e2e.js: walks the Support order lookup in real Chromium (Playwright) against the REAL index.html and
   scripts, with Firebase swapped for tests/smoke-board.js's in-memory Firestore (STUB) seeded with fixture orders.
     node tests/e2e/order-lookup.e2e.js [outDir]          (outDir default /tmp/olk-shots)
   WHAT IS STUBBED: Firebase Auth and Firestore (in-memory, no rules, no network); the page clock (pinned to Wed 23 Dec 2026
   12:00 PKT); the session (set directly, no login form); the OLK_ROLLOUT flag is flipped to true for the "support" runs so the
   CSR lead sees the screen. Data is made up from the approved mockup. It proves the page renders and behaves; it proves nothing
   about live data, the live rules, Shopify or PostEx. Not part of tests/run.js (needs Playwright and Chromium). */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', '..');
const sb = require(path.join(ROOT, 'tests', 'smoke-board.js'));
const OUT = process.argv[2] || '/tmp/olk-shots';
const OUT_BIG = process.argv[3] || OUT;     // screenshots of the 9,000-order run
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(OUT_BIG, { recursive: true });

/* ---------- fixture data (times are PKT) ---------- */
const NOW_UTC = Date.UTC(2026, 11, 23, 7, 0, 0);   // Wed 23 Dec 2026 12:00 PKT
const t = (d, h, m) => '2026-12-' + String(d).padStart(2, '0') + 'T' + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':00+05:00';
const naive = (d, h, m) => t(d, h, m).slice(0, 19);
const oid = n => String(9000000 + n);
const bridge = (id, o) => Object.assign({ id: String(id), status: 'success', shipment_status: '', tracking_company: 'Bridge', tracking_number: 'BR-' + id, tracking_url: 'https://client.bridgecourier.com/track/BR-' + id, created_at: t(22, 12, 5), updated_at: t(22, 12, 5), events: [] }, o);
const orders = {}, lines = {}, px = {};
function order(n, name, placed, extra) {
  orders[oid(n)] = Object.assign({ order_number: n, name, created_at: placed, cancelled_at: null, fulfillment_status: null, tags: [], exchange_of: '', fulfillments: [], fulfil_open: false }, extra || {});
}
function line(n, sku, q) { lines[oid(n) + '_' + sku] = { order_id: Number(oid(n)), sku, quantity: q, refunded_quantity: 0, product_title: sku }; }
function pxdoc(cn, ref, extra) { px[cn] = Object.assign({ trackingNumber: cn, orderRefNumber: ref, statusCategory: 'in_transit', status: 'Booked', transactionDate: naive(22, 14, 5), orderPickupDate: null, orderDeliveryDate: null, orderDetail: '' }, extra); }

order(48213, '#48213', t(22, 11, 20)); line(48213, 'GRV-TEE-BLK-M', 2); line(48213, 'GRV-HOOD-ASH-L', 1);
pxdoc('PX7730412251', '#48213_1', { status: 'Picked', orderPickupDate: naive(23, 10, 40), orderDetail: 'GRV-TEE-BLK-M x2' });
pxdoc('PX7730412252', '#48213_2', { status: 'Picked', orderPickupDate: naive(23, 10, 40), orderDetail: 'GRV-HOOD-ASH-L x1' });
order(48190, '#48190', t(21, 16, 45), { fulfillments: [bridge(55120934, { shipment_status: 'in_transit', events: [{ status: 'confirmed', at: t(22, 9, 30) }, { status: 'carrier_picked_up', at: t(22, 17, 10) }, { status: 'in_transit', at: t(23, 6, 40) }] })] }); line(48190, 'GRV-CARGO-OLV-32', 1);
order(48222, '#48222', t(22, 10, 40), { fulfillment_status: 'fulfilled', fulfillments: [bridge(55121877, {})] }); line(48222, 'GRV-TEE-OLV-M', 1); line(48222, 'GRV-CAP-BLK-OS', 1);
order(224118, 'EX224118', t(22, 15, 10), { tags: ['Exchange_order', 'Return_Prime', 'Associated order:#48102'], exchange_of: '#48102', fulfillment_status: 'fulfilled' }); line(224118, 'GRV-TEE-WHT-L', 1);
pxdoc('PX7730418890', 'EX224118', { transactionDate: naive(23, 8, 50) });
order(48251, '#48251', t(22, 10, 5), { fulfillments: [bridge(77, { status: 'cancelled' })] }); line(48251, 'GRV-TEE-BLK-S', 3);
pxdoc('PX7730419304', '#48251', { transactionDate: naive(23, 9, 20) });
order(48207, '#48207', t(19, 13, 5)); line(48207, 'GRV-JKT-BLK-L', 1); line(48207, 'GRV-CAP-BLK-OS', 1);
order(48263, '#48263', t(23, 9, 15)); line(48263, 'GRV-TEE-BLK-S', 3);
order(48102, '#48102', t(17, 12, 30)); line(48102, 'GRV-HOOD-BLK-M', 1);
pxdoc('PX7729981102', '#48102', { statusCategory: 'delivered', status: 'Delivered', transactionDate: naive(17, 15, 0), orderPickupDate: naive(18, 11, 15), orderDeliveryDate: naive(19, 16, 20) });
order(48076, '#48076', t(14, 10, 0), { fulfillments: [bridge(54990021, { shipment_status: 'returned', events: [{ status: 'carrier_picked_up', at: t(15, 11, 0) }, { status: 'in_transit', at: t(15, 18, 20) }, { status: 'delivered', at: t(16, 13, 45) }, { status: 'returned', at: t(21, 12, 30) }] })] }); line(48076, 'GRV-JKT-BLK-M', 1);
order(48229, '#48229', t(21, 12, 15), { cancelled_at: t(21, 17, 30) }); line(48229, 'GRV-TEE-WHT-M', 2);
// the late list: [number, placed, parcel kind]
const LATE = [[48007, t(15, 10, 20), 'px-transit'], [48044, t(16, 9, 30), 'none'], [48031, t(16, 15, 40), 'none'], [48088, t(17, 11, 0), 'px-booked'], [48060, t(17, 16, 5), 'br-picked'],
  [48119, t(18, 10, 10), 'none'], [48133, t(18, 17, 30), 'px-ofd'], [48162, t(19, 9, 45), 'none'], [48226, t(21, 12, 0), 'br-booked'], [48238, t(21, 9, 50), 'px-booked']];
LATE.forEach(([n, placed, k]) => {
  order(n, '#' + n, placed);
  const ref = '#' + n;
  if (k === 'px-transit') pxdoc('PXL' + n, ref, { status: 'En-Route', orderPickupDate: naive(16, 15, 0) });
  if (k === 'px-booked') pxdoc('PXL' + n, ref, {});
  if (k === 'px-ofd') pxdoc('PXL' + n, ref, { status: 'Out For Delivery', orderPickupDate: naive(19, 15, 0) });
  if (k === 'br-picked') orders[oid(n)].fulfillments = [bridge(n, { events: [{ status: 'carrier_picked_up', at: t(18, 9, 0) }] })];
  if (k === 'br-booked') orders[oid(n)].fulfillments = [bridge(n, {})];
});
// items check: a swapped parcel (flag), a quantity-only difference (no flag), unparsable PostEx text (no flag), an EX order with another item (flag)
order(48301, '#48301', t(15, 12, 0)); line(48301, 'GRV-TEE-BLK-M', 1); line(48301, 'GRV-HOOD-ASH-L', 1);
pxdoc('PXS48301', '#48301', { orderDetail: 'Cap | Black (GRV-CAP-BLK-OS), Qty=1, Hoodie | Ash / L (GRV-HOOD-ASH-L), Qty=1' });
order(48302, '#48302', t(15, 13, 0)); line(48302, 'GRV-TEE-BLK-M', 3); pxdoc('PXS48302', '#48302', { orderDetail: 'GRV-TEE-BLK-M x1' });
order(48303, '#48303', t(15, 14, 0)); line(48303, 'GRV-TEE-BLK-M', 1); pxdoc('PXS48303', '#48303', { orderDetail: 'Classic Tee Black' });
order(220400, 'EX220400', t(19, 16, 0), { tags: ['Exchange_order'], exchange_of: '#48066' }); line(220400, 'GRV-TEE-WHT-L', 1); pxdoc('PXE220400', 'EX220400', { orderDetail: 'GRV-TEE-BLK-L x1' });
order(220377, 'EX220377', t(19, 15, 0), { tags: ['Exchange_order'], exchange_of: '#48071' }); pxdoc('PXE220377', 'EX220377', { status: 'Picked', orderPickupDate: naive(20, 10, 0) });
order(219845, 'EX219845', t(21, 10, 30), { tags: ['Exchange_order'], exchange_of: '#48055' }); pxdoc('PXE219845', 'EX219845', {});
// live shapes found in postex_orders / shopify_orders (Dec 2026):
// EX224278: an order not synced yet (NO name, no tags, no fulfillments) whose PostEx ref is exactly "EX224278", status Transferred (in_transit) with a pickup date
orders[oid(224278)] = { order_number: 224278, created_at: t(14, 10, 0), cancelled_at: null, fulfillment_status: 'fulfilled' };
pxdoc('PX22550870059437', 'EX224278', { status: 'Transferred', transactionDate: naive(14, 15, 0), orderPickupDate: naive(14, 20, 0) });
// #215862: two leftover Unbooked labels (pending) beside a delivered split "_2": Delivered, never late
order(215862, '#215862', t(10, 10, 0)); line(215862, 'GRV-TEE-BLK-M', 1);
pxdoc('PXU215862a', '#215862', { statusCategory: 'pending', status: 'Unbooked', transactionDate: naive(10, 12, 0) });
pxdoc('PXU215862b', '#215862', { statusCategory: 'pending', status: 'Unbooked', transactionDate: naive(11, 12, 0) });
pxdoc('PXD215862', '#215862_2', { statusCategory: 'delivered', status: 'Delivered', transactionDate: naive(11, 12, 5), orderPickupDate: naive(11, 18, 0), orderDeliveryDate: naive(13, 15, 0), orderDetail: 'GRV-TEE-BLK-M x1' });
// #223822: PostEx status "Transferred", category in_transit, pickup date set: In transit, not "Picked up"
order(223822, '#223822', t(22, 9, 0)); line(223822, 'GRV-TEE-BLK-M', 1);
pxdoc('PX28550870059417', '#223822', { status: 'Transferred', transactionDate: naive(22, 15, 13), orderPickupDate: naive(22, 20, 43), orderDetail: 'GRV-TEE-BLK-M x1' });
// #219220: Delivered, and the parcel text names another item: no "Different items sent" chip
order(219220, '#219220', t(9, 10, 0)); line(219220, 'GRV-TEE-BLK-M', 1);
pxdoc('PX22550870055114', '#219220', { statusCategory: 'delivered', status: 'Delivered', transactionDate: naive(10, 12, 0), orderPickupDate: naive(10, 20, 0), orderDeliveryDate: naive(12, 16, 0), orderDetail: 'GRV-CAP-BLK-OS x1' });
// #223717: only a lone Unbooked label: honestly Not booked (placed 18 Dec, so late)
order(223717, '#223717', t(18, 22, 22)); line(223717, 'GRV-TEE-BLK-M', 1);
pxdoc('PXU223717', '#223717', { statusCategory: 'pending', status: 'Unbooked', transactionDate: naive(23, 10, 0) });

/* ---------- the big window: ~9,000 Shopify orders and ~9,000 PostEx documents over the last 45 days (cap-fix run) ----------
   Orders #10000.. are spread evenly from 8 Nov 00:00 PKT (the window start) to 21 Dec. Almost all are delivered (PostEx or Bridge) or cancelled.
   OVERDUE_BULK are open with no courier booking, spread from the very OLDEST order of the window to the NEWEST third. #9999 is placed
   the evening before the window starts, is overdue too, and must NOT be on the list. */
const BIG_N = 9000, OVERDUE_BULK = [3, 1503, 3003, 4503, 6003, 7503];
function bigFixture() {
  const o = {}, l = {}, p = {};
  const stamp = min => { const d = new Date(Date.UTC(2026, 10, 8, 0, 0) - 5 * 3600000 + min * 60000); return d.toISOString().slice(0, 19) + '+00:00'; };
  const pkt = min => { const d = new Date(Date.UTC(2026, 10, 8, 0, 0) + min * 60000); return d.toISOString().slice(0, 19); };   // PKT wall clock, as postex stores it
  const pktOff = min => pkt(min) + '+05:00';
  const span = 43.5 * 1440;
  for (let i = 0; i < BIG_N; i++) {
    const n = 10000 + i, min = Math.floor(i * span / BIG_N), name = '#' + n;
    const base = { order_number: n, name, created_at: pktOff(min), cancelled_at: null, fulfillment_status: i % 3 ? 'fulfilled' : null, tags: [], exchange_of: '', fulfillments: [], fulfil_open: false };
    if (OVERDUE_BULK.indexOf(i) > -1) { o[oid(n)] = base; l[oid(n) + '_GRV-TEE-BLK-M'] = { order_id: Number(oid(n)), sku: 'GRV-TEE-BLK-M', quantity: 1, refunded_quantity: 0, product_title: 'x' }; continue; }
    if (i % 20 === 0) { base.cancelled_at = pktOff(min + 90); o[oid(n)] = base; continue; }
    if (i % 50 === 1) { base.fulfillments = [bridge(n, { shipment_status: 'delivered', events: [{ status: 'carrier_picked_up', at: pktOff(min + 600) }, { status: 'delivered', at: pktOff(min + 2000) }] })]; o[oid(n)] = base; continue; }
    o[oid(n)] = base;
    const deliv = { statusCategory: 'delivered', status: 'Delivered', transactionDate: pkt(min + 120), orderPickupDate: pkt(min + 700), orderDeliveryDate: pkt(min + 2400), orderDetail: '' };
    p['PXB' + n] = Object.assign({ trackingNumber: 'PXB' + n, orderRefNumber: name }, deliv);
    if (i % 25 === 0) p['PXB' + n + 'b'] = Object.assign({ trackingNumber: 'PXB' + n + 'b', orderRefNumber: name + '_2' }, deliv);
  }
  // fill to ~9,000 PostEx documents (splits and re-bookings of already delivered orders)
  for (let i = 2; Object.keys(p).length < 9000 && i < BIG_N; i += 7) { const n = 10000 + i, k = 'PXB' + n; if (p[k]) p[k + 'c'] = Object.assign({}, p[k], { trackingNumber: k + 'c', orderRefNumber: '#' + n + '_3' }); }
  o[oid(9999)] = { order_number: 9999, name: '#9999', created_at: '2026-11-07T21:00:00+05:00', cancelled_at: null, fulfillment_status: null, tags: [], exchange_of: '', fulfillments: [], fulfil_open: false };
  return { o, l, p };
}
let BIG = false, BIGDATA = null;

function seed() {
  if (BIG) { BIGDATA = BIGDATA || bigFixture(); }
  const holds = {
    '48207': { order: '48207', reason: 'Waiting stock', expectedDate: '2026-12-26', note: '', setBy: 'Umair', setAt: NOW_UTC - 3 * 3600000 },
    'EX219845': { order: 'EX219845', reason: 'Waiting stock', expectedDate: '2026-12-26', note: 'Fabric due Friday', setBy: 'Mustafa', setAt: NOW_UTC - 19 * 3600000 },
    '48133': { order: '48133', reason: 'Other', expectedDate: '2026-12-24', note: '', setBy: 'Mustafa', setAt: NOW_UTC - 24 * 3600000 },
    '48088': { order: '48088', reason: 'Address or confirmation', expectedDate: '2026-12-23', note: '', setBy: 'Umair', setAt: NOW_UTC - 48 * 3600000 }
  };
  return {
    shopify_orders: BIG ? Object.assign({}, orders, BIGDATA.o) : orders, shopify_line_items: BIG ? Object.assign({}, lines, BIGDATA.l) : lines, postex_orders: BIG ? Object.assign({}, px, BIGDATA.p) : px, order_holds: holds,
    postex_sync_meta: { last_run: { lastSuccessAt: Date.UTC(2026, 11, 23, 4, 0, 0), lastRun: NOW_UTC } },
    shopify_sync_meta: { order_sync: { last_success_at: '2026-12-23T04:20:00.000Z' } },
    hrm_policy_public: { leave: { leaveHolidays: [] } },
    user_profiles: {}
  };
}

/* ---------- page and server ---------- */
function CLOCKX(base) {
  var Real = Date, off = base - Real.now();
  function D() { if (!(this instanceof D)) return new Real(Real.now() + off).toString(); var a = [].slice.call(arguments); return a.length ? new (Function.prototype.bind.apply(Real, [null].concat(a)))() : new Real(Real.now() + off); }
  D.prototype = Real.prototype; D.now = function () { return Real.now() + off; }; D.UTC = Real.UTC; D.parse = Real.parse; window.Date = D;
}
function userDef(u) {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'auth.js'), 'utf8');
  const m = new RegExp("\\{u:'" + u + "',\\s*email:'([^']+)',\\s*name:'([^']+)',\\s*role:'([^']+)'[^}]*\\}").exec(src);
  if (!m) throw new Error('no user ' + u);
  return { u, email: m[1], name: m[2], role: m[3], uid: 'u-' + u, canPO: false, canFabric: false, stages: [] };
}
let ROLLOUT = false, WRITE_DENIED = false;
function appPage(u, theme) {
  const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/<script type="module">[\s\S]*?<\/script>/, '');
  const def = userDef(u);
  const pre = '<script>window.__SEED=' + JSON.stringify(seed()) + ';window.__UID=' + JSON.stringify(def.uid) + ';window.__EMAIL=' + JSON.stringify(def.email)
    + ';window.__SESSION=' + JSON.stringify(def) + ';try{localStorage.setItem("groovy-theme",' + JSON.stringify(theme) + ')}catch(e){}</script>'
    + '<script>(' + CLOCKX.toString() + ')(' + NOW_UTC + ');(' + sb.STUB.toString() + ')();'
    + 'window.__READS=[];(function(){var g=window.getDocs,d=window.getDoc,s=window.setDoc;'
    + 'window.getDocs=function(q){window.__READS.push(q.path);return g(q).then(function(r){return window.__PAGE(q,r);});};'
    + 'window.__PAGE=function(q,r){var lim=null,ob=null;(q.cons||[]).forEach(function(c){if(c.k==="limit")lim=c.x;if(c.k==="orderBy")ob=c;});'
    + 'if(q.path!=="shopify_orders"&&q.path!=="postex_orders"||!ob&&lim==null)return r;var rows=r.docs.map(function(d){return{d:d,k:ob?d.data()[ob.f]:null};});'
    + 'if(ob)rows.sort(function(a,b){return a.k<b.k?-1:a.k>b.k?1:a.d.id<b.d.id?-1:1;});if(lim!=null)rows=rows.slice(0,lim);var docs=rows.map(function(x){return x.d;});'
    + 'return{docs:docs,size:docs.length,empty:!docs.length,forEach:function(f){docs.forEach(f);},docChanges:function(){return docs.map(function(d){return{type:"added",doc:d};});}};};'
    + 'window.getDoc=function(r){window.__READS.push(r.col);return d(r);};'
    + (WRITE_DENIED ? 'window.setDoc=function(){var e=new Error("Missing or insufficient permissions.");e.code="permission-denied";return Promise.reject(e);};' : 'window.__WRITES=[];window.setDoc=function(r,x,o){window.__WRITES.push([r.path,x]);return s(r,x,o);};')
    + '})();'
    + 'window.fetch=function(u){var s=String(u);if(s.indexOf(":runQuery")>-1)return Promise.resolve({ok:false,status:501,headers:{get:function(){return null}},json:function(){return Promise.resolve([])},text:function(){return Promise.resolve("")}});var b=s.indexOf("firestore.googleapis")>-1?(s.indexOf(":runQuery")>-1?[]:{documents:[]}):{};return Promise.resolve({ok:true,status:200,headers:{get:function(){return null}},json:function(){return Promise.resolve(b)},text:function(){return Promise.resolve(JSON.stringify(b))}});};'
    + '</script>';
  return idx.replace('<head>', '<head>' + pre);
}
const TYPES = sb.TYPES;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__app') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(appPage(u.searchParams.get('u'), u.searchParams.get('theme') || 'light')); }
  const file = path.join(ROOT, decodeURIComponent(u.pathname).replace(/^\/+/, ''));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  let body = fs.readFileSync(file);
  if (u.pathname === '/js/order-lookup.js' && ROLLOUT) body = Buffer.from(String(body).replace('const OLK_ROLLOUT = false;', 'const OLK_ROLLOUT = true;'));
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  res.end(body);
});

/* ---------- the walk ---------- */
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log((ok ? 'ok   ' : 'FAIL ') + name + (detail ? '   -> ' + detail : '')); };
const slow = [];
const EXPECT_LATE = 'EX224278,#48007,#48301,#48302,#48303,#48044,#48031,#48088,#48060,#48119,#48133,#223717,#48162,#48207,EX220377,EX220400,#48238,EX219845,#48226'.split(',');

async function geometry(page, label) {
  const g = await page.evaluate(() => {
    const se = document.scrollingElement;
    const out = { overflow: se.scrollWidth - innerWidth, small: [] };
    document.querySelectorAll('.olk button,.olk input,.olk select,.olk textarea').forEach(el => {
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
      if (r.height < 43.5 || r.width < 43.5) out.small.push(el.tagName + '#' + (el.id || el.textContent.trim().slice(0, 14)) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    });
    return out;
  });
  check('no horizontal overflow: ' + label, g.overflow <= 1, 'scrollWidth - width = ' + g.overflow);
  check('tap targets >= 44px: ' + label, g.small.length === 0, g.small.join('; '));
}
async function timed(label, fn) { const t0 = Date.now(); await fn(); const ms = Date.now() - t0; if (ms > 2000) slow.push(label + ' ' + ms + 'ms'); check('action under 2s: ' + label, ms <= 2000, ms + 'ms'); }

async function openApp(browser, u, theme, w, touch) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w < 600 ? 780 : 900 }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1, colorScheme: theme });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_|net::/.test(m.text())) errs.push(m.text()); });
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/__app?u=' + u + '&theme=' + theme);
  await page.evaluate(() => { if (typeof window.__bootApp === 'function') window.__bootApp(); session = window.__SESSION; window.startApp(); });
  await page.waitForTimeout(900);
  return { ctx, page, errs };
}
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true });
async function goPage(page) { await timed('open the page', async () => { await page.evaluate(() => window.showPage('order-lookup')); await page.waitForSelector('.olk #olk-q', { timeout: 5000 }); }); }
async function lookup(page, q, expectText, shotName, label) {
  await timed('lookup ' + q, async () => {
    await page.fill('#olk-q', q); await page.click('#olk-search button[type=submit]');
    await page.waitForFunction(t => document.querySelector('#olk-result') && document.querySelector('#olk-result').innerText.indexOf(t) > -1, expectText, { timeout: 5000 });
  });
  if (shotName) await shot(page, shotName);
  return page.innerText('#olk-result');
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  // ---- flag OFF: a normal user sees nothing and nothing is read ----
  {
    for (const u of ['arfat', 'haris']) {
      ROLLOUT = false;
      const { ctx, page, errs } = await openApp(browser, u, 'light', 1280, false);
      const nav = await page.evaluate(() => document.getElementById('sidebar').innerHTML);
      check('flag off: ' + u + ' has no Order Lookup entry', !/order-lookup/.test(nav));
      await page.evaluate(() => window.showPage('order-lookup')); await page.waitForTimeout(400);
      const reads = await page.evaluate(() => window.__READS.filter(c => /shopify_orders|postex|order_holds|shopify_line|hrm_policy_public|sync_meta/.test(c)));
      check('flag off: ' + u + ' typing the page in causes no order, courier or hold read', reads.length === 0, reads.join(','));
      const txt = await page.innerText('#main-content');
      check('flag off: ' + u + ' is told the page is not available', /not available/.test(txt) || !/Order lookup/.test(txt), txt.slice(0, 60));
      await ctx.close();
    }
  }
  // ---- Ops (owner; Fulfilment and the Operations manager hold the same role/name gate) with the flag on, then Support (Sami, read only) ----
  const matrix = [['afnan', 'ops'], ['sami', 'support']];
  for (const [u, role] of matrix) {
    ROLLOUT = true;
    for (const [w, touch] of [[360, true], [1280, false]]) {
      for (const theme of ['light', 'dark']) {
        const tag = (role === 'ops' ? '' : 'support-') + w + '-' + theme;
        const { ctx, page, errs } = await openApp(browser, u, theme, w, touch);
        const nav = await page.evaluate(() => document.getElementById('sidebar').innerHTML + document.getElementById('mob-nav').innerHTML);
        check('flag on: ' + u + ' (' + role + ') ' + tag + ': nav entry or More sheet route exists', /order-lookup|More/.test(nav));
        await goPage(page);
        if (role === 'ops' || (w === 360 && theme === 'light')) {
          const states = [['48213', 'Picked up', 'postex'], ['48190', 'In transit', 'bridgemove'], ['48222', 'No pickup update yet', 'bridgenone'], ['EX224118', 'Exchange against #48102', 'ex'],
            ['#48251', '1 cancelled Bridge parcel hidden', 'cancelledparcel'], ['48207', 'Waiting stock', 'hold'], ['48263', 'Not booked', 'notbooked'], ['48102', 'Delivered', 'done'], ['48076', 'Returned', 'returned'], ['48229', 'Cancelled', 'cancelled'], ['48301', 'Different items sent, check', 'mismatch'], ['48302', 'Booked', 'qtyonly']];
          states.push(['EX224278', 'EX224278', 'exnameless'], ['215862', '#215862', 'unbookedleft'], ['223822', '#223822', 'transferred'], ['219220', '#219220', 'nochip'], ['223717', '#223717', 'loneunbooked']);
          for (const [q, text, nm] of states) {
            const body = await lookup(page, q, text, (role === 'ops' || nm === 'postex' ? 'lookup-' + nm + '-' + tag : null));
            if (role === 'ops' && w === 1280 && theme === 'light') {
              if (nm === 'postex') check('PostEx split order: both parcels listed, picked up from orderPickupDate', /#48213_1/.test(body) && /#48213_2/.test(body) && /Wed 23 Dec, 10:40/.test(body) && /Due\s+Wed 23 Dec/.test(body), body.replace(/\s+/g, ' ').slice(0, 200));
              if (nm === 'bridgemove') check('Bridge in transit: stage from events', /Stage\s+In transit/.test(body) && /Tue 22 Dec, 17:10/.test(body) && /delivery is unknown/.test(body));
              if (nm === 'bridgenone') check('Bridge no pickup yet: Booked, "fulfilled" does not count', /Stage\s+Booked/.test(body) && /No pickup update yet/.test(body) && /does not count as picked up/.test(body));
              if (nm === 'ex') check('EX order: exchange line, Booked not picked up', /Exchange against #48102/.test(body) && /This is an exchange order against #48102/.test(body) && /Stage\s+Booked/.test(body) && /not picked up/.test(body));
              if (nm === 'cancelledparcel') check('cancelled Bridge parcel is hidden, only the live PostEx one shows', /PX7730419304/.test(body) && !/BR-77/.test(body));
              if (nm === 'hold') check('on hold: reason + expected date, Not booked, late', /Waiting stock/.test(body) && /Expected Sat 26 Dec/.test(body) && /Stage\s+Not booked/.test(body) && /days late/.test(body));
              if (nm === 'notbooked') check('Not booked: courier None yet', /None yet/.test(body) && /no live courier booking/.test(body));
              if (nm === 'mismatch') check('items check, lookup: parcel contents next to the order items, chip and note', /GRV-TEE-BLK-M\s*x1/.test(body) && /GRV-CAP-BLK-OS\s*x1/.test(body) && /Different items sent, check/.test(body) && /not on the order/.test(body) && /Nothing has been changed/.test(body), body.replace(/\s+/g, ' ').slice(0, 400));
              if (nm === 'qtyonly') check('items check, lookup: quantity-only difference shows the parcel items but no chip', /GRV-TEE-BLK-M\s*x1/.test(body) && /GRV-TEE-BLK-M\s*x3/.test(body) && !/Different items/.test(body));
              if (nm === 'done') check('Delivered: no lateness', /Stage\s+Delivered/.test(body) && !/days late/.test(body));
              if (nm === 'returned') check('Returned (Bridge returned event)', /Stage\s+Returned/.test(body) && !/days late/.test(body));
              if (nm === 'exnameless') check('EX224278 (order not synced, no name): found by number, PostEx "EX224278" parcel linked, In transit, named as an exchange', /Stage\s+In transit/.test(body) && /PX22550870059437/.test(body) && !/Not booked/.test(body) && /EX224278/.test(body), body.replace(/\s+/g, ' ').slice(0, 220));
              if (nm === 'unbookedleft') check('#215862: two Unbooked leftovers beside a delivered split = Delivered, "2 unbooked PostEx labels hidden", no lateness', /Stage\s+Delivered/.test(body) && /2 unbooked PostEx labels hidden/.test(body) && !/days late/.test(body) && !/Not booked/.test(body.replace(/2 unbooked/, '')), body.replace(/\s+/g, ' ').slice(0, 260));
              if (nm === 'transferred') check('#223822: PostEx "Transferred" (in_transit) shows In transit and the step is done', /Stage\s+In transit/.test(body) && !/In transit\s+Not yet/.test(body) && !/Stage\s+Picked up/.test(body), body.replace(/\s+/g, ' ').slice(0, 260));
              if (nm === 'nochip') check('#219220: Delivered with another item on the parcel: no "Different items sent" chip', /Stage\s+Delivered/.test(body) && !/Different items/.test(body), body.replace(/\s+/g, ' ').slice(0, 200));
              if (nm === 'loneunbooked') check('#223717: a lone Unbooked label = Not booked, 1 unbooked label hidden, late', /Stage\s+Not booked/.test(body) && /1 unbooked PostEx label hidden/.test(body) && /days late/.test(body), body.replace(/\s+/g, ' ').slice(0, 260));
              if (nm === 'cancelled') check('Cancelled: not due, not on the late list', /not on the late list/.test(body) && !/days late/.test(body));
            }
          }
          const sync = await page.innerText('.olk-sync');
          check('"Courier data last synced" shows the OLDER of the two times', /last synced Wed 23 Dec, 09:00/.test(sync), sync);
          const miss = await lookup(page, '99999', 'No order found for #99999', null);
          check('unknown order says so', /Check the number/.test(miss));
          await lookup(page, 'banana', 'Enter an order number', null);
          await lookup(page, '48213', 'Picked up', null);
        }
        await geometry(page, tag + ' lookup');
        // late list
        await timed('late tab', async () => { await page.click('.olk-tabs [data-tab=late]'); await page.waitForSelector('.olk-summary', { timeout: 5000 }); });
        await shot(page, 'late-' + tag);
        const late = await page.innerText('#olk-body');
        if (role === 'ops' && w === 1280 && theme === 'light') {
          const rows = await page.$$eval('.olk table tbody tr', trs => trs.map(tr => tr.querySelector('td').innerText.split('\n')[0]));
          check('late list: oldest first, EX included, delivered/returned/cancelled/not-yet-due excluded', rows.join(',') === EXPECT_LATE.join(','), rows.join(','));
          check('late list: reason or red flag', /No reason given/.test(late) && /Waiting stock/.test(late) && /Address or confirmation/.test(late));
          const chips = await page.$$eval('.olk table tbody tr', trs => trs.filter(tr => tr.querySelector('.olk-diff')).map(tr => tr.querySelector('td').innerText.split('\n')[0]));
          check('items check, late list: only the swapped parcels carry the chip (not qty-only, not unparsable, not matching)', chips.join(',') === '#48301,EX220400', chips.join(','));
          check('items check, late list: the flagged row stays on the list, keeps its hold flag, and the chip is not the red flag', await page.$$eval('.olk table tbody tr', trs => { const tr = trs.filter(x => x.querySelector('td').innerText.indexOf('#48301') === 0)[0]; return !!tr && !!tr.querySelector('.olk-flag') && tr.querySelector('.olk-diff') !== tr.querySelector('.olk-flag') && !tr.querySelector('.olk-diff').classList.contains('olk-flag'); }));
          check('items check, late list: summary mentions the count', /2 with different items sent/.test(late), late.slice(0, 200));
          check('late list: summary counts', /\d+ past due/.test(late) && /\d+ with no reason/.test(late));
          check('late list: no delivered, returned or cancelled order', !/#48102|#48076|#48229|#48263|#48213|#48190/.test(late));
          check('late list: #215862 (delivered split + Unbooked leftovers), #219220 and #223822 (in transit, not yet due) are not listed; the nameless EX224278 is, as EX224278', !/#215862|#219220|#223822/.test(late) && rows.indexOf('EX224278') === 0 && rows.indexOf('#223717') > -1);
        }
        await geometry(page, tag + ' late');
        // hold tab
        await timed('hold tab', async () => { await page.click('.olk-tabs [data-tab=hold]'); await page.waitForSelector('.olk-hlist, .olk-empty', { timeout: 5000 }); });
        const form = await page.$('#olk-hold-form');
        if (role === 'ops') {
          check('Ops: the hold form is shown', !!form);
          if (w === 1280 && theme === 'light') {
            await page.fill('#olk-h-order', '#48044'); await page.selectOption('#olk-h-reason', 'In production'); await page.fill('#olk-h-date', '2026-12-24'); await page.fill('#olk-h-note', 'Printing today');
            await timed('save a hold', async () => { await page.click('#olk-hold-form button[type=submit]'); await page.waitForFunction(() => /Saved hold for 48044/.test(document.getElementById('olk-toast') ? document.getElementById('olk-toast').textContent : ''), null, { timeout: 5000 }); });
            const w1 = await page.evaluate(() => window.__WRITES.filter(x => /^order_holds/.test(x[0])));
            check('the hold write is exactly one order_holds document with the settled fields', w1.length === 1 && w1[0][0] === 'order_holds/48044' && Object.keys(w1[0][1]).sort().join() === 'expectedDate,note,order,reason,setAt,setBy' && w1[0][1].reason === 'In production' && w1[0][1].setBy === 'Afnan', JSON.stringify(w1));
            check('the new hold shows in Recent holds', /48044/.test(await page.innerText('.olk-hlist')));
            await page.fill('#olk-h-order', 'zzz'); await page.click('#olk-hold-form button[type=submit]'); await page.waitForTimeout(200);
            check('a bad order number is refused with words', /Enter an order number/.test(await page.innerText('#olk-toast')));
            await page.click('.olk-tabs [data-tab=late]'); await page.waitForSelector('.olk-summary');
            const r2 = await page.innerText('#olk-body');
            check('the late list shows the saved hold', /In production/.test(r2));
          }
        } else {
          check('Support: no hold form', !form);
          check('Support: told only Ops set holds, and sees the recent list', /Only Ops \(Mustafa, Umair\) can set hold reasons/.test(await page.innerText('#olk-body')) && (await page.$('.olk-hlist')) !== null);
          const writes = await page.evaluate(() => window.__WRITES.filter(x => /^order_holds/.test(x[0])).length);
          check('Support: no hold write', writes === 0);
        }
        await shot(page, 'hold-' + (role === 'ops' ? 'ops' : 'support') + '-' + w + '-' + theme);
        await geometry(page, tag + ' hold');
        check('no console errors: ' + tag, errs.length === 0, errs.slice(0, 3).join(' | '));
        await ctx.close();
      }
    }
  }
  // ---- holds not enabled yet (rules not published): writes refused ----
  {
    ROLLOUT = true; WRITE_DENIED = true;
    const { ctx, page, errs } = await openApp(browser, 'afnan', 'light', 1280, false);
    await goPage(page);
    await page.click('.olk-tabs [data-tab=hold]'); await page.waitForSelector('#olk-hold-form');
    await page.fill('#olk-h-order', '48044'); await page.click('#olk-hold-form button[type=submit]');
    await page.waitForFunction(() => /not enabled yet/.test(document.getElementById('olk-toast').textContent), null, { timeout: 5000 });
    check('rules not published: the form says "Holds are not enabled yet"', true);
    await ctx.close(); WRITE_DENIED = false;
  }
  // ---- the big window (cap fix): ~9,000 orders + ~9,000 PostEx documents, paged, cached, refreshable ----
  const bigMs = [];
  {
    ROLLOUT = true; BIG = true;
    const nOrders = Object.keys(orders).length + BIG_N + 1,   // includes #9999, which is before the window and is not loaded
      nPx = Object.keys(px).length + Object.keys((BIGDATA = bigFixture()).p).length;
    console.log('\nbig fixture: ' + nOrders + ' orders, ' + nPx + ' postex documents');
    const OLDEST = '#10003', NEWEST_BULK = '#' + (10000 + OVERDUE_BULK[OVERDUE_BULK.length - 1]);
    for (const [w, touch] of [[360, true], [1280, false]]) {
      for (const theme of ['light', 'dark']) {
        const tag = 'big-' + w + '-' + theme;
        const { ctx, page, errs } = await openApp(browser, 'afnan', theme, w, touch);
        await goPage(page);
        const t0 = Date.now();
        await page.click('.olk-tabs [data-tab=late]'); await page.waitForSelector('.olk-summary', { timeout: 60000 });
        const ms = Date.now() - t0; bigMs.push(ms);
        check('big window: late list completes (' + tag + ')', true, ms + 'ms from tab click to rendered list' + (ms > 2000 ? ' (OVER 2s in the stub)' : ''));
        const rows = await page.$$eval('.olk table tbody tr', trs => trs.map(tr => tr.querySelector('td').innerText.split('\n')[0]));
        if (w === 1280 && theme === 'light') {
          check('big window: the OLDEST overdue order of the window is first', rows[0] === OLDEST, rows.slice(0, 3).join(','));
          check('big window: the newest-third overdue orders are present too', rows.indexOf(NEWEST_BULK) > -1 && rows.indexOf('#17503') > -1 && rows.indexOf('#13003') > -1, rows.join(','));
          check('big window: every seeded overdue order is listed, none extra', rows.length === EXPECT_LATE.length + OVERDUE_BULK.length && OVERDUE_BULK.every(i => rows.indexOf('#' + (10000 + i)) > -1) && EXPECT_LATE.every(r => rows.indexOf(r) > -1), rows.length + ' rows');
          check('big window: an overdue order placed before the window is not listed', rows.indexOf('#9999') < 0);
          check('big window: delivered, cancelled and bridge-delivered bulk orders are not listed', !rows.some(r => /^#1\d{4}$/.test(r) && OVERDUE_BULK.indexOf(Number(r.slice(1)) - 10000) < 0 && Number(r.slice(1)) >= 10000));
          const txt = await page.innerText('.olk-window');
          const m = /([\d,]+) orders loaded/.exec(txt);
          check('big window: says the window and how many orders were loaded', /Orders placed in the last 45 days \(from Sun 8 Nov 2026\)/.test(txt) && !!m && Number(m[1].replace(/,/g, '')) === nOrders - 1, txt.replace(/\s+/g, ' '));
          check('big window: shows when it was loaded and a Refresh button', /Loaded Wed 23 Dec, 12:\d\d/.test(txt) && !!(await page.$('.olk-window [data-act=refresh]')), txt.replace(/\s+/g, ' '));
          check('big window: no safety-limit notice (the ceiling was not reached)', !/Safety limit/.test(await page.innerText('#olk-body')));
          const pages = await page.evaluate(() => ({ o: window.__READS.filter(c => c === 'shopify_orders').length, p: window.__READS.filter(c => c === 'postex_orders').length }));
          check('big window: the orders and parcels were paged (>= 9 reads each at 1,000 a page)', pages.o >= 9 && pages.p >= 9, JSON.stringify(pages));
          // cache: leave the tab and come back = no new order reads; Refresh = a full new read
          await page.click('.olk-tabs [data-tab=hold]'); await page.waitForSelector('.olk-hlist, .olk-empty');
          await page.click('.olk-tabs [data-tab=late]'); await page.waitForSelector('.olk-window');
          const again = await page.evaluate(() => window.__READS.filter(c => c === 'shopify_orders').length);
          check('big window: reopening the tab re-reads nothing (cached for the session)', again === pages.o, again + ' vs ' + pages.o);
          await page.evaluate(() => { window.__R0 = window.__READS.length; });
          const r0 = Date.now();
          await page.click('.olk-window [data-act=refresh]');
          await page.waitForFunction(n => window.__READS.filter(c => c === 'shopify_orders').length >= 2 * n, pages.o, { timeout: 60000 });
          await page.waitForFunction(() => { const b = document.querySelector('.olk-window [data-act=refresh]'); return b && !b.disabled; }, null, { timeout: 60000 });
          check('big window: Refresh reads the whole window again (' + (Date.now() - r0) + 'ms)', true);
          // holding while cached does not re-read the window
          const before = await page.evaluate(() => window.__READS.filter(c => c === 'shopify_orders').length);
          await page.click('.olk-tabs [data-tab=hold]'); await page.waitForSelector('#olk-hold-form');
          await page.fill('#olk-h-order', '#10003'); await page.selectOption('#olk-h-reason', 'In production'); await page.click('#olk-hold-form button[type=submit]');
          await page.waitForFunction(() => /Saved hold for 10003/.test(document.getElementById('olk-toast') ? document.getElementById('olk-toast').textContent : ''), null, { timeout: 5000 });
          await page.click('.olk-tabs [data-tab=late]'); await page.waitForSelector('.olk-window');
          check('big window: a saved hold shows on the cached list without re-reading the window', /In production/.test(await page.innerText('#olk-body')) && (await page.evaluate(() => window.__READS.filter(c => c === 'shopify_orders').length)) === before);
        }
        await geometry(page, tag + ' late');
        await page.screenshot({ path: path.join(OUT_BIG, 'late-' + tag + '.png'), fullPage: false });
        await page.screenshot({ path: path.join(OUT_BIG, 'late-' + tag + '-full.png'), fullPage: true });
        check('no console errors: ' + tag, errs.length === 0, errs.slice(0, 3).join(' | '));
        await ctx.close();
      }
    }
    // ---- the same window through the REST fast path (field-masked runQuery in 3-day slices), answered by an in-page fake endpoint ----
    {
      const { ctx, page, errs } = await openApp(browser, 'afnan', 'light', 1280, false);
      await page.evaluate(() => {
        const seed = window.__SEED, val = v => v === null || v === undefined ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v }
          : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : Array.isArray(v) ? { arrayValue: { values: v.map(val) } }
          : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };
        window.__REST = { n: 0, docs: 0, select: null };
        window.db.app = { options: { projectId: 'e2e-project' } };
        window.__GV_ENV = Object.assign({}, window.__GV_ENV, { restBase: 'https://firestore.googleapis.com/v1/projects/e2e-project/databases/(default)/documents' });
        window.fetch = function (u, init) {
          if (!/:runQuery$/.test(String(u))) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('{}') });
          const b = JSON.parse(init.body).structuredQuery, col = b.from[0].collectionId, f = b.orderBy[0].field.fieldPath;
          const fl = b.where.compositeFilter ? b.where.compositeFilter.filters : [b.where], keep = b.select.fields.map(x => x.fieldPath);
          const rows = Object.keys(seed[col]).map(id => [id, seed[col][id]]).filter(([id, d]) => fl.every(x => { const c = x.fieldFilter.value.stringValue, v = d[f]; return v !== undefined && (x.fieldFilter.op === 'GREATER_THAN_OR_EQUAL' ? v >= c : v < c); }))
            .sort((x, y) => (x[1][f] < y[1][f] ? -1 : x[1][f] > y[1][f] ? 1 : 0)).slice(0, b.limit);
          window.__REST.n++; window.__REST.docs += rows.length; window.__REST.select = keep;
          const out = rows.map(([id, d]) => ({ document: { name: 'projects/e2e-project/databases/(default)/documents/' + col + '/' + id, fields: Object.fromEntries(keep.filter(k => d[k] !== undefined).map(k => [k, val(d[k])])) } }));
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(out.concat([{ readTime: 't' }])) });
        };
        window.__READS.length = 0;
      });
      await goPage(page);
      const t0 = Date.now();
      await page.click('.olk-tabs [data-tab=late]'); await page.waitForSelector('.olk-summary', { timeout: 60000 });
      const ms = Date.now() - t0;
      const rows = await page.$$eval('.olk table tbody tr', trs => trs.map(tr => tr.querySelector('td').innerText.split('\n')[0]));
      const st = await page.evaluate(() => ({ rest: window.__REST, sdk: window.__READS.filter(c => c === 'shopify_orders' || c === 'postex_orders').length }));
      check('REST fast path: the late list loads through runQuery, no SDK window read (' + ms + 'ms)', st.rest.n >= 30 && st.rest.docs >= 18000 && st.sdk === 0, JSON.stringify({ requests: st.rest.n, docs: st.rest.docs, sdkReads: st.sdk }));
      check('REST fast path: same late list as the SDK path (oldest first, every seeded overdue order, none extra)', rows[0] === OLDEST && rows.length === EXPECT_LATE.length + OVERDUE_BULK.length && OVERDUE_BULK.every(i => rows.indexOf('#' + (10000 + i)) > -1) && EXPECT_LATE.every(r => rows.indexOf(r) > -1) && rows.indexOf('#9999') < 0, rows.length + ' rows');
      check('REST fast path: the window card counts the same orders', new RegExp(nOrders - 1 + '|' + String(nOrders - 1).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' orders loaded').test(await page.innerText('.olk-window')), (await page.innerText('.olk-window')).replace(/\s+/g, ' '));
      check('REST fast path: no customer field is requested', !st.rest.select.some(f => /customer|phone|address|email/i.test(f)), st.rest.select.join(','));
      check('REST fast path: no console errors', errs.length === 0, errs.slice(0, 3).join(' | '));
      bigMs.push(ms);
      await ctx.close();
    }
    console.log('big window load+render, stub, ms: ' + bigMs.join(', '));
    BIG = false;
  }
  await browser.close(); server.close();
  const bad = results.filter(r => !r.ok);
  console.log('\n' + results.length + ' checks, ' + bad.length + ' failed; slow actions: ' + (slow.join(', ') || 'none') + '; big window load+render ms: ' + bigMs.join(', ') + (bigMs.some(x => x > 2000) ? ' (OVER 2s in the stub)' : ''));
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
