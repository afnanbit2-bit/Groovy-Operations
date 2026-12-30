#!/usr/bin/env node
'use strict';
/* dev/emulator/store-screen.js: the browser test of the new-look Store Room reads (Dashboard, Inventory, Log), against the Firebase emulator with
   made-up data and every outside request blocked (dev/emulator/isolation.js). Same setup as monitor-screen.js (kit built, emulator running).
     node dev/emulator/store-screen.js [--shots DIR] [--results FILE] [--only 360-light]
   For each of 360px (touch) and 1280px, light and dark, as the fake store user (raees): Part 1 = every flow end to end, with the numbers and rows
   compared to today's pages on the same data (flag off first, then on): Dashboard, Inventory (sorts, category, search, parts, empty state),
   Log (direction, search, PO, pages, empty state), error states with Retry, reload, flag off again; as the fake owner (no danger zone in the kit,
   today's page one click away) and a fake worker (permissions as today). Part 2 = halt sweep (every control, blank screens, spinners, console
   errors, overflow, room above the Report Bug button, touch targets, contrast, steps over 2s). Store data (items, movements, PO issue requests)
   is written to the EMULATOR only, with its Bearer owner token. */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { launch } = require('./isolation');
const { start } = require('./serve');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const SHOTS = arg('shots') || '/mnt/project-files/notes/store-shots';
const RESULTS = arg('results') || '/mnt/project-files/notes/store-test-results.md';
const ONLY = arg('only');
const PASSWORD = 'Zq7!Kv3#Lm9$Local';
const SLOW = 2000;
const FS = 'http://127.0.0.1:' + (process.env.EMU_FS_PORT || 8080) + '/v1/projects/demo-groovy-ops/databases/(default)/documents';
const AUTH = 'http://127.0.0.1:' + (process.env.EMU_AUTH_PORT || 9099) + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo';
fs.mkdirSync(SHOTS, { recursive: true });

const rows = [];
let cur = {};
async function step(name, fn) {
  const t = Date.now();
  let ok = true, note = '';
  try { const r = await fn(); if (typeof r === 'string') note = r; if (r === false) ok = false; } catch (e) {
    ok = false; note = String(e.message || e).split('\n')[0].slice(0, 260);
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
const flagOn = (page, user) => page.evaluate(u => { if (KIT_PILOT_USERS.indexOf(u) < 0) KIT_PILOT_USERS.push(u); }, user);
const flagOff = page => page.evaluate(() => { KIT_PILOT_USERS.length = 0; });
const go = async (page, id, ready) => { await page.evaluate(i => showPage(i), id); await page.waitForSelector(ready, { timeout: 15000 }); };
const shot = (w, name, full) => w.page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: !!full });
const themeOf = page => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
const K = '#store-kit-host [data-testid=kit-store]';
const kit = (page, sel) => page.locator(K + ' ' + sel);

// ── made-up store data (EMULATOR only) ──
const fv = v => typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : typeof v === 'boolean' ? { booleanValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(fv) } } : v && typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fv(x)])) } } : { stringValue: String(v) };
const put = (col, id, o) => fetch(FS + '/' + col + '/' + id, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fv(v)])) }) }).then(r => { if (!r.ok) throw new Error('seed ' + col + '/' + id + ' ' + r.status); });
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAMLCwgAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==';
async function authUser(email, name) {
  const r = await fetch(AUTH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, displayName: name, returnSecureToken: true }) });
  const j = await r.json(); if (!j.localId && !(j.error && /EMAIL_EXISTS/.test(j.error.message))) throw new Error('auth ' + email + ' ' + JSON.stringify(j).slice(0, 150));
}
async function seedStore() {
  await authUser('raees@groovy.op', 'Raees');
  const cats = ['neck_labels', 'packaging', 'zips', 'threads', 'hangtags'];
  let n = 0;
  const jobs = [];
  for (let i = 1; i <= 96; i++) {
    const cat = cats[i % cats.length], code = ({ neck_labels: 'NL', packaging: 'PKG', zips: 'ZP', threads: 'TH', hangtags: 'HT' })[cat] + i;
    const bal = [0, 40, 499, 500, 3000, 7, 900, 12000][i % 8];
    const sized = i % 17 === 0;
    const o = { code, name: 'Made-up ' + cat.replace('_', ' ') + ' ' + i, category: cat, unit: i % 9 ? 'pcs' : 'm', lowStockThreshold: i % 13 === 0 ? 0 : 500, sizeSpecific: sized, createdAt: 1700000000000 + i * 1000, fake: true };
    if (sized) o.sizes = { S: bal, M: 20, L: 0 }; else o.balance = bal;
    if (i === 5 || i === 6) o.imageUrl = PIXEL;
    jobs.push(put('store_items', code, o)); n++;
  }
  jobs.push(put('store_categories', 'custom_one', { key: 'custom_one', label: 'Custom One', prefix: 'C1', fake: true }));
  jobs.push(put('store_items', 'CUS1', { code: 'CUS1', name: 'Made-up custom item', category: 'custom_one', unit: 'pcs', balance: 15, lowStockThreshold: 500, createdAt: 1700000999000, fake: true }));
  jobs.push(put('store_items', 'ORPH1', { code: 'ORPH1', name: 'Made-up orphan <i>x</i>', category: 'gone_cat', unit: 'pcs', balance: 800, lowStockThreshold: 500, createdAt: 1700000999500, fake: true }));
  const now = Date.now();
  for (let i = 0; i < 380; i++) {
    const t = i % 5 === 0 ? 'received' : 'issued';
    const ts = now - i * 3600000 * 2.5;
    jobs.push(put('store_transactions', 'tx' + String(i).padStart(4, '0'), { type: t, qty: i % 23 === 3 && t === 'received' ? -(i + 1) : (i % 40) + 1, unit: 'pcs', itemCode: 'NL' + (1 + (i % 40)) + '', itemName: 'Made-up item ' + (i % 40) + (i === 7 ? ' <b>bold</b>' : ''), size: i % 6 === 0 ? 'M' : '', poRef: i % 3 === 0 ? 'PO-' + (9001 + (i % 4)) : '', supplier: t === 'received' ? 'Made-up supplier ' + (i % 3) : '', issuedTo: t === 'issued' ? ['Kashif', 'Umair', 'Imran'][i % 3] : '', purpose: i % 8 === 0 ? 'cutting' : '', notes: i % 10 === 0 ? 'note ' + i : '', date: new Date(ts).toISOString().slice(0, 10), by: ['Raees', 'Umair'][i % 2], ts, fake: true }));
  }
  for (let i = 0; i < 8; i++) jobs.push(put('po_issue_requests', 'pir' + i, { poId: 'PO-' + (9001 + i), poName: 'Made-up PO ' + i, poQty: 60 + i, createdAt: now - i * 60000, status: i === 7 ? 'fully_issued' : 'open', snapshot: i === 7 ? [{ lineId: 'a', itemCode: 'NL1', required: 4, issued: 4 }] : [{ lineId: 'a', itemCode: 'NL1', required: 10, issued: 0 }, { lineId: 'b', itemCode: 'PKG2', required: 5, issued: i % 2 ? 5 : 1 }], fake: true }));
  for (let k = 0; k < jobs.length; k += 40) await Promise.all(jobs.slice(k, k + 40));
  return { items: n + 2, txs: 380, pirs: 8 };
}
const storeFingerprint = async () => {
  const out = [];
  for (const c of ['store_items', 'store_transactions', 'po_issue_requests', 'store_categories']) {
    let tok = '', docs = [];
    do { const r = await fetch(FS + '/' + c + '?pageSize=500' + (tok ? '&pageToken=' + tok : ''), { headers: { Authorization: 'Bearer owner' } }).then(x => x.json()); docs = docs.concat(r.documents || []); tok = r.nextPageToken || ''; } while (tok);
    out.push(c + ':' + docs.length + ':' + docs.map(d => d.updateTime).sort().join('').length + ':' + require('crypto').createHash('md5').update(docs.map(d => d.name + d.updateTime).sort().join()).digest('hex').slice(0, 10));
  }
  return out.join('|');
};

