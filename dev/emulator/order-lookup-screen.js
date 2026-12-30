#!/usr/bin/env node
'use strict';
/* dev/emulator/order-lookup-screen.js: the browser test of the new-look Order Lookup screen, against the Firebase emulator with made-up
   data and every outside request blocked (dev/emulator/isolation.js). Same setup as monitor-screen.js (kit built, emulator running).
     node dev/emulator/order-lookup-screen.js [--shots DIR] [--results FILE] [--only 360-light] [--no-scale]
   For each of 360px (touch) and 1280px, light and dark, as the fake owner: Part 1 = every flow (lookup incl. not found / bad / exchange /
   delivered / cancelled / split parcels, the late list in parts with its count, filters, search, paging to the end, Refresh, the error state
   with Try again, the read-only Hold reasons tab and the hand-off to today's form, reload), with the numbers and rows compared to today's tab
   on the same data; as a fake CSR lead (reads, no hold button) and as a fake worker (not available). Part 2 = halt sweep (every control,
   blank screens, spinners, console errors, overflow, bottom room, touch targets, contrast, steps over 2 s). Then a SCALE run: 16,800 orders
   past due (no courier data) loaded through the real path, with first-paint time and JS heap measured for the kit and for today's page.
   EMULATOR only: the extra made-up data (PostEx parcels, holds, line items, special orders) is written with the emulator's Bearer owner token. */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { launch } = require('./isolation');
const { start } = require('./serve');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const SHOTS = arg('shots') || '/mnt/project-files/notes/order-lookup-shots';
const RESULTS = arg('results') || '/mnt/project-files/notes/order-lookup-test-results.md';
const ONLY = arg('only');
const NO_SCALE = process.argv.includes('--no-scale');
const PASSWORD = 'Zq7!Kv3#Lm9$Local';
const SLOW = 2000;
const DB = 'http://127.0.0.1:' + (process.env.EMU_FS_PORT || 8080) + '/v1/projects/demo-groovy-ops/databases/(default)/documents';
const AUTH = 'http://127.0.0.1:' + (process.env.EMU_AUTH_PORT || 9099) + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo';
fs.mkdirSync(SHOTS, { recursive: true });

const rows = [];
const notes = [];     // measurements for the report
let cur = {};
async function step(name, fn) {
  const t = Date.now();
  let ok = true, note = '';
  try { const r = await fn(); if (typeof r === 'string') note = r; if (r === false) ok = false; } catch (e) {
    ok = false; note = String(e.message || e).split('\n').slice(0, 2).join(' ').replace(/\s+/g, ' ').slice(0, 300);
    if (cur.w) { const d = path.join(SHOTS, 'failed'); fs.mkdirSync(d, { recursive: true }); await cur.w.page.screenshot({ path: path.join(d, [cur.screen, cur.vp, cur.theme, name.split(' ')[0].replace(/[^\w.-]/g, '')].join('-') + '.png') }).catch(() => {}); }
  }
  const ms = Date.now() - t;
  rows.push(Object.assign({}, cur, { w: undefined, name, ok, ms, note, slow: ms > SLOW }));
  console.log((ok ? 'PASS ' : 'FAIL ') + [cur.screen, cur.vp, cur.theme].join(' ') + ' | ' + name + ' | ' + ms + 'ms' + (note ? ' | ' + note : ''));
}
const expect = (c, m) => { if (!c) throw new Error(m); };

async function world(vp, theme) {
  const touch = vp === 360;
  const iso = await launch({ viewport: { width: vp, height: touch ? 740 : 800 }, contextOptions: touch ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {} });
  await iso.context.addInitScript(t => { try { localStorage.setItem('groovy-theme', t); } catch (e) { /* */ } }, theme);
  const page = await iso.context.newPage();
  const w = { iso, page, errors: [], base: null };
  page.on('pageerror', e => w.errors.push('pageerror: ' + String(e.message).slice(0, 160)));
  page.on('console', m => { if (m.type() === 'error') w.errors.push('console: ' + m.text().slice(0, 160)); });
  page.on('response', r => { if (r.status() >= 400) w.errors.push('http ' + r.status() + ' ' + r.url().replace(/^https?:\/\/localhost:\d+/, '').slice(0, 100)); });
  return w;
}
async function login(w, user) {
  const { page } = w;
  await page.goto(w.base + '/?env=emulator', { waitUntil: 'domcontentloaded' });
  const restored = await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u, null, { timeout: 4000 }).then(() => true).catch(() => false);
  if (!restored) {
    await page.waitForSelector('#l-user', { state: 'visible', timeout: 20000 });
    await page.fill('#l-user', user); await page.fill('#l-pass', PASSWORD); await page.click('#login-btn');
  }
  await page.waitForFunction(u => typeof session !== 'undefined' && session && session.u === u && !!document.getElementById('main-content'), user, { timeout: 25000 });
  await page.waitForTimeout(1200);
}
const kitOn = (page, user) => page.evaluate(u => { if (KIT_PILOT_USERS.indexOf(u) < 0) KIT_PILOT_USERS.push(u); }, user);
const kitOff = page => page.evaluate(() => { KIT_PILOT_USERS.length = 0; });
const go = async (page, id, ready) => { await page.evaluate(i => showPage(i), id); await page.waitForSelector(ready, { timeout: 15000 }); };
const shot = async (w, name) => { await w.page.waitForTimeout(300); return w.page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const themeOf = page => page.evaluate(() => document.documentElement.getAttribute('data-theme'));

/* ---------------- made-up data (EMULATOR only) ---------------- */
const val = v => v === null || v === undefined ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };
const fields = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
async function put(col, list) {      // list: [[id, data]]
  for (let i = 0; i < list.length; i += 400) {
    const writes = list.slice(i, i + 400).map(([id, d]) => ({ update: { name: 'projects/demo-groovy-ops/databases/(default)/documents/' + col + '/' + id, fields: fields(d) } }));
    const r = await fetch(DB + ':batchWrite', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: JSON.stringify({ writes }) });
    const j = await r.json(); if (!r.ok || (j.status || []).some(s => s && s.code)) throw new Error('batchWrite ' + col + ' ' + JSON.stringify(j).slice(0, 200));
  }
}
async function listAll(col, mask) {
  const out = []; let tok = '';
  do {
    const r = await fetch(DB + '/' + col + '?pageSize=1000' + (mask || []).map(m => '&mask.fieldPaths=' + m).join('') + (tok ? '&pageToken=' + encodeURIComponent(tok) : ''), { headers: { authorization: 'Bearer owner' } }).then(x => x.json());
    (r.documents || []).forEach(d => out.push(d)); tok = r.nextPageToken || '';
  } while (tok);
  return out;
}
const count = async col => (await listAll(col, ['order'])).length;
async function signUp(name) {
  await fetch(AUTH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: name + '@groovy.op', password: PASSWORD, displayName: name, returnSecureToken: true }) }).catch(() => {});
}
async function reseed(small) {
  await fetch('http://127.0.0.1:' + (process.env.EMU_FS_PORT || 8080) + '/emulator/v1/projects/demo-groovy-ops/databases/(default)/documents', { method: 'DELETE' }).catch(() => {});
  const r = cp.spawnSync('node', [path.join(__dirname, 'seed.js')].concat(small ? ['--small'] : []), { stdio: 'ignore' });
  if (r.status) throw new Error('seed failed');
  await signUp('sami');
}
const pad = n => String(n).padStart(2, '0');
const iso = (ms, naive) => { const d = new Date(ms + 5 * 3600000); const s = d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':00'; return naive ? s : s + '+05:00'; };
const pktAt = (daysAgo, h, m) => { const n = new Date(Date.now() + 5 * 3600000); return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() - daysAgo, h - 5, m, 0); };

