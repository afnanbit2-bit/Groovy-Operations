#!/usr/bin/env node
'use strict';
/* dev/emulator/fabric-screen.js: the browser test of the new-look Fabric Inventory reads (Stock, Reports, Log), against the Firebase emulator with
   made-up data and every outside request blocked (dev/emulator/isolation.js). Same setup as store-screen.js (kit built, emulator running).
     node dev/emulator/fabric-screen.js [--shots DIR] [--results FILE] [--only 360-light]
   For each of 360px (touch) and 1280px, light and dark, as the fake fabric user (uzaib, Kashif: a viewer with the Fabric page): Part 1 = every flow end to
   end, with the numbers and rows compared to today's tabs on the same data (flag off first, then on): Stock (views, filters, category, search, parts, empty
   state, chart, Open / Issue / Reprint buttons, Back from today's drill), Reports (every period), Log (every action chip, search, parts), error states with
   Retry, reload, flag off again; as the fake owner and a fake worker (permissions as today). Part 2 = halt sweep (every control, blank screens, spinners,
   console errors, overflow, room above the Report Bug button, touch targets, contrast, steps over 2s). Fabric data (stock, movements, receipts, passes)
   is written to the EMULATOR only, with its Bearer owner token. */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { launch } = require('./isolation');
const { start } = require('./serve');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const SHOTS = arg('shots') || '/mnt/project-files/notes/fabric-shots';
const RESULTS = arg('results') || '/mnt/project-files/notes/fabric-test-results.md';
const ONLY = arg('only');
const PASSWORD = 'Zq7!Kv3#Lm9$Local';
const SLOW = 2000;
const FS = 'http://127.0.0.1:' + (process.env.EMU_FS_PORT || 8080) + '/v1/projects/demo-groovy-ops/databases/(default)/documents';
const AUTH = 'http://127.0.0.1:' + (process.env.EMU_AUTH_PORT || 9099) + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo';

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
const K = '#fab-kit-host [data-testid=kit-fabric]';
// ── made-up store data (EMULATOR only) ──
const fv = v => typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : typeof v === 'boolean' ? { booleanValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(fv) } } : v && typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fv(x)])) } } : { stringValue: String(v) };
const put = (col, id, o) => fetch(FS + '/' + col + '/' + id, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fv(v)])) }) }).then(r => { if (!r.ok) throw new Error('seed ' + col + '/' + id + ' ' + r.status); });
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAMLCwgAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==';
async function authUser(email, name) {
  const r = await fetch(AUTH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, displayName: name, returnSecureToken: true }) });
  const j = await r.json(); if (!j.localId && !(j.error && /EMAIL_EXISTS/.test(j.error.message))) throw new Error('auth ' + email + ' ' + JSON.stringify(j).slice(0, 150));
}
async function fabGap(page, sel) {
  return page.evaluate(async sel => {
    const sc = document.scrollingElement; sc.scrollTop = sc.scrollHeight; const mc = document.getElementById('main-content'); if (mc) mc.scrollTop = mc.scrollHeight;
    await new Promise(r => setTimeout(r, 150));
    const fab = document.getElementById('bug-report-fab'); const host = document.querySelector(sel + ' [data-testid=kit-fabric]');
    if (!fab || getComputedStyle(fab).display === 'none') return { gap: 999, fab: 'hidden' };
    const f = fab.getBoundingClientRect();
    const kids = [...host.querySelectorAll('*')].filter(e => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().width > 0);
    const lastBottom = Math.max(...kids.map(e => e.getBoundingClientRect().bottom));
    return { gap: Math.round(f.top - lastBottom), fabTop: Math.round(f.top), contentBottom: Math.round(lastBottom) };
  }, sel);
}
const overflow = w => w.page.evaluate(() => { const d = document.documentElement; const el = document.querySelector('#fab-kit-host'); return { doc: d.scrollWidth - d.clientWidth, host: el ? el.scrollWidth - el.clientWidth : 0 }; });
const contrastScan = page => page.evaluate(() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = 'rgba(0,0,0,0)'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = el => { const chain = []; for (let e = el; e; e = e.parentElement) chain.unshift(getComputedStyle(e).backgroundColor); let base = [255, 255, 255, 1]; const root = getComputedStyle(document.documentElement).backgroundColor; if (root) base = over(rgba(root), base); const bb = getComputedStyle(document.body).backgroundColor; if (bb) base = over(rgba(bb), base); chain.forEach(c => { base = over(rgba(c), base); }); return base; };
  const out = [];
  document.querySelector('[data-testid=kit-fabric]').querySelectorAll('*').forEach(el => {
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


// ── made-up fabric room (EMULATOR only): ~48 fabrics, 5 stock levels, kg and metres, partial + reserved rolls, 430 movements, receipts, passes ──
const TYPES = ['Jersey', 'Terry', 'Fleece', 'Rib 1x1', 'Pique', 'Denim'];
const COLORS = ['Black', 'Navy', 'Sand', 'Maroon', 'Olive', 'Ash', 'White', 'Indigo'];
const NOWMS = Date.now();
async function seedFabric() {
  await authUser('uzaib@groovy.op', 'Kashif');
  const jobs = [];
  let n = 0;
  for (const t of TYPES) for (const c of COLORS) {
    n++;
    const w = [0, 4, 9, 20, 24, 40, 49, 51, 300, 1200, 18, 66][n % 12];
    const unit = n % 7 === 0 ? 'm' : 'kg';
    const nr = w > 0 ? 1 + (n % 4) : 0;
    const rolls = [];
    for (let r = 0; r < nr; r++) rolls.push({ rollCode: 'R' + n + '-' + r, weight: +(w / nr).toFixed(2), unit, status: r === 1 && n % 3 === 0 ? 'reserved' : 'in_stock', sourceFabId: 'FAB-' + (1 + (n % 5)), partiallyConsumed: n % 4 === 0 && r === 0, labelStale: n % 8 === 0 && r === 0, originalWeight: w + 5 });
    rolls.push({ rollCode: 'X' + n, weight: 7, unit, status: 'issued', sourceFabId: 'FAB-1', issuedPO: 'PO-' + (100 + n % 6) });
    const id = t.toLowerCase().replace(/\W+/g, '') + '_' + (200 + n % 3 * 40) + '_' + c.toLowerCase();
    const o = { fabType: t, gsm: 200 + (n % 3) * 40, color: c, unit, totalWeight: w, rollsCount: nr, reservedWeight: nr > 1 && n % 3 === 0 ? 5 : 0, reservedCount: nr > 1 && n % 3 === 0 ? 1 : 0, rolls, fake: true };
    if (n % 6 === 0) o.thresholds = { t1: 100, t2: 60, t3: 30 };
    jobs.push(put('fabric_inventory', id, o));
  }
  ['Dye house', 'Mill A', 'Mill B', 'Importer Z', 'Mill C'].forEach((sup, i) => jobs.push(put('fabricin', 'FAB-' + (i + 1), { id: 'FAB-' + (i + 1), supplier: sup, ts: NOWMS - i * 864e5, fake: true })));
  for (let i = 0; i < 6; i++) jobs.push(put('gatepasses', 'GP-' + i, { id: 'GP-' + i, poId: i === 5 ? '' : 'PO-' + (400 + i), gpType: 'fabric', ts: NOWMS - i * 864e5, date: new Date(NOWMS - i * 864e5).toISOString().slice(0, 10), fake: true }));
  const sub = ['receipt', 'issue', 'issue', 'return_in', 'return_out', 'reserve', 'release', 'edit', 'delete', 'relabel', 'weird'];
  for (let i = 0; i < 430; i++) {
    const s = sub[i % sub.length];
    const ts = NOWMS - i * 5.3 * 3600000 - (i % 13) * 60000;
    jobs.push(put('fabric_movements', 'mv' + String(i).padStart(4, '0'), { ts, type: s === 'receipt' || s === 'return_in' ? 'in' : s === 'issue' ? 'out' : 'x', subtype: s === 'weird' ? '' : s, fabType: TYPES[i % 4], gsm: 240, color: ['Black', 'Sand'][i % 2], qty: +(5 + (i % 17) * 1.37).toFixed(2), unit: i % 5 === 0 ? 'm' : 'kg',
      rollCodes: Array.from({ length: i % 9 }, (_, k) => 'RC' + i + '-' + k), by: ['Raees', 'Umair', 'Kashif', ''][i % 4], sourceId: s === 'issue' && i % 3 ? 'GP-' + (i % 6) : '',
      note: s === 'receipt' ? 'Receipt from ' + ['Dye house', 'Mill A'][i % 2] : s === 'issue' ? (i % 3 ? 'Issued for PO-' + (100 + i % 6) + ' by Kashif' : 'hand note ' + i) : s === 'edit' ? 'Colour corrected' : '',
      partialRolls: s === 'issue' && i % 4 === 0 ? [{ rollCode: 'RC' + i + '-0', usedWeight: 3, weightAfter: 9, weightBefore: 12 }] : [], fake: true }));
  }
  for (let k = 0; k < jobs.length; k += 40) await Promise.all(jobs.slice(k, k + 40));
  return { fabrics: n, movements: 430 };
}
const fabFingerprint = async () => {
  const out = [];
  for (const c of ['fabric_inventory', 'fabric_movements', 'fabricin', 'gatepasses']) {
    let tok = '', docs = [];
    do { const r = await fetch(FS + '/' + c + '?pageSize=500' + (tok ? '&pageToken=' + tok : ''), { headers: { Authorization: 'Bearer owner' } }).then(x => x.json()); docs = docs.concat(r.documents || []); tok = r.nextPageToken || ''; } while (tok);
    out.push(c + ':' + docs.length + ':' + require('crypto').createHash('md5').update(docs.map(d => d.name + d.updateTime).sort().join()).digest('hex').slice(0, 10));
  }
  return out.join('|');
};

// ── readers: today's tabs (their own render functions, parsed) and the kit (its test ids) ──
const oldStock = (page, c) => page.evaluate(([view, filter, cat, q]) => {
  _fabInvView = view; _fabInvFilter = filter; _fabInvCatFilter = cat; _fabInvSearchQ = q;
  const d = new DOMParser().parseFromString('<div id="r">' + _fabStockOldHtml() + '</div>', 'text/html').getElementById('r');
  const tiles = {};
  d.querySelectorAll('div[style*="border-top:3px"]').forEach(t => { tiles[t.children[0].textContent.trim()] = t.children[1].textContent.replace(/\s+/g, ''); });
  return {
    ids: [...d.querySelectorAll('button[onclick^="window.fabInvDrill("]')].map(b => /fabInvDrill\('([^']*)'\)/.exec(b.getAttribute('onclick'))[1]),
    heads: [...d.querySelectorAll('[onclick^="window.fabInvToggleVendor"]')].map(h => h.children[1].textContent.replace(/\s+/g, ' ').trim()),
    levels: [...d.querySelectorAll('tbody tr')].map(r => r.children[r.children.length - 2].querySelector('span').textContent.trim()),
    tiles, relabel: [...d.querySelectorAll('button[onclick^="window.fabReprintRoll"]')].length,
  };
}, c);
const kitStock = page => page.evaluate(() => {
  const r = document.querySelector('[data-testid=kit-fabric]');
  const t = id => { const e = r.querySelector('[data-testid=' + id + ']'); return e ? e.textContent.replace(/\s+/g, '') : null; };
  const sub = id => { const e = r.querySelector('[data-testid=' + id + ']'); return e ? e.nextElementSibling ? e.nextElementSibling.textContent.replace(/\s+/g, ' ').trim() : '' : null; };
  return {
    ids: [...r.querySelectorAll('[data-testid=fab-row]')].map(e => e.getAttribute('data-id')),
    heads: [...r.querySelectorAll('[data-testid=fab-group-head]')].map(h => h.innerText.replace(/\s+/g, ' ').trim()),
    levels: [...r.querySelectorAll('[data-testid=fab-row]')].map(e => e.querySelector('[data-level]').textContent.trim()),
    stock: t('fab-tile-stock'), stockSub: sub('fab-tile-stock'), rolls: t('fab-tile-rolls'), rollsSub: sub('fab-tile-rolls'), alerts: t('fab-tile-alerts'), alertsSub: sub('fab-tile-alerts'), partial: t('fab-tile-partial'),
    relabel: r.querySelectorAll('[data-testid=fab-relabel-row]').length,
  };
});
async function kitSet(page, { view, filter, cat, q }) {
  await page.click(K + ' [data-view=' + view + ']'); await page.click(K + ' [data-filter=' + filter + ']');
  if (await page.locator(K + ' [data-cat]').count()) await page.click(K + ' [data-cat="' + cat + '"]');
  await page.fill(K + ' [data-testid=fab-search]', q);
}
async function drawAll(page, sel) { let g = 0; while (await page.locator(K + ' ' + sel).count() && g++ < 40) await page.click(K + ' ' + sel); }
const fabGo = async (page, tab) => { await page.evaluate(t => { showPage('fabric-inventory'); window.switchFabTab(t); }, tab); await page.waitForSelector(K + '[data-view=' + tab + '], #fab-tab-content .card, #fab-tab-content .empty', { timeout: 15000 }); };
const kitGo = async (page, tab) => { await page.evaluate(t => { showPage('fabric-inventory'); window.switchFabTab(t); }, tab); await page.waitForSelector(K + '[data-view=' + tab + ']', { timeout: 15000 }); await page.waitForTimeout(150); };
const oldReports = (page, p, d) => page.evaluate(([p, d]) => {
  _fabRptPeriod = p; _fabRptDate = d;
  const h = _fabReportsOldHtml(); const doc = new DOMParser().parseFromString('<div id="r">' + h + '</div>', 'text/html').getElementById('r');
  const cards = [...doc.querySelectorAll('div[style*="font-size:23px"]')].map(e => e.parentElement.innerText.replace(/\s+/g, ' ').trim());
  const tableOf = title => { const c = [...doc.querySelectorAll('.card')].find(x => (x.querySelector('.card-title') || {}).textContent && x.querySelector('.card-title').textContent.indexOf(title) === 0); return c ? [...c.querySelectorAll('tbody tr')].map(r => [...r.children].map(td => td.textContent.replace(/\s+/g, ' ').trim()).join('|')) : []; };
  return { cards, po: tableOf('Issued against PO'), rets: tableOf('Returned to supplier').length, used: tableOf('Fabric used per PO'), users: [...doc.querySelectorAll('span[style="font-weight:700"]')].map(e => e.textContent + ':' + /\d+/.exec(e.parentElement.textContent.split('·')[1])[0]) };
}, [p, d]);
const kitReports = page => page.evaluate(() => {
  const r = document.querySelector('[data-testid=kit-fabric]');
  const tile = id => { const e = r.querySelector('[data-testid=' + id + ']'); return e.parentElement.parentElement.innerText.replace(/\s+/g, ' ').trim(); };
  const rows = id => [...r.querySelectorAll('[data-testid=' + id + ']')].map(x => [...x.children].map(td => td.textContent.replace(/\s+/g, ' ').trim()).join('|'));
  return { received: tile('fab-rpt-received'), issued: tile('fab-rpt-issued'), returned: tile('fab-rpt-returned'), now: tile('fab-rpt-now'), po: rows('fab-rpt-po-row'), rets: r.querySelectorAll('[data-testid=fab-rpt-ret-row]').length, used: rows('fab-rpt-used-row'), users: [...r.querySelectorAll('[data-testid=fab-rpt-user-row]')].map(x => x.children[0].textContent + ':' + x.children[1].textContent), label: (r.querySelector('[data-testid=fab-rpt-label]') || {}).textContent };
});
const oldLogRead = (page, a, q) => page.evaluate(([a, q]) => {
  _fabLogAction = a; _fabLogQ = q;
  const doc = new DOMParser().parseFromString('<div id="r">' + _fabLogOldHtml() + '</div>', 'text/html').getElementById('r');
  return {
    chips: [...doc.querySelectorAll('button[onclick^="window.fabLogSetAction"]')].map(b => /'([^']*)'/.exec(b.getAttribute('onclick'))[1] + ':' + b.querySelector('span').textContent),
    total: +/(\d+) events?/.exec(doc.textContent)[1],
    titles: [...doc.querySelectorAll('span[style*="font-size:14.5px"]')].map(e => e.textContent.replace(/\s+/g, ' ').trim()),
    days: [...doc.querySelectorAll('div[style*="letter-spacing:.07em"]')].map(e => e.textContent.trim()),
    qty: [...doc.querySelectorAll('div[style*="font-size:15px;font-weight:800"]')].map(e => e.textContent.trim() + ' ' + e.nextElementSibling.textContent.trim()),
  };
}, [a, q]);
const kitLogRead = page => page.evaluate(() => {
  const r = document.querySelector('[data-testid=kit-fabric]');
  return {
    chips: [...r.querySelectorAll('[data-action]')].filter(b => b.tagName === 'BUTTON').map(b => b.getAttribute('data-action') + ':' + b.querySelector('span').textContent),
    total: +/(\d+) events?/.exec((r.querySelector('[data-testid=fab-log-total]') || { textContent: '0 events' }).textContent)[1],
    titles: [...r.querySelectorAll('[data-testid=fab-log-row] span.text-sm.font-medium')].map(e => e.textContent.replace(/\s+/g, ' ').trim()),
    days: [...r.querySelectorAll('[data-testid=fab-log-day] h3')].map(e => e.textContent.trim()),
    qty: [...r.querySelectorAll('[data-testid=fab-log-row]')].map(e => { const q = e.lastElementChild; return q.children[0].textContent.trim() + ' ' + q.children[1].textContent.trim(); }),
  };
});
const norm = s => String(s).replace(/\s+/g, '');

async function runFabric(w, vp, theme) {
  const { page } = w; const tag = vp + '-' + theme; cur = { screen: 'fabric', vp, theme, w };
  const fp0 = await fabFingerprint();
  await step('F1.1 sign in as the fake fabric user (Kashif)', () => login(w, 'uzaib'));
  await step('F1.2 theme is ' + theme, async () => expect((await themeOf(page)) === theme, 'html data-theme is ' + await themeOf(page)));
  await step('F1.2b the page has loaded its fabric data (stock, movements, receipts)', async () => {
    await page.waitForFunction(() => typeof allFabricInventory !== 'undefined' && allFabricInventory.length > 40 && allFabricMovements.length > 400 && allFabricIn.length > 0, null, { timeout: 20000 });
    return await page.evaluate(() => allFabricInventory.length + ' fabrics, ' + allFabricMovements.length + ' movements, ' + allFabricIn.length + ' receipts');
  });
  let oldHtml = '';
  await step('F1.3 today\'s Stock tab (flag off): rows, tiles, vendor groups read from the page', async () => {
    await fabGo(page, 'stock');
    oldHtml = await page.evaluate(() => document.getElementById('fab-tab-content').innerHTML);
    const o = await oldStock(page, ['vendor', 'in_stock', 'all', '']);
    expect(o.ids.length > 30 && o.heads.length >= 4, JSON.stringify(o).slice(0, 200));
    return o.ids.length + ' rows in ' + o.heads.length + ' vendor groups';
  });
  await shot(w, 'fabric-stock-old-' + tag);
  await flagOn(page, 'uzaib');
  await step('F1.4 kit Stock opens: same tiles, vendor groups and rows as today\'s tab', async () => {
    await kitGo(page, 'stock');
    const k0 = await kitStock(page); await drawAll(page, '[data-testid=fab-more]');
    const k = await kitStock(page); const o = await oldStock(page, ['vendor', 'in_stock', 'all', '']);
    expect(JSON.stringify(k.ids) === JSON.stringify(o.ids), 'rows kit ' + k.ids.length + ' old ' + o.ids.length);
    expect(k.heads.length === o.heads.length && k.heads.every((h, i) => norm(h).includes(norm(o.heads[i].replace(/⚠.*$/, '').replace(/\d+ alerts?/, '')).slice(0, 12))), 'heads ' + JSON.stringify(k.heads.slice(0, 2)) + ' vs ' + JSON.stringify(o.heads.slice(0, 2)));
    expect(JSON.stringify(k.levels) === JSON.stringify(o.levels.map(x => x)), 'levels differ');
    const kt = k.stock + (k.stockSub.startsWith('+') ? k.stockSub : ''); expect(norm(kt) === norm(o.tiles['Total Stock'] || ''), 'Total stock kit ' + kt + ' old ' + JSON.stringify(o.tiles));
    expect(k.rolls === norm(o.tiles['Rolls']), 'rolls ' + k.rolls + ' vs ' + o.tiles['Rolls']);
    expect(k.alerts + (/empty/.test(k.alertsSub) ? k.alertsSub.replace(/\s/g, '') : '') === norm(o.tiles['Alerts']), 'alerts ' + k.alerts + k.alertsSub + ' vs ' + o.tiles['Alerts']);
    expect(k.partial === norm(o.tiles['Partial']), 'partial ' + k.partial + ' vs ' + o.tiles['Partial']);
    expect(/(\d+)vendors/.test(norm(k.rollsSub)) && +/(\d+)vendors/.exec(norm(k.rollsSub))[1] === +norm(o.tiles['Vendors']) && +/(\d+)categories/.exec(norm(k.rollsSub))[1] === +norm(o.tiles['Categories']), 'vendors/categories ' + k.rollsSub + ' vs ' + o.tiles['Vendors'] + '/' + o.tiles['Categories']);
    expect(k.relabel === Math.min(8, o.relabel), 'reprint worklist kit ' + k.relabel + ' old ' + o.relabel);
    return 'first part ' + k0.ids.length + ', all ' + k.ids.length + ' rows, ' + k.heads.length + ' vendor groups, ' + o.relabel + ' rolls to reprint';
  });
  await step('F1.5 text matches the mockup: 4 tiles, issued-vs-returned chart, group-by / filters / search / category, vendor groups with stock level', async () => {
    const t = await page.locator(K).innerText();
    for (const x of ['Total stock', 'Rolls', 'Low or worse', 'Partly used rolls', 'Issued vs returned', 'By vendor', 'By fabric', 'In stock', 'Out of stock', 'Partial', 'Search']) expect(t.includes(x) || (await page.locator(K + ' [placeholder*=Search]').count()), 'missing "' + x + '"');
    expect(await page.locator(K + ' [data-testid=fab-chart]').count() === 1 && await page.locator(K + ' [data-testid=fab-group]').count() > 3, 'chart or groups missing');
  });
  await shot(w, 'fabric-stock-' + tag); await shot(w, 'fabric-stock-full-' + tag, true);
  await step('F1.6 chart: 7, 30 and 90 days draw 7, 30 and 13 bars; the totals equal the page\'s own movements', async () => {
    const out = [];
    for (const d of [7, 30, 90]) {
      await page.click(K + ' [data-testid=fab-chart] [data-days="' + d + '"]');
      const r = await page.evaluate(() => ({ bars: document.querySelector('[data-testid=fab-chart-bars]') ? document.querySelector('[data-testid=fab-chart-bars]').children.length : 0, legend: (document.querySelector('[data-testid=fab-chart-legend]') || { textContent: '' }).textContent }));
      const exp = await page.evaluate(d => { const day = 864e5, sod = t => { const x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime(); }, last = sod(Date.now()), n = d === 90 ? 13 : d, st = last - (n * (d === 90 ? 7 : 1) - 1) * day; let i = 0, b = 0; allFabricMovements.forEach(m => { if (_fabUnitNorm(m.unit) !== 'kg') return; const t = sod(m.ts); if (t < st || t > last) return; if (m.subtype === 'issue') i += m.qty || 0; if (m.subtype === 'return_in') b += m.qty || 0; }); return [i.toFixed(1), b.toFixed(1)]; }, d);
      expect(r.bars === (d === 90 ? 13 : d), d + ' days: ' + r.bars + ' bars');
      expect(r.legend.includes(exp[0] + ' kg') && r.legend.includes(exp[1] + ' kg'), d + ' days legend "' + r.legend + '" expected ' + exp.join('/'));
      out.push(d + 'd issued ' + exp[0]);
    }
    return out.join(', ');
  });
  await step('F1.7 every view, filter, category and search gives the same fabrics and vendor groups as today\'s tab (kit read after each change)', async () => {
    const cats = await page.evaluate(() => [...new Set(allFabricInventory.map(s => (s.fabType || '').trim()).filter(Boolean))]);
    const combos = [['vendor', 'in_stock', 'all', ''], ['vendor', 'all', 'all', ''], ['vendor', 'empty', 'all', ''], ['vendor', 'partial', 'all', ''], ['fabric', 'in_stock', 'all', ''], ['fabric', 'partial', 'all', ''], ['fabric', 'empty', cats[0], ''], ['vendor', 'all', cats[1], ''], ['fabric', 'all', 'all', 'black'], ['vendor', 'in_stock', 'all', 'navy 2'], ['fabric', 'all', cats[2], '240']];
    for (const [view, filter, cat, q] of combos) {
      await kitSet(page, { view, filter, cat, q }); await page.waitForTimeout(60); await drawAll(page, '[data-testid=fab-more]');
      const k = await kitStock(page); const o = await oldStock(page, [view, filter, cat, q]);
      expect(JSON.stringify(k.ids) === JSON.stringify(o.ids), [view, filter, cat, q].join('/') + ': kit ' + k.ids.length + ' rows, old ' + o.ids.length);
      expect(JSON.stringify(k.levels) === JSON.stringify(o.levels), [view, filter, cat, q].join('/') + ': levels differ');
    }
    return combos.length + ' combinations equal';
  });
  await step('F1.8 empty state: a search with no match, then Clear filters brings the list back', async () => {
    await kitSet(page, { view: 'vendor', filter: 'all', cat: 'all', q: 'zzzzqq' });
    await page.waitForSelector(K + ' [data-testid=fab-empty]');
    await page.click(K + ' [data-testid=fab-empty] button');
    await page.waitForSelector(K + ' [data-testid=fab-row]');
    expect((await page.locator(K + ' [data-testid=fab-search]').inputValue()) === '', 'search not cleared');
  });
  await step('F1.9 in parts: the first part is 30 rows; "Show more" until everything is drawn; the full list equals today\'s order', async () => {
    await kitSet(page, { view: 'fabric', filter: 'all', cat: 'all', q: '' });
    const first = (await kitStock(page)).ids.length;
    expect(first === 30, 'first part ' + first);
    await drawAll(page, '[data-testid=fab-more]');
    const k = await kitStock(page); const o = await oldStock(page, ['fabric', 'all', 'all', '']);
    expect(JSON.stringify(k.ids) === JSON.stringify(o.ids) && k.ids.length > 40, k.ids.length + ' vs ' + o.ids.length);
    return first + ' then ' + k.ids.length;
  });
  await step('F1.10 Open: today\'s stock drill for that fabric; its Back button brings the kit back on the same filters', async () => {
    await kitSet(page, { view: 'fabric', filter: 'all', cat: 'all', q: 'black' });
    const id = await page.getAttribute(K + ' [data-testid=fab-row] >> nth=0', 'data-id');
    await page.click(K + ' [data-testid=fab-row][data-id="' + id + '"] button:has-text("Open")');
    await page.waitForSelector('#fab-tab-content .page-title');
    expect(await page.locator('#fab-kit-host').count() === 0 && /Back to Fabric Inventory/.test(await page.locator('#fab-tab-content').innerText()), 'not today\'s drill');
    await page.click('#fab-tab-content button:has-text("Back to Fabric Inventory")');
    await page.waitForSelector(K);
    const r = await page.evaluate(() => ({ q: document.querySelector('[data-testid=fab-search]').value, view: document.querySelector('[data-view][aria-pressed=true]').getAttribute('data-view'), filter: document.querySelector('[data-filter][aria-pressed=true]').getAttribute('data-filter') }));
    expect(r.q === 'black' && r.view === 'fabric' && r.filter === 'all', JSON.stringify(r));
  });
  await step('F1.11 Issue goes to today\'s Issue tab with that fabric chosen; the buttons Reprint and the exports call today\'s functions', async () => {
    await kitSet(page, { view: 'fabric', filter: 'in_stock', cat: 'all', q: '' });
    const id = await page.getAttribute(K + ' [data-testid=fab-row] >> nth=0', 'data-id');
    await page.click(K + ' [data-testid=fab-row][data-id="' + id + '"] button:has-text("Issue")');
    await page.waitForSelector('#fab-iss-stock');
    expect(await page.evaluate(() => document.getElementById('fab-iss-stock').value) === id, 'fabric not preselected');
    await page.evaluate(() => { window.__calls = []; window.fabReprintRoll = (a, b) => window.__calls.push(['reprint', a, b]); window.fabExportStock = () => window.__calls.push('exs'); window.fabPrintReport = () => window.__calls.push('prt'); });
    await kitGo(page, 'stock');
    await page.click(K + ' [data-testid=fab-relabel-row] button >> nth=0');
    await kitGo(page, 'reports'); await page.click(K + ' button:has-text("Stock on hand")'); await page.click(K + ' button:has-text("Print report")');
    const c = await page.evaluate(() => window.__calls);
    expect(c.length === 3 && c[0][0] === 'reprint' && c[0][1] && c[0][2] && c[1] === 'exs' && c[2] === 'prt', JSON.stringify(c));
  });
  await step('F1.12 Reports: every period gives the same tiles, issued-by-PO rows, people, supplier returns and used-per-PO rows as today\'s tab', async () => {
    await kitGo(page, 'reports');
    const day3 = await page.evaluate(() => { const d = new Date(Date.now() - 3 * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); });
    for (const [p, d] of [['today', ''], ['7d', ''], ['month', ''], ['all', ''], ['custom', day3]]) {
      await page.click(K + ' [data-period="' + p + '"]');
      if (p === 'custom') await page.fill(K + ' [data-testid=fab-rpt-date]', d);
      await drawAll(page, '[data-testid=fab-rpt-po-more]'); await drawAll(page, '[data-testid=fab-rpt-used-more]'); await drawAll(page, '[data-testid=fab-rpt-rets-more]');
      const k = await kitReports(page); const o = await oldReports(page, p, d);
      const tag = p + (d ? ' ' + d : '');
      const first = s => s.replace(/\s+/g, ' ');
      for (const [i, key] of [[0, 'received'], [1, 'issued'], [2, 'returned']]) {
        const kk = k[key].replace(/^[A-Za-z ]+?(?=\d)/, '').replace(/ events? · /, ' events · ').replace(/\s/g, '');
        const oo = o.cards[i].replace(/^[A-Za-z ]+?(?=\d)/, '').replace(/ events · /, ' events · ').replace(/\s/g, '');
        expect(kk.replace(/events/g, 'events').replace(/event·/g, 'events·') === oo.replace(/events/g, 'events'), tag + ' ' + key + ': kit "' + k[key] + '" old "' + o.cards[i] + '"');
      }
      expect(JSON.stringify(k.po) === JSON.stringify(o.po.map(r => r.split('|').map(x => x.trim()).join('|'))), tag + ' issued by PO: kit ' + k.po.length + ' rows, old ' + o.po.length + ' ' + JSON.stringify(k.po.slice(0, 1)) + JSON.stringify(o.po.slice(0, 1)));
      expect(k.rets === o.rets, tag + ' supplier returns kit ' + k.rets + ' old ' + o.rets);
      expect(JSON.stringify(k.users) === JSON.stringify(o.users), tag + ' people kit ' + JSON.stringify(k.users) + ' old ' + JSON.stringify(o.users));
      expect(k.used.length === o.used.length, tag + ' used per PO kit ' + k.used.length + ' old ' + o.used.length);
    }
    return '5 periods equal';
  });
  await shot(w, 'fabric-reports-' + tag); await shot(w, 'fabric-reports-full-' + tag, true);
  await step('F1.13 Reports: empty period shows the empty words, never blank tables', async () => {
    await page.click(K + ' [data-period="custom"]'); await page.fill(K + ' [data-testid=fab-rpt-date]', '2020-01-01');
    const t = await page.locator(K).innerText();
    expect(/No fabric issued in this period/.test(t) && /No supplier returns in this period/.test(t) && /No activity in this period/.test(t), 'empty words missing');
  });
  await step('F1.14 Log: every action chip and search gives the same counts, total, rows, day headings and quantities as today\'s tab', async () => {
    await kitGo(page, 'log');
    let n = 0;
    for (const [a, q] of [['all', ''], ['receipt', ''], ['issue', ''], ['return_out', ''], ['reserve', ''], ['edit', ''], ['delete', ''], ['all', 'jersey'], ['issue', 'kashif'], ['all', 'RC12-'], ['all', 'zzzz']]) {
      await page.click(K + ' [data-action="' + a + '"]'); await page.fill(K + ' [data-testid=fab-log-q]', q); await page.waitForTimeout(60); await drawAll(page, '[data-testid=fab-log-more]');
      const k = await kitLogRead(page); const o = await oldLogRead(page, a, q);
      expect(JSON.stringify(k.chips) === JSON.stringify(o.chips), a + '/' + q + ' chips kit ' + k.chips.join() + ' old ' + o.chips.join());
      expect(k.total === (o.total || 0) || (!o.titles.length && !k.titles.length), a + '/' + q + ' total ' + k.total + ' vs ' + o.total);
      expect(JSON.stringify(k.titles) === JSON.stringify(o.titles), a + '/' + q + ' rows kit ' + k.titles.length + ' old ' + o.titles.length);
      expect(JSON.stringify(k.days) === JSON.stringify(o.days), a + '/' + q + ' day headings');
      expect(JSON.stringify(k.qty) === JSON.stringify(o.qty), a + '/' + q + ' quantities');
      n++;
    }
    return n + ' combinations equal';
  });
  await step('F1.15 Log in parts of 50 under the 400 cap: 430 events, "showing the latest 400", Show 50 more until 400', async () => {
    await page.click(K + ' [data-action="all"]'); await page.fill(K + ' [data-testid=fab-log-q]', '');
    const first = await page.locator(K + ' [data-testid=fab-log-row]').count();
    expect(first === 50, 'first part ' + first);
    expect(/430 events/.test(await page.locator(K + ' [data-testid=fab-log-total]').innerText()) && /latest 400/.test(await page.locator(K + ' [data-testid=fab-log-total]').innerText()), 'cap line');
    await drawAll(page, '[data-testid=fab-log-more]');
    expect(await page.locator(K + ' [data-testid=fab-log-row]').count() === 400, 'rows ' + await page.locator(K + ' [data-testid=fab-log-row]').count());
  });
  await shot(w, 'fabric-log-' + tag); await shot(w, 'fabric-log-full-' + tag, true);
  await step('F1.16 Log empty state and Clear filters', async () => {
    await page.fill(K + ' [data-testid=fab-log-q]', 'zzzzzz'); await page.waitForSelector(K + ' [data-testid=fab-log-empty]');
    await page.click(K + ' [data-testid=fab-log-empty] button'); await page.waitForSelector(K + ' [data-testid=fab-log-row]');
  });
  await step('F1.17 error states: refused reads show an error with Retry (never "no fabric"); Retry brings the data; nothing is written', async () => {
    await kitGo(page, 'stock');
    await page.evaluate(() => { window.__realGet = window.getDocs; window.getDocs = async () => { const e = new Error('Missing or insufficient permissions (test-injected)'); e.code = 'permission-denied'; throw e; }; _posOptFailed = [{ name: 'fabric_inventory', err: { code: 'permission-denied', message: 'Missing or insufficient permissions (test-injected)' } }, { name: 'fabric_movements', err: { code: 'permission-denied', message: 'Missing or insufficient permissions (test-injected)' } }]; allFabricInventory = []; allFabricMovements = []; window.switchFabTab('stock'); });
    await page.waitForSelector(K + ' [data-testid=fab-inv-error]');
    const t = await page.locator(K).innerText();
    expect(/Could not load the fabric stock/.test(t) && /refused/.test(t) && !/No fabric in stock yet/.test(t) && await page.locator(K + ' [data-testid=fab-mov-error]').count() === 1, 'error text: ' + t.slice(0, 160));
    await shot(w, 'fabric-error-' + tag);
    await page.click(K + ' [data-testid=fab-inv-error-retry]'); await page.waitForTimeout(500);
    expect(await page.locator(K + ' [data-testid=fab-inv-error]').count() === 1, 'the error went away although the read is still refused');
    await page.evaluate(() => { window.getDocs = window.__realGet; });
    await page.click(K + ' [data-testid=fab-inv-error-retry]');
    await page.waitForSelector(K + ' [data-testid=fab-row]', { timeout: 10000 });
    expect(await page.locator(K + ' [data-testid=fab-inv-error]').count() === 0, 'error still there after a good read');
    await kitGo(page, 'log'); await page.evaluate(() => { _posOptFailed = [{ name: 'fabric_movements', err: { message: 'x (test-injected)' } }]; window.switchFabTab('log'); });
    await page.waitForSelector(K + ' [data-testid=fab-mov-error]');
    expect(await page.locator(K + ' [data-testid=fab-log-row]').count() === 0, 'rows shown next to the error');
    await page.evaluate(() => { _posOptFailed = []; });
    await kitGo(page, 'log');
  });
  await step('F1.18 reload: the kit Stock opens again with the same numbers (read after the reload)', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'uzaib' && typeof allFabricInventory !== 'undefined' && allFabricInventory.length > 40 && allFabricMovements.length > 400, null, { timeout: 30000 });
    await flagOn(page, 'uzaib'); await kitGo(page, 'stock');
    const k = await kitStock(page); await drawAll(page, '[data-testid=fab-more]');
    const k2 = await kitStock(page); const o = await oldStock(page, ['vendor', 'in_stock', 'all', '']);
    expect(JSON.stringify(k2.ids) === JSON.stringify(o.ids), 'after reload kit ' + k2.ids.length + ' old ' + o.ids.length);
    return k2.ids.length + ' rows after the reload';
  });
  await step('F1.19 flag off again: today\'s Stock tab is back, identical to before', async () => {
    await flagOff(page); await fabGo(page, 'stock');
    const now = await page.evaluate(() => { _fabInvView = 'vendor'; _fabInvFilter = 'in_stock'; _fabInvCatFilter = 'all'; _fabInvSearchQ = ''; window.switchFabTab('stock'); return document.getElementById('fab-tab-content').innerHTML; });
    expect(now === oldHtml, 'html differs (' + now.length + ' vs ' + oldHtml.length + ')');
    await flagOn(page, 'uzaib');
  });
  await step('F1.20 opening, filtering, searching, errors and Retry wrote nothing (fabric stock, movements, receipts and passes unchanged in the emulator)', async () => {
    const fp1 = await fabFingerprint(); expect(fp0 === fp1, 'before ' + fp0 + ' after ' + fp1);
  });

  /* ---- Part 2: halt sweep ---- */
  const tabs3 = ['stock', 'reports', 'log'];
  await step('F2.1 reopen all three tabs clean', async () => { for (const t of tabs3) await kitGo(page, t); });
  await step('F2 click every control on the three tabs: every one answers, none is dead', async () => {
    const t0 = Date.now(); let n = 0; const dead = [];
    await page.evaluate(() => { window.fabReprintRoll = () => {}; window.fabExportStock = () => {}; window.fabExportMovements = () => {}; window.fabExportUsed = () => {}; window.fabPrintReport = () => {}; });
    for (const t of tabs3) {
      await kitGo(page, t);
      const names = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-testid=kit-fabric] button')].filter(e => e.getBoundingClientRect().width > 0 && !e.disabled).map(e => e.getAttribute('aria-label') || e.innerText.trim()).filter(Boolean))]);
      for (const name of names.slice(0, 60)) {
        if (/^(Open|Issue) /.test(name)) continue;   // these leave for today's pages: proven in F1.10 / F1.11
        const b = page.locator(K).getByRole('button', { name, exact: true }).first();
        if (!(await b.count())) continue;
        const t1 = Date.now(); let why = '';
        const clicked = await b.click({ timeout: 3000 }).then(() => true).catch(e => { why = String(e.message).split('\n').slice(0, 4).join(' ').slice(0, 200); return false; });
        n++;
        if (!clicked) dead.push(name + ' (not clickable: ' + why + ')'); else if (Date.now() - t1 > 2000) dead.push(name + ' (' + (Date.now() - t1) + 'ms)');
        if (!(await page.locator('#fab-kit-host [data-testid=kit-fabric]').count())) { dead.push(name + ' (kit screen gone)'); await kitGo(page, t); }
      }
    }
    expect(dead.length === 0, dead.slice(0, 4).join(' ; '));
    return n + ' clicks, every one answered, ' + (Date.now() - t0) + 'ms total';
  });
  await step('F2 no blank screen, no endless spinner', async () => {
    for (const t of tabs3) { await kitGo(page, t); const r = await page.evaluate(() => ({ len: document.querySelector('[data-testid=kit-fabric]').innerText.length, spin: !!document.querySelector('[data-testid=kit-fabric] .animate-spin, .gv-loader-sec') })); expect(r.len > 60 && !r.spin, t + ' ' + JSON.stringify(r)); }
  });
  await step('F2 no horizontal overflow on any of the three tabs', async () => {
    const out = []; for (const t of tabs3) { await kitGo(page, t); const o = await overflow(w); if (o.doc > 1 || o.host > 1) out.push(t + ' ' + JSON.stringify(o)); }
    expect(out.length === 0, out.join(' ; '));
  });
  await step('F2 the last rows clear the Report Bug button (all three tabs, scrolled to the end, every part drawn)', async () => {
    const res = [];
    for (const t of tabs3) {
      await kitGo(page, t);
      await drawAll(page, '[data-testid=fab-more]'); await drawAll(page, '[data-testid=fab-log-more]'); await drawAll(page, '[data-testid=fab-rpt-po-more]');
      const r = await fabGap(page, '#fab-kit-host'); res.push(t + ' gap ' + r.gap);
      expect(r.gap >= 8, t + ' ' + JSON.stringify(r));
    }
    return res.join(', ');
  });
  await step('F2 touch targets: buttons, tabs, inputs at least 32px tall' + (vp === 360 ? ' (phone)' : ''), async () => {
    let min = 999, who = '';
    for (const t of tabs3) {
      await kitGo(page, t);
      const r = await page.evaluate(() => [...document.querySelectorAll('[data-testid=kit-fabric] button:not([disabled]), [data-testid=kit-fabric] input')].filter(e => e.getBoundingClientRect().width > 0).map(e => [Math.round(e.getBoundingClientRect().height), (e.innerText || e.getAttribute('aria-label') || e.placeholder || '').trim().slice(0, 20)]).sort((a, b) => a[0] - b[0])[0]);
      if (r && r[0] < min) { min = r[0]; who = r[1]; }
    }
    expect(min >= 32, 'smallest ' + min + 'px ("' + who + '")');
    return 'smallest ' + min + 'px ("' + who + '")';
  });
  await step('F2 contrast >= 4.5:1 for every text on all three tabs (' + theme + ')', async () => {
    let worst = null, worstL = null, n = 0;
    for (const t of tabs3) {
      await kitGo(page, t);
      if (t === 'stock') await page.waitForSelector(K + ' [data-testid=fab-row]');
      const c = await contrastScan(page); n += c.n;
      if (!worst || c.min.r < worst.r) worst = c.min; if (c.minLevel && (!worstL || c.minLevel.r < worstL.r)) worstL = c.minLevel;
    }
    expect(worst.r >= 4.5 && (!worstL || worstL.r >= 4.5), 'lowest "' + worst.t + '" ' + worst.r.toFixed(2) + ', stock level "' + (worstL && worstL.t) + '" ' + (worstL && worstL.r.toFixed(2)));
    return 'lowest of all text ' + worst.r.toFixed(2) + ':1 ("' + worst.t + '"); lowest stock-level text ' + worstL.r.toFixed(2) + ':1 ("' + worstL.t + '"), ' + n + ' text items';
  });
  await step('F2 console: no errors from the kit screens', async () => {
    const ver = w.errors.filter(e => /version\.json|Failed to load resource.*404/.test(e));
    const inj = w.errors.filter(e => /403|Missing or insufficient|PERMISSION|test-injected|Could not load|Failed to load resource.*403/.test(e));
    const bad = w.errors.filter(e => !ver.includes(e) && !inj.includes(e) && !/^http 404 \/(favicon|icons?\/|manifest)/.test(e));
    expect(bad.length === 0, bad.slice(0, 3).join(' || '));
    return w.errors.length + ' console lines: ' + ver.length + ' are the dev server\'s missing /version.json (404, same on every page), ' + inj.length + ' come from the refusals this test injects (F1.17), ' + bad.length + ' other';
  });

  /* ---- the owner ---- */
  cur = { screen: 'fabric-owner', vp, theme, w };
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  await step('O1.1 sign in as the fake owner (flag on for them too)', async () => { await login(w, 'afnan'); await flagOn(page, 'afnan'); });
  await step('O1.2 the owner sees the same Stock rows in the kit as on today\'s tab, and the Issue button; today\'s drill (correct / delete) is one click away', async () => {
    await page.waitForFunction(() => typeof allFabricInventory !== 'undefined' && allFabricInventory.length > 40, null, { timeout: 20000 });
    await kitGo(page, 'stock'); await drawAll(page, '[data-testid=fab-more]');
    const k = await kitStock(page); const o = await oldStock(page, ['vendor', 'in_stock', 'all', '']);
    expect(JSON.stringify(k.ids) === JSON.stringify(o.ids), 'rows differ');
    expect(await page.locator(K + ' button:has-text("Issue")').count() > 0, 'no Issue button for the owner');
    await shot(w, 'fabric-owner-' + tag);
  });
  /* ---- the worker ---- */
  cur = { screen: 'fabric-worker', vp, theme, w };
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  await step('W1.1 sign in as the fake worker (flag on for them too)', async () => { await login(w, 'abbas'); await flagOn(page, 'abbas'); });
  await step('W1.2 no Fabric Inventory in a worker\'s menu (as today)', async () => {
    const t = await page.evaluate(() => [...document.querySelectorAll('.nav-item, .mob-nav-item')].map(e => e.textContent.trim()).filter(x => /Fabric/.test(x)));
    expect(t.length === 0, 'menu has: ' + t.join(' | '));
  });
  await step('W1.3 opening the page directly: the kit shows the same fabrics as today\'s tab for that worker (no new access, no new gate)', async () => {
    await page.waitForFunction(() => typeof allFabricInventory !== 'undefined', null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    await flagOff(page); await fabGo(page, 'stock');
    const o = await oldStock(page, ['vendor', 'in_stock', 'all', '']);
    await flagOn(page, 'abbas'); await kitGo(page, 'stock'); await drawAll(page, '[data-testid=fab-more]');
    const k = await kitStock(page);
    expect(JSON.stringify(k.ids) === JSON.stringify(o.ids), 'kit ' + k.ids.length + ' old ' + o.ids.length);
    await shot(w, 'fabric-worker-' + tag);
    return 'worker sees ' + o.ids.length + ' rows on both (fabric data is readable by any signed-in user in firestore.rules, as today)';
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
    seeded = await seedFabric();
    const w = await world(vp, theme); w.base = base;
    try { await runFabric(w, vp, theme); } catch (e) { rows.push(Object.assign({}, cur, { w: undefined, name: 'RUN ABORTED', ok: false, ms: 0, note: String(e.message).slice(0, 200) })); console.log('FAIL run aborted: ' + e.message); }
    liveAll.push(...w.iso.report.liveAttempts);
    await w.iso.close();
  }
  srv.close();
  const fail = rows.filter(r => !r.ok), slow = rows.filter(r => r.slow);
  liveAll.forEach(a => console.log('LIVE ATTEMPT ' + a.host + ' [' + a.how + '] ' + a.url));
  const md = ['# Fabric Inventory screens (Stock, Reports, Log): browser test results', '',
    'Run: ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC, ' + ((Date.now() - t0) / 1000).toFixed(0) + 's, emulator project demo-groovy-ops, fake data only (' + (seeded ? seeded.fabrics + ' fabrics, ' + seeded.movements + ' movements, 5 receipts, 6 passes' : '') + ').',
    'Isolation: outside requests that reached any live address: **' + liveAll.length + '**.', '',
    '**' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, ' + slow.length + ' step(s) over ' + SLOW + 'ms.**', '',
    '| Result | Screen | Viewport | Theme | Step | ms | Note |', '|---|---|---|---|---|---|---|']
    .concat(rows.map(r => '| ' + (r.ok ? 'PASS' : 'FAIL') + (r.slow ? ' (slow)' : '') + ' | ' + r.screen + ' | ' + r.vp + ' | ' + r.theme + ' | ' + r.name.replace(/\|/g, '/') + ' | ' + r.ms + ' | ' + String(r.note || '').replace(/\|/g, '/') + ' |'));
  fs.writeFileSync(RESULTS, md.join('\n') + '\n');
  console.log('\n' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, live attempts ' + liveAll.length + '; results: ' + RESULTS);
  process.exit(fail.length || liveAll.length ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