// ── readers for today's pages (flag off) ──
const oldDash = page => page.evaluate(() => {
  const mc = document.getElementById('main-content');
  const cards = [...mc.querySelectorAll('.card')];
  const low = cards.find(c => /Low \/ Out of Stock/.test(c.textContent));
  const pir = cards.find(c => /PO Issue Requests/.test(c.textContent));
  const rec = cards.find(c => /Recent Activity/.test(c.textContent));
  return {
    lowCount: low ? +/\((\d+)\)/.exec(low.querySelector('.card-title').textContent)[1] : 0,
    lowCodes: low ? [...low.querySelectorAll('.info-row strong')].map(e => e.textContent) : [],
    more: low && /\+(\d+) more/.test(low.textContent) ? +/\+(\d+) more/.exec(low.textContent)[1] : 0,
    pirCount: pir && /\((\d+)\)/.test(pir.querySelector('.card-title').textContent) ? +/\((\d+)\)/.exec(pir.querySelector('.card-title').textContent)[1] : 0,
    pirShown: pir ? [...pir.querySelectorAll('.req-card')].map(r => r.querySelector('.req-head > div > div').textContent.trim() + ':' + (/(\d+) item\(s\) remaining/.exec(r.textContent) || [])[1]) : [],
    recent: rec ? [...rec.querySelectorAll('.tx-row')].map(r => r.querySelector('span[style*="font-weight:700"]:nth-of-type(2)').textContent + ((r.textContent.match(/▲ IN|▼ OUT|▼ CORR/) || [''])[0].replace(/[▲▼] /, '')[0])) : [],
    hasDanger: /Danger Zone/.test(mc.textContent),
  };
});
const kitDash = page => page.evaluate(() => {
  const r = document.querySelector('[data-testid=kit-store]');
  const g = t => { const e = r.querySelector('[data-testid=' + t + ']'); return e ? e.textContent.trim() : null; };
  return {
    lowCount: +g('store-tile-low'), items: +g('store-tile-items'), pirCount: +g('store-tile-pirs'),
    lowCodes: [...r.querySelectorAll('[data-testid=store-low-row]')].map(e => e.getAttribute('data-code')),
    more: /\+(\d+) more/.test(g('store-low-more') || '') ? +/\+(\d+) more/.exec(g('store-low-more'))[1] : 0,
    pirShown: [...r.querySelectorAll('[data-testid=store-pir]')].map(e => e.getAttribute('data-po') + ':' + (/(\d+) item\(s\) remaining/.exec(e.textContent) || [])[1]),
    recent: [...r.querySelectorAll('[data-testid=store-recent-row]')].map(e => e.querySelector('b').textContent + (/Inbound|Outbound|Correction/.exec(e.textContent)[0][0] === 'I' ? 'I' : /Correction/.test(e.textContent) ? 'C' : 'O')),
  };
});
const oldInv = (page, cat, q, sort) => page.evaluate(async ([cat, q, sort]) => {
  window.invSetCat(cat); window.invSetSort(sort); window.invSetSearch(q); await new Promise(r => setTimeout(r, 400));
  const mc = document.getElementById('main-content');
  return { codes: [...mc.querySelectorAll('.item-code')].map(e => e.textContent), heads: [...mc.querySelectorAll('.section-title')].map(e => e.textContent), sub: (/(\d+) items across (\d+) categories/.exec(mc.textContent) || []).slice(1).join(','), empty: /No items match this filter/.test(mc.textContent),
    low: [...mc.querySelectorAll('.card .info-row strong')].map(e => e.textContent), chips: [...mc.querySelectorAll('button[onclick^="window.invSetCat"]')].map(b => b.getAttribute('onclick').split("'")[1] + ':' + (b.querySelector('span') || { textContent: '' }).textContent) };
}, [cat, q, sort]);
const kitInvCodes = page => page.evaluate(() => ({ codes: [...document.querySelectorAll('[data-testid=store-item]')].map(e => e.getAttribute('data-code')), heads: [...document.querySelectorAll('[data-testid=store-inv-section] h3')].map(e => e.textContent), count: (document.querySelector('[data-testid=store-inv-count]') || { textContent: '' }).textContent }));
const oldLog = (page, dir, q, po, pageNo) => page.evaluate(([dir, q, po, p]) => {
  window.setILDir(dir); window.setILQ(q); window.setILPO(po); for (let i = 1; i < p; i++) window.ilPageNext();
  const body = document.getElementById('il-body'), pager = document.getElementById('il-pager');
  return { codes: [...body.querySelectorAll('.tx-row')].map(r => r.querySelector('span[style*="font-size:12px;font-weight:700"]').textContent), dirs: [...body.querySelectorAll('.tx-row')].map(r => (r.textContent.match(/INBOUND|OUTBOUND|CORRECTION/) || [''])[0].toLowerCase()), pager: (/Page (\d+) of (\d+)/.exec(pager.textContent) || []).slice(1).join('/'), empty: /No records found/.test(body.textContent), sub: (/(\d+) movements/.exec(document.getElementById('main-content').textContent) || [])[1] };
}, [dir, q, po, pageNo]);
const kitLog = page => page.evaluate(() => { const r = document.querySelector('[data-testid=kit-store]'); return { codes: [...r.querySelectorAll('[data-testid=store-tx]')].map(e => e.querySelector('span.text-xs.font-semibold').textContent), dirs: [...r.querySelectorAll('[data-testid=store-tx]')].map(e => e.getAttribute('data-dir')), pager: ((r.querySelector('[data-testid=store-log-page]') || { textContent: '' }).textContent.match(/Page (\d+) of (\d+)/) || []).slice(1).join('/'), empty: !!r.querySelector('[data-testid=store-log-empty]'), sub: ((r.querySelector('[data-testid=store-log-sub]') || { textContent: '' }).textContent.match(/(\d+) movements/) || [])[1] }; });