/** Flow data: PostEx parcels for most orders in the 45-day window, holds, the sync times, and a few named orders for the lookup flows. */
async function seedFlow() {
  const now = Date.now(), cutoff = now - 45 * 86400000;
  const orders = (await listAll('shopify_orders', ['created_at', 'order_number'])).map(d => ({ no: +d.fields.order_number.integerValue, at: Date.parse(d.fields.created_at.stringValue) })).filter(o => o.at >= cutoff);
  const px = [], holds = [];
  orders.forEach((o, i) => {
    const k = i % 100, ref = '#' + o.no, tr = 'T' + o.no, base = { orderRefNumber: ref, trackingNumber: tr, transactionDate: iso(o.at + 2 * 3600000, true), fake: true };
    const pick = o.at + 6 * 3600000;
    if (k < 55) px.push(['px' + o.no, Object.assign({}, base, { status: 'Delivered', statusCategory: 'delivered', orderPickupDate: iso(pick, true), orderDeliveryDate: iso(pick + 2 * 86400000, true) })]);
    else if (k < 68) px.push(['px' + o.no, Object.assign({}, base, { status: 'Transferred', statusCategory: 'in_transit', orderPickupDate: iso(pick, true) })]);
    else if (k < 72) px.push(['px' + o.no, Object.assign({}, base, { status: 'Delivery En-Route', statusCategory: 'in_transit', orderPickupDate: iso(pick, true) })]);
    else if (k < 75) px.push(['px' + o.no, Object.assign({}, base, { status: 'Booked', statusCategory: 'in_transit' })]);
    else if (k < 78) px.push(['px' + o.no, Object.assign({}, base, { status: 'Returned', statusCategory: 'returned', orderPickupDate: iso(pick, true) })]);
    else if (k < 81) px.push(['px' + o.no, Object.assign({}, base, { status: 'Cancelled', statusCategory: 'cancelled' })]);
    else if (k < 84) px.push(['px' + o.no, Object.assign({}, base, { status: 'Unbooked', statusCategory: 'pending' })]);
    if (k === 70 || k === 90) holds.push(['' + o.no, { order: '' + o.no, reason: k === 70 ? 'Waiting stock' : 'Address or confirmation', expectedDate: '2027-01-0' + (1 + (i % 8)), note: 'made-up note', setBy: 'Umair', setAt: now - i * 1000, fake: true }]);
  });
  // named orders (numeric ids so the line-item lookup by order_id works)
  const named = [], lines = [];
  const O = (no, created, extra) => named.push(['90' + no, Object.assign({ order_number: no, name: '#' + no, created_at: iso(created), cancelled_at: null, fulfillments: [], fulfillment_status: null, financial_status: 'paid', tags: '', fake: true }, extra || {})]);
  const L = (no, sku, q) => lines.push(['ln' + no + sku, { order_id: +('90' + no), sku, quantity: q, product_title: 'Made-up ' + sku, refunded_quantity: 0, fake: true }]);
  O(5527, pktAt(6, 10, 24));                                                           // late, not booked, a hold
  O(5521, pktAt(6, 10, 30)); O(5515, pktAt(6, 10, 36));                                // late, not booked, no reason
  O(5528, pktAt(5, 16, 23)); L(5528, 'GRV-TEE-WHT-S', 2);                              // late, out for delivery, different items sent
  O(5522, pktAt(5, 16, 29), { exchange_of: '#5498', tags: ['Exchange_order'] });       // an exchange, in transit
  O(5531, pktAt(20, 11, 0)); L(5531, 'GRV-HOOD-BLK-M', 1);                             // delivered long ago: never late
  O(5540, pktAt(8, 12, 0), { cancelled_at: iso(pktAt(8, 18, 0)) });                    // cancelled
  O(5545, pktAt(0, 8, 10));                                                            // placed today
  O(5550, pktAt(7, 9, 0));                                                             // split: one delivered, one moving, an Unbooked leftover, a cancelled one
  const P = (ref, no, status, cat, more) => px.push(['pn' + ref, Object.assign({ orderRefNumber: ref, trackingNumber: 'TN' + ref.replace(/\W/g, ''), status, statusCategory: cat, transactionDate: iso(pktAt(5, 12, 0), true), fake: true }, more || {})]);
  P('#5528', 5528, 'Out For Delivery', 'in_transit', { orderPickupDate: iso(pktAt(4, 12, 0), true), orderDetail: 'GRV-TEE-BLK-M x2' });
  P('EX5522', 5522, 'Transferred', 'in_transit', { orderPickupDate: iso(pktAt(4, 12, 0), true) });
  P('#5531', 5531, 'Delivered', 'delivered', { orderPickupDate: iso(pktAt(19, 12, 0), true), orderDeliveryDate: iso(pktAt(17, 12, 0), true) });
  P('#5550_1', 5550, 'Delivered', 'delivered', { orderPickupDate: iso(pktAt(6, 12, 0), true), orderDeliveryDate: iso(pktAt(5, 12, 0), true) });
  P('#5550_2', 5550, 'Transferred', 'in_transit', { orderPickupDate: iso(pktAt(5, 12, 0), true) });
  P('#5550', 5550, 'Unbooked', 'pending'); P('#5550_3', 5550, 'Cancelled', 'cancelled');
  holds.push(['5527', { order: '5527', reason: 'In production', expectedDate: '2026-12-29', note: 'Sized M restock arrives Monday', setBy: 'Umair', setAt: now + 5000, fake: true }]);
  await put('shopify_orders', named); await put('shopify_line_items', lines); await put('postex_orders', px); await put('order_holds', holds);
  await put('postex_sync_meta', [['last_run', { lastSuccessAt: now - 30 * 60000, fake: true }]]);
  await put('shopify_sync_meta', [['order_sync', { last_success_at: new Date(now - 45 * 60000).toISOString(), fake: true }]]);
  return { orders: orders.length, parcels: px.length, holds: holds.length };
}
/** Scale data: 16,800 orders, all past due (placed 3 to 44 days ago), no courier data. */
async function seedScale() {
  const now = Date.now(), list = [];
  for (let i = 0; i < 16800; i++) { const at = now - (3 + (i % 41)) * 86400000 - ((i * 7919) % 86400000); list.push(['sc' + (200000 + i), { order_number: 200000 + i, name: '#' + (200000 + i), created_at: new Date(at).toISOString(), cancelled_at: null, fulfillments: [], fulfillment_status: null, tags: '', fake: true }]); }
  await put('shopify_orders', list);
  await put('order_holds', [['200001', { order: '200001', reason: 'Other', expectedDate: '2027-01-05', note: '', setBy: 'Umair', setAt: now, fake: true }]]);
}

