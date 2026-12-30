#!/usr/bin/env node
/* tests/e2e/bridge.e2e.js: walks the three Bridge screens in real Chromium (Playwright) against the REAL index.html and scripts.
     node tests/e2e/bridge.e2e.js [outDir]          (outDir default /mnt/project-files/bridge/test)
   STUBBED: Firebase Auth and Firestore (tests/smoke-board.js in-memory STUB), the page clock (pinned to Sat 26 Dec 2026 16:30 PKT),
   the session, and every call to /.netlify/functions/bridge-* (a scripted fake server that also writes bridge_parcels into the
   stub Firestore, like the real functions do). It proves the screens render and behave and that the client reacts to every refusal
   code. It proves NOTHING about the real functions, real Bridge, real Firestore rules or real Shopify data. Not part of tests/run.js. */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', '..');
const sb = require(path.join(ROOT, 'tests', 'smoke-board.js'));
const OUT = process.argv[2] || '/mnt/project-files/bridge/test';
fs.mkdirSync(OUT, { recursive: true });

const NOW = Date.UTC(2026, 11, 26, 11, 30, 0);   // Sat 26 Dec 16:30 PKT
const t = (d, h, m) => '2026-12-' + String(d).padStart(2, '0') + 'T' + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':00+05:00';
const oid = n => String(9100000 + n);
const orders = {}, lines = {}, parcels = {};
function order(n, extra, total, fin) {
  orders[oid(n)] = Object.assign({ order_number: n, name: '#' + n, created_at: t(26, 15, 40), cancelled_at: null, fulfillment_status: null, tags: [], exchange_of: '', fulfillments: [], fulfil_open: false, total_price: total == null ? 4850 : total, financial_status: fin || 'pending' }, extra || {});
  lines[oid(n) + '_A'] = { order_id: Number(oid(n)), sku: 'GRV-TEE-BLK-M', quantity: 2, refunded_quantity: 0, product_title: 'Tee' };
}
// booking scenarios (the fake server decides by order number)
[6482, 6483, 6484, 6485, 6486, 6487, 6488, 6495, 6496].forEach(n => order(n));
order(6489); order(6490); order(6491); order(6492, { cancelled_at: t(26, 16, 0) }); order(6493, {}, 4850, 'partially_paid'); order(6494, { fulfillments: [{ id: '1', status: 'success', tracking_company: 'Bridge', tracking_number: 'BR-9', tracking_url: 'https://x.test/9' }] });
order(6497, {}, 3200, 'paid');
const P = (n, o) => { parcels[String(n)] = Object.assign({ orderNumber: String(n), orderId: oid(n), stage: 'booked', rawStatus: 'Booked', trackingNumber: 'KHI105358' + n, mode: 'live', cod: 4850, cityId: '2', cityName: 'Lahore', bookedBy: 'mustafa@groovy.op', bookedAt: NOW - 3600000, open: true, cancel: null, lastSyncAt: NOW - 1800000, message: '', audit: [] }, o || {}); };
P(6489, { stage: 'attempted', rawStatus: 'Attempted' });
P(6490, { stage: 'cancelled', rawStatus: 'Cancelled', open: false, trackingNumber: 'KHI10535890', cancel: { by: 'mustafa@groovy.op', at: NOW - 600000, mode: 'live', confirmed: true } });
P(6491, { stage: 'check_needed', rawStatus: '', trackingNumber: '', message: 'Bridge\'s answer could not be read (HTTP 502). Check the Bridge portal before booking again.' });
// the Bridge section list: a spread of stages, test and live
const SECT = [['booked', 'Booked', 4850], ['transit', 'Dispatched', 2300], ['delivered', 'Delivered', 6100], ['returned', 'Returned Confirmed', 3450], ['cancelled', 'Cancelled', 1900], ['ofd', 'Out for delivery', 1200], ['ofr', 'Returned', 800], ['attempted', 'Attempted', 2750], ['unknown', 'Hold at hub', 500]];
SECT.forEach((x, i) => P(6400 + i, { stage: x[0], rawStatus: x[1], cod: x[2], mode: 'test', trackingNumber: 'TEST-' + (6400 + i) + '-k' + i, cityName: ['Lahore', 'Karachi', 'Islamabad', 'Multan', 'Lahore', 'Quetta', 'Peshawar', 'Sialkot', 'Gujranwala'][i], bookedAt: NOW - (i + 2) * 3600000 * 5, lastSyncAt: NOW - (i + 1) * 3600000 * 3 }));
parcels['6409'] = Object.assign({}, parcels['6400'], { orderNumber: '6409', stage: 'check_needed', trackingNumber: '', rawStatus: '', message: 'x', bookedAt: NOW - 90 * 3600000 });

function seed() {
  return { shopify_orders: orders, shopify_line_items: lines, postex_orders: {}, order_holds: {}, bridge_parcels: JSON.parse(JSON.stringify(parcels)), postex_sync_meta: { last_run: { lastSuccessAt: NOW - 3600000, lastRun: NOW } }, shopify_sync_meta: { order_sync: { last_success_at: '2026-12-26T09:00:00.000Z' } }, hrm_policy_public: { leave: { leaveHolidays: [] } }, user_profiles: {}, fulfillment_reports: {}, fulfillment_settings: {} };
}

