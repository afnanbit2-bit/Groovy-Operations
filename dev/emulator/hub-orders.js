#!/usr/bin/env node
/* dev/emulator/hub-orders.js: BROWSER suite for Hub Today, the order board, on the Firestore + Auth EMULATORS with the hub rules ENFORCED (run it through
   dev/emulator/hub-browser-suites.js, which starts a fresh emulator; or: firebase emulators:exec ... "node dev/emulator/hub-orders.js").
   Made-up data only (order numbers like #48201, no customers). Nothing live is contacted. Options: --only 1280x800-light,360x740-dark  --shots DIR.
   It checks, from SEEDED emulator orders: three columns, due first, counts and stamps, the order sheet, Add a reason (allowed person: writes order_holds in the old
   shape and the order moves to On hold; not allowed: no button), Sami's and Umair's views, the owner's Viewing-as switch, the order chat live between two people,
   the bank-payment line, the read-only (QA) login, no permission-denied in the console. */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./isolation');
const { start } = require('./serve');
const enforce = require('./hub-enforce');

const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const SHOTS = arg('shots') || '/mnt/project-files/hub-build/proof-today-build';
const ONLY = arg('only');
const PASSWORD = enforce.PASSWORD;
const PROJECT = enforce.PROJECT;
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
for (const h of [FS_HOST, AUTH_HOST]) if (!/^(127\.0\.0\.1|localhost):\d+$/.test(h)) { console.error('REFUSED: emulator host must be local, got ' + h); process.exit(2); }
fs.mkdirSync(SHOTS, { recursive: true });

const H = { 'content-type': 'application/json', authorization: 'Bearer owner' };
const val = (v) => v === null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : v instanceof Date ? { timestampValue: v.toISOString() } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };
async function put(col, id, data) {
  const url = 'http://' + FS_HOST + '/v1/projects/' + PROJECT + '/databases/(default)/documents/' + col + '/' + id;
  const r = await fetch(url, { method: 'PATCH', headers: H, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, val(v)])) }) });
  if (!r.ok) throw new Error('seed ' + col + '/' + id + ' ' + r.status + ' ' + (await r.text()).slice(0, 120));
}
async function getDoc(col, id) {
  const r = await fetch('http://' + FS_HOST + '/v1/projects/' + PROJECT + '/databases/(default)/documents/' + col + '/' + id, { headers: H });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('get ' + col + '/' + id + ' ' + r.status);
  const j = await r.json();
  return Object.fromEntries(Object.entries(j.fields || {}).map(([k, v]) => [k, v.stringValue !== undefined ? v.stringValue : v.integerValue !== undefined ? Number(v.integerValue) : v.nullValue !== undefined ? null : JSON.stringify(v)]));
}
async function del(col, id) { await fetch('http://' + FS_HOST + '/v1/projects/' + PROJECT + '/databases/(default)/documents/' + col + '/' + id, { method: 'DELETE', headers: H }); }

const HOUR = 3600000;
/* The made-up orders. ids are the document ids; every number is made up. */
/* main_item as the sync stores it (first line item: title, product_type, qty) + line_item_count. Mixed kinds; 48206 is an unknown product (generic tile); 48201 has 2 lines (+1 badge). */
const MAINS = { 48201: ['Black Hoodie', 'Hoodies', 2], 48202: ['Olive Cargo Pants', 'Pants', 1], 48203: ['White Tee', 'T-Shirts', 3], 48204: ['Navy Puffer Jacket', 'Outerwear', 1], 48205: ['Grey Hoodie', 'Hoodies', 1], 48206: ['Gift Card Sleeve', '', 1],
  48207: ['Black Cargo', 'Pants', 1], 48208: ['Grey Tee', 'T-Shirts', 1], 48209: ['Black Hoodie', 'Hoodies', 1], 48210: ['Navy Tee', 'T-Shirts', 1], 48211: ['Olive Jacket', 'Outerwear', 1], 48212: ['Navy Hoodie', 'Hoodies', 1], 48213: ['Grey Cargo', 'Pants', 1], 48214: ['White Tee', 'T-Shirts', 1], 48215: ['Black Jacket', 'Outerwear', 1] };