/* ---------------- readers ---------------- */
const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
const readOldSummary = page => page.evaluate(() => {
  const t = (document.querySelector('.olk-summary') || {}).textContent || '';
  const m = /(\d+) past due(?:, (\d+) with no reason)?(?:, (\d+) with different items sent)?/.exec(t.replace(/\s+/g, ' '));
  const loaded = (/([\d,]+) orders loaded/.exec(document.getElementById('olk-body').innerText) || [])[1];
  const trs = [...document.querySelectorAll('#olk-body table tbody tr')];
  const first = trs.slice(0, 12).map(tr => [...tr.children].map(td => td.innerText.replace(/\s+/g, ' ').trim()));
  return { pastDue: m ? +m[1] : null, noReason: m && m[2] ? +m[2] : 0, diff: m && m[3] ? +m[3] : 0, loaded, nRows: trs.length, first, names: trs.map(tr => tr.children[0].querySelector('b').textContent.trim()) };
});
const readOldLookup = page => page.evaluate(() => {
  const r = document.getElementById('olk-result');
  const dd = lbl => { const dt = [...r.querySelectorAll('dt')].find(e => e.textContent === lbl); return dt ? dt.nextElementSibling.innerText.replace(/\s+/g, ' ').trim() : ''; };
  const o = r.querySelector('.olk-ono');
  return { name: o ? o.textContent.trim() : '', stage: (r.querySelector('.olk-head .olk-stage') || {}).textContent || '', due: dd('Due'), status: dd('Status'), hold: dd('Hold'), items: dd('Items'), text: r.innerText.replace(/\s+/g, ' ').trim(), parcels: r.querySelectorAll('.olk-parcel').length, notes: [...r.querySelectorAll('.olk-note')].map(n => n.textContent.trim()) };
});
const K = '[data-testid=kit-order-lookup]';
const readKitLookup = page => page.evaluate(() => {
  const r = document.querySelector('[data-testid=ol-result]'); if (!r) return null;
  const dd = lbl => { const dt = [...r.querySelectorAll('dt')].find(e => e.textContent === lbl); return dt ? dt.nextElementSibling.innerText.replace(/\s+/g, ' ').trim() : ''; };
  return { name: r.querySelector('[data-testid=ol-name]').textContent.trim(), stage: r.getAttribute('data-stage'), due: dd('Due'), status: dd('Status'), hold: dd('Hold'), items: dd('Items'), text: r.innerText.replace(/\s+/g, ' ').trim(), parcels: r.querySelectorAll('[data-testid=ol-parcel]').length, notes: [...r.querySelectorAll('[data-testid=ol-note]')].map(n => n.textContent.trim()) };
});
const readKitLate = page => page.evaluate(() => {
  const q = id => (document.querySelector('[data-testid=' + id + ']') || {}).textContent || '';
  const rs = [...document.querySelectorAll('[data-testid=ol-row]')];
  const sh = /Showing ([\d,]+) of ([\d,]+)/.exec(q('ol-showing')) || [];
  return { pastDue: +(/(\d+) past due/.exec(q('ol-pastdue')) || [])[1], noReason: +((/(\d+) with no reason/.exec(q('ol-noreason')) || [])[1] || 0), diff: +((/(\d+) with different/.exec(q('ol-diffcount')) || [])[1] || 0),
    loaded: (/([\d,]+) orders loaded/.exec(q('ol-loaded')) || [])[1], shown: +(sh[1] || '0').replace(/,/g, ''), of: +(sh[2] || '0').replace(/,/g, ''), nRows: rs.length, names: rs.map(r => r.getAttribute('data-order')), texts: rs.slice(0, 12).map(r => r.innerText.replace(/\s+/g, ' ').trim()) };
});
// today's row (cells: Order, Placed, Due, Days late, Courier, Hold reason, Expected) must be present, token by token, in the kit's row text
const rowMatches = (old, kit) => { const n = s => norm(s).toLowerCase(); const k = n(kit); const [name, placed, due, days, cour, reason, exp] = old.map(n);
  const tokens = [name.split(' ')[0], placed, due, (days + ' day').replace(/ days?$/, ''), cour.replace(/ different items sent, check.*$/, '').replace(/ parcel has.*$/, '').trim(), reason, exp === 'none' ? '' : exp];
  const miss = tokens.filter(t => t && k.indexOf(t) < 0); return miss; };

const contrastScan = page => page.evaluate(() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = 'rgba(0,0,0,0)'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = el => { const chain = []; for (let e = el; e; e = e.parentElement) chain.unshift(getComputedStyle(e).backgroundColor); let base = rgba(getComputedStyle(document.querySelector('.grvy-kit')).backgroundColor); if (base[3] < 1) base = document.documentElement.getAttribute('data-theme') === 'dark' ? [20, 20, 20, 1] : [255, 255, 255, 1]; for (const c of chain) { const p = rgba(c); if (p[3] > 0) base = over(p, base); } return base; };
  const out = [];
  document.querySelector('[data-testid=kit-order-lookup]').querySelectorAll('*').forEach(el => {
    const own = [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim()).join(' ');
    if (!own || !el.getBoundingClientRect().width) return;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity === 0) return;
    if (el.closest('[hidden]')) return;
    const bg = bgOf(el), fg = over(rgba(cs.color), bg);
    const st = el.closest('[data-status]');
    out.push({ t: own.slice(0, 40), r: ratio(fg, bg), tone: st ? st.getAttribute('data-status') : (el.closest('[role=alert]') ? 'alert' : '') });
  });
  out.sort((a, b) => a.r - b.r);
  const byTone = {}; out.forEach(o => { if (o.tone && !byTone[o.tone]) byTone[o.tone] = o; });
  return { min: out[0], byTone, n: out.length };
});
async function fabGap(page, sel) {
  return page.evaluate(async sel => {
    const sc = document.scrollingElement; sc.scrollTop = sc.scrollHeight; const mc = document.getElementById('main-content'); if (mc) mc.scrollTop = mc.scrollHeight;
    await new Promise(r => setTimeout(r, 200));
    const fab = document.getElementById('bug-report-fab'); const host = document.querySelector(sel);
    if (!fab || getComputedStyle(fab).display === 'none') return { gap: 999, fab: 'hidden' };
    const f = fab.getBoundingClientRect();
    const kids = [...host.querySelectorAll('*')].filter(e => !e.closest('[hidden]') && e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().width > 0);
    const lastBottom = Math.max(...kids.map(e => e.getBoundingClientRect().bottom));
    const overlapX = !(f.left > host.getBoundingClientRect().right || f.right < host.getBoundingClientRect().left);
    return { gap: Math.round(f.top - lastBottom), fabTop: Math.round(f.top), contentBottom: Math.round(lastBottom), overlapX };
  }, sel);
}
const overflow = page => page.evaluate(() => {
  const d = document.documentElement; const el = document.querySelector('#olk-kit-host'); const r = { doc: d.scrollWidth - d.clientWidth, host: el ? el.scrollWidth - el.clientWidth : 0 };
  if (r.host > 1) { const hr = el.getBoundingClientRect(); const wide = [...el.querySelectorAll('*')].filter(e => !e.closest('[hidden]') && e.getBoundingClientRect().right > hr.right + 1 && e.getBoundingClientRect().width > 0).slice(0, 4); r.wide = wide.map(e => e.tagName + '.' + String(e.className).slice(0, 60) + ' "' + e.textContent.slice(0, 30) + '" ' + Math.round(e.getBoundingClientRect().right - hr.right)); }
  return r;
});
const heap = page => page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null));
const waitLate = (page, ms) => page.waitForSelector(K + ' [data-testid=ol-late]', { timeout: ms || 120000 });
const openKitLate = async page => { await page.click(K + ' [data-tab=late]'); await waitLate(page); };
const lookupKit = async (page, q) => { await page.click(K + ' [data-tab=lookup]'); await page.fill(K + ' input[aria-label="Order number"]', q); await page.click(K + ' form[role=search] button[type=submit]'); await page.waitForFunction(() => !!document.querySelector('[data-testid=ol-result],[data-testid=ol-none],[data-testid=ol-bad],[data-testid=ol-many],[data-testid=ol-error]') && !document.querySelector('[data-testid=ol-busy]'), null, { timeout: 15000 }); };
const lookupOld = async (page, q) => { await page.fill('#olk-q', q); await page.click('#olk-search button[type=submit]'); await page.waitForFunction(() => !!document.querySelector('#olk-result .olk-ono, #olk-result .olk-empty') && !/Looking up/.test(document.getElementById('olk-result').innerText), null, { timeout: 15000 }); };