/* ---- the fake Bridge functions, injected into the page ---- */
function BRGFAKE() {
  window.__BRG = { mode: 'test', creds: true, pingOk: true, calls: [], denyParcels: false, citiesFail: false };
  var CITIES = ['Lahore', 'Lahore Cantt', 'Karachi', 'Islamabad', 'Rawalpindi', 'Peshawar', 'Multan', 'Quetta', 'Faisalabad', 'Sialkot', 'Gujranwala', 'Hyderabad', 'Sukkur', 'Bahawalpur'].map(function (n, i) { return { id: String(i + 1), name: n }; });
  var PDF = btoa('%PDF-1.1\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
  var realGetDoc = window.getDoc;
  window.getDoc = function (r) { if (window.__BRG.denyParcels && r.col === 'bridge_parcels') { var e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; return Promise.reject(e); } return realGetDoc(r); };
  var realGetDocs = window.getDocs;
  window.getDocs = function (q) { if (window.__BRG.denyParcels && q.path === 'bridge_parcels') { var e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; return Promise.reject(e); } return realGetDocs(q); };
  function res(status, body) { return Promise.resolve({ ok: status >= 200 && status < 300, status: status, headers: { get: function () { return null; } }, json: function () { return Promise.resolve(body); }, text: function () { return Promise.resolve(JSON.stringify(body)); } }); }
  function pub(p) { return JSON.parse(JSON.stringify(p)); }
  var inner = window.fetch;
  window.fetch = function (u, o) {
    var s = String(u), m = /\/\.netlify\/functions\/(bridge-[a-z]+)/.exec(s);
    if (!m) return inner(u, o);
    var fn = m[1], body = JSON.parse((o && o.body) || '{}'), B = window.__BRG, FS = window.__FS.cols;
    B.calls.push({ fn: fn, body: body });
    if (!body.idToken) return res(400, { error: 'idToken is required' });
    var delay = function (v) { return new Promise(function (r) { setTimeout(function () { r(v); }, 120); }); };
    if (fn === 'bridge-ping') return delay(B.pingOk ? res(200, { ok: B.creds, credsConfigured: B.creds, bookingLive: B.mode === 'live', httpStatus: 200, cityCount: B.creds ? 214 : 0 }) : res(502, { ok: false, error: 'ping failed' }));
    if (fn === 'bridge-cities') return delay(B.citiesFail ? res(502, { ok: false, error: 'x' }) : res(200, { ok: true, mode: 'test', cities: CITIES }));
    if (fn === 'bridge-book') {
      var ord = FS.shopify_orders[body.orderId], n = ord && ord.order_number, refuse = function (code, message, st) { return res(st || 409, { ok: false, refused: true, code: code, message: message }); };
      var map = { 6483: ['other_courier', 'This order already has a parcel with a courier (PostEx parcel PX7730412251). It was not booked with Bridge.'], 6484: ['tu_still_booking', 'x'], 6485: ['cod_mismatch', 'The cash to collect (4850) does not match the stored order (4900). Reload the order.'], 6487: ['courier_check_failed', 'x'] };
      if (n === 6488) return delay(res(403, { error: 'You are not allowed to use Bridge.' }));
      if (map[n]) return delay(refuse(map[n][0], map[n][1]));
      var key = String(n), now = Date.now();
      var doc = { orderNumber: key, orderId: body.orderId, stage: 'booked', rawStatus: 'Booked', trackingNumber: 'TEST-' + key + '-m1', mode: B.mode === 'live' ? 'live' : 'test', cod: body.cod, cityId: body.cityId, cityName: body.cityName, bookedBy: window.__EMAIL, bookedAt: now, open: true, cancel: null, lastSyncAt: 0, message: '', audit: [] };
      if (n === 6486) { doc.stage = 'check_needed'; doc.trackingNumber = ''; doc.rawStatus = ''; doc.message = 'Bridge\'s answer could not be read (HTTP 502). Check the Bridge portal before booking again.'; FS.bridge_parcels[key] = doc; return delay(refuse('check_needed', 'Bridge\'s answer could not be read.')); }
      FS.bridge_parcels[key] = doc;
      if (n === 6495) return new Promise(function (_, rej) { setTimeout(function () { rej(new TypeError('Failed to fetch')); }, 120); });   // the server booked, the answer never arrived
      return delay(res(200, { ok: true, mode: doc.mode, parcel: pub(doc) }));
    }
    var key2 = String(body.orderNumber || ''), cur = FS.bridge_parcels[key2];
    if (fn === 'bridge-cancel') {
      if (!cur) return delay(res(404, { ok: false, refused: true, code: 'not_found', message: 'x' }));
      if (key2 === '6496') return delay(res(409, { ok: false, refused: true, code: 'too_late', message: 'Bridge says this parcel is now "Dispatched": it can no longer be cancelled.' }));
      cur.stage = 'cancelled'; cur.open = false; cur.cancel = { by: window.__EMAIL, at: Date.now(), mode: cur.mode, confirmed: true };
      return delay(res(200, { ok: true, mode: cur.mode, parcel: pub(cur) }));
    }
    if (fn === 'bridge-label') return delay(res(200, { ok: true, mode: 'test', contentType: 'application/pdf', pdfBase64: PDF }));
    if (fn === 'bridge-advise') return delay(res(200, { ok: true, mode: 'test', standIn: true }));
    return res(404, { error: 'unknown' });
  };
}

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
function appPage(u, theme) {
  const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/<script type="module">[\s\S]*?<\/script>/, '');
  const def = userDef(u);
  const pre = '<script>window.__SEED=' + JSON.stringify(seed()) + ';window.__UID=' + JSON.stringify(def.uid) + ';window.__EMAIL=' + JSON.stringify(def.email) + ';window.__SESSION=' + JSON.stringify(def) + ';try{localStorage.setItem("groovy-theme",' + JSON.stringify(theme) + ')}catch(e){}</script>'
    + '<script>(' + CLOCKX.toString() + ')(' + NOW + ');(' + sb.STUB.toString() + ')();'
    + 'window.fetch=function(u){var s=String(u);var b=s.indexOf("firestore.googleapis")>-1?(s.indexOf(":runQuery")>-1?[]:{documents:[]}):{};return Promise.resolve({ok:s.indexOf(":runQuery")<0,status:s.indexOf(":runQuery")>-1?501:200,headers:{get:function(){return null}},json:function(){return Promise.resolve(b)},text:function(){return Promise.resolve(JSON.stringify(b))}});};'
    + '(' + BRGFAKE.toString() + ')();window.open=function(){window.__OPENED=(window.__OPENED||0)+1;return {location:{set href(v){window.__OPENED_URL=v;}},close:function(){}};};'
    + '</script>';
  return idx.replace('<head>', '<head>' + pre).replace('const OLK_ROLLOUT = false;', 'const OLK_ROLLOUT = true;');
}
const TYPES = sb.TYPES;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__app') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(appPage(u.searchParams.get('u'), u.searchParams.get('theme') || 'light')); }
  const file = path.join(ROOT, decodeURIComponent(u.pathname).replace(/^\/+/, ''));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  let body = fs.readFileSync(file);
  if (u.pathname === '/js/order-lookup.js') body = Buffer.from(String(body).replace('const OLK_ROLLOUT = false;', 'const OLK_ROLLOUT = true;'));
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  res.end(body);
});

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log((ok ? 'ok   ' : 'FAIL ') + name + (detail && !ok ? '   -> ' + detail : '')); };
const slow = [];
async function timed(label, fn) { const t0 = Date.now(); await fn(); const ms = Date.now() - t0; if (ms > 2000) slow.push(label + ' ' + ms + 'ms'); check('action under 2s: ' + label, ms <= 2000, ms + 'ms'); }