async function fabGap(page, sel) {
  return page.evaluate(async sel => {
    const sc = document.scrollingElement; sc.scrollTop = sc.scrollHeight; const mc = document.getElementById('main-content'); if (mc) mc.scrollTop = mc.scrollHeight;
    await new Promise(r => setTimeout(r, 150));
    const fab = document.getElementById('bug-report-fab'); const host = document.querySelector(sel + ' [data-testid=kit-store]');
    if (!fab || getComputedStyle(fab).display === 'none') return { gap: 999, fab: 'hidden' };
    const f = fab.getBoundingClientRect();
    const kids = [...host.querySelectorAll('*')].filter(e => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().width > 0);
    const lastBottom = Math.max(...kids.map(e => e.getBoundingClientRect().bottom));
    return { gap: Math.round(f.top - lastBottom), fabTop: Math.round(f.top), contentBottom: Math.round(lastBottom) };
  }, sel);
}
const overflow = w => w.page.evaluate(() => { const d = document.documentElement; const el = document.querySelector('#store-kit-host'); return { doc: d.scrollWidth - d.clientWidth, host: el ? el.scrollWidth - el.clientWidth : 0 }; });
const contrastScan = page => page.evaluate(() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = 'rgba(0,0,0,0)'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = el => { const chain = []; for (let e = el; e; e = e.parentElement) chain.unshift(getComputedStyle(e).backgroundColor); let base = [255, 255, 255, 1]; const root = getComputedStyle(document.documentElement).backgroundColor; if (root) base = over(rgba(root), base); const bb = getComputedStyle(document.body).backgroundColor; if (bb) base = over(rgba(bb), base); chain.forEach(c => { base = over(rgba(c), base); }); return base; };
  const out = [];
  document.querySelector('[data-testid=kit-store]').querySelectorAll('*').forEach(el => {
    const own = [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim()).join(' ');
    if (!own || !el.getBoundingClientRect().width) return;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity === 0) return;
    const bg = bgOf(el); const fg = over(rgba(cs.color), bg);
    out.push({ t: own.slice(0, 40), r: ratio(fg, bg), level: !!el.closest('[data-level],[data-status]') });
  });
  out.sort((a, b) => a.r - b.r);
  const lv = out.filter(o => o.level);
  return { min: out[0], minLevel: lv[0], n: out.length, nLevel: lv.length };
});