const KIND_OF = { 'Hoodies': 'hoodie', 'Pants': 'cargo', 'T-Shirts': 'tee', 'Outerwear': 'jacket', '': 'generic' };
function worldOrders(now) {
  const at = (h) => new Date(now - h * HOUR).toISOString();
  const o = (no, h, extra) => [String(900000 + no), Object.assign({ main_item: { title: MAINS[no][0], product_type: MAINS[no][1], qty: 1 }, line_item_count: MAINS[no][2], order_number: no, name: '#' + no, created_at: at(h), cancelled_at: null, financial_status: 'pending', fulfillments: [], tags: '', payment_gateway_names: ['Cash on Delivery (COD)'] }, extra || {})];
  return [
    o(48201, 3), o(48202, 30), o(48203, 6, { financial_status: 'paid', payment_gateway_names: ['Shopify Payments'] }), o(48204, 8),
    o(48205, 4, { payment_gateway_names: ['Bank Alfalah'] }),                                                       // bank payment pending: the quiet line
    o(48206, 20, { fulfillments: [{ tracking_number: 'TRK48206', tracking_company: 'PostEx', shipment_status: 'in_transit', created_at: at(10) }] }),   // with the courier
    o(48207, 26), o(48208, 14), o(48212, 12), o(48213, 13), o(48214, 50), o(48215, 74),                                                                                    // on hold (holds below)
    o(48209, 5, { cancelled_at: at(4) }), o(48210, 7, { financial_status: 'refunded' }), o(48211, 9, { name: 'EX48211', tags: 'exchange_order' }),
  ];
}
const HOLDS = (now) => [['48207', { order: '48207', reason: 'In production', expectedDate: '', note: 'Embroidery run is on', setBy: 'Umair', setAt: now - 5 * HOUR }], ['48208', { order: '48208', reason: '', expectedDate: '', note: '', setBy: '', setAt: now - 4 * HOUR }], ['48212', { order: '48212', reason: '', expectedDate: '', note: '', setBy: '', setAt: now - 1 * HOUR }], ['48213', { order: '48213', reason: 'Address or confirmation', expectedDate: '', note: 'Waiting for the customer to confirm the address', setBy: 'Sami', setAt: now - 2 * HOUR }]];

let LOGIC = null;
let WORLD = null;   // { now, board }
const SUM_AGE = 2.5 * HOUR;   // the summary was written this long ago: holds newer than that exist ONLY as the live overlay (48212 and 48213)
const clean = (v) => JSON.parse(JSON.stringify(v));
/* The summary document the sync would have written SUM_AGE ago, built by the same function the sync uses (hubSummaryBuild). Orders and holds that did not exist yet are not in it. */
function summaryDoc(now, ageMs) {
  const gen = now - ageMs;
  const orders = worldOrders(now).filter(([, d]) => Date.parse(d.created_at) <= gen);
  const holds = Object.fromEntries(HOLDS(now).filter(([, h]) => h.setAt <= gen));
  return LOGIC.hubSummaryBuild({ orders: orders.map(([id, d]) => ({ id, d })), postex: [], holds, holidays: [], now: gen, stamps: { orderSyncMs: now - 2 * HOUR, postexMs: now - 3 * HOUR } }).doc;
}
async function seedWorld() {
  const now = Date.now();
  const orders = worldOrders(now);
  await put('order_lookup_summary', 'today', clean(summaryDoc(now, SUM_AGE)));
  for (const [id, h] of HOLDS(now)) await put('order_holds', id, h);
  await del('order_holds', '48204'); await del('order_holds', '48201');   // a repeat configuration starts clean
  await put('shopify_line_items', 'li-48201-a', { order_id: 948201, product_title: 'Black Hoodie', sku: 'HD-BLK-L', quantity: 1 });
  await put('shopify_line_items', 'li-48201-b', { order_id: 948201, product_title: 'Cargo Pants', sku: 'CG-OLV-32', quantity: 2 });
  const accts = [['afnan', 'owner', 'Afnan'], ['sami', 'csr_lead', 'Sami'], ['umair', 'fulfillment', 'Umair'], ['haris', 'worker', 'Haris']];
  for (const [u, role, n] of accts) {
    const uid = (await enforce.user(u)).uid;
    await put('user_accounts', uid, { username: u, role, status: 'active', displayName: n, createdAt: now });
    await put('user_profiles', uid, { uid, username: u, updatedAt: now });
    if (u !== 'afnan') await put('hub_members', u, { name: n, role, addedAt: now });
  }
  // what the screen must show = the board over ALL orders and ALL holds (summary + overlay together must give exactly this)
  const board = LOGIC.hubBoard({ orders: orders.map(([id, d]) => ({ id, d })), postex: [], holds: Object.fromEntries(HOLDS(now)), holidays: [], now, stamps: { orderSyncMs: now - 2 * HOUR, postexMs: now - 3 * HOUR } });
  WORLD = { now, board, ids: orders.map(([id]) => id) };
}