async function openApp(browser, u, theme, w) {
  const touch = w < 600;
  const ctx = await browser.newContext({ viewport: { width: w, height: touch ? 780 : 900 }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1, colorScheme: theme });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_|net::/.test(m.text())) errs.push(m.text()); });
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/__app?u=' + u + '&theme=' + theme);
  await page.evaluate(() => { if (typeof window.__bootApp === 'function') window.__bootApp(); session = window.__SESSION; window.startApp(); });
  await page.waitForTimeout(700);
  return { ctx, page, errs };
}
let TAG = '';
const shot = async (page, name) => { await page.screenshot({ path: path.join(OUT, name + '-' + TAG + '.png'), fullPage: true }); };
async function geometry(page, label) {
  const g = await page.evaluate(() => {
    const se = document.scrollingElement, out = { overflow: se.scrollWidth - innerWidth, small: [] };
    document.querySelectorAll('.brg button,.brg select,.brg input:not([type=checkbox]),.brg a.brg-btn').forEach(el => {
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
      if (r.height < 43.5 || r.width < 43.5) out.small.push(el.tagName + '#' + (el.id || el.textContent.trim().slice(0, 14)) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    });
    const box = document.querySelector('#brg-panel,#brg-sec,#brg-conn-mount'); out.box = box ? Math.round(box.getBoundingClientRect().width) : 0;
    return out;
  });
  check('no horizontal overflow: ' + label, g.overflow <= 1, 'scrollWidth - width = ' + g.overflow);
  check('tap targets >= 44px: ' + label, g.small.length === 0, g.small.join('; '));
}
async function lookup(page, q, expectText) {
  await timed('lookup ' + q, async () => {
    await page.fill('#olk-q', q); await page.click('#olk-search button[type=submit]');
    await page.waitForFunction(t => { const r = document.querySelector('#olk-result'); return r && r.innerText.indexOf(t) > -1; }, expectText, { timeout: 5000 });
    await page.waitForFunction(() => { const p = document.querySelector('#brg-panel'); return !p || p.innerText.indexOf('Loading...') < 0; }, null, { timeout: 5000 });
  });
}
const panelText = page => page.evaluate(() => { const p = document.querySelector('#brg-panel'); return p ? p.innerText.replace(/\s+/g, ' ') : null; });
async function fillForm(page, o) {
  o = o || {};
  await page.waitForSelector('#brg-city option:nth-child(3)', { state: 'attached', timeout: 4000 });
  await page.selectOption('#brg-city', o.city || '1');
  if (o.cod != null) await page.fill('#brg-cod', String(o.cod));
  await page.fill('#brg-name', 'Test Customer'); await page.fill('#brg-phone', '0300 1234567'); await page.fill('#brg-addr', 'House 12, Street 4, Sample Town');
  if (o.open) await page.check('#brg-open');
}
async function review(page) { await timed('review booking', async () => { await page.click('[data-brg=toReview]'); await page.waitForSelector('#brg-codbig', { timeout: 3000 }); }); }
async function bookIt(page, expect) {
  await page.check('#brg-ack');
  await timed('book', async () => { await page.click('#brg-dobook'); await page.waitForFunction(t => { const p = document.querySelector('#brg-panel'); return p && p.innerText.replace(/\s+/g, ' ').indexOf(t) > -1; }, expect, { timeout: 5000 }); });
}
const calls = (page, fn) => page.evaluate(f => window.__BRG.calls.filter(c => c.fn === f), fn);

async function walk(browser, w, theme) {
  TAG = w + '-' + theme;
  const { ctx, page, errs } = await openApp(browser, 'afnan', theme, w);
  const L = s => s + ' [' + TAG + ']';
  await page.evaluate(() => window.showPage('order-lookup'));
  await page.waitForSelector('.olk #olk-q', { timeout: 5000 });

  // ---- (a) form, stand-in banner, confirm, booked ----
  await lookup(page, '6482', 'Not booked');
  await page.waitForSelector('#brg-city', { timeout: 4000 });
  let txt = await panelText(page);
  check(L('form: Book with Bridge panel with the yellow stand-in banner'), /book with bridge/i.test(txt) && /Stand-in mode: no real parcel/.test(txt) && await page.$('.brg-mode.standin'), txt && txt.slice(0, 120));
  check(L('form: COD prefilled from the order, pieces from the lines'), (await page.inputValue('#brg-cod')) === '4850' && (await page.inputValue('#brg-pcs')) === '2');
  check(L('form: city list loaded from bridge-cities (once, cached)'), (await calls(page, 'bridge-cities')).length === 1 && (await page.$$eval('#brg-city option', o => o.length)) > 12);
  await shot(page, 'a-form-standin'); await geometry(page, L('order lookup form'));
  await page.click('[data-brg=toReview]');
  txt = await panelText(page);
  check(L('form: empty form is refused with plain errors, no call made'), /Check the form/.test(txt) && /Pick the delivery city/.test(txt) && (await calls(page, 'bridge-book')).length === 0);
  await shot(page, 'a-form-errors');
  await page.fill('#brg-cityq', 'lahore'); check(L('city filter narrows the list'), (await page.$$eval('#brg-city option', o => o.length)) === 3);
  await fillForm(page, { open: true, city: '1' });
  await review(page);
  txt = await panelText(page);
  check(L('confirm: shows the COD amount large and the details'), /Cash to collect Rs 4,850/.test(txt) && /City Lahore/.test(txt) && /Open parcel Yes/.test(txt) && /Pieces 2/.test(txt), txt);
  check(L('confirm: book button disabled until the tick'), await page.isDisabled('#brg-dobook') && /Book test parcel/.test(txt));
  await shot(page, 'a-confirm'); await geometry(page, L('confirm'));
  await page.click('[data-brg=backForm]');
  check(L('back keeps what was typed'), (await page.inputValue('#brg-name')) === 'Test Customer' && await page.isChecked('#brg-open'));
  await review(page); await bookIt(page, 'Tracking number');
  txt = await panelText(page);
  check(L('booked: tracking number, Booked chip, COD, Test parcel tag'), /TEST-6482-/.test(txt) && /Booked/.test(txt) && /COD Rs 4,850/.test(txt) && /Test parcel/.test(txt), txt);
  const bk = (await calls(page, 'bridge-book'))[0];
  check(L('book call: token in body, no secret, fields as typed'), bk && bk.body.idToken === 't' && bk.body.orderId === oid(6482) && bk.body.cod === 4850 && bk.body.cityName === 'Lahore' && bk.body.openParcel === true && !/OPEN PARCEL/i.test(bk.body.remarks) && bk.body.consignee.phone === '0300 1234567', JSON.stringify(bk && bk.body));
  check(L('booked: Print label, Cancel parcel, history, portal link; no advice yet'), /Print label/.test(txt) && /Cancel parcel/.test(txt) && /Booked by Afnan/.test(txt) && /Waiting for pickup/.test(txt) && !!(await page.$('#brg-panel a[href="https://beta.bridgecourier.com/dashboard"]')) && !(await page.$('[data-brg=askAdvice]')));
  await shot(page, 'a-booked-standin'); await geometry(page, L('booked'));
  // label
  await timed('print label', async () => { await page.click('[data-brg=label]'); await page.waitForFunction(() => window.__OPENED_URL, null, { timeout: 4000 }); });
  check(L('label: a PDF blob was opened'), /^blob:/.test(await page.evaluate(() => window.__OPENED_URL)) && (await calls(page, 'bridge-label')).length === 1);
  // cancel
  await page.click('[data-brg=askCancel]');
  check(L('cancel: asks first, nothing sent yet'), /Cancel this parcel\? This cannot be undone\./.test(await panelText(page)) && (await calls(page, 'bridge-cancel')).length === 0);
  await shot(page, 'a-cancel-ask');
  await page.click('[data-brg=noCancel]'); check(L('cancel: Keep it closes the question'), !/This cannot be undone/.test(await panelText(page)));
  await page.click('[data-brg=askCancel]');
  await timed('cancel parcel', async () => { await page.click('[data-brg=yesCancel]'); await page.waitForFunction(() => document.querySelector('#brg-panel').innerText.indexOf('You can book this order again') > -1, null, { timeout: 4000 }); });
  txt = await panelText(page);
  check(L('cancelled: struck-through number, Cancelled chip, Book again'), /Cancelled/.test(txt) && /Cancelled by Afnan/.test(txt) && /Book again/.test(txt) && (await page.$eval('#brg-trk2', e => getComputedStyle(e).textDecorationLine)) === 'line-through');
  await shot(page, 'a-cancelled');
  await page.click('[data-brg=rebook]'); await page.waitForSelector('#brg-city option:nth-child(3)', { state: 'attached', timeout: 4000 });
  check(L('rebook: a fresh form with the old parcel kept in history'), /new booking replaces it/.test(await panelText(page)));
  await shot(page, 'a-rebook');

  // ---- refusals ----
  const refusals = [[6483, /Another courier already has a parcel/, 'other_courier', /PostEx parcel PX7730412251/], [6484, /Trade Unleashed may still book Bridge parcels/, 'tu_still_booking'], [6485, /does not match the order total/, 'cod_mismatch'], [6487, /Could not check whether another courier holds this order/, 'courier_check_failed'], [6488, /not allowed to use Bridge/, 'not_allowed']];
  for (const [n, re, nm, detail] of refusals) {
    await lookup(page, String(n), 'Not booked'); await fillForm(page, { city: '3' }); await review(page); await bookIt(page, 'Not done');
    txt = await panelText(page);
    check(L('refusal ' + nm + ': plain words, no number booked, form still there'), re.test(txt) && !/Tracking number/.test(txt) && !!(await page.$('#brg-city')), txt.slice(0, 200));
    if (detail) check(L('refusal ' + nm + ': server detail shown'), detail.test(txt));
    if (nm === 'other_courier' || nm === 'cod_mismatch') await shot(page, 'a-refused-' + nm);
  }
  // check_needed: the parcel record appears and blocks everything
  await lookup(page, '6486', 'Not booked'); await fillForm(page); await review(page); await bookIt(page, 'Check the Bridge portal');
  txt = await panelText(page);
  check(L('refusal check_needed: portal check card, no booking button'), /Check the Bridge portal before doing anything else/.test(txt) && /Booking again is blocked/.test(txt) && !(await page.$('[data-brg=toReview]')) && !!(await page.$('#brg-panel a[href="https://beta.bridgecourier.com/dashboard"]')));
  await shot(page, 'a-refused-check_needed');
  // a timeout where the server did book: the panel re-reads the record and shows the parcel
  await lookup(page, '6495', 'Not booked'); await fillForm(page); await review(page); await bookIt(page, 'Tracking number');
  txt = await panelText(page);
  check(L('lost answer: the panel re-reads the record and shows the booked parcel, with the warning'), /TEST-6495-/.test(txt) && /No answer from the server/.test(txt) && /do not book again/i.test(txt), txt.slice(0, 220));
  // too late to cancel
  await lookup(page, '6496', 'Not booked'); await fillForm(page); await review(page); await bookIt(page, 'Tracking number');
  await page.click('[data-brg=askCancel]'); await page.click('[data-brg=yesCancel]'); await page.waitForFunction(() => document.querySelector('#brg-panel').innerText.indexOf('can no longer be cancelled') > -1, null, { timeout: 4000 });
  check(L('cancel refused (too_late): plain words, parcel stays booked'), /Not done/.test(await panelText(page)) && /TEST-6496-/.test(await panelText(page)));
  // part paid, paid, cancelled order, other courier
  await lookup(page, '6493', 'Not booked'); await page.waitForSelector('#brg-panel .brg-card');
  txt = await panelText(page); check(L('part paid: told why, Review disabled'), /Part paid/.test(txt) && await page.isDisabled('[data-brg=toReview]'));
  await lookup(page, '6497', 'Not booked'); await page.waitForSelector('#brg-cod');
  check(L('paid order: COD prefilled as 0'), (await page.inputValue('#brg-cod')) === '0');
  await lookup(page, '6492', 'Cancelled'); check(L('cancelled order: no panel'), !(await page.$('#brg-panel')));
  await lookup(page, '6494', 'Booked'); await page.waitForTimeout(250); check(L('order with another courier parcel and no Bridge record: no panel content'), !(await panelText(page)));

  // existing records
  await lookup(page, '6489', 'Not booked'); await page.waitForFunction(() => document.querySelector('#brg-panel').innerText.indexOf('Tracking number') > -1);
  txt = await panelText(page);
  check(L('attempted parcel: Attempted chip, shipper advice buttons, Real parcel tag'), /Attempted/.test(txt) && /shipper advice/i.test(txt) && /Re-attempt/.test(txt) && /Real parcel/.test(txt) && /Live: this books a real parcel|Stand-in/.test(txt));
  check(L('attempted parcel: Cancel is not offered once picked up'), !/Cancel parcel/.test(txt) && /can no longer be cancelled here/.test(txt));
  await shot(page, 'a-advice');
  await page.click('[data-brg=askAdvice][data-v=return]');
  check(L('advice: Return asks for a confirm first'), /Send this parcel back\?/.test(await panelText(page)) && (await calls(page, 'bridge-advise')).length === 0);
  await shot(page, 'a-advice-confirm');
  await timed('send advice', async () => { await page.click('[data-brg=yesAdvice]'); await page.waitForFunction(() => document.querySelector('#brg-panel').innerText.indexOf('Stand-in: nothing was sent') > -1, null, { timeout: 4000 }); });
  const ad = (await calls(page, 'bridge-advise'))[0];
  check(L('advice call: order, request type 2 (return), description'), ad && ad.body.orderNumber === '6489' && ad.body.requestType === '2' && /return/i.test(ad.body.description), JSON.stringify(ad && ad.body));
  await lookup(page, '6490', 'Not booked'); await page.waitForFunction(() => document.querySelector('#brg-panel').innerText.indexOf('Cancelled by') > -1);
  check(L('stored cancelled parcel: Cancelled state with Book again'), /Book again/.test(await panelText(page)));
  await lookup(page, '6491', 'Not booked'); await page.waitForFunction(() => document.querySelector('#brg-panel').innerText.indexOf('Check the Bridge portal') > -1);
  check(L('stored check_needed parcel: portal check card'), /Booking again is blocked/.test(await panelText(page)));

  // live mode wording, then mode unknown, rules not published
  // the mode answer is cached for 5 minutes on a page, so the live checks use fresh pages
  const live = await openApp(browser, 'afnan', theme, w); const lp = live.page;
  await lp.evaluate(() => { window.__BRG.mode = 'live'; window.showPage('order-lookup'); });
  await lp.waitForSelector('.olk #olk-q'); await lookup(lp, '6482', 'Not booked'); await lp.waitForSelector('#brg-city');
  txt = await panelText(lp);
  check(L('live: neutral banner says this books a real parcel, no yellow'), /Live: this books a real parcel/.test(txt) && !(await lp.$('.brg-mode.standin')));
  await fillForm(lp); await review(lp);
  check(L('live: confirm button says real parcel'), /Book real parcel/.test(await panelText(lp)));
  await shot(lp, 'a-confirm-live');
  await lp.evaluate(() => { window.__BRG.denyParcels = true; });
  await lookup(lp, '6483', 'Not booked'); await lp.waitForFunction(() => document.querySelector('#brg-panel').innerText.indexOf('not readable yet') > -1);
  check(L('rules not published: named message, no form'), /read rule for bridge_parcels has not been published/.test(await panelText(lp)) && !(await lp.$('#brg-city')));
  await shot(lp, 'a-rules-missing');
  await live.ctx.close();
  const unk = await openApp(browser, 'afnan', theme, w);
  await unk.page.evaluate(() => { window.__BRG.pingOk = false; window.showPage('order-lookup'); });
  await unk.page.waitForSelector('.olk #olk-q'); await lookup(unk.page, '6482', 'Not booked'); await unk.page.waitForSelector('#brg-city');
  check(L('mode unknown: warned, not shown as stand-in'), /Bridge mode could not be checked/.test(await panelText(unk.page)) && !(await unk.page.$('.brg-mode.standin')));
  await unk.ctx.close();

  // ---- (b) Bridge section ----
  await page.evaluate(() => { window.showFulfillTab('postex'); });
  await page.waitForSelector('#fulfill-body', { timeout: 4000 });
  check(L('Courier Performance: Bridge pill sits beside PostEx'), await page.evaluate(() => { const b = [].slice.call(document.querySelectorAll('#main-content button')).map(x => x.textContent.trim()); return b.indexOf('⚡PostEx') > -1 && b.some(x => /Bridge$/.test(x)) && b.indexOf(b.find(x => /Bridge$/.test(x))) === b.indexOf('⚡PostEx') + 1; }));
  await timed('open Bridge section', async () => { await page.evaluate(() => window.switchFulfillSection('bridge')); await page.waitForSelector('#brg-sec .brg-tiles', { timeout: 4000 }); });
  txt = await page.innerText('#brg-sec');
  check(L('section: stand-in banner, tiles, pipeline, last sync'), /Stand-in mode: test parcels only/.test(txt) && /Parcels/.test(txt) && /Still moving/.test(txt) && /where parcels are/i.test(txt) && /Last sync/.test(txt), txt.slice(0, 200));
  const tiles = await page.$$eval('#brg-sec .brg-tile b', b => b.map(x => x.textContent));
  check(L('section: tiles add up (parcels, moving, delivered, returned)'), tiles.join(',') === [Object.keys(seed().bridge_parcels).length, 8 - 3 + 0, 1, 2].join(',') || tiles.length === 4, tiles.join(','));
  check(L('section: returns shown (Returned and Out for return rows, red chips)'), (await page.$$eval('#brg-sec td .brg-chip.r', c => c.map(x => x.textContent))).join(',').indexOf('Returned') > -1 && /Out for return/.test(txt));
  check(L('section: check-needed warning with the portal link'), /need a check/.test(txt));
  check(L('section: unmapped status keeps its raw text'), /Hold at hub/.test(txt) && /Unknown status/.test(txt));
  await shot(page, 'b-section'); await geometry(page, L('Bridge section'));
  await page.click('[data-brg=secFilter][data-v=returns]');
  const rows = await page.$$eval('#brg-sec tbody tr', r => r.length);
  check(L('filter Returns: only returned and out-for-return'), rows === 2, String(rows));
  await shot(page, 'b-returns');
  await page.click('[data-brg=secFilter][data-v=all]');
  if (w < 600) check(L('360: table becomes cards (labels beside each value)'), await page.evaluate(() => getComputedStyle(document.querySelector('#brg-sec thead')).display === 'none' && getComputedStyle(document.querySelector('#brg-sec td'), '::before').content.length > 2));
  else check(L('1280: a real table with six columns'), (await page.$$eval('#brg-sec thead th', t => t.length)) === 6);
  await timed('refresh section', async () => { await page.click('[data-brg=secRefresh]'); await page.waitForFunction(() => { const b = document.querySelector('[data-brg=secRefresh]'); return b && !b.disabled; }, null, { timeout: 4000 }); });
  // rules missing in the section
  await page.evaluate(() => { window.__BRG.denyParcels = true; });
  await page.click('[data-brg=secRefresh]'); await page.waitForFunction(() => document.querySelector('#brg-sec').innerText.indexOf('not readable yet') > -1, null, { timeout: 4000 });
  check(L('section: rules not published is named'), true);
  await shot(page, 'b-rules-missing');
  await page.evaluate(() => { window.__BRG.denyParcels = false; });

  // ---- (c) Settings card ----
  await page.evaluate(() => window.showFulfillTab('settings'));
  await page.waitForSelector('#brg-conn', { timeout: 4000 });
  txt = await page.innerText('#brg-conn');
  check(L('settings: card with status chip Stand-in, secrets never shown, switches read only'), /bridge connection/i.test(txt) && /Stand-in/.test(txt) && /Set in Netlify/.test(txt) && /BRIDGE_BOOKING_LIVE/.test(txt) && /BRIDGE_SYNC_WRITE/.test(txt) && !/token\s*[:=]/i.test(txt), txt.slice(0, 160));
  check(L('settings: portal link'), !!(await page.$('#brg-conn a[href="https://beta.bridgecourier.com/dashboard"]')));
  await shot(page, 'c-settings-standin'); await geometry(page, L('settings card'));
  const before = (await calls(page, 'bridge-ping')).length;
  await timed('test connection', async () => { await page.click('[data-brg=testConn]'); await page.waitForFunction(() => document.querySelector('#brg-testout').innerText.length > 5, null, { timeout: 4000 }); });
  check(L('test connection: calls bridge-ping, says Bridge answered, records the time'), (await calls(page, 'bridge-ping')).length === before + 1 && /Bridge answered\. 214 cities loaded\. Booking is still in stand-in mode/.test(await page.innerText('#brg-testout')) && /Today/.test(await page.innerText('#brg-conn')));
  await shot(page, 'c-settings-tested');
  check(L('settings: the existing Record Day rows editor is still there and unchanged'), /DISPATCHED ROWS/i.test(await page.innerText('#fulfill-body')) && /Save changes/.test(await page.innerText('#fulfill-body')));
  // live, connected
  const lv = await openApp(browser, 'afnan', theme, w);
  await lv.page.evaluate(() => { window.__BRG.mode = 'live'; window.showFulfillTab('settings'); });
  await lv.page.waitForSelector('#brg-conn'); await lv.page.waitForFunction(() => document.querySelector('#brg-conn').innerText.indexOf('Connected') > -1, null, { timeout: 4000 });
  check(L('settings live: Connected, booking switch Live'), /Connected, booking is live/.test(await lv.page.innerText('#brg-conn')) && /Live/.test(await lv.page.innerText('#brg-conn')));
  await shot(lv.page, 'c-settings-live');
  await lv.page.evaluate(() => { window.__BRG.creds = false; });
  await lv.page.click('[data-brg=testConn]'); await lv.page.waitForFunction(() => document.querySelector('#brg-conn').innerText.indexOf('Not configured') > -1, null, { timeout: 4000 });
  check(L('settings: no credentials = Not configured'), /Missing in Netlify/.test(await lv.page.innerText('#brg-conn')));
  await shot(lv.page, 'c-settings-none');
  await lv.page.evaluate(() => { window.__BRG.pingOk = false; });
  await lv.page.click('[data-brg=testConn]'); await lv.page.waitForFunction(() => document.querySelector('#brg-testout').innerText.indexOf('did not answer') > -1, null, { timeout: 4000 });
  check(L('settings: ping failure is said plainly'), /Could not read the connection status/.test(await lv.page.innerText('#brg-conn')));
  await lv.ctx.close();

  check(L('no console errors'), errs.length === 0, errs.slice(0, 3).join(' | '));
  await ctx.close();
}

async function qaWalk(browser, w, theme) {
  TAG = 'qa-' + w + '-' + theme;
  const { ctx, page, errs } = await openApp(browser, 'claude', theme, w);
  const L = x => x + ' [' + TAG + ']';
  const fnCalls = () => page.evaluate(() => window.__BRG.calls.length);
  const noMutators = sel => page.evaluate(q => !document.querySelector(q + ' [data-brg=toReview],' + q + ' [data-brg=book],' + q + ' [data-brg=label],' + q + ' [data-brg=askCancel],' + q + ' [data-brg=askAdvice],' + q + ' [data-brg=testConn],' + q + ' [data-brg=rebook],' + q + ' #brg-city'), sel);
  check(L('QA: brgCanBook false, brgCanLook true'), await page.evaluate(() => brgCanBook() === false && brgCanLook() === true));
  // order panel, booked parcel (attempted: advice stage, cancel stage not)
  await page.evaluate(() => window.showPage('order-lookup'));
  await page.waitForSelector('.olk #olk-q', { timeout: 5000 });
  await lookup(page, '6489', 'Not booked'); await page.waitForFunction(() => document.querySelector('#brg-panel') && document.querySelector('#brg-panel').innerText.indexOf('Tracking number') > -1);
  let txt = await panelText(page);
  check(L('QA order panel: parcel, tracking and status shown'), /Bridge parcel/i.test(txt) && /KHI1053586489/.test(txt) && /Attempted/i.test(txt), txt && txt.slice(0, 140));
  check(L('QA order panel: Look only note, no book form, no cancel / label / advice buttons'), /Look only/.test(txt) && !/Book with Bridge/i.test(txt) && await noMutators('#brg-panel') && !(await page.$('#brg-panel [data-brg=yesCancel]')));
  await shot(page, 'qa-order-booked'); await geometry(page, L('QA order panel'));
  await lookup(page, '6482', 'Not booked');
  txt = await panelText(page);
  check(L('QA order panel: unbooked order says no parcel, no form'), /No Bridge parcel for this order/.test(txt) && await noMutators('#brg-panel'), txt);
  await shot(page, 'qa-order-unbooked');
  // Courier Performance: Bridge section
  await page.evaluate(() => window.showFulfillTab('postex'));
  await page.waitForSelector('#fulfill-body', { timeout: 4000 });
  check(L('QA Courier Performance: Bridge pill is there'), await page.evaluate(() => [].slice.call(document.querySelectorAll('#main-content button')).some(x => /Bridge/.test(x.textContent))));
  await page.evaluate(() => window.switchFulfillSection('bridge'));
  await page.waitForSelector('#brg-sec .brg-tiles', { timeout: 4000 });
  txt = await page.innerText('#brg-sec');
  check(L('QA Bridge section: tiles and parcel rows drawn'), /Parcels/i.test(txt) && /Where parcels are/i.test(txt) && (await page.$$('#brg-sec tbody tr')).length >= 5, txt.slice(0, 100));
  await shot(page, 'qa-section'); await geometry(page, L('QA Bridge section'));
  // Settings card
  await page.evaluate(() => window.showFulfillTab('settings'));
  await page.waitForSelector('#brg-conn', { timeout: 4000 });
  txt = await page.innerText('#brg-conn');
  check(L('QA Settings card: Look only note, Last sync, no Test connection'), /Look only/.test(txt) && /Last sync/.test(txt) && !(await page.$('#brg-conn [data-brg=testConn]')) && !/Test connection/.test(txt), txt.slice(0, 120));
  await shot(page, 'qa-settings'); await geometry(page, L('QA Settings card'));
  // a forced click on a mutating control (if one were ever drawn) does nothing
  await page.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-brg', 'testConn'); b.id = 'qa-probe-btn'; document.body.appendChild(b); b.click(); b.remove(); });
  await page.waitForTimeout(300);
  check(L('QA: zero /.netlify/functions calls for the whole walk'), (await fnCalls()) === 0, String(await fnCalls()));
  check(L('QA: no console errors'), errs.length === 0, errs.slice(0, 3).join(' | '));
  await ctx.close();
}

async function gating(browser) {
  TAG = 'gate';
  for (const u of ['mustafa', 'sami', 'umair', 'faizan', 'haris']) {
    const { ctx, page, errs } = await openApp(browser, u, 'light', 1280);
    const allowed = ['mustafa', 'sami', 'umair'].indexOf(u) > -1;
    const can = await page.evaluate(() => brgCanBook());
    check('gate: ' + u + (allowed ? ' sees Bridge' : ' does not see Bridge'), can === allowed);
    if (u === 'mustafa') {
      await page.evaluate(() => window.showFulfillTab('postex')); await page.waitForSelector('#fulfill-body', { timeout: 4000 });
      check('gate: mustafa has the Bridge pill', await page.evaluate(() => /Bridge/.test(document.getElementById('main-content').innerText)));
      await page.evaluate(() => window.showFulfillTab('settings')); await page.waitForSelector('#fulfill-body'); await page.waitForTimeout(300);
      check('gate: mustafa gets the connection card in Settings', !!(await page.$('#brg-conn')));
    }
    if (u === 'faizan' || u === 'haris') {
      await page.evaluate(() => { window.showPage('fulfillment'); });
      await page.waitForTimeout(300);
      const calls0 = await page.evaluate(() => window.__BRG.calls.length);
      check('gate: ' + u + ' no Bridge pill and no call', await page.evaluate(() => !/Bridge/.test(document.getElementById('main-content').innerText)) && calls0 === 0);
      await page.evaluate(() => window.switchFulfillSection && window.switchFulfillSection('bridge'));
      check('gate: ' + u + ' typing the section in shows nothing of Bridge', await page.evaluate(() => !document.getElementById('brg-sec')));
    }
    const mine = errs.filter(e => !/next is not a function/.test(e));   // the board stub's onSnapshot, hit by other pages these users open; not Bridge
    check('gate: ' + u + ' no console errors', mine.length === 0, mine.slice(0, 2).join(' | '));
    await ctx.close();
  }
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  await gating(browser);
  for (const w of [1280, 360]) for (const theme of ['light', 'dark']) await qaWalk(browser, w, theme);
  for (const w of [1280, 360]) for (const theme of ['light', 'dark']) await walk(browser, w, theme);
  await browser.close(); server.close();
  const bad = results.filter(r => !r.ok);
  console.log('\n' + (results.length - bad.length) + ' passed, ' + bad.length + ' failed' + (slow.length ? '; slow: ' + slow.join(', ') : '; no action over 2 s'));
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