async function runStore(w, vp, theme) {
  const { page } = w; const tag = vp + '-' + theme; cur = { screen: 'store', vp, theme, w };
  const fp0 = await storeFingerprint();
  await step('S1.1 sign in as the fake store user (Raees)', () => login(w, 'raees'));
  await step('S1.2 theme is ' + theme, async () => expect((await themeOf(page)) === theme, 'html data-theme is ' + await themeOf(page)));
  let od = null, oldDashHtml = '';
  await step('S1.3 today\'s Dashboard (flag off): read its low list, requests and recent rows', async () => {
    await go(page, 'store-dashboard', '#main-content .card');
    od = await oldDash(page); oldDashHtml = await page.evaluate(() => document.getElementById('main-content').innerHTML);
    expect(od.lowCount > 12 && od.pirCount === 7 && od.recent.length === 10, JSON.stringify(od).slice(0, 200));
    return 'low ' + od.lowCount + ' (first 10 + ' + od.more + ' more), requests ' + od.pirCount + ', recent ' + od.recent.length;
  });
  await shot(w, 'store-dashboard-old-' + tag);
  await flagOn(page, 'raees');
  await step('S1.4 kit Dashboard opens: same tiles, same low list, same requests, same recent rows as today\'s page', async () => {
    await go(page, 'store-dashboard', K);
    const k = await kitDash(page);
    expect(k.lowCount === od.lowCount && k.pirCount === od.pirCount, 'tiles kit ' + k.lowCount + '/' + k.pirCount + ' old ' + od.lowCount + '/' + od.pirCount);
    expect(JSON.stringify(k.lowCodes) === JSON.stringify(od.lowCodes) && k.more === od.more, 'low codes kit ' + k.lowCodes.join() + ' (+' + k.more + ') old ' + od.lowCodes.join() + ' (+' + od.more + ')');
    expect(JSON.stringify(k.pirShown) === JSON.stringify(od.pirShown), 'requests kit ' + k.pirShown + ' old ' + od.pirShown);
    expect(JSON.stringify(k.recent) === JSON.stringify(od.recent), 'recent kit ' + k.recent + ' old ' + od.recent);
    expect(!(await page.locator(K).innerText()).includes('Danger'), 'danger zone text in the kit');
    return 'items ' + k.items + ', low ' + k.lowCount + ', requests ' + k.pirCount + ', recent ' + k.recent.length;
  });
  await shot(w, 'store-dashboard-' + tag);
  await step('S1.5 text matches the mockup: 3 tabs, 3 tiles, requests, low and out of stock, recent activity', async () => {
    const t = await page.locator(K).innerText();
    const need = ['Store Dashboard', 'Dashboard', 'Inventory', 'Log', 'Items tracked', 'Low or out of stock', 'PO issue requests', 'Waiting for the store', 'Low and out of stock', 'Recent activity', 'Last 10 movements', 'Stock level'];
    const missing = need.filter(n => t.indexOf(n) < 0);
    expect(missing.length === 0, 'missing: ' + missing.join(' | '));
  });
  await step('S1.6 low list: "Show all" lists every low item, equal to today\'s count; "Show less" cuts back to 10', async () => {
    await page.click(K + ' [data-testid=store-low-toggle]');
    const n = await page.locator(K + ' [data-testid=store-low-row]').count();
    expect(n === od.lowCount, 'rows ' + n + ' vs ' + od.lowCount);
    await page.click(K + ' [data-testid=store-low-toggle]');
    expect(await page.locator(K + ' [data-testid=store-low-row]').count() === 10, 'not cut back');
  });
  await step('S1.7 a request\'s Issue button opens today\'s PO issue page; View all goes to today\'s request list', async () => {
    await page.locator(K + ' [data-testid=store-pir] button').first().click();
    await page.waitForFunction(() => currentPage === 'po-issue-detail', null, { timeout: 8000 });
    await go(page, 'store-dashboard', K);
    await page.click(K + ' [data-testid=store-pirs-all]');
    await page.waitForFunction(() => currentPage === 'po-issue-list', null, { timeout: 8000 });
    await go(page, 'store-dashboard', K);
  });
  let oi = null;
  await step('S1.8 today\'s Inventory (flag off): item count, chips, low list, order for every sort', async () => {
    await flagOff(page);
    await go(page, 'store-inventory', '#main-content .item-card');
    oi = await oldInv(page, 'all', '', 'category');
    expect(oi.codes.length > 90, 'old items ' + oi.codes.length);
    await flagOn(page, 'raees');
    return oi.sub.replace(',', ' items across ') + ' categories, low ' + oi.low.length;
  });
  await step('S1.9 kit Inventory opens: same count, same chips and counts, same low list, same first part', async () => {
    await go(page, 'store-inventory', K);
    const sub = await kit(page, '[data-testid=store-inv-sub]').innerText();
    expect(sub.replace(/\D+/g, ',').replace(/^,|,$/g, '') === oi.sub, 'subtitle ' + sub + ' old ' + oi.sub);
    const chips = await page.evaluate(() => [...document.querySelectorAll('[data-testid=kit-store] [role=group][aria-label=Category] button')].map(b => b.getAttribute('data-cat') + ':' + b.textContent.trim().split(/\s+/).pop()));
    expect(JSON.stringify(chips) === JSON.stringify(oi.chips.map(c => c.replace(/:$/, ':')).map((c, i) => c.split(':')[0] + ':' + (c.split(':')[1] || String(oi.codes.length)))) , 'chips kit ' + chips.join() + ' old ' + oi.chips.join());
    const low = await page.evaluate(() => [...document.querySelectorAll('[data-testid=kit-store] [data-testid=store-low-row]')].map(e => e.getAttribute('data-code')));
    const lowAll = +(await kit(page, '[data-testid=store-low-count]').innerText());
    expect(lowAll === oi.low.length && JSON.stringify(low) === JSON.stringify(oi.low.slice(0, low.length)), 'low ' + lowAll + ' vs ' + oi.low.length);
    const k = await kitInvCodes(page);
    expect(JSON.stringify(k.codes) === JSON.stringify(oi.codes.slice(0, k.codes.length)) && k.codes.length === 30, 'first part ' + k.codes.length + ' ' + k.codes.slice(0, 4));
    return 'chips ' + chips.length + ', first part ' + k.codes.length + ' of ' + oi.codes.length;
  });
  await shot(w, 'store-inventory-' + tag);
  await step('S1.9b full-page shot of the first part (table at 1280, cards at 360)', async () => { await shot(w, 'store-inventory-full-' + tag, true); });
  await step('S1.10 in parts: "Show more" until everything is drawn; the full list equals today\'s order and section headings', async () => {
    let guard = 0;
    while (await page.locator(K + ' [data-testid=store-inv-more]').count() && guard++ < 10) await page.click(K + ' [data-testid=store-inv-more]');
    const k = await kitInvCodes(page);
    expect(JSON.stringify(k.codes) === JSON.stringify(oi.codes), 'codes differ: kit ' + k.codes.length + ' old ' + oi.codes.length);
    expect(JSON.stringify(k.heads) === JSON.stringify(oi.heads.map(h => h.toUpperCase()).map((h, i) => oi.heads[i])), 'headings kit ' + k.heads + ' old ' + oi.heads);
    return k.codes.length + ' items in ' + (guard + 1) + ' parts';
  });
  await step('S1.11 every sort, category and search gives the same list as today\'s page (kit read after each change)', async () => {
    const combos = [['category', 'all', ''], ['az', 'all', ''], ['za', 'all', ''], ['low', 'all', ''], ['recent', 'all', ''], ['category', 'neck_labels', ''], ['az', 'packaging', ''], ['low', 'all', 'made-up zips 1'], ['category', 'custom_one', ''], ['category', 'all', 'orphan']];
    const bad = [];
    for (const [sort, cat, q] of combos) {
      await flagOff(page); await go(page, 'store-inventory', '#main-content .item-card, #main-content .empty');
      const o = await oldInv(page, cat, q, sort);
      await flagOn(page, 'raees'); await go(page, 'store-inventory', K);
      if (cat !== 'all') await page.click(K + ' [data-cat=' + cat + ']');
      if (q) await page.fill(K + ' [data-testid=store-inv-search]', q);
      if (sort !== 'category') { await page.click(K + ' [data-testid=store-inv-sort]'); await page.locator('[role=option]').filter({ hasText: ({ az: 'A to Z', za: 'Z to A', low: 'Stock low to high', recent: 'Recently added' })[sort] }).first().click(); }
      let g = 0; while (await page.locator(K + ' [data-testid=store-inv-more]').count() && g++ < 10) await page.click(K + ' [data-testid=store-inv-more]');
      const k = await kitInvCodes(page);
      if (JSON.stringify(k.codes) !== JSON.stringify(o.codes)) bad.push(sort + '/' + cat + '/' + q + ' kit ' + k.codes.length + ' old ' + o.codes.length);
    }
    expect(bad.length === 0, bad.slice(0, 3).join(' || '));
    return combos.length + ' combinations equal';
  });
  await step('S1.12 empty state: a search with no match, then Clear filters brings the list back', async () => {
    await flagOn(page, 'raees'); await go(page, 'store-inventory', K);
    await page.fill(K + ' [data-testid=store-inv-search]', 'zzzzqq');
    await page.waitForSelector(K + ' [data-testid=store-inv-empty]');
    await shot(w, 'store-inventory-empty-' + tag);
    await page.click(K + ' [data-testid=store-inv-empty] button:has-text("Clear filters")');
    await page.waitForSelector(K + ' [data-testid=store-item]');
  });
  await step('S1.13 Edit opens today\'s item form (nothing saved); Add item opens today\'s add form; picture opens today\'s preview', async () => {
    await page.locator(K + ' [data-testid=store-item] button:has-text("Edit")').first().click();
    await page.waitForSelector('#_item-modal', { timeout: 6000 });
    const title = await page.evaluate(() => document.querySelector('#_item-modal').innerText.slice(0, 60));
    expect(/Edit Item/.test(title), 'modal ' + title);
    await page.evaluate(() => document.getElementById('_item-modal').remove());
    await page.click(K + ' [data-testid=store-add]');
    await page.waitForSelector('#_item-modal', { timeout: 6000 });
    expect(/Add New Item/.test(await page.evaluate(() => document.querySelector('#_item-modal').innerText)), 'add modal');
    await page.evaluate(() => document.getElementById('_item-modal').remove());
    const pic = page.locator(K + ' button[aria-label^="Show picture"]').first();
    if (await pic.count()) { await pic.click(); await page.waitForSelector('#_inv-img-lb'); await page.evaluate(() => document.getElementById('_inv-img-lb').remove()); }
  });
  await step('S1.14 the tab bar goes to today\'s Log and back; Open today\'s Inventory shows today\'s page', async () => {
    await page.click(K + ' [role=tab][data-tab=log]');
    await page.waitForSelector('#store-kit-host [data-testid=kit-store][data-view=log]');
    await page.click(K + ' [role=tab][data-tab=inventory]');
    await page.waitForSelector('#store-kit-host [data-testid=kit-store][data-view=inventory]');
    await page.click(K + ' [data-testid=store-open-old]');
    await page.waitForSelector('#main-content .item-card');
    expect(await page.locator('#store-kit-host').count() === 0, 'kit host still there');
    await go(page, 'store-inventory', K);
  });
  /* ---- Log ---- */
  await step('S1.15 kit Log opens: same movement count, same first page, same pager as today\'s page', async () => {
    await flagOff(page); await go(page, 'store-log', '#il-body .tx-row');
    const o = await oldLog(page, '', '', '', 1);
    await flagOn(page, 'raees'); await go(page, 'store-log', K + ' [data-testid=store-tx]');
    const k = await kitLog(page);
    expect(JSON.stringify(k.codes) === JSON.stringify(o.codes) && JSON.stringify(k.dirs) === JSON.stringify(o.dirs) && k.pager === o.pager && k.sub === o.sub, 'kit ' + JSON.stringify(k).slice(0, 160) + ' old ' + JSON.stringify(o).slice(0, 160));
    return o.sub + ' movements, pager ' + o.pager;
  });
  await shot(w, 'store-log-' + tag);
  await step('S1.16 Log filters (direction, search, PO) and pages: every combination equals today\'s page, row for row', async () => {
    const combos = [['received', '', '', 1], ['issued', '', '', 2], ['', 'kashif', '', 1], ['', 'made-up item 3', '', 2], ['', '', 'po9001', 1], ['', '', 'PO 9002', 3], ['issued', 'umair', 'po', 1], ['', 'supplier 1', '', 1], ['', 'zzzzqq', '', 1]];
    const bad = [];
    for (const [dir, q, po, p] of combos) {
      await flagOff(page); await go(page, 'store-log', '#il-body');
      const o = await oldLog(page, dir, q, po, p);
      await flagOn(page, 'raees'); await go(page, 'store-log', K + ' [data-testid=store-log-q]');
      if (dir) await page.click(K + ' [data-dir=' + dir + ']');
      if (q) await page.fill(K + ' [data-testid=store-log-q]', q);
      if (po) await page.fill(K + ' [data-testid=store-log-po]', po);
      for (let i = 1; i < p; i++) await page.click(K + ' [data-testid=store-log-next]');
      const k = await kitLog(page);
      if (JSON.stringify(k.codes) !== JSON.stringify(o.codes) || JSON.stringify(k.dirs) !== JSON.stringify(o.dirs) || k.pager !== o.pager || k.empty !== o.empty) bad.push([dir, q, po, p].join('/') + ' kit ' + JSON.stringify(k).slice(0, 110) + ' old ' + JSON.stringify(o).slice(0, 110));
    }
    expect(bad.length === 0, bad.slice(0, 2).join(' || '));
    return combos.length + ' combinations equal';
  });
  await step('S1.17 Log empty state, Clear filters, Prev and Next', async () => {
    await go(page, 'store-log', K + ' [data-testid=store-log-q]');
    await page.fill(K + ' [data-testid=store-log-q]', 'zzzzqq');
    await page.waitForSelector(K + ' [data-testid=store-log-empty]');
    await shot(w, 'store-log-empty-' + tag);
    await page.click(K + ' [data-testid=store-log-empty] button:has-text("Clear filters")');
    await page.waitForSelector(K + ' [data-testid=store-tx]');
    await page.click(K + ' [data-testid=store-log-next]');
    expect(/Page 2 of/.test(await kit(page, '[data-testid=store-log-page]').innerText()), 'page 2');
    await page.click(K + ' [data-testid=store-log-prev]');
    expect(/Page 1 of/.test(await kit(page, '[data-testid=store-log-page]').innerText()), 'page 1');
    expect(await kit(page, '[data-testid=store-log-prev]').isDisabled(), 'Prev should be disabled on page 1');
  });
  await step('S1.18 error state: a refused movement read shows an error with Retry (not "no records"); Retry brings the rows', async () => {
    await page.route(u => /:runQuery/.test(u.href), async r => { if (/store_transactions/.test(r.request().postData() || '')) return r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'Missing or insufficient permissions.' } }) }); return r.continue(); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'raees' && !!document.getElementById('main-content'), null, { timeout: 25000 });
    await page.waitForTimeout(800); await flagOn(page, 'raees');
    await go(page, 'store-log', K + ' [data-testid=store-tx-error]');
    expect(await page.locator(K + ' [data-testid=store-tx]').count() === 0 && !(await page.locator(K).innerText()).includes('No records found'), 'rows or "no records" shown with a refused read');
    expect(/could not be loaded/.test(await kit(page, '[data-testid=store-log-sub]').innerText()), 'subtitle');
    await shot(w, 'store-log-error-' + tag);
    await page.unroute(() => true).catch(() => {}); await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    await page.click(K + ' [data-testid=store-tx-error-retry]');
    await page.waitForSelector(K + ' [data-testid=store-tx]', { timeout: 15000 });
  });
  await step('S1.19 error state on the Dashboard and the Inventory: refused store items read shows an error with Retry, nothing is seeded or written', async () => {
    await page.route(u => /\/documents\/store_items/.test(u.href), r => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'Missing or insufficient permissions.' } }) }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'raees' && !!document.getElementById('main-content'), null, { timeout: 25000 });
    await page.waitForTimeout(800); await flagOn(page, 'raees');
    await go(page, 'store-inventory', K + ' [data-testid=store-items-error]');
    expect(await page.locator(K + ' [data-testid=store-item]').count() === 0, 'items shown');
    await shot(w, 'store-inventory-error-' + tag);
    await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    await page.click(K + ' [data-testid=store-items-error-retry]');
    await page.waitForSelector(K + ' [data-testid=store-item]', { timeout: 15000 });
  });
  await step('S1.20 reload: the kit Dashboard opens again with the same numbers (read after the reload)', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'raees' && !!document.getElementById('main-content'), null, { timeout: 25000 });
    await page.waitForTimeout(800); await flagOn(page, 'raees');
    await go(page, 'store-dashboard', K);
    const k = await kitDash(page);
    expect(k.lowCount === od.lowCount && k.pirCount === od.pirCount && JSON.stringify(k.recent) === JSON.stringify(od.recent), 'after reload kit ' + k.lowCount + '/' + k.pirCount);
  });
  await step('S1.21 flag off again: today\'s Dashboard is back, identical to before', async () => {
    await flagOff(page); await go(page, 'store-dashboard', '#main-content .card');
    const h = await page.evaluate(() => document.getElementById('main-content').innerHTML);
    expect(h === oldDashHtml, 'HTML differs (' + h.length + ' vs ' + oldDashHtml.length + ')');
    await flagOn(page, 'raees');
  });
  await step('S1.22 opening, filtering, searching, errors and Retry wrote nothing (store items, movements, requests, categories unchanged in the emulator)', async () => {
    const fp1 = await storeFingerprint();
    expect(fp0 === fp1, 'before ' + fp0 + ' after ' + fp1);
  });

  /* ---- Part 2: halt sweep ---- */
  await step('S2.1 reopen all three screens clean', async () => { await go(page, 'store-dashboard', K); });
  const pages3 = [['store-dashboard', 'dashboard'], ['store-inventory', 'inventory'], ['store-log', 'log']];
  await step('S2 click every control on the three screens: every one answers, none is dead', async () => {
    const t0 = Date.now(); let n = 0; const dead = [];
    for (const [id, view] of pages3) {
      await go(page, id, '#store-kit-host [data-testid=kit-store][data-view=' + view + ']');
      const names = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-testid=kit-store] button')].filter(e => e.getBoundingClientRect().width > 0 && !e.disabled && e.getAttribute('role') !== 'tab' && e.getAttribute('role') !== 'combobox').map(e => e.getAttribute('aria-label') || e.innerText.trim()).filter(x => x && !/^(Issue|Add item|View all|Open today|Show picture|Edit)/.test(x)))]);
      for (const name of names.slice(0, 50)) {
        const b = page.locator(K).getByRole('button', { name }).first();
        if (!(await b.count())) continue;   // an earlier click changed the filter and this button is rightly gone (e.g. Show more)
        const t = Date.now();
        let why = ''; const clicked = await b.click({ timeout: 3000 }).then(() => true).catch(e => { why = String(e.message).split('\n').slice(0, 6).join(' ').slice(0, 260); return false; });
        await page.keyboard.press('Escape').catch(() => {}); n++;
        if (!clicked) dead.push(name + ' (not clickable: ' + why + ')');
        else if (Date.now() - t > 2000) dead.push(name + ' (' + (Date.now() - t) + 'ms)');
        if (!(await page.locator('#store-kit-host [data-testid=kit-store]').count())) { dead.push(name + ' (kit screen gone)'); await go(page, id, K); }
      }
    }
    expect(dead.length === 0, dead.slice(0, 4).join(' ; '));
    return n + ' clicks, every one answered, ' + (Date.now() - t0) + 'ms total';
  });
  await step('S2 no blank screen, no endless spinner', async () => {
    for (const [id, view] of pages3) {
      await go(page, id, K);
      const r = await page.evaluate(() => ({ len: document.querySelector('[data-testid=kit-store]').innerText.length, spin: !!document.querySelector('[data-testid=kit-store] .animate-spin, .gv-loader-sec') }));
      expect(r.len > 60 && !r.spin, view + ' ' + JSON.stringify(r));
    }
  });
  await step('S2 no horizontal overflow on any of the three screens', async () => {
    const out = [];
    for (const [id, view] of pages3) { await go(page, id, K); const o = await overflow(w); if (o.doc > 1 || o.host > 1) out.push(view + ' ' + JSON.stringify(o)); }
    expect(out.length === 0, out.join(' ; '));
  });
  await step('S2 the last rows clear the Report Bug button (all three screens, scrolled to the end, every part drawn)', async () => {
    const res = [];
    for (const [id, view] of pages3) {
      await go(page, id, K);
      let g = 0; while (await page.locator(K + ' [data-testid=store-inv-more]').count() && g++ < 10) await page.click(K + ' [data-testid=store-inv-more]');
      const r = await fabGap(page, '#store-kit-host'); res.push(view + ' gap ' + r.gap);
      expect(r.gap >= 8, view + ' ' + JSON.stringify(r));
    }
    return res.join(', ');
  });
  await step('S2 touch targets: buttons, tabs, inputs and the switch label at least 32px tall' + (vp === 360 ? ' (phone)' : ''), async () => {
    let min = 999, who = '';
    for (const [id] of pages3) {
      await go(page, id, K);
      const r = await page.evaluate(() => [...document.querySelectorAll('[data-testid=kit-store] button:not([disabled]):not([role=switch]), [data-testid=kit-store] [role=tab], [data-testid=kit-store] input, [data-testid=kit-store] label[for]')].filter(e => e.getBoundingClientRect().width > 0).map(e => [Math.round(e.getBoundingClientRect().height), (e.innerText || e.getAttribute('aria-label') || e.placeholder || '').trim().slice(0, 20)]).sort((a, b) => a[0] - b[0])[0]);
      if (r && r[0] < min) { min = r[0]; who = r[1]; }
    }
    expect(min >= 32, 'smallest ' + min + 'px ("' + who + '")');
    return 'smallest ' + min + 'px ("' + who + '")';
  });
  await step('S2 contrast >= 4.5:1 for every text on all three screens (' + theme + ')', async () => {
    let worst = null, worstL = null, n = 0;
    for (const [id] of pages3) {
      await go(page, id, K);
      if (id === 'store-inventory') await page.waitForSelector(K + ' [data-testid=store-item]');
      const c = await contrastScan(page); n += c.n;
      if (!worst || c.min.r < worst.r) worst = c.min; if (c.minLevel && (!worstL || c.minLevel.r < worstL.r)) worstL = c.minLevel;
    }
    expect(worst.r >= 4.5 && (!worstL || worstL.r >= 4.5), 'lowest "' + worst.t + '" ' + worst.r.toFixed(2) + ', stock level "' + (worstL && worstL.t) + '" ' + (worstL && worstL.r.toFixed(2)));
    return 'lowest of all text ' + worst.r.toFixed(2) + ':1 ("' + worst.t + '"); lowest stock-level text ' + worstL.r.toFixed(2) + ':1 ("' + worstL.t + '"), ' + n + ' text items';
  });
  await step('S2 console: no errors from the kit screens', async () => {
    const ver = w.errors.filter(e => /version\.json|Failed to load resource.*404/.test(e));
    const inj = w.errors.filter(e => /403|Missing or insufficient|PERMISSION|\[loadStoreData\]|Could not load|Failed to load resource.*403/.test(e));
    const bad = w.errors.filter(e => !ver.includes(e) && !inj.includes(e) && !/^http 404 \/(favicon|icons?\/|manifest)|test-injected/.test(e));
    expect(bad.length === 0, bad.slice(0, 3).join(' || '));
    return w.errors.length + ' console lines: ' + ver.length + ' are the dev server\'s missing /version.json (404, same on every page), ' + inj.length + ' come from the two refusals this test injects (S1.18, S1.19), ' + bad.length + ' other';
  });

  /* ---- the owner: no danger zone in the kit ---- */
  cur = { screen: 'store-owner', vp, theme, w };
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  await step('O1.1 sign in as the fake owner (flag on for them too)', async () => { await login(w, 'afnan'); await flagOn(page, 'afnan'); });
  await step('O1.2 the kit Dashboard has Owner tools that point to today\'s page, and no overwrite button; today\'s page (flag off) still has its danger zone', async () => {
    await go(page, 'store-dashboard', K);
    const t = await page.locator(K).innerText();
    expect(/Owner tools/.test(t) && !/Apply Stock Update|Preview Reconstruction/.test(t), 'kit text');
    await shot(w, 'store-owner-dashboard-' + tag);
    await page.click(K + ' [data-testid=store-open-old]');
    await page.waitForSelector('#main-content .card');
    expect(/Admin — Danger Zone/i.test(await page.evaluate(() => document.getElementById('main-content').innerText)), 'today\'s danger zone missing');
  });
  /* ---- the worker: permissions as today ---- */
  cur = { screen: 'store-worker', vp, theme, w };
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  await step('W1.1 sign in as the fake worker (flag on for them too)', async () => { await login(w, 'abbas'); await flagOn(page, 'abbas'); });
  await step('W1.2 no Store items in a worker\'s menu (as today)', async () => {
    const t = await page.evaluate(() => [...document.querySelectorAll('.nav-item, .mob-nav-item')].map(e => e.textContent.trim()).filter(x => /Store|Inventory|Stock Log|Receive Stock/.test(x)));
    expect(t.length === 0, 'menu has: ' + t.join(' | '));
  });
  await step('W1.3 opening a Store page directly: the kit shows the same numbers as today\'s page for that worker (no new access, no new gate)', async () => {
    await flagOff(page); await go(page, 'store-dashboard', '#main-content .card, #main-content .empty, #main-content .alert-banner');
    const o = await oldDash(page);
    await flagOn(page, 'abbas'); await go(page, 'store-dashboard', K);
    const k = await kitDash(page);
    expect(k.lowCount === o.lowCount && k.pirCount === o.pirCount, 'kit ' + k.lowCount + '/' + k.pirCount + ' old ' + o.lowCount + '/' + o.pirCount);
    await shot(w, 'store-worker-' + tag);
    return 'worker sees low ' + o.lowCount + ', requests ' + o.pirCount + ' on both (store data is readable by any signed-in user in firestore.rules, as today)';
  });
}