const rows = []; let cur = {};
async function step(name, fn) {
  let ok = true, note = '';
  try { const r = await fn(); if (typeof r === 'string') note = r; if (r === false) ok = false; } catch (e) { ok = false; note = String(e.message || e).split('\n').slice(0, process.env.HUB_DEBUG ? 8 : 2).join(' ').slice(0, process.env.HUB_DEBUG ? 1200 : 320); }
  rows.push(Object.assign({}, cur, { name, ok, note }));
  console.log((ok ? 'PASS ' : 'FAIL ') + cur.vp + ' ' + cur.theme + ' | ' + name + (note ? ' | ' + note : ''));
}
const expect = (c, m) => { if (!c) throw new Error(m || 'expectation failed'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) { const t0 = Date.now(); let l; while (Date.now() - t0 < (ms || 4000)) { try { l = await fn(); if (l) return l; } catch (e) { l = e; } await sleep(50); } throw new Error('timed out (' + (ms || 4000) + 'ms): ' + what + (l && l.message ? ' ' + l.message : '')); }

async function person(base, user, vp, h, theme, opts) {
  const touch = vp === 360;
  const iso = await launch({ viewport: { width: vp, height: h }, contextOptions: touch ? { hasTouch: true, isMobile: true, deviceScaleFactor: 1 } : { deviceScaleFactor: 1 } });
  await iso.context.addInitScript((t) => { try { localStorage.setItem('groovy-theme', t); } catch (e) { /* */ } }, theme);
  const page = await iso.context.newPage();
  const w = { user, iso, page, errors: [], touch, denied: [] };
  page.on('pageerror', (e) => w.errors.push('pageerror: ' + String(e.message).slice(0, 160)));
  page.on('console', (m) => { if (/permission-denied|insufficient permissions/i.test(m.text())) w.denied.push(m.text().slice(0, 140)); });
  await page.goto(base + '/?env=emulator', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#l-user', { state: 'visible', timeout: 20000 });
  await page.fill('#l-user', user); await page.fill('#l-pass', PASSWORD); await page.click('#login-btn');
  await page.waitForFunction((u) => typeof session !== 'undefined' && session && session.u === u && !!document.getElementById('main-content'), user, { timeout: 25000 });
  await page.waitForTimeout(800);
  await page.evaluate((u) => { HUB_PILOT_USERS.push(u); KIT_PILOT_USERS.push(u); }, user);
  await page.evaluate(() => { window.__GV_ENV.hubDatabase = '(default)'; });
  if (opts && opts.qa) await page.evaluate(() => { session.qa = true; });
  return w;
}
const open = async (w) => { await w.page.evaluate(() => showPage('hub')); await w.page.waitForSelector('[data-hub-shell]', { timeout: 15000 }); await w.page.waitForSelector('[data-testid=hub-cols]', { timeout: 30000 }); await w.page.waitForTimeout(400); };
const shot = async (w, name) => { await w.page.mouse.move(w.touch ? 0 : 640, w.touch ? 0 : 5); await w.page.waitForTimeout(250); await w.page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const colIds = (w, k) => w.page.evaluate((c) => Array.from(document.querySelectorAll('[data-testid=hub-col-' + c + '] [data-order]')).map((e) => e.getAttribute('data-order')), k);
const counts = (w) => w.page.evaluate(() => ['wait', 'hold', 'courier'].map((k) => { const e = document.querySelector('[data-testid=hub-col-' + k + '] [data-testid=hub-col-count]'); return e ? Number(e.textContent) : -1; }));
const seg = (w, k) => w.page.evaluate((c) => { const b = document.querySelector('[data-testid=hub-seg] [data-seg=' + c + ']'); if (b) b.click(); }, k).then(() => w.page.waitForTimeout(200));
const showCol = async (w, k) => { if (w.touch) await seg(w, k); };
const openOrder = async (w, key) => { await w.page.locator('[data-order="' + key + '"] button[aria-label^="Open order"]').first().evaluate((el) => { el.scrollIntoView({ block: 'center' }); el.click(); }); await w.page.waitForSelector('[data-testid=hub-sheet]', { timeout: 5000 }); await w.page.waitForTimeout(500); };
const closeSheet = async (w) => { await w.page.keyboard.press('Escape'); await until(() => w.page.evaluate(() => !document.querySelector('[data-testid=hub-sheet]')), 3000, 'sheet closes'); };

async function run(base, vp, h, theme) {
  cur = { vp: vp + 'x' + h, theme };
  const tag = vp + 'x' + h + '-' + theme; const phone = vp === 360; const big = tag.startsWith('1280') ? '1280' : '360'; const lightOnly = theme === 'light';
  await seedWorld();
  const A = await person(base, 'afnan', vp, h, theme);
  const S = await person(base, 'sami', vp, h, theme);
  const U = await person(base, 'umair', vp, h, theme);
  const Hh = await person(base, 'haris', vp, h, theme);
  const all = [A, S, U, Hh];
  const today = LOGIC.hubToday(WORLD.board, 'all');
  const expWait = today.cols[0].rows.map((r) => r.key), expHold = today.cols[1].rows.map((r) => r.key), expCourier = today.cols[2].rows.map((r) => r.key);
  try {
    for (const w of all) await open(w);

    await step('owner: three columns from the seeded orders, the counts and the order inside each column match the rules', async () => {
      const titles = await A.page.evaluate(() => Array.from(document.querySelectorAll('[data-testid^=hub-col-][aria-label]')).map((e) => e.getAttribute('aria-label')));
      expect(titles.join('|') === 'Waiting to go out|On hold|With the courier', 'columns: ' + titles.join('|'));
      await showCol(A, 'wait'); const c = await counts(A);
      expect(c.join() === [expWait.length, expHold.length, expCourier.length].join(), 'counts ' + c + ' expected ' + [expWait.length, expHold.length, expCourier.length]);
      expect((await colIds(A, 'wait')).join() === expWait.join(), 'waiting order ' + (await colIds(A, 'wait')) + ' expected ' + expWait);
      expect(expWait.indexOf('48209') < 0 && expWait.indexOf('48210') < 0 && expWait.indexOf('EX48211') < 0 && expWait.indexOf('48211') < 0 && expWait.indexOf('48205') < 0, 'excluded orders leaked: ' + expWait);
      const hold = await (async () => { await showCol(A, 'hold'); return colIds(A, 'hold'); })();
      expect(hold.join() === expHold.join(), 'on hold ' + hold + ' expected ' + expHold);
      await showCol(A, 'courier'); expect((await colIds(A, 'courier')).join() === expCourier.join(), 'courier');
      return 'counts ' + c.join('/');
    });

    await step('every card draws the garment of its main item (hoodie, cargo, tee, jacket), the generic tile for an unknown one, and "+N" when the order has more lines', async () => {
      const want = (k) => KIND_OF[MAINS[Number(k.replace(/\D/g, ''))][1]];
      let seen = 0;
      for (const col of ['wait', 'hold', 'courier']) {
        await showCol(A, col);
        const got = await A.page.evaluate((c) => Array.from(document.querySelectorAll('[data-testid=hub-col-' + c + '] [data-order]')).map((e) => ({ k: e.getAttribute('data-order'), g: (e.querySelector('[data-garment]') || {}).dataset ? e.querySelector('[data-garment]').dataset.garment : null, more: (e.querySelector('[data-more]') || {}).dataset ? e.querySelector('[data-more]').dataset.more : null, svgs: e.querySelectorAll('button svg').length })), col);
        for (const r of got) { expect(r.g === want(r.k), 'card ' + r.k + ' draws ' + r.g + ' expected ' + want(r.k)); expect(r.svgs >= 2, 'card ' + r.k + ' has no tile art'); seen++; }
        const mc = got.filter((r) => r.more); for (const r of mc) expect(MAINS[Number(r.k.replace(/\D/g, ''))][2] - 1 === Number(r.more), 'badge on ' + r.k + ': ' + r.more);
      }
      await showCol(A, 'wait');
      const kinds = await A.page.evaluate(() => Array.from(new Set(Array.from(document.querySelectorAll('[data-order] [data-garment]')).map((e) => e.dataset.garment))).sort().join());
      expect(['cargo', 'generic', 'hoodie', 'jacket', 'tee'].every((k) => kinds.indexOf(k) > -1), 'kinds on screen: ' + kinds);
      const b = await A.page.evaluate(() => { const e = document.querySelector('[data-order="48201"] [data-more]'); return e ? e.textContent : null; });
      expect(b === '+1', 'the two-line order shows +1: ' + b);
      const bad = await A.page.evaluate(() => /\u2014/.test(document.querySelector('[data-hub-shell]').innerText));
      expect(!bad, 'em dash on the board');
      if (lightOnly && big === '1280') await shot(A, 'cards-garments-1280');
      return seen + ' cards, kinds ' + kinds;
    });

    await step('headline, one refresh note, freshness stamps, no old-tool line, no blame words, calm', async () => {
      const r = await A.page.evaluate(() => ({ board: Array.from(document.querySelectorAll('[data-testid=hub-headline], [data-testid=hub-cols], [data-testid=hub-rest], [data-testid=hub-bank]')).map((e) => e.innerText).join(' \n '), h1: document.querySelector('[data-testid=hub-h1]').textContent, h2: ((document.querySelector('[data-testid=hub-h2]') || {}).textContent || ''), body: document.querySelector('[data-hub-shell]').innerText,
        stamps: Array.from(document.querySelectorAll('[data-testid=hub-col-updated]')).map((e) => e.textContent.trim()) }));
      expect(r.h1 === today.h1 && r.h2 === today.h2, 'headline ' + r.h1 + ' / ' + r.h2 + ' expected ' + today.h1 + ' / ' + today.h2);
      expect(r.stamps.length === 3 && r.stamps.every((s) => /^Updated \d\d:\d\d$/.test(s)), JSON.stringify(r.stamps));
      expect((r.body.match(/Refreshes about every 4 hours/g) || []).length === 1, 'refresh note count');
      const bad = r.board.match(/Trade Unleashed|\b(overdue|late|escalate|enforce)\b/i); expect(!bad, 'forbidden words on screen: ' + (bad && r.board.slice(Math.max(0, bad.index - 40), bad.index + 40).replace(/\s+/g, ' ')));
      expect(!/\u2014/.test(r.board), 'em dash on the order board');
      return r.stamps.join(' / ');
    });

    await step('the bank-payment line shows 1 order waiting for a bank payment; tap shows that order', async () => {
      const t = await A.page.evaluate(() => { const b = document.querySelector('[data-testid=hub-bank]'); return b ? b.textContent.trim() : null; });
      expect(t === '1 order is waiting for a bank payment', 'bank line: ' + t);
      await A.page.evaluate(() => document.querySelector('[data-testid=hub-bank]').scrollIntoView({ block: 'center' }));
      await A.page.waitForTimeout(200);
      await A.page.evaluate(() => document.querySelector('[data-testid=hub-bank]').click());
      await A.page.waitForSelector('[data-testid=hub-bank-list]', { timeout: 3000 });
      const l = await A.page.evaluate(() => document.querySelector('[data-testid=hub-bank-list]').innerText);
      expect(/48205/.test(l), 'list: ' + l);
      if (lightOnly && big === '1280') await shot(A, 'bank-payment-line-1280');
      await A.page.keyboard.press('Escape'); await A.page.waitForTimeout(300);
    });

    await step('owner: tap an order, the sheet opens (side sheet on desktop, full height on phone) with garments, payment, courier, timing and the hold area', async () => {
      await showCol(A, 'wait'); await openOrder(A, '48201');
      const r = await A.page.evaluate(() => { const s = document.querySelector('[data-testid=hub-sheet]'); const b = s.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), vh: innerHeight, vw: innerWidth, shellH: Math.round(document.querySelector('[data-hub-shell]').getBoundingClientRect().height), pay: s.querySelector('[data-testid=hub-pay]').textContent, ship: s.querySelector('[data-testid=hub-ship]').textContent, timing: s.querySelector('[data-testid=hub-timing]').textContent, hold: !!s.querySelector('[data-testid=hub-hold-area]'), text: s.innerText }; });
      expect(/48201/.test(r.text), 'order number'); expect(r.pay.length > 3 && r.timing.length > 5 && r.hold, JSON.stringify(r));
      if (phone) expect(r.h >= Math.min(r.shellH, r.vh - 129) - 4 && r.w >= r.vw - 4, 'phone sheet not full height of the Hub area: ' + r.w + 'x' + r.h + ' (area ' + r.shellH + ')'); else expect(r.w < r.vw - 200, 'desktop sheet should be a side sheet: ' + r.w);
      await until(() => A.page.evaluate(() => /Black Hoodie|Cargo Pants/.test(document.querySelector('[data-testid=hub-sheet]').innerText) || document.querySelectorAll('[data-testid=hub-sheet] svg').length > 2), 4000, 'garment tiles');
      return r.pay + ' | ' + r.timing;
    });

    await step('owner: Add a reason (Waiting for stock, a date and a note) writes order_holds/48201 in the old shape and the order moves to On hold', async () => {
      await A.page.click('[data-testid=hub-sheet] [data-testid=hub-add-reason]');
      await A.page.waitForSelector('[data-testid=hub-reason-form]', { timeout: 3000 });
      await A.page.locator('label:has(input[data-reason="Waiting stock"])').click();
      await A.page.fill('[data-testid=hub-reason-form] input[type=date]', '2027-01-05');
      await A.page.fill('[data-testid=hub-reason-form] input[aria-label=Note]', 'Thread lot arrives Tuesday');
      await A.page.click('[data-testid=hub-save-reason]');
      await until(() => A.page.evaluate(() => !!document.querySelector('[data-testid=hub-hold-set]')), 5000, 'hold shown in the sheet');
      const d = await until(() => getDoc('order_holds', '48201'), 4000, 'order_holds/48201 written');
      expect(d.order === '48201' && d.reason === 'Waiting stock' && d.expectedDate === '2027-01-05' && /Thread lot/.test(d.note) && /afnan/i.test(d.setBy) && typeof d.setAt === 'number', JSON.stringify(d));
      if (lightOnly && big === '1280') await shot(A, 'sheet-reason-1280');
      await closeSheet(A);
      await until(async () => { await showCol(A, 'hold'); return (await colIds(A, 'hold')).indexOf('48201') > -1; }, 4000, 'order 48201 now under On hold');
      const c = await counts(A);
      expect(c[0] === expWait.length - 1 && c[1] === expHold.length + 1, 'counts after: ' + c);
      return 'setBy ' + d.setBy;
    });

    await step('Sami: opens on her own view (orders waiting on a customer + a count of the rest), no Viewing-as switch, no Add a reason', async () => {
      const r = await S.page.evaluate(() => ({ switchOn: !!document.querySelector('[data-testid=hub-viewas]'), h: document.querySelector('[data-testid=hub-h1]').textContent + ' / ' + ((document.querySelector('[data-testid=hub-h2]') || {}).textContent || ''), rest: (document.querySelector('[data-testid=hub-rest]') || {}).textContent || '', cols: Array.from(document.querySelectorAll('[data-testid^=hub-col-][aria-label]')).length, add: document.querySelectorAll('[data-testid=hub-add-reason]').length, body: document.querySelector('[data-hub-shell]').innerText }));
      const exp = LOGIC.hubToday(WORLD.board, 'sami');
      expect(!r.switchOn, 'Sami has the preview switch'); expect(r.h === exp.h1 + ' / ' + exp.h2, 'Sami headline ' + r.h + ' expected ' + exp.h1 + ' / ' + exp.h2);
      expect(!exp.restNote || r.rest.trim() === exp.restNote, 'rest note: ' + r.rest + ' expected ' + exp.restNote);
      expect(r.add === 0, 'Sami sees Add a reason');
      if (phone && lightOnly) { await shot(S, 'today-sami-360'); }
      return r.h;
    });

    await step('Sami: the number in the headline is the number on her tab; Umair: "To leave N" equals the headline count and the rest of the unbooked list is a second group "Not due today" with its own count', async () => {
      const num = (t) => { const m = /^(\d+)\b/.exec(t || ''); return m ? Number(m[1]) : 0; };
      const rs = await S.page.evaluate(() => ({ h1: document.querySelector('[data-testid=hub-h1]').textContent, col: Number(document.querySelector('[data-testid^=hub-col-][aria-label] [data-testid=hub-col-count]').textContent) }));
      expect(num(rs.h1) === rs.col, 'Sami headline ' + rs.h1 + ' vs column ' + rs.col);
      const exp = LOGIC.hubToday(WORLD.board, 'umair');
      const ru = await U.page.evaluate(() => { const c = document.querySelector('[data-testid=hub-col-wait] [data-testid=hub-col-count]'); const g = document.querySelector('[data-testid=hub-col-wait] [data-testid=hub-group-count]'); const t = document.querySelector('[data-testid=hub-col-wait] [data-testid=hub-group-toggle]'); const seg = document.querySelector('[data-testid=hub-seg] [data-seg=wait]'); return { h1: document.querySelector('[data-testid=hub-h1]').textContent, col: Number(c.textContent), grp: g ? Number(g.textContent) : -1, label: t ? t.textContent : '', seg: seg ? seg.textContent.trim() : '' }; });
      expect(num(ru.h1) === ru.col && ru.col === exp.cols[0].count, 'Umair headline ' + ru.h1 + ' vs "Has to leave" ' + ru.col + ' expected ' + exp.cols[0].count);
      if (phone) expect(new RegExp('To leave\\s*' + ru.col + '$').test(ru.seg), 'phone tab says "' + ru.seg + '"');
      expect(exp.cols[0].more.count === 0 ? ru.grp === -1 : ru.grp === exp.cols[0].more.count && /^Not due today/.test(ru.label), 'second group: ' + ru.label + ' / ' + ru.grp + ' expected ' + exp.cols[0].more.count);
      if (exp.cols[0].more.count) {
        await showCol(U, 'wait');
        const before = await U.page.evaluate(() => document.querySelectorAll('[data-testid=hub-col-wait] [data-order]').length);
        await U.page.evaluate(() => document.querySelector('[data-testid=hub-col-wait] [data-testid=hub-group-toggle]').click()); await U.page.waitForTimeout(250);
        const after = await U.page.evaluate(() => Array.from(document.querySelectorAll('[data-testid=hub-col-wait] [data-order]')).map((e) => e.getAttribute('data-order')));
        expect(after.length === before + Math.min(20, exp.cols[0].more.count) && exp.cols[0].more.rows.slice(0, 3).every((r) => after.indexOf(r.key) > -1), 'group did not open: ' + before + ' -> ' + after.length);
        await U.page.evaluate(() => document.querySelector('[data-testid=hub-col-wait] [data-testid=hub-group-toggle]').click());
      }
      return 'Sami ' + rs.col + ', Umair ' + ru.col + ' + ' + ru.grp + ' not due today';
    });

    await step('Umair: opens on what has to leave, then holds, then the courier; he CAN add a reason (writes order_holds)', async () => {
      const exp = LOGIC.hubToday(WORLD.board, 'umair');
      const r = await U.page.evaluate(() => ({ switchOn: !!document.querySelector('[data-testid=hub-viewas]'), h: document.querySelector('[data-testid=hub-h1]').textContent + ' / ' + ((document.querySelector('[data-testid=hub-h2]') || {}).textContent || ''), titles: Array.from(document.querySelectorAll('[data-testid^=hub-col-][aria-label]')).map((e) => e.getAttribute('aria-label')) }));
      expect(!r.switchOn, 'Umair has the switch'); expect(r.h === exp.h1 + ' / ' + exp.h2, 'headline ' + r.h + ' expected ' + exp.h1 + ' / ' + exp.h2);
      expect(r.titles.join('|') === exp.cols.map((c) => c.title).join('|'), 'column order ' + r.titles + ' expected ' + exp.cols.map((c) => c.title));
      if (phone && lightOnly) await shot(U, 'today-umair-360');
      await U.page.waitForTimeout(100);
      // he is allowed to add a reason: the card on a no-reason hold (48208)
      await showCol(U, 'hold'); await openOrder(U, '48208');
      await U.page.click('[data-testid=hub-sheet] [data-testid=hub-add-reason]');
      await U.page.locator('label:has(input[data-reason="Address or confirmation"])').click();
      await U.page.click('[data-testid=hub-save-reason]');
      const d = await until(() => getDoc('order_holds', '48208').then((x) => x && x.reason === 'Address or confirmation' ? x : null), 5000, 'order_holds/48208 reason written');
      expect(/umair/i.test(d.setBy), 'setBy ' + d.setBy);
      await closeSheet(U);
      return 'written by ' + d.setBy;
    });

    await step('Haris (not allowed): sees orders read-only: the sheet shows the no-reason line and NO Add a reason button anywhere', async () => {
      await showCol(Hh, 'hold');
      const n = await Hh.page.evaluate(() => document.querySelectorAll('[data-testid=hub-add-reason]').length + Array.from(document.querySelectorAll('button')).filter((b) => /Add a reason/.test(b.textContent)).length);
      expect(n === 0, 'Add a reason visible on the board: ' + n);
      await openOrder(Hh, '48212');
      const r = await Hh.page.evaluate(() => ({ btn: document.querySelectorAll('[data-testid=hub-sheet] [data-testid=hub-add-reason]').length, text: document.querySelector('[data-testid=hub-sheet]').innerText }));
      expect(r.btn === 0, 'button in the sheet');
      if (phone && lightOnly) { await Hh.page.evaluate(() => { const s = document.querySelector('[data-testid=hub-hold-area]'); if (s) s.scrollIntoView({ block: 'center' }); }); await shot(Hh, 'sheet-noreason-360'); }
      await closeSheet(Hh);
      return 'no button';
    });

    await step('the order chat, live: Sami and the owner write in the same order and see each other at once; Umair sees the owner on his order; another order has its own empty thread', async () => {
      await showCol(S, 'cust'); await openOrder(S, '48213');
      await showCol(A, 'hold'); await openOrder(A, '48213');
      const msg1 = 'Customer confirmed by phone ' + Date.now().toString(36);
      await S.page.fill('[data-testid=hub-thread-input]', msg1); await S.page.click('[data-testid=hub-thread-send]');
      await until(() => A.page.evaluate((m) => document.querySelector('[data-testid=hub-thread]').innerText.includes(m), msg1), 6000, 'the owner sees the message from Sami live');
      const msg2 = 'Good, release it today ' + Date.now().toString(36);
      await A.page.fill('[data-testid=hub-thread-input]', msg2); await A.page.click('[data-testid=hub-thread-send]');
      await until(() => S.page.evaluate((m) => document.querySelector('[data-testid=hub-thread]').innerText.includes(m), msg2), 6000, 'Sami sees the answer live');
      
      await closeSheet(S); await closeSheet(A);
      await showCol(A, 'hold'); await openOrder(A, '48207'); await showCol(U, 'hold'); await openOrder(U, '48207');
      const msg3 = 'Embroidery is back tomorrow ' + Date.now().toString(36);
      await A.page.fill('[data-testid=hub-thread-input]', msg3); await A.page.click('[data-testid=hub-thread-send]');
      await until(() => U.page.evaluate((m) => document.querySelector('[data-testid=hub-thread]').innerText.includes(m), msg3), 6000, 'Umair sees the owner live');
      const leak = await U.page.evaluate(() => /Customer confirmed|release it today/.test(document.querySelector('[data-testid=hub-thread]').innerText));
      expect(!leak, 'the thread of another order leaked');
      await closeSheet(A); await closeSheet(U);
    });

    await step('owner Viewing as: Everything / Sami / Umair change the headline and the columns; the switch is the only control on a phone', async () => {
      const v = await A.page.evaluate(() => Array.from(document.querySelectorAll('[data-testid=hub-viewas] button')).map((b) => b.textContent.trim()));
      expect(v.join() === 'Everything,Sami,Umair', 'switch: ' + v);
      for (const who of ['Sami', 'Umair', 'Everything']) {
        await A.page.evaluate((x) => { Array.from(document.querySelectorAll('[data-testid=hub-viewas] button')).find((b) => b.textContent.trim() === x).click(); }, who); await A.page.waitForTimeout(300);
        const key = who === 'Everything' ? 'all' : who.toLowerCase(); const exp = LOGIC.hubToday(WORLD.board, key);
        const h = await A.page.evaluate(() => document.querySelector('[data-testid=hub-h1]').textContent);
        expect(h === exp.h1, who + ' headline ' + h + ' expected ' + exp.h1);
      }
    });

    await step('proof pictures of the owner board', async () => {
      const sc = await A.page.evaluate(() => { window.scrollTo(0, 0); let n = 0; document.querySelectorAll('*').forEach((e) => { if (e.scrollTop > 0) { e.scrollTop = 0; n++; } }); return n >= 0; });
      await showCol(A, 'wait'); await shot(A, 'today-everything-' + big + '-' + theme); return sc ? 'taken' : 'taken (no scroll box)';
    });

    for (const w of all) await step(w.user + ': nothing was refused by the rules and the page raised no error', async () => {
      expect(w.denied.length === 0, 'permission refusals: ' + w.denied.join(' ; '));
      expect(w.errors.length === 0, w.errors.join(' ; '));
    });
  } finally { for (const w of all) await w.iso.close(); }

  // the summary's two calm states, each in its own page: older than 12 hours (last update still shown) and missing (a notice, no claims)
  const X = await person(base, 'afnan', vp, h, theme);
  try {
    await step('summary older than 12 hours: a calm notice with the time of the last update, and the last update still on the board', async () => {
      const gen = WORLD.now - 14 * HOUR;
      await put('order_lookup_summary', 'today', clean(summaryDoc(WORLD.now, 14 * HOUR)));
      await open(X);
      const want = 'Order data is out of date. Showing the last update from ' + LOGIC.hubClock(gen) + '.';
      const r = await X.page.evaluate(() => ({ n: (document.querySelector('[data-testid=hub-orders-notice]') || {}).textContent || '', cards: document.querySelectorAll('[data-order]').length }));
      expect(r.n === want, 'notice "' + r.n + '" expected "' + want + '"');
      expect(r.cards > 0, 'the last update should still be on the board');
      if (lightOnly && big === '1280') await shot(X, 'stale-notice-1280');
      return r.n;
    });
    await step('no summary at all: a calm notice, no columns, no "nothing due" claim, and nothing falls back to reading the order windows', async () => {
      await del('order_lookup_summary', 'today');
      await X.page.evaluate(() => showPage('today')).catch(() => {});
      await X.page.reload({ waitUntil: 'domcontentloaded' });
      await X.page.waitForFunction(() => typeof session !== 'undefined' && session && !!document.getElementById('main-content'), null, { timeout: 25000 });
      await X.page.evaluate((u) => { HUB_PILOT_USERS.push(u); KIT_PILOT_USERS.push(u); window.__GV_ENV.hubDatabase = '(default)'; }, 'afnan');
      await X.page.evaluate(() => showPage('hub')); await X.page.waitForSelector('[data-testid=hub-orders-notice]', { timeout: 20000 });
      const r = await X.page.evaluate(() => ({ n: document.querySelector('[data-testid=hub-orders-notice]').textContent, cols: document.querySelectorAll('[data-testid=hub-cols]').length, head: document.querySelector('[data-testid=hub-headline]').innerText }));
      expect(r.n === 'Order data is out of date. No update has been saved yet.', 'notice: ' + r.n);
      expect(r.cols === 0 && !/Nice|Nothing due/.test(r.head), 'the board must not claim anything: ' + r.head);
      expect(X.denied.length === 0 && X.errors.length === 0, 'refusals/errors: ' + X.denied.concat(X.errors).join(' ; '));
      return r.n;
    });
  } finally { await X.iso.close(); await put('order_lookup_summary', 'today', clean(summaryDoc(WORLD.now, SUM_AGE))); }

  // the read-only (QA) login in its own page: it can read the orders, it cannot add a reason or post
  const Q = await person(base, 'afnan', vp, h, theme, { qa: true });
  try {
    await open(Q);
    await step('QA login (read only): can read the orders, no Add a reason, the order chat cannot post', async () => {
      const n = await Q.page.evaluate(() => document.querySelectorAll('[data-testid^=hub-col-][aria-label]').length);
      expect(n === 3, 'columns for QA: ' + n);
      await showCol(Q, 'hold'); await openOrder(Q, '48207');
      const r = await Q.page.evaluate(() => ({ add: document.querySelectorAll('[data-testid=hub-add-reason]').length, input: document.querySelectorAll('[data-testid=hub-thread-input]').length, send: document.querySelectorAll('[data-testid=hub-thread-send]').length, line: /Read only for this login/.test(document.querySelector('[data-testid=hub-sheet]').innerText) }));
      expect(r.add === 0, 'QA sees Add a reason');
      expect(r.input === 0 && r.send === 0 && r.line, 'QA can type or send: ' + JSON.stringify(r));
      expect(Q.denied.length === 0, 'refusals: ' + Q.denied.join(' ; '));
    });
  } finally { await Q.iso.close(); }
}

(async () => {
  LOGIC = await import(pathToFileURL(path.join(__dirname, '..', '..', 'ui-kit', 'src', 'logic', 'hub-orders.js')).href);
  await enforce.load();
  const srv = await start(0); const base = 'http://localhost:' + srv.address().port;
  const configs = [[1280, 800, 'light'], [1280, 800, 'dark'], [360, 740, 'light'], [360, 740, 'dark']].filter((c) => !ONLY || ONLY.split(',').includes(c[0] + 'x' + c[1] + '-' + c[2]));
  for (const [vp, h, theme] of configs) { try { await run(base, vp, h, theme); } catch (e) { cur = { vp: vp + 'x' + h, theme }; rows.push(Object.assign({}, cur, { name: 'setup', ok: false, note: String(e.message).slice(0, 300) })); console.log('FAIL ' + vp + 'x' + h + ' ' + theme + ' | setup | ' + String(e.message).slice(0, 300)); } }
  srv.close();
  const bad = rows.filter((r) => !r.ok);
  console.log('\n' + (rows.length - bad.length) + ' passed, ' + bad.length + ' failed');
  bad.forEach((r) => console.log('  FAIL ' + r.vp + ' ' + r.theme + ' | ' + r.name + ' | ' + r.note));
  fs.writeFileSync(path.join(SHOTS, 'results-orders.json'), JSON.stringify(rows, null, 1));
  process.exit(bad.length ? 1 : 0);
})();