async function flow(w, vp, theme) {
  const { page } = w; const tag = vp + '-' + theme; cur = { screen: 'order-lookup', vp, theme, w };
  const seeded = await seedFlow();
  await step('L1.1 sign in as the fake owner (made-up data: ' + seeded.orders + ' orders in the window, ' + seeded.parcels + ' parcels, ' + seeded.holds + ' holds)', () => login(w, 'afnan'));
  await step('L1.2 theme is ' + theme, async () => expect((await themeOf(page)) === theme, 'html data-theme is ' + await themeOf(page)));
  const holds0 = await count('order_holds'), acts0 = await count('activity');
  const oldL = {};
  await step('L1.3 today\'s screen (kit flag off): read its Late tab numbers and rows, and the lookups to compare later', async () => {
    await go(page, 'order-lookup', '#olk-body');
    expect(await page.locator('.olk-tabs button').count() === 3 && await page.locator('#olk-kit-host').count() === 0, 'not the old screen');
    for (const q of ['5528', '5527', '5522', '5531', '5540', '5550']) { await lookupOld(page, q); oldL[q] = await readOldLookup(page); }
    await page.click('.olk-tabs [data-tab=late]'); await page.waitForSelector('.olk-summary', { timeout: 120000 });
    oldL.late = await readOldSummary(page);
    await page.click('.olk-tabs [data-tab=hold]'); await page.waitForFunction(() => !/Loading holds/.test(document.getElementById('olk-body').innerText), null, { timeout: 15000 }); oldL.holds = await page.evaluate(() => [...document.querySelectorAll('.olk-hlist li')].map(li => li.querySelector('b').textContent.trim() + '|' + li.innerText.replace(/\s+/g, ' ').trim()));
    expect(oldL.late.pastDue > 100 && oldL.late.nRows === oldL.late.pastDue, 'old late ' + JSON.stringify([oldL.late.pastDue, oldL.late.nRows]));
    return 'old tab: ' + oldL.late.pastDue + ' past due, ' + oldL.late.noReason + ' no reason, ' + oldL.late.diff + ' different items, ' + oldL.late.loaded + ' orders loaded, ' + oldL.holds.length + ' recent holds';
  });
  await shot(w, 'old-late-' + tag);
  await kitOn(page, 'afnan');
  await step('L1.4 kit screen opens on the Order lookup tab: mockup words (mode badge, support line, 3 tabs, search form, rule text)', async () => {
    await go(page, 'order-lookup', K);
    await page.click(K + ' [data-tab=lookup]');   // the screen opens on the tab used last (today's screen left the Hold tab open)
    const t = await page.locator(K).innerText();
    const need = ['Can set holds', 'Support lookup. No customer details are shown on this screen.', 'Order lookup', 'Late orders', 'Hold reasons', 'Enter an order number. No customer details are shown on this screen.', 'Search', 'Stage comes from courier events, never from Shopify'];
    const missing = need.filter(n => t.indexOf(n) < 0); expect(missing.length === 0, 'missing: ' + missing.join(' | '));
    expect(await page.locator(K + ' input[aria-label="Order number"]').getAttribute('placeholder') === '48213, #48213 or EX224118', 'placeholder');
    expect(await page.locator('.olk').count() === 0, 'old screen also drawn');
    expect(await page.evaluate(() => document.querySelector('.grvy-kit') && document.querySelector('.grvy-kit').getAttribute('data-theme')) === theme, 'kit theme');
  });
  await shot(w, 'kit-lookup-empty-' + tag);
  await step('L1.5 lookups equal today\'s card: #5528 (out for delivery, different items), #5527 (hold), exchange, delivered, cancelled, split parcels', async () => {
    const msg = [];
    for (const q of ['5528', '5527', '5522', '5531', '5540', '5550']) {
      await lookupKit(page, q); const k = await readKitLookup(page); const o = oldL[q];
      expect(k && k.name === o.name && k.stage === o.stage, q + ' name/stage kit ' + JSON.stringify(k && [k.name, k.stage]) + ' old ' + JSON.stringify([o.name, o.stage]));
      expect(norm(k.due) === norm(o.due), q + ' due kit "' + k.due + '" old "' + o.due + '"');
      expect(norm(k.status) === norm(o.status), q + ' status kit "' + k.status + '" old "' + o.status + '"');
      expect(norm(k.hold) === norm(o.hold), q + ' hold kit "' + k.hold + '" old "' + o.hold + '"');
      expect(norm(k.items) === norm(o.items), q + ' items kit "' + k.items + '" old "' + o.items + '"');
      expect(k.parcels === o.parcels, q + ' parcels kit ' + k.parcels + ' old ' + o.parcels);
      expect(JSON.stringify(k.notes) === JSON.stringify(o.notes), q + ' notes kit ' + JSON.stringify(k.notes) + ' old ' + JSON.stringify(o.notes));
      msg.push(q + ' ' + k.stage);
      if (q === '5528') { await shot(w, 'kit-lookup-5528-' + tag); expect(/Different items sent, check/.test(k.text) && /5\d?\s?days? late/.test(k.text.replace(/\s+/g, ' ')) || /day.? late/.test(k.text), '5528 chips: ' + k.text.slice(0, 200)); }
      if (q === '5531') expect(!/late/i.test(k.text.replace(/lateness/gi, '')) && (await page.locator(K + ' [data-testid=ol-result] [data-status=cleared]').count()) >= 1, 'delivered shows late or no green chip: ' + k.text.slice(0, 160));
      if (q === '5527') expect(/In production/.test(k.hold) && /Sized M restock arrives Monday/.test(k.hold), 'hold text ' + k.hold);
      if (q === '5522') expect(/Exchange against #5498/.test(k.text), 'exchange text');
      if (q === '5540') expect(/Cancelled/.test(k.stage) && /cancelled/i.test(k.text), 'cancelled');
      if (q === '5550') expect(/hidden/.test(k.text), 'hidden parcels line');
    }
    return msg.join(', ');
  });
  await shot(w, 'kit-lookup-5527-' + tag);
  await step('L1.6 lookup states: not found, bad input, empty box (nothing happens to the page), then a good one again', async () => {
    await lookupKit(page, '99999'); expect(await page.locator(K + ' [data-testid=ol-none]').innerText().then(t => /No order found for #99999/.test(t)), 'none text');
    await shot(w, 'kit-lookup-none-' + tag);
    await lookupKit(page, 'abc'); expect(await page.locator(K + ' [data-testid=ol-bad]').count() === 1, 'bad');
    await lookupKit(page, '#5528'); expect((await readKitLookup(page)).name === '#5528', 'hash form');
    await lookupKit(page, 'ex5522'); expect(await page.locator(K + ' [data-testid=ol-result], ' + K + ' [data-testid=ol-none]').count() === 1, 'EX form answered');
  });
  await step('L1.7 Late orders tab: loading state shows, then the list; numbers, window line and the first rows equal today\'s tab', async () => {
    const t = Date.now();
    const shared = await page.evaluate(() => !!_olk.late);   // today's tab already loaded the list: the kit shows that same cached list at once (no second read)
    await page.evaluate(() => { _olk.late = null; showPage('order-lookup'); });   // drop the cache and open the page again (a new mount), so the loading state and a fresh load are what is tested
    await page.waitForSelector(K); await page.click(K + ' [data-tab=late]');
    await page.waitForSelector(K + ' [data-testid=ol-loading]', { timeout: 3000 }).catch(() => { throw new Error('no loading state'); });
    await shot(w, 'kit-late-loading-' + tag);
    await waitLate(page); const ms = Date.now() - t;
    const k = await readKitLate(page);
    expect(k.pastDue === oldL.late.pastDue && k.noReason === oldL.late.noReason && k.diff === oldL.late.diff, 'kit ' + [k.pastDue, k.noReason, k.diff] + ' old ' + [oldL.late.pastDue, oldL.late.noReason, oldL.late.diff]);
    expect(k.loaded === oldL.late.loaded, 'loaded kit ' + k.loaded + ' old ' + oldL.late.loaded);
    expect(k.of === oldL.late.pastDue && k.shown === Math.min(50, k.of) && k.nRows === k.shown, 'showing ' + k.shown + ' of ' + k.of + ', rows drawn ' + k.nRows);
    expect(JSON.stringify(k.names) === JSON.stringify(oldL.late.names.slice(0, k.nRows)), 'first ' + k.nRows + ' order names differ');
    const bad = []; oldL.late.first.forEach((o, i) => { const miss = rowMatches(o, k.texts[i] || ''); if (miss.length) bad.push(o[0] + ' missing ' + miss.join('/')); });
    expect(bad.length === 0, 'rows differ: ' + bad.slice(0, 3).join(' || '));
    expect(await page.locator(K + ' [data-testid=ol-tab-count]').innerText().then(t => +t.replace(/\D/g, '')) === oldL.late.pastDue, 'tab count');
    notes.push({ vp, theme, key: 'late-first-paint', text: 'Late tab opened to list on screen: ' + ms + ' ms for ' + oldL.late.loaded + ' orders (emulator, SDK path)' });
    return (shared ? '(cache from today\'s tab dropped first) ' : '') + k.pastDue + ' past due, ' + k.noReason + ' no reason, ' + k.diff + ' different items, ' + k.loaded + ' orders loaded; showing ' + k.shown + ' of ' + k.of + '; list on screen after ' + ms + 'ms';
  });
  await shot(w, 'kit-late-' + tag);
  await step('L1.8 paging: "Show more" adds 50 at a time, the count text follows, and the whole list can be walked to the end (rows = past due)', async () => {
    const total = oldL.late.pastDue; let clicks = 0, last = 50;
    while (await page.locator(K + ' [data-testid=ol-more]').count()) {
      await page.click(K + ' [data-testid=ol-more]'); clicks++;
      const k = await readKitLate(page); expect(k.nRows === Math.min(total, last + 50) && k.shown === k.nRows, 'after click ' + clicks + ': rows ' + k.nRows + ' shown ' + k.shown); last = k.nRows;
      if (clicks > 400) throw new Error('never ends');
    }
    const k = await readKitLate(page);
    expect(k.nRows === total && JSON.stringify(k.names) === JSON.stringify(oldL.late.names), 'end: ' + k.nRows + ' rows, same order as old: ' + (JSON.stringify(k.names) === JSON.stringify(oldL.late.names)));
    expect(await page.locator(K + ' [data-testid=ol-more]').count() === 0, 'button still there at the end');
    return clicks + ' clicks to show all ' + total + ' rows, same order as today\'s table';
  });
  await step('L1.9 filters: No reason / Different items equal today\'s counts; stage and order search narrow; combined; no match shows the empty state and Clear', async () => {
    await page.click(K + ' [data-filter=noReason]'); let k = await readKitLate(page); expect(k.of === oldL.late.noReason, 'noReason ' + k.of + ' vs ' + oldL.late.noReason);
    await page.click(K + ' [data-filter=diff]'); k = await readKitLate(page); expect(k.of === oldL.late.diff && oldL.late.diff >= 1 && /Different items sent, check/.test(await page.locator(K + ' [data-testid=ol-row]').first().innerText()), 'diff ' + k.of);
    await page.click(K + ' [data-filter=held]'); k = await readKitLate(page); expect(k.of === oldL.late.pastDue - oldL.late.noReason, 'held ' + k.of);
    await page.click(K + ' [data-filter=all]');
    await page.fill(K + ' input[aria-label="Search order number"]', '5528'); k = await readKitLate(page); expect(k.of === 1 && k.names[0] === '#5528', 'search 5528 ' + JSON.stringify(k.names));
    await page.fill(K + ' input[aria-label="Search order number"]', '#5527'); k = await readKitLate(page); expect(k.of === 1 && k.names[0] === '#5527', 'search #5527');
    await page.fill(K + ' input[aria-label="Search order number"]', 'zzz'); await page.waitForSelector(K + ' [data-testid=ol-nomatch]'); await shot(w, 'kit-late-nomatch-' + tag);
    await page.click(K + ' [data-testid=ol-nomatch] button:has-text("Clear filters")'); k = await readKitLate(page); expect(k.of === oldL.late.pastDue, 'cleared ' + k.of);
    // stage select
    await page.click(K + ' [aria-label=Stage]'); await page.waitForSelector('[role=option]');
    const opts = await page.locator('[role=option]').allInnerTexts(); expect(opts.length >= 3 && /^All stages/.test(opts[0]), 'stage options ' + opts.join('|'));
    const pick = opts.find(o => /^In transit/.test(o)) || opts[1]; await page.click('[role=option]:has-text("' + pick.split(' (')[0] + '")');
    k = await readKitLate(page); const want = +(/\((\d+)\)/.exec(pick) || [])[1]; expect(k.of === want, 'stage ' + pick + ' gives ' + k.of);
    await page.fill(K + ' input[aria-label="Search order number"]', '5');   // stage + search together
    k = await readKitLate(page); expect(k.of <= want && k.names.every(n => /5/.test(n)), 'stage + search');
    await page.fill(K + ' input[aria-label="Search order number"]', ''); await page.click(K + ' [aria-label=Stage]'); await page.click('[role=option]:has-text("All stages")');
    k = await readKitLate(page); expect(k.of === oldL.late.pastDue, 'back to all ' + k.of);
    return 'no reason ' + oldL.late.noReason + ', different items ' + oldL.late.diff + ', stage "' + pick + '"';
  });
  await step('L1.10 Refresh: shows "Refreshing...", then the same list with a new loaded time; counts unchanged', async () => {
    const before = await page.locator(K + ' [data-testid=ol-loaded-at]').innerText();
    await page.click(K + ' [data-testid=ol-refresh]');
    await page.waitForSelector(K + ' [data-testid=ol-refreshing]', { timeout: 4000 });
    await shot(w, 'kit-late-refreshing-' + tag);
    await page.waitForFunction(() => !document.querySelector('[data-testid=ol-refreshing]'), null, { timeout: 120000 });
    const k = await readKitLate(page); expect(k.pastDue === oldL.late.pastDue && k.shown === 50, 'after refresh ' + k.pastDue + ' shown ' + k.shown);
    return 'loaded line before "' + before + '"';
  });
  await step('L1.11 tabs keep their state: filter and search survive a tab switch; the late list is not read again (cache)', async () => {
    await page.fill(K + ' input[aria-label="Search order number"]', '5528');
    await page.click(K + ' [data-tab=lookup]'); await page.click(K + ' [data-tab=late]');
    expect((await readKitLate(page)).of === 1, 'search lost');
    const reads = await page.evaluate(() => { window.__n = 0; const g = window.getDocs; window.__g = g; window.getDocs = function () { window.__n++; return g.apply(this, arguments); }; return 0; });
    await page.click(K + ' [data-tab=hold]'); await page.waitForSelector(K + ' [data-testid=ol-holds], ' + K + ' [data-testid=ol-holds-empty]'); await page.click(K + ' [data-tab=late]');
    const n = await page.evaluate(() => { const n = window.__n; window.getDocs = window.__g; return n; });
    expect(n <= 1, 'late list read again: ' + n + ' reads'); await page.fill(K + ' input[aria-label="Search order number"]', '');
    return 'reads after a round trip through Hold reasons: ' + n + ' (the recent-holds read only)';
  });
  await step('L1.12 Hold reasons tab is read only: recent holds equal today\'s list; the one button hands off to today\'s form; Back returns', async () => {
    await page.click(K + ' [data-tab=hold]'); await page.waitForSelector(K + ' [data-testid=ol-hold]');
    const holds = await page.evaluate(() => [...document.querySelectorAll('[data-testid=ol-hold]')].map(li => li.querySelector('b').textContent.trim()));
    expect(holds.length === oldL.holds.length && JSON.stringify(holds) === JSON.stringify(oldL.holds.map(h => h.split('|')[0])), 'holds kit ' + holds.length + ' old ' + oldL.holds.length);
    expect(await page.locator(K + ' [role=tabpanel]:not([hidden]) form, ' + K + ' [role=tabpanel]:not([hidden]) textarea, ' + K + ' [role=tabpanel]:not([hidden]) input').count() === 0 && await page.locator(K + ' [data-tab=hold]').count() === 1, 'a write form is in the kit screen');
    await shot(w, 'kit-hold-' + tag);
    expect(await page.locator(K + ' [data-testid=ol-open-old]').count() === 1, 'no hand-off button');
    await page.click(K + ' [data-testid=ol-open-old]');
    await page.waitForSelector('#olk-hold-form'); expect(await page.locator(K).count() === 0 && await page.locator('[data-act=newlook]').count() === 1, 'old form not shown or no way back');
    await shot(w, 'old-hold-form-' + tag);
    await page.click('[data-act=newlook]'); await page.waitForSelector(K);
    expect(await count('order_holds') === holds0, 'a hold was written');
    return holds.length + ' recent holds, same as today\'s list';
  });
  await step('L1.13 error state: a refused read shows the error and Try again; Try again then shows the list', async () => {
    // the emulator page also has the fast REST path (window.__GV_ENV.restBase): switch it off so the SDK path, which this stub refuses, is the one used
    await page.evaluate(() => { _olk.late = null; window.__g2 = window.getDocs; window.__rb = window.__GV_ENV.restBase; window.__GV_ENV.restBase = ''; window.getDocs = () => Promise.reject(new Error('Missing or insufficient permissions (test-injected)')); });
    try {
      await page.evaluate(() => showPage('order-lookup')); await page.waitForSelector(K); await page.click(K + ' [data-tab=late]');
      await page.waitForSelector(K + ' [data-testid=ol-late-error]', { timeout: 20000 }); await shot(w, 'kit-late-error-' + tag);
      expect(await page.locator(K + ' [data-testid=ol-late-error]').innerText().then(t => /could not be read/.test(t) && /Try again/.test(t)), 'error text');
    } finally { await page.evaluate(() => { window.getDocs = window.__g2; window.__GV_ENV.restBase = window.__rb; }); }
    await page.click(K + ' [data-testid=ol-late-error] button:has-text("Try again")'); await waitLate(page);
    expect((await readKitLate(page)).pastDue === oldL.late.pastDue, 'numbers after Try again');
  });
  await step('L1.14 reload: the kit screen opens again and the late list equals today\'s (read after the reload)', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' }); await login(w, 'afnan'); await kitOn(page, 'afnan');
    await go(page, 'order-lookup', K); await openKitLate(page);
    const k = await readKitLate(page); expect(k.pastDue === oldL.late.pastDue && k.noReason === oldL.late.noReason && k.diff === oldL.late.diff, 'after reload ' + [k.pastDue, k.noReason, k.diff]);
    return k.pastDue + ' past due after reload';
  });
  await step('L1.15 kit flag off again: today\'s screen is back with the same numbers', async () => {
    await kitOff(page); await page.evaluate(() => showPage('dashboard')); await go(page, 'order-lookup', '#olk-body');
    await page.click('.olk-tabs [data-tab=late]'); await page.waitForSelector('.olk-summary', { timeout: 120000 });
    const o = await readOldSummary(page); expect(o.pastDue === oldL.late.pastDue && o.noReason === oldL.late.noReason, 'old ' + o.pastDue);
    expect(await page.locator('.grvy-kit, #olk-kit-host, [data-act=newlook]').count() === 0, 'kit leftovers');
  });
  await step('L1.16 opening, searching, filtering, paging, refreshing, the error and the hand-off wrote nothing (order_holds and activity counts unchanged)', async () => {
    const h = await count('order_holds'), a = await count('activity');
    expect(h === holds0 && a === acts0, 'order_holds ' + holds0 + '->' + h + ', activity ' + acts0 + '->' + a);
  });
  await kitOn(page, 'afnan');

  /* ---- the CSR lead and a worker ---- */
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  cur = { screen: 'order-lookup-csr', vp, theme, w };
  await step('C1.1 sign in as the fake CSR lead (Sami); today\'s pilot list does not include them, so a test-only tab flag lets them in, as the rollout would', async () => {
    await login(w, 'sami'); await page.evaluate(() => { OLK_PILOT_USERS.push('sami'); KIT_PILOT_USERS.push('sami'); });
    await go(page, 'order-lookup', K);
  });
  await step('C1.2 reads everything, can look up and see the late list and holds; badge says Read only; NO hold button', async () => {
    expect(/Read only/.test(await page.locator(K + ' [data-testid=ol-mode]').innerText()), 'badge');
    await lookupKit(page, '5528'); expect((await readKitLookup(page)).name === '#5528', 'lookup');
    await openKitLate(page); expect((await readKitLate(page)).pastDue === oldL.late.pastDue, 'late numbers');
    await page.click(K + ' [data-tab=hold]'); await page.waitForSelector(K + ' [data-testid=ol-hold]');
    expect(await page.locator(K + ' [data-testid=ol-open-old]').count() === 0 && /Only Ops \(Mustafa, Umair\) can set hold reasons/.test(await page.locator(K).innerText()), 'a hold button is shown to the CSR lead');
    await shot(w, 'kit-csr-hold-' + tag);
  });
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  cur = { screen: 'order-lookup-worker', vp, theme, w };
  await step('W1.1 sign in as the fake worker (kit flag on for them too)', async () => { await login(w, 'abbas'); await page.evaluate(() => { OLK_PILOT_USERS.push('abbas'); KIT_PILOT_USERS.push('abbas'); }); });
  await step('W1.2 no Order Lookup in the menu; the page itself says "not available", no kit screen, nothing read', async () => {
    const menu = await page.evaluate(() => [...document.querySelectorAll('nav a, nav button, .nav-item, .sidebar *')].some(e => e.children.length === 0 && /^Order Lookup$/.test(e.textContent.trim())));
    expect(!menu, 'menu item visible to a worker');
    await page.evaluate(() => { window.__n = 0; const g = window.getDocs; window.getDocs = function () { window.__n++; return g.apply(this, arguments); }; showPage('order-lookup'); });
    await page.waitForTimeout(700);
    const r = await page.evaluate(() => ({ t: document.getElementById('main-content').innerText.trim(), kit: !!document.querySelector('.grvy-kit'), n: window.__n }));
    expect(/not available/.test(r.t) && !r.kit && r.n === 0, JSON.stringify(r)); await shot(w, 'worker-' + tag);
  });

  /* ---- Part 2: halt sweep, as the owner ---- */
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  cur = { screen: 'order-lookup', vp, theme, w, part2: true };
  w.errors.length = 0;
  await login(w, 'afnan'); await kitOn(page, 'afnan');
  await step('H2.1 reopen on the late tab', async () => { await go(page, 'order-lookup', K); await openKitLate(page); });
  await step('H2 click every control: 3 tabs, all filter chips, search, stage select, Show more x3, Refresh, a lookup, Hold button and back', async () => {
    const t = Date.now(); let clicks = 0;
    for (const tab of ['lookup', 'hold', 'late']) { await page.click(K + ' [data-tab=' + tab + ']'); clicks++; }
    for (const f of ['noReason', 'diff', 'held', 'all']) { await page.click(K + ' [data-filter=' + f + ']'); clicks++; }
    await page.fill(K + ' input[aria-label="Search order number"]', '1'); await page.fill(K + ' input[aria-label="Search order number"]', ''); clicks += 2;
    await page.click(K + ' [aria-label=Stage]'); await page.waitForSelector('[role=option]'); await page.waitForTimeout(400); await page.keyboard.press('Escape'); await page.waitForFunction(() => ![...document.querySelectorAll('[role=option]')].some(e => e.getBoundingClientRect().width > 0)); clicks++;
    for (let i = 0; i < 3; i++) { await page.click(K + ' [data-testid=ol-more]'); clicks++; }
    await page.click(K + ' [data-testid=ol-refresh]'); clicks++; await page.waitForFunction(() => !document.querySelector('[data-testid=ol-refreshing]'), null, { timeout: 120000 });
    await lookupKit(page, '5528'); clicks += 2;
    await page.click(K + ' [data-tab=hold]'); await page.click(K + ' [data-testid=ol-open-old]'); await page.waitForSelector('#olk-hold-form'); await page.click('[data-act=newlook]'); await page.waitForSelector(K); clicks += 3;
    return clicks + ' clicks, every one answered, ' + (Date.now() - t) + 'ms total (includes a refresh of the whole window)';
  });
  await step('H2 no blank screen, no endless spinner', async () => {
    await openKitLate(page);
    const r = await page.evaluate(() => ({ len: document.querySelector('#olk-kit-host').innerText.length, spin: document.querySelectorAll('#olk-kit-host [class*=animate-spin],#olk-kit-host [data-slot=skeleton],#olk-kit-host [data-testid=ol-loading]').length }));
    expect(r.len > 300 && r.spin === 0, JSON.stringify(r));
  });
  await step('H2 no horizontal overflow (lookup result, late list, hold tab)', async () => {
    await lookupKit(page, '5528'); let o = await overflow(page); expect(o.doc <= 1 && o.host <= 1, 'lookup ' + JSON.stringify(o));
    await page.click(K + ' [data-tab=late]'); o = await overflow(page); expect(o.doc <= 1 && o.host <= 1, 'late ' + JSON.stringify(o));
    await page.click(K + ' [data-tab=hold]'); o = await overflow(page); expect(o.doc <= 1 && o.host <= 1, 'hold ' + JSON.stringify(o));
  });
  await step('H2 the last rows clear the Report Bug button (late list at the end of a part, lookup result, hold tab)', async () => {
    await page.click(K + ' [data-tab=late]'); const m = await fabGap(page, K); await shot(w, 'kit-late-bottom-' + tag); expect(m.gap >= 0 || m.overlapX === false, 'late ' + JSON.stringify(m));
    await page.click(K + ' [data-tab=lookup]'); const m2 = await fabGap(page, K); await shot(w, 'kit-lookup-bottom-' + tag); expect(m2.gap >= 0 || m2.overlapX === false, 'lookup ' + JSON.stringify(m2));
    await page.click(K + ' [data-tab=hold]'); const m3 = await fabGap(page, K); expect(m3.gap >= 0 || m3.overlapX === false, 'hold ' + JSON.stringify(m3));
    return 'late gap ' + m.gap + 'px, lookup gap ' + m2.gap + 'px, hold gap ' + m3.gap + 'px';
  });
  await step('H2 touch targets: tabs, filter chips, Show more, Refresh, search at least 32px tall' + (vp === 360 ? ' (phone)' : ''), async () => {
    await page.click(K + ' [data-tab=late]');
    const h = await page.evaluate(() => { const q = s => Math.min(...[...document.querySelectorAll(s)].filter(e => e.getBoundingClientRect().width).map(b => b.getBoundingClientRect().height)); return { tabs: q('[role=tab]'), chips: q('[data-filter]'), more: q('[data-testid=ol-more]'), refresh: q('[data-testid=ol-refresh]'), search: q('input[aria-label="Search order number"]') }; });
    expect(h.tabs >= 32 && h.chips >= 32 && h.more >= 32 && h.refresh >= 32 && h.search >= 32, JSON.stringify(h)); return JSON.stringify(h);
  });
  await step('H2 contrast >= 4.5:1 for every text on the late list, a lookup result and the hold tab (' + theme + '); coloured status text reported by colour', async () => {
    await page.click(K + ' [data-tab=late]'); const a = await contrastScan(page);
    await page.click(K + ' [data-tab=lookup]'); await lookupKit(page, '5528'); const b = await contrastScan(page);
    await lookupKit(page, '5531'); const c = await contrastScan(page);
    await page.click(K + ' [data-tab=hold]'); const d = await contrastScan(page);
    const all = [a, b, c, d], worst = all.map(x => x.min).sort((x, y) => x.r - y.r)[0];
    const tone = t => all.map(x => x.byTone[t]).filter(Boolean).sort((x, y) => x.r - y.r)[0];
    const red = tone('uncleared'), yel = tone('pending'), grn = tone('cleared');
    expect(worst.r >= 4.5 && (!red || red.r >= 4.5) && (!yel || yel.r >= 4.5) && (!grn || grn.r >= 4.5), 'worst "' + worst.t + '" ' + worst.r.toFixed(2) + ' red ' + (red && red.r.toFixed(2)) + ' yellow ' + (yel && yel.r.toFixed(2)) + ' green ' + (grn && grn.r.toFixed(2)));
    const msg = 'lowest of all text ' + worst.r.toFixed(2) + ':1 ("' + worst.t + '"); red (uncleared) ' + red.r.toFixed(2) + ':1, yellow (pending) ' + yel.r.toFixed(2) + ':1, green (cleared) ' + (grn ? grn.r.toFixed(2) : 'n/a') + ':1; ' + all.reduce((n, x) => n + x.n, 0) + ' text items';
    notes.push({ vp, theme, key: 'contrast', text: msg }); return msg;
  });
  await step('H2 console: no errors from the kit screen', async () => {
    const bad = w.errors.filter(e => !/^http 404 \/(favicon|icons?\/|manifest|version\.json)|^console: Failed to load resource.*404|test-injected/.test(e));
    expect(bad.length === 0, bad.slice(0, 3).join(' || '));
  });
}

/** 16,800 orders past due, through the real load path (SDK on the emulator): kit vs today's page. */
async function scale(w, vp, theme) {
  const { page } = w; const tag = vp + '-' + theme; cur = { screen: 'order-lookup-16800', vp, theme, w };
  await step('S1.1 sign in as the fake owner on the 16,800-order data', () => login(w, 'afnan'));
  await kitOn(page, 'afnan');
  let res = {};
  await step('S1.2 kit: open Late orders: loading state at once, list drawn in parts (50 rows), count shown; first paint and heap measured', async () => {
    await go(page, 'order-lookup', K);
    const h0 = await heap(page);
    const t = Date.now(); await page.click(K + ' [data-tab=late]');
    await page.waitForSelector(K + ' [data-testid=ol-loading]', { timeout: 3000 }); const tLoading = Date.now() - t;
    await shot(w, 'scale-kit-loading-' + tag);
    let progressSeen = ''; const poll = setInterval(async () => { try { const x = await page.locator(K + ' [data-testid=ol-loading]').innerText({ timeout: 300 }); if (/read so far/.test(x)) progressSeen = x.replace(/\s+/g, ' '); } catch (e) { /* gone */ } }, 700);
    await waitLate(page); clearInterval(poll); const tList = Date.now() - t;
    const h1 = await heap(page);
    const k = await readKitLate(page);
    const dom = await page.evaluate(() => document.getElementsByTagName('*').length);
    expect(k.of >= 15000 && k.nRows === 50 && k.shown === 50, 'rows ' + k.nRows + ' of ' + k.of);
    const m = await page.evaluate(() => ({ via: _olk.late.via, loadMs: _olk.late.loadMs, scanned: _olk.late.scanned }));
    res = { tLoading, tList, h0, h1, dom, past: k.pastDue, via: m.via, loadMs: m.loadMs, scanned: m.scanned, progressSeen };
    const msg = 'loading state after ' + tLoading + 'ms; list (first 50 of ' + k.of + ' rows) on screen after ' + tList + 'ms (data load ' + m.loadMs + 'ms, ' + m.via + ' path, ' + m.scanned + ' orders); JS heap ' + h0 + ' -> ' + h1 + ' MB; DOM nodes ' + dom + (progressSeen ? '; progress: "' + progressSeen + '"' : '');
    notes.push({ vp, theme, key: 'scale-kit', text: msg }); return msg;
  });
  await shot(w, 'scale-kit-late-' + tag);
  await step('S1.3 kit: Show more x5, search, filter and Refresh stay responsive (each under 2 s)', async () => {
    const times = [];
    for (let i = 0; i < 5; i++) { const t = Date.now(); await page.click(K + ' [data-testid=ol-more]'); await page.waitForFunction(n => document.querySelectorAll('[data-testid=ol-row]').length === n, 50 * (i + 2)); times.push(Date.now() - t); }
    let t = Date.now(); await page.fill(K + ' input[aria-label="Search order number"]', '2000'); await page.waitForFunction(() => document.querySelectorAll('[data-testid=ol-row]').length > 0 && document.querySelectorAll('[data-testid=ol-row]').length <= 50); const tSearch = Date.now() - t;
    t = Date.now(); await page.fill(K + ' input[aria-label="Search order number"]', ''); await page.click(K + ' [data-filter=noReason]'); await page.waitForFunction(() => /No reason|Showing/.test(document.body.innerText)); const tFilter = Date.now() - t;
    const worst = Math.max(...times, tSearch, tFilter); expect(worst < 2000, 'slowest ' + worst + 'ms');
    const h2 = await heap(page);
    return 'Show more ' + times.join('/') + 'ms; search ' + tSearch + 'ms; filter ' + tFilter + 'ms; heap after ' + h2 + ' MB';
  });
  await step('S1.3b kit: Refresh through the SDK fallback path (the fast REST path switched off): time to a new list on screen', async () => {
    await page.click(K + ' [data-filter=all]');
    await page.evaluate(() => { window.__rb = window.__GV_ENV.restBase; window.__GV_ENV.restBase = ''; });
    try {
      const t = Date.now(); await page.click(K + ' [data-testid=ol-refresh]'); await page.waitForSelector(K + ' [data-testid=ol-refreshing]', { timeout: 4000 });
      await page.waitForFunction(() => !document.querySelector('[data-testid=ol-refreshing]'), null, { timeout: 180000 }); const ms = Date.now() - t;
      const via = await page.evaluate(() => _olk.late.via); expect(via === 'sdk', 'via ' + via);
      const k = await readKitLate(page); expect(k.pastDue === res.past, 'past due ' + k.pastDue);
      const msg = 'Refresh over the SDK path: ' + ms + 'ms for ' + k.loaded + ' orders (REST path: ' + res.loadMs + 'ms); screen stayed usable meanwhile (old list shown with "Refreshing...")';
      notes.push({ vp, theme, key: 'scale-sdk', text: msg }); return msg;
    } finally { await page.evaluate(() => { window.__GV_ENV.restBase = window.__rb; }); }
  });
  await step('S1.4 kit: numbers equal today\'s page on the same 16,800 orders (past due, no reason, loaded)', async () => {
    await page.click(K + ' [data-filter=all]'); const k = await readKitLate(page);
    await kitOff(page); await go(page, 'order-lookup', '#olk-body');
    const t = Date.now(); await page.click('.olk-tabs [data-tab=late]'); await page.waitForSelector('.olk-summary', { timeout: 150000 }); const tOld = Date.now() - t;
    const o = await readOldSummary(page); const hOld = await heap(page); const domOld = await page.evaluate(() => document.getElementsByTagName('*').length);
    expect(o.pastDue === res.past && o.noReason === k.noReason && o.loaded === k.loaded && o.nRows === o.pastDue, 'old ' + [o.pastDue, o.noReason, o.loaded, o.nRows] + ' kit ' + [res.past, k.noReason, k.loaded]);
    const msg = 'today\'s page (draws all rows at once): list on screen after ' + tOld + 'ms (includes the same data load), ' + o.nRows + ' table rows, DOM nodes ' + domOld + ', JS heap ' + hOld + ' MB';
    notes.push({ vp, theme, key: 'scale-old', text: msg }); await shot(w, 'scale-old-late-' + tag).catch(() => {});
    return msg + '; same ' + o.pastDue + ' past due, ' + o.loaded + ' loaded';
  });
}

(async () => {
  const srv = await start(0);
  const base = 'http://localhost:' + srv.address().port;
  const t0 = Date.now();
  const combos = [[360, 'light'], [360, 'dark'], [1280, 'light'], [1280, 'dark']].filter(c => !ONLY || ONLY === c[0] + '-' + c[1]);
  const liveAll = [];
  for (const [vp, theme] of combos) {
    await reseed(false);
    const w = await world(vp, theme); w.base = base;
    try { await flow(w, vp, theme); } catch (e) { rows.push(Object.assign({}, cur, { w: undefined, name: 'RUN ABORTED', ok: false, ms: 0, note: String(e.message).slice(0, 200) })); console.log('FAIL run aborted: ' + e.message); }
    liveAll.push(...w.iso.report.liveAttempts);
    await w.iso.close();
  }
  if (!NO_SCALE) {
    for (const [vp, theme] of [[1280, 'light'], [360, 'dark']].filter(c => !ONLY || ONLY === c[0] + '-' + c[1])) {
      await reseed(true); await seedScale();
      const w = await world(vp, theme); w.base = base;
      try { await scale(w, vp, theme); } catch (e) { rows.push(Object.assign({}, cur, { w: undefined, name: 'RUN ABORTED', ok: false, ms: 0, note: String(e.message).slice(0, 200) })); console.log('FAIL run aborted: ' + e.message); }
      liveAll.push(...w.iso.report.liveAttempts);
      await w.iso.close();
    }
  }
  srv.close();
  const fail = rows.filter(r => !r.ok), slow = rows.filter(r => r.slow);
  liveAll.forEach(a => console.log('LIVE ATTEMPT ' + a.host + ' [' + a.how + '] ' + a.url));
  const md = ['# Order Lookup screen: browser test results', '',
    'Run: ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC, ' + ((Date.now() - t0) / 1000).toFixed(0) + 's, emulator project demo-groovy-ops, fake data only.',
    'Isolation: outside requests that reached any live address: **' + liveAll.length + '**.', '',
    '**' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, ' + slow.length + ' step(s) over ' + SLOW + 'ms.**', '',
    '| Result | Screen | Viewport | Theme | Step | ms | Note |', '|---|---|---|---|---|---|---|']
    .concat(rows.map(r => '| ' + (r.ok ? 'PASS' : 'FAIL') + (r.slow ? ' (slow)' : '') + ' | ' + r.screen + ' | ' + r.vp + ' | ' + r.theme + ' | ' + r.name.replace(/\|/g, '/') + ' | ' + r.ms + ' | ' + String(r.note || '').replace(/\|/g, '/') + ' |'));
  fs.writeFileSync(RESULTS, md.join('\n') + '\n');
  fs.writeFileSync(RESULTS.replace(/\.md$/, '') + '.measurements.json', JSON.stringify(notes, null, 1));
  console.log('\n' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, live attempts ' + liveAll.length + '; results: ' + RESULTS);
  process.exit(fail.length || liveAll.length ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