(async () => {
  const srv = await start(0);
  const base = 'http://localhost:' + srv.address().port;
  const t0 = Date.now();
  const combos = [[360, 'light'], [360, 'dark'], [1280, 'light'], [1280, 'dark']].filter(c => !ONLY || ONLY === c[0] + '-' + c[1]);
  const liveAll = [];
  let seeded = null;
  for (const [vp, theme] of combos) {
    await fetch('http://127.0.0.1:' + (process.env.EMU_FS_PORT || 8080) + '/emulator/v1/projects/demo-groovy-ops/databases/(default)/documents', { method: 'DELETE' }).catch(() => {});
    cp.spawnSync('node', [path.join(__dirname, 'seed.js'), '--small'], { stdio: 'ignore' });
    seeded = await seedStore();
    const w = await world(vp, theme); w.base = base;
    try { await runStore(w, vp, theme); } catch (e) { rows.push(Object.assign({}, cur, { w: undefined, name: 'RUN ABORTED', ok: false, ms: 0, note: String(e.message).slice(0, 200) })); console.log('FAIL run aborted: ' + e.message); }
    liveAll.push(...w.iso.report.liveAttempts);
    await w.iso.close();
  }
  srv.close();
  const fail = rows.filter(r => !r.ok), slow = rows.filter(r => r.slow);
  liveAll.forEach(a => console.log('LIVE ATTEMPT ' + a.host + ' [' + a.how + '] ' + a.url));
  const md = ['# Store Room screens (Dashboard, Inventory, Log): browser test results', '',
    'Run: ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC, ' + ((Date.now() - t0) / 1000).toFixed(0) + 's, emulator project demo-groovy-ops, fake data only (' + (seeded ? seeded.items + ' items, ' + seeded.txs + ' movements, ' + seeded.pirs + ' PO issue requests' : '') + ').',
    'Isolation: outside requests that reached any live address: **' + liveAll.length + '**.', '',
    '**' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, ' + slow.length + ' step(s) over ' + SLOW + 'ms.**', '',
    '| Result | Screen | Viewport | Theme | Step | ms | Note |', '|---|---|---|---|---|---|---|']
    .concat(rows.map(r => '| ' + (r.ok ? 'PASS' : 'FAIL') + (r.slow ? ' (slow)' : '') + ' | ' + r.screen + ' | ' + r.vp + ' | ' + r.theme + ' | ' + r.name.replace(/\|/g, '/') + ' | ' + r.ms + ' | ' + String(r.note || '').replace(/\|/g, '/') + ' |'));
  fs.writeFileSync(RESULTS, md.join('\n') + '\n');
  console.log('\n' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, live attempts ' + liveAll.length + '; results: ' + RESULTS);
  process.exit(fail.length || liveAll.length ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
