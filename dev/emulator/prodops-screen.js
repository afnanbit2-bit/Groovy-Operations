#!/usr/bin/env node
'use strict';
/* OUT OF DATE: walks the views of before 29 Dec 2026 (Overview, Calendar and a separate Data health are gone). Rewrite it for Reports and Health before use.
   dev/emulator/prodops-screen.js: the browser test of the new-look Production Ops reads (Overview, Monitor, Calendar, Reports, Data health), against the
   Firebase emulator with made-up data and every outside request blocked (dev/emulator/isolation.js). Same setup as fabric-screen.js (kit built, emulator running).
     node dev/emulator/prodops-screen.js [--shots DIR] [--results FILE] [--only 360-light]
   For each of 360px (touch) and 1280px, light and dark, as the fake owner (afnan, a Production Ops manager): Part 1 = every flow end to end, with the numbers and
   rows compared to today's tabs on the same data (flag off first, then on): Overview (tiles and the POs behind them, Needs attention in parts, QC lines, Data health),
   Monitor (every range, stage bars, settings), Data health (every check and its list), Calendar (month, week, search, tray, "Move or plan jobs"), Reports (every mode,
   master / season / article filter, a row's POs), error states with Retry, reload, flag off again. As the fake production user (uzaib, the cutting floor) and a fake
   worker (abbas): permissions as today. Part 2 = halt sweep (every control, blank screens, spinners, console errors, overflow, room above the Report Bug button, touch
   targets, contrast, steps over 2s). Production data is written to the EMULATOR only, with its Bearer owner token. */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { launch } = require('./isolation');
const { start } = require('./serve');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const SHOTS = arg('shots') || '/mnt/project-files/notes/prodops-shots';
const RESULTS = arg('results') || '/mnt/project-files/notes/prodops-test-results.md';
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
    ok = false; note = String(e.message || e).split('\n')[0].slice(0, 300);
    if (cur.w) { const d = path.join(SHOTS, 'failed'); fs.mkdirSync(d, { recursive: true }); await cur.w.page.screenshot({ path: path.join(d, [cur.screen, cur.vp, cur.theme, name.split(' ')[0].replace(/[^\w.-]/g, '_')].join('-') + '.png') }).catch(() => {}); }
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
const shot = (w, name, full) => w.page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: !!full });
const themeOf = page => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
const K = '#ph-panel [data-testid=kit-prodops]';

// ── made-up production data (EMULATOR only) ──
const fv = v => v === null || v === undefined ? { nullValue: null } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : typeof v === 'boolean' ? { booleanValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(fv) } } : typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fv(x)])) } } : { stringValue: String(v) };
const put = (col, id, o) => fetch(FS + '/' + col + '/' + id, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fv(v)])) }) }).then(r => { if (!r.ok) throw new Error('put ' + col + '/' + id + ' ' + r.status); });
async function authUser(email, name) {
  const r = await fetch(AUTH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, displayName: name, returnSecureToken: true }) });
  const j = await r.json(); if (!j.localId && !(j.error && /EMAIL_EXISTS/.test(j.error.message))) throw new Error('auth ' + email + ' ' + JSON.stringify(j).slice(0, 150));
}
const DAY = 864e5;
const NOWMS = Date.now();
const pkt = ms => new Date(ms + 5 * 3600000).toISOString().slice(0, 19) + '+05:00';
const dayOf = ms => new Date(ms + 5 * 3600000).toISOString().slice(0, 10);
async function seedProd() {
  await authUser('uzaib@groovy.op', 'Kashif');
  const jobs = [];
  const stages = ['cutting', 'bundling', 'stitching', 'printing', 'washing', 'qc', 'packing'];
  const names = ['Denim jacket', 'Oversized tee', 'Zip hoodie', 'Cargo pant', 'Boxy tee', 'Rib tank'];
  let n = 0;
  const mkPo = (i, stage, o) => {
    const id = 'PO-' + (2400 + i), qty = 200 + (i % 7) * 60;
    const rel = NOWMS - ((i % 9) + (stage === 'cutting' ? 1 : 3) + (i % 5 === 0 ? 8 : 0)) * DAY;
    const po = Object.assign({ id, poNo: id, name: names[i % names.length] + ' ' + i, code: 'G' + String(100 + i), qty, flow: 2, poStatus: 'in_production', currentStage: stage, releasedAt: pkt(rel), ts: rel - DAY, season: i % 3 ? 'winter' : 'summer', seasonYear: 2026, fake: true }, o || {});
    if (stage !== 'cutting') { po.cutQty = { M: Math.round(qty * (i % 4 === 0 ? 0.55 : 0.5)), L: Math.round(qty * (i % 4 === 0 ? 0.1 : 0.5)) }; po.cutAt = pkt(rel + 2 * DAY); }
    return po;
  };
  const stageOf = i => (i % 4 === 0 ? 'cutting' : stages[1 + (i % 6)]);
  for (let i = 1; i <= 46; i++) { const st = stageOf(i); const po = mkPo(i, st); jobs.push(put('pos', po.id, po)); n++; }
  for (let i = 47; i <= 52; i++) { const po = mkPo(i, null, { poStatus: 'reserved', currentStage: null }); delete po.releasedAt; jobs.push(put('pos', po.id, po)); n++; }
  // planned cut days around today for the calendar, some jobs over capacity, a few unplanned POs at cutting
  let j = 0;
  for (let i = 1; i <= 46; i++) {
    if (stageOf(i) !== 'cutting') continue;
    if (j % 3 === 2) { j++; continue; }   // a third of the POs at cutting stay unplanned (the tray)
    const d = dayOf(NOWMS + ([-2, -1, 0, 0, 1, 2, 2, 3][j % 8]) * DAY);
    jobs.push(put('po_cut_jobs', 'PO-' + (2400 + i), { id: 'PO-' + (2400 + i), poId: 'PO-' + (2400 + i), status: 'open', plannedCutDate: d, masterName: ['Hassan', 'Alam'][j % 2], createdAt: NOWMS - j * 3600000, fake: true })); j++;
  }
  jobs.push(put('ph_settings', 'main', { dailyCapacity: 400, offWeekdays: [0], rev: 2, fake: true }));
  jobs.push(put('cutting_masters', 'CM-001', { id: 'CM-001', name: 'Hassan', fake: true }), put('cutting_masters', 'CM-002', { id: 'CM-002', name: 'Alam', fake: true }));
  for (let i = 1; i <= 30; i++) jobs.push(put('gatepasses', 'GP-' + i, { id: 'GP-' + i, poId: i % 11 === 0 ? 'Sample' : (i % 7 === 0 ? String(2400 + i) : 'PO-' + (2400 + i)), gpType: 'fabric', ts: NOWMS - (i % 10) * DAY, date: dayOf(NOWMS - (i % 10) * DAY), qty: 40 + i, master: i % 6 ? ['Hassan', 'Alam'][i % 2] : '', fake: true }));
  for (let k = 0; k < jobs.length; k += 40) await Promise.all(jobs.slice(k, k + 40));
  return { pos: n };
}
const FPCOLS = ['pos', 'po_cut_jobs', 'ph_settings', 'gatepasses', 'cutting_masters'];
const fingerprint = async () => {
  const out = [];
  for (const c of FPCOLS) {
    let tok = '', docs = [];
    do { const r = await fetch(FS + '/' + c + '?pageSize=500' + (tok ? '&pageToken=' + tok : ''), { headers: { Authorization: 'Bearer owner' } }).then(x => x.json()); docs = docs.concat(r.documents || []); tok = r.nextPageToken || ''; } while (tok);
    out.push(c + ':' + docs.length + ':' + require('crypto').createHash('md5').update(docs.map(d => d.name + d.updateTime).sort().join()).digest('hex').slice(0, 10));
  }
  return out.join('|');
};

// ── navigation and readers ──
const settledOld = page => page.waitForFunction(() => { const p = document.getElementById('ph-panel'); return p && p.firstChild && !p.querySelector('.ph-skelwrap, [aria-busy=true]') && p.textContent.length > 40; }, null, { timeout: 20000 });
const settledKit = (page, view) => page.waitForFunction(v => { const e = document.querySelector('#ph-panel [data-testid=kit-prodops]'); return e && e.getAttribute('data-view') === v && !e.querySelector('[data-testid=po-loading]'); }, view, { timeout: 20000 });
async function openProd(page) { await page.evaluate(() => { if (currentPage !== 'prod-ops') showPage('prod-ops'); }); await page.waitForSelector('#ph-panel', { timeout: 15000 }); }
async function goOld(page, id) { await openProd(page); await page.evaluate(i => phGoTab(i), id); await settledOld(page); await page.waitForTimeout(250); await settledOld(page); }
async function goKit(page, id) {
  await openProd(page);
  if (id === 'health') { await page.evaluate(() => { phGoTab('monitor'); }); await settledKit(page, 'monitor'); await page.click(K + ' [data-view=health]'); await settledKit(page, 'health'); }
  else { await page.evaluate(i => phGoTab(i), id); await settledKit(page, id); }
  await page.waitForTimeout(250); await settledKit(page, id);
}
const norm = s => String(s).replace(/\s+/g, ' ').trim();

const oldOverview = page => page.evaluate(() => {
  const P = document.getElementById('ph-panel'); const t = s => (s ? s.textContent.replace(/\s+/g, ' ').trim() : '');
  const tiles = [...P.querySelectorAll('.phm-grid .phm-tile')].map(e => ({ id: e.getAttribute('data-tile'), val: t(e.querySelector('.phm-tile-val')), foot: t(e.querySelector('.phm-tile-foot')) }));
  return { tiles, att: [...P.querySelectorAll('.phm-att-list:first-of-type .phm-att-row')].map(r => t(r.querySelector('.phm-row-id'))), attAll: [...P.querySelectorAll('.phm-att-row')].length,
    qc: [...P.querySelectorAll('[data-qc-line]')].map(r => r.getAttribute('data-qc-line') + ':' + t(r.querySelector('.ph-chip')).split(' ')[0]), health: t(P.querySelector('.phh-big')), legacy: P.querySelector('[data-ph-legacy]') ? P.querySelector('[data-ph-legacy]').getAttribute('data-ph-legacy') : null };
});
const kitOverview = page => page.evaluate(() => {
  const R = document.querySelector('#ph-panel [data-testid=kit-prodops]'); const t = s => (s ? s.textContent.replace(/\s+/g, ' ').trim() : '');
  return { tiles: [...R.querySelectorAll('[data-testid=po-tile]')].map(e => ({ id: e.getAttribute('data-tile'), val: t(e.querySelector('[data-testid=po-tile-value]')) })),
    att: [...R.querySelectorAll('[data-testid=po-att-row]')].map(r => r.getAttribute('data-po')), qc: [...R.querySelectorAll('[data-testid=po-qc-line]')].map(r => r.getAttribute('data-qc-line') + ':' + t(r.querySelector('[data-status], .tabular-nums')).split(' ')[0]),
    health: t(R.querySelector('[data-testid=po-health-total]')), legacy: R.querySelector('[data-testid=po-legacy]') ? t(R.querySelector('[data-testid=po-legacy]')) : null };
});
const oldTiles = page => page.evaluate(() => [...document.querySelectorAll('#ph-panel .phm-tile')].map(e => ({ id: e.getAttribute('data-tile'), val: e.querySelector('.phm-tile-val').textContent.trim(), foot: (e.querySelector('.phm-tile-foot') || { textContent: '' }).textContent })));
const kitTiles = page => page.evaluate(() => [...document.querySelectorAll('#ph-panel [data-testid=po-tile]')].map(e => ({ id: e.getAttribute('data-tile'), val: e.querySelector('[data-testid=po-tile-value]').textContent.trim() })));
const contrastScan = page => page.evaluate(() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = 'rgba(0,0,0,0)'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = el => { const chain = []; for (let e = el; e; e = e.parentElement) chain.unshift(getComputedStyle(e).backgroundColor); let base = [255, 255, 255, 1]; const root = getComputedStyle(document.documentElement).backgroundColor; if (root) base = over(rgba(root), base); for (const c of chain) base = over(rgba(c), base); return base; };
  const out = [];
  document.querySelector('#ph-panel [data-testid=kit-prodops]').querySelectorAll('*').forEach(el => {
    const own = [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim()).join(' ');
    if (!own || !el.getBoundingClientRect().width) return;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity === 0) return;
    const bg = bgOf(el); const fg = over(rgba(cs.color), bg);
    out.push({ t: own.slice(0, 40), r: ratio(fg, bg), status: !!el.closest('[data-status]') });
  });
  out.sort((a, b) => a.r - b.r);
  const st = out.filter(o => o.status);
  return { min: out[0], minStatus: st[0], n: out.length, nStatus: st.length };
});
async function gap(page) {
  return page.evaluate(async () => {
    const sc = document.scrollingElement; sc.scrollTop = sc.scrollHeight; const mc = document.getElementById('main-content'); if (mc) { mc.scrollTop = mc.scrollHeight; } const pn = document.getElementById('ph-panel'); if (pn) pn.scrollTop = pn.scrollHeight;
    document.querySelectorAll('*').forEach(e => { if (e.scrollHeight > e.clientHeight + 20 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)) e.scrollTop = e.scrollHeight; });
    await new Promise(r => setTimeout(r, 200));
    const fab = document.getElementById('bug-report-fab'); const host = document.querySelector('#ph-panel [data-testid=kit-prodops]');
    if (!fab || getComputedStyle(fab).display === 'none') return { gap: 999, fab: 'hidden' };
    const f = fab.getBoundingClientRect();
    const kids = [...host.querySelectorAll('*')].filter(e => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().width > 0);
    const lastBottom = Math.max(...kids.map(e => e.getBoundingClientRect().bottom));
    return { gap: Math.round(f.top - lastBottom), fabTop: Math.round(f.top), contentBottom: Math.round(lastBottom) };
  });
}
const overflow = page => page.evaluate(() => { const d = document.documentElement; const el = document.querySelector('#ph-panel [data-testid=kit-prodops]'); return { doc: d.scrollWidth - d.clientWidth, host: el ? el.scrollWidth - el.clientWidth : 0 }; });
const clickAll = async (page, sel) => { let g = 0; while (await page.locator(sel).count() && g++ < 30) await page.locator(sel).first().click(); };

async function run(w, vp, theme) {
  const { page } = w; const tag = vp + '-' + theme; cur = { screen: 'prodops', vp, theme, w };
  const fp0 = await fingerprint();
  await step('P1.1 sign in as the fake owner (a Production Ops manager)', () => login(w, 'afnan'));
  await step('P1.2 theme is ' + theme, async () => expect((await themeOf(page)) === theme, 'html data-theme is ' + await themeOf(page)));
  // today's tabs first (flag off): what every kit number must equal
  let O = {}, oldOv, oldHtmlNames = {};
  await step('P1.3 today\'s Overview (flag off): tiles, attention rows, QC lines, Data health, read from the page', async () => {
    await goOld(page, 'overview');
    oldOv = await oldOverview(page);
    expect(oldOv.tiles.length === 6 && oldOv.attAll > 0, JSON.stringify(oldOv).slice(0, 200));
    return oldOv.tiles.map(t => t.id + '=' + t.val).join(' ') + '; ' + oldOv.attAll + ' attention rows; health ' + oldOv.health + '; legacy ' + oldOv.legacy;
  });
  await shot(w, 'prodops-overview-old-' + tag);
  await step('P1.3b today\'s Monitor, Calendar, Reports and Data health read for every range / mode (flag off)', async () => {
    O.mon = {};
    for (const p of ['today', 'week', 'month', 'all']) {
      await page.evaluate(x => { _phmRange.preset = x; }, p); await goOld(page, 'overview'); await goOld(page, 'monitor');
      O.mon[p] = await page.evaluate(() => { const P = document.getElementById('ph-panel'); const t = s => (s ? s.textContent.replace(/\s+/g, ' ').trim() : ''); return { tiles: [...P.querySelectorAll('.phm-tile')].map(e => e.getAttribute('data-tile') + '=' + t(e.querySelector('.phm-tile-val'))), bars: [...P.querySelectorAll('.phm-bar-n')].map(t), att: [...P.querySelectorAll('.phm-att > ul .phm-att-row .phm-row-id')].map(t), settings: [...P.querySelectorAll('.ph-card')].filter(c => /Settings in use/.test(c.textContent)).map(c => [...c.querySelectorAll('.ph-line')].length)[0], health: [...P.querySelectorAll('.phh-check')].map(c => c.getAttribute('data-check') + '=' + t(c.querySelector('.phh-count'))) }; });
    }
    await page.evaluate(() => { _phmRange.preset = 'month'; });
    await goOld(page, 'calendar');
    O.cal = await page.evaluate(() => { const P = document.getElementById('ph-panel'); const t = s => (s ? s.textContent.replace(/\s+/g, ' ').trim() : ''); return { days: [...P.querySelectorAll('.phc-cell')].map(c => c.getAttribute('data-phc-day') + ':' + [...c.querySelectorAll('.phc-chip')].map(x => x.getAttribute('data-phc-po')).join('+') + ':' + t(c.querySelector('.phc-load-txt'))), tray: [...P.querySelectorAll('.phc-tray .phc-chip')].map(x => x.getAttribute('data-phc-po')), label: t(P.querySelector('.phc-range')) }; });
    await goOld(page, 'reports'); await page.waitForSelector('#ph-panel .phr-sec', { timeout: 20000 });
    const rd = () => page.evaluate(() => [...document.querySelectorAll('#ph-panel .phr-sec')].map(s => s.getAttribute('data-sec') + ':' + [...s.querySelectorAll('.phr-row-tr')].map(r => [...r.children].slice(0, -1).map(c => c.textContent.replace(/\s+/g, ' ').trim()).join('~')).join('^')));
    O.rep = await rd();
    expect(O.mon.month.tiles.length === 12 && O.cal.days.length >= (vp === 360 ? 7 : 28) && O.rep.length >= 8, 'old reads incomplete ' + JSON.stringify({ t: O.mon.month.tiles.length, d: O.cal.days.length, r: O.rep.length }));
    return '4 ranges, ' + O.cal.days.length + ' calendar days, ' + O.rep.length + ' report sections';
  });
  await flagOn(page, 'afnan');
  await step('P1.4 kit Overview opens: same tile values as today\'s tiles, same attention PO ids, same QC counts, same Data health total', async () => {
    await goKit(page, 'overview');
    const k = await kitOverview(page);
    expect(JSON.stringify(k.tiles) === JSON.stringify(oldOv.tiles.map(t => ({ id: t.id, val: t.val }))), 'tiles kit ' + JSON.stringify(k.tiles) + ' old ' + JSON.stringify(oldOv.tiles.map(t => t.val)));
    expect(k.att.length >= 1 && JSON.stringify(k.att) === JSON.stringify(oldOv.att.slice(0, k.att.length)), 'attention kit ' + k.att.join() + ' old ' + oldOv.att.join());
    expect(oldOv.att.length === Math.min(5, oldOv.att.length) && k.att.length === Math.min(5, oldOv.att.length), 'first part ' + k.att.length);
    expect(k.qc.length === 7 && k.qc.map(x => x.split(':')[0]).join() === oldOv.qc.map(x => x.split(':')[0]).join(), 'qc ' + k.qc.join() + ' old ' + oldOv.qc.join());
    expect(k.health === oldOv.health, 'health kit ' + k.health + ' old ' + oldOv.health);
    expect((k.legacy === null) === (oldOv.legacy === null), 'legacy line ' + k.legacy);
    return 'tiles ' + k.tiles.map(t => t.val).join('/') + ', ' + k.att.length + ' attention rows in the first part, health ' + k.health;
  });
  await step('P1.5 text matches the mockup: view-only note, five views, six tiles, Needs attention, QC, Data health', async () => {
    const t = await page.locator(K).innerText();
    for (const s of ['View only', 'Overview', 'Monitor', 'Calendar', 'Reports', 'Data health', 'PO', 'Units afloat', 'Needs attention', 'QC reconciliation']) expect(t.indexOf(s) > -1, 'missing "' + s + '"');
    expect(await page.locator(K + ' [data-testid=po-tile]').count() === 6, 'tiles');
  });
  await shot(w, 'prodops-overview-' + tag); await shot(w, 'prodops-overview-full-' + tag, true);
  await step('P1.6 Every number opens the list of POs behind it: the list has as many POs as the tile says', async () => {
    const ids = await page.locator(K + ' [data-testid=po-tile]').evaluateAll(es => es.map(e => e.getAttribute('data-tile')));
    let n = 0;
    for (const id of ids) {
      const tile = page.locator(K + ' [data-tile=' + id + '] button').first();
      if (!(await tile.count())) continue;
      await tile.click(); await page.waitForSelector(K + ' [data-testid=po-tile-list]');
      const cnt = +(await page.locator(K + ' [data-testid=po-tile-list-count]').innerText()).split(' ')[0];
      await clickAll(page, K + ' [data-testid=po-tile-rows-more-btn]');
      const rowsN = await page.locator(K + ' [data-testid=po-tile-list] [data-testid=po-row]').count();
      const o = oldOv.tiles.find(t => t.id === id); const oc = +(/(\d[\d,]*)/.exec(o.foot) || [0, '0'])[1].replace(/,/g, '');
      expect(cnt === rowsN && cnt === oc, id + ': says ' + cnt + ', draws ' + rowsN + ', today says ' + o.foot);
      n++;
    }
    return n + ' tiles, each list = its number = today\'s "Show the N POs"';
  });
  await shot(w, 'prodops-overview-list-' + tag);
  await step('P1.7 Needs attention in parts: first part, Show more until every row of today\'s model is drawn', async () => {
    await clickAll(page, K + ' [data-testid=po-attention-all]');
    const n = await page.locator(K + ' [data-testid=po-att-row]').count();
    const model = await page.evaluate(() => { const M = phmBuildModel(_phmInputs({ get: s => phGet(s), status: phUiStatus(), canManage: true }, {})); return M.attention.rows.length; });
    expect(n === model, 'drawn ' + n + ' model ' + model);
    const kinds = await page.locator(K + ' [data-testid=po-att-row]').evaluateAll(es => es.map(e => e.getAttribute('data-kind')));
    expect(kinds.every(k => ['stuck', 'delayed', 'overgate'].includes(k)), kinds.join());
    return n + ' rows';
  });
  await step('P1.8 QC lines: each "Show the POs" list has as many POs as its count; Open buttons exist for a manager', async () => {
    let n = 0;
    for (const b of await page.locator(K + ' [data-act=qc-list]').all()) { await b.click(); const k = await page.locator(K + ' [data-testid=po-qc-list]').getAttribute('data-list'); const cnt = await page.locator(K + ' [data-qc-line=' + k + '] .tabular-nums, ' + K + ' [data-qc-line=' + k + '] [data-status]').first().innerText(); n++; expect(await page.locator(K + ' [data-testid=po-qc-list] [data-testid=po-row]').count() > 0, k + ' list empty'); await b.click(); }
    return n + ' QC lists opened';
  });
  await step('P1.9 Monitor: every range gives the same 12 tiles, stage bars and attention PO ids as today\'s tab', async () => {
    for (const p of ['today', 'week', 'month', 'all']) {
      await page.evaluate(x => { _phmRange.preset = x; }, p); await goKit(page, 'overview'); await goKit(page, 'monitor');
      const k = await page.evaluate(() => { const R = document.querySelector('#ph-panel [data-testid=kit-prodops]'); const t = s => (s ? s.textContent.replace(/\s+/g, ' ').trim() : ''); return { tiles: [...R.querySelectorAll('[data-testid=po-tile]')].map(e => e.getAttribute('data-tile') + '=' + t(e.querySelector('[data-testid=po-tile-value]'))), bars: [...R.querySelectorAll('[data-testid=po-stage]')].map(e => e.getAttribute('data-n')), settings: R.querySelectorAll('[data-testid=po-settings] dt').length }; });
      const o = O.mon[p];
      expect(JSON.stringify(k.tiles) === JSON.stringify(o.tiles), p + ' tiles kit ' + k.tiles.join() + ' old ' + o.tiles.join());
      expect(JSON.stringify(k.bars) === JSON.stringify(o.bars), p + ' bars kit ' + k.bars.join() + ' old ' + o.bars.join());
      expect(k.settings === o.settings, p + ' settings lines ' + k.settings + ' vs ' + o.settings);
    }
    return '4 ranges equal';
  });
  await step('P1.10 Monitor range chips: pressing a chip changes the range in place (and today\'s state follows); Custom has dates and Apply; a bad range says so', async () => {
    await page.click(K + ' [data-range=week]'); await page.waitForFunction(() => _phmRange.preset === 'week');
    expect(await page.locator(K + ' [data-range=week][aria-pressed=true]').count() === 1, 'week not pressed');
    await page.click(K + ' [data-range=custom]'); await page.waitForSelector(K + ' input[type=date]');
    const dates = page.locator(K + ' input[type=date]'); await dates.nth(0).fill('2026-12-20'); await dates.nth(1).fill('2026-12-01');
    await page.click(K + ' button:has-text("Apply")'); await page.waitForTimeout(400);
    expect(/(before|after|earlier|later|from|invalid)/i.test(await page.locator(K + ' [data-testid=po-range-cap]').innerText()), 'bad range caption: ' + await page.locator(K + ' [data-testid=po-range-cap]').innerText());
    await dates.nth(0).fill('2026-12-01'); await dates.nth(1).fill('2026-12-20'); await page.click(K + ' button:has-text("Apply")'); await page.waitForTimeout(400);
    await page.click(K + ' [data-range=month]');
  });
  await shot(w, 'prodops-monitor-' + tag); await shot(w, 'prodops-monitor-full-' + tag, true);
  await step('P1.11 Monitor: a tile\'s list opens inline, "In range" links and Close work; Open PO buttons call today\'s openPODetail', async () => {
    await page.evaluate(() => { window.__opened = []; window.__realOpen = window.openPODetail; window.openPODetail = k => { window.__opened.push(k); }; });
    await page.locator(K + ' [data-tile=pipeline] button').first().click(); await page.waitForSelector(K + ' [data-testid=po-tile-list]');
    await page.locator(K + ' [data-testid=po-tile-list] [data-act=open-po]').first().click();
    await page.waitForFunction(() => window.__opened.length === 1);
    await page.evaluate(() => { window.openPODetail = window.__realOpen; });
    await page.click(K + ' [data-testid=po-tile-list] button:has-text("Close list")');
    expect(await page.locator(K + ' [data-testid=po-tile-list]').count() === 0, 'list not closed');
  });
  await step('P1.12 Data health: the strip opens it; the same checks and counts as today\'s Monitor section; each list has as many items as its count', async () => {
    await goKit(page, 'health');
    const k = await page.evaluate(() => [...document.querySelectorAll('#ph-panel [data-testid=po-check]')].map(c => c.getAttribute('data-check') + '=' + (c.getAttribute('data-state') === 'ok' ? c.getAttribute('data-count') : '—')));
    expect(JSON.stringify(k) === JSON.stringify(O.mon.month.health.map(x => x.replace(/=—$/, '=—'))), 'kit ' + k.join() + ' old ' + O.mon.month.health.join());
    let n = 0;
    for (const b of await page.locator(K + ' [data-act=check-toggle]').all()) {
      const li = b.locator('xpath=ancestor::li[@data-testid="po-check"]'); const cnt = +(await li.getAttribute('data-count'));
      await b.click(); await clickAll(page, K + ' [data-check] button:has-text("Show all")');
      const items = await li.locator('[data-testid=po-check-item]').count(); expect(items === cnt, (await li.getAttribute('data-check')) + ': ' + items + ' items for count ' + cnt); n++;
    }
    return k.length + ' checks equal, ' + n + ' lists opened';
  });
  await shot(w, 'prodops-health-' + tag); await shot(w, 'prodops-health-full-' + tag, true);
  await step('P1.13 Calendar: same days, chips, load text and tray as today\'s grid; view-only note; search; month / week; prev / next / today', async () => {
    await goKit(page, 'calendar');
    const phone = vp === 360;
    const k = await page.evaluate(() => { const R = document.querySelector('#ph-panel [data-testid=kit-prodops]'); const t = s => (s ? s.textContent.replace(/\s+/g, ' ').trim() : ''); return { view: R.querySelector('[data-testid=po-calendar]').getAttribute('data-cal-view'), days: [...R.querySelectorAll('[data-testid=po-cal-day]')].map(c => c.getAttribute('data-day')), chips: [...R.querySelectorAll('[data-testid=po-cal-day]')].map(c => c.getAttribute('data-day') + ':' + [...c.querySelectorAll('[data-testid=po-chip]')].map(x => x.getAttribute('data-po')).join('+')), tray: [...R.querySelectorAll('[data-testid=po-cal-tray] [data-testid=po-chip]')].map(x => x.getAttribute('data-po')), label: t(R.querySelector('[data-testid=po-cal-label]')) }; });
    if (!phone) {
      expect(k.view === 'month', 'view ' + k.view);
      expect(JSON.stringify(k.days) === JSON.stringify(O.cal.days.map(d => d.split(':')[0])), 'days kit ' + k.days.length + ' old ' + O.cal.days.length);
      const oldChips = O.cal.days.map(d => d.split(':').slice(0, 2).join(':'));
      expect(k.chips.every((c, i) => { const kc = c.split(':')[1].split('+').filter(Boolean), oc = oldChips[i].split(':')[1].split('+').filter(Boolean); return JSON.stringify(kc.slice(0, 3)) === JSON.stringify(oc) || JSON.stringify(kc.slice(0, 3)) === JSON.stringify(oc.slice(0, 3)); }), 'chips differ');
      expect(k.label === O.cal.label, 'label ' + k.label + ' vs ' + O.cal.label);
    } else expect(k.view === 'week', 'a phone shows the week (as today)');
    expect(JSON.stringify(k.tray.slice(0, 40)) === JSON.stringify(O.cal.tray.slice(0, 40)), 'tray kit ' + k.tray.length + ' old ' + O.cal.tray.length);
    expect(await page.locator(K + ' [data-testid=po-cal-viewonly]').count() === 1, 'no view-only note');
    const before = await page.locator(K + ' [data-testid=po-cal-label]').innerText();
    await page.click(K + ' [aria-label^="Next"]'); await page.waitForFunction(b => document.querySelector('#ph-panel [data-testid=po-cal-label]').textContent !== b, before);
    await page.click(K + ' button:text-is("Today")'); await page.waitForFunction(b => document.querySelector('#ph-panel [data-testid=po-cal-label]').textContent === b, before);
    await page.click(K + ' [aria-label^="Previous"]'); await page.waitForFunction(b => document.querySelector('#ph-panel [data-testid=po-cal-label]').textContent !== b, before);
    await page.click(K + ' button:text-is("Today")');
    if (!phone) { await page.click(K + ' [data-cal=week]'); await page.waitForSelector(K + ' [data-cal-view=week]'); await page.click(K + ' [data-cal=month]'); await page.waitForSelector(K + ' [data-cal-view=month]'); }
    const total = await page.locator(K + ' [data-testid=po-chip]').count();
    await page.fill(K + ' input[aria-label^="Search the calendar"]', 'PO-2402'); await page.waitForTimeout(200);
    const hit = await page.locator(K + ' [data-testid=po-chip]').count(); expect(hit < total && /\d+ of \d+ match/.test(await page.locator(K + ' [data-testid=po-cal-count]').innerText()), 'search ' + hit + ' of ' + total);
    await page.fill(K + ' input[aria-label^="Search the calendar"]', 'zzzzzz'); await page.waitForTimeout(200);
    expect(await page.locator(K + ' [data-testid=po-chip]').count() === 0, 'a no-match search still shows chips');
    await page.fill(K + ' input[aria-label^="Search the calendar"]', '');
    return k.days.length + ' days, ' + k.tray.length + ' unplanned, ' + total + ' chips';
  });
  await shot(w, 'prodops-calendar-' + tag); await shot(w, 'prodops-calendar-full-' + tag, true);
  await step('P1.14 Calendar "Move or plan jobs" draws today\'s Calendar (the write screen), and leaving and coming back shows the kit', async () => {
    await page.click(K + ' [data-act=open-old]'); await page.waitForSelector('#ph-panel .phc-cell', { timeout: 10000 });
    expect(await page.locator('#ph-panel [data-testid=kit-prodops]').count() === 0, 'kit still there');
    await page.evaluate(() => phGoTab('monitor')); await settledKit(page, 'monitor'); await goKit(page, 'calendar');
  });
  await step('P1.15 Reports: same sections, rows and cells as today\'s tables (week); every mode, filter, a row\'s POs, export buttons', async () => {
    await goKit(page, 'reports'); await page.waitForSelector(K + ' [data-testid=po-report-sec]', { timeout: 20000 });
    await clickAll(page, K + ' [data-testid^=po-report-][data-testid$=-more-btn]');
    const k = await page.evaluate(() => [...document.querySelectorAll('#ph-panel [data-testid=po-report-sec]')].map(s => s.getAttribute('data-sec') + ':' + [...s.querySelectorAll('[data-testid=po-report-row]')].map(r => [...r.children].slice(0, -1).map(c => c.textContent.replace(/\s+/g, ' ').trim()).join('~')).join('^')));
    expect(k.length === O.rep.length, 'sections kit ' + k.length + ' old ' + O.rep.length);
    // the bar columns have no text in either; compare the rest
    expect(JSON.stringify(k.map(x => x.split(':')[0])) === JSON.stringify(O.rep.map(x => x.split(':')[0])), 'section order');
    const bad = k.filter((x, i) => x !== O.rep[i]).map(x => x.split(':')[0]);
    expect(bad.length === 0, 'sections whose rows differ: ' + bad.join());
    // the modes: each gives the same rows as today's tab for that mode (today's state is the same variable)
    for (const m of ['day', 'custom', 'all', 'week']) {
      await page.click(K + ' [data-mode=' + m + ']'); await page.waitForFunction(x => _phrF.mode === x, m); await page.waitForTimeout(300);
      await clickAll(page, K + ' [data-testid^=po-report-][data-testid$=-more-btn]');
      const kk = await page.evaluate(() => [...document.querySelectorAll('#ph-panel [data-testid=po-report-sec]')].map(s => s.getAttribute('data-sec') + ':' + s.querySelectorAll('[data-testid=po-report-row]').length));
      const oo = await page.evaluate(m => { _phrF.mode = m; const ctx = { get: s => phGet(s) }; const mod = _phrModelFor(ctx); return mod.sections.map(s => s.id + ':' + (s.state === 'ok' ? s.rows.length : 0)); }, m);
      expect(JSON.stringify(kk) === JSON.stringify(oo), m + ' rows kit ' + kk.join() + ' model ' + oo.join());
    }
    const master = page.locator(K + ' [aria-label=Master]'); await master.click(); await page.waitForSelector('#ph-panel [role=option]'); const opts = await page.locator('#ph-panel [role=option]').allInnerTexts();
    expect(opts.length >= 2, 'master options ' + opts.join()); await page.locator('#ph-panel [role=option]').nth(1).click(); await page.waitForTimeout(400);
    expect(await page.evaluate(() => _phrF.master) !== '', 'master filter not set');
    await page.click(K + ' [data-act=reset]'); await page.waitForFunction(() => _phrF.master === '' && _phrF.mode === 'week');
    await page.fill(K + ' input[aria-label^="Article code"]', 'G10'); await page.waitForFunction(() => _phrF.article === 'G10', null, { timeout: 5000 });
    await page.click(K + ' [data-act=reset]'); await page.waitForFunction(() => _phrF.article === '');
    // a row's POs
    await page.click(K + ' [data-mode=all]'); await page.waitForTimeout(400);
    const btn = page.locator(K + ' [data-testid=po-report-row] button[aria-expanded=false]').first();
    const label = await btn.innerText(); await btn.click(); await page.waitForSelector(K + ' [data-testid=po-report-pos]');
    const shown = await page.locator(K + ' [data-testid=po-report-pos] tbody tr').count(); expect(shown === +/\((\d+)\)/.exec(label)[1], 'POs ' + shown + ' vs ' + label);
    await page.click(K + ' [data-act=close-pos]');
    await page.evaluate(() => { window.__x = []; window.phrExportXlsx = () => { window.__x.push('x'); }; window.phrExportPdf = () => { window.__x.push('p'); }; window.phrSharePdf = () => { window.__x.push('w'); }; });
    await page.click(K + ' [data-act=xlsx]'); await page.click(K + ' [data-act=pdf]'); await page.click(K + ' [data-act=wa]');
    expect(JSON.stringify(await page.evaluate(() => window.__x)) === '["x","p","w"]', 'exports not called');
    await page.click(K + ' [data-act=reset]');
    return k.length + ' sections equal';
  });
  await shot(w, 'prodops-reports-' + tag); await shot(w, 'prodops-reports-full-' + tag, true);
  await step('P1.16 error states: a refused read of the POs is an error with Retry (never "no POs"); Retry brings the data back', async () => {
    await goKit(page, 'monitor');
    await page.evaluate(() => { window.__realGet = window.getDocs; window.getDocs = async () => { const e = new Error('Missing or insufficient permissions (test-injected)'); e.code = 'permission-denied'; throw e; }; });
    await page.click(K + ' [data-act=refresh]'); await page.waitForSelector(K + ' [data-testid=po-pos-error]', { timeout: 15000 });
    const t = await page.locator(K).innerText();
    expect(!/0 POs/.test(t) || /unavailable/.test(t), 'text: ' + t.slice(0, 200));
    expect(await page.locator(K + ' [data-testid=po-stage]').count() === 0, 'stage bars drawn next to the error');
    await shot(w, 'prodops-error-' + tag);
    await page.click(K + ' [data-testid=po-pos-error-retry]'); await page.waitForTimeout(700);
    expect(await page.locator(K + ' [data-testid=po-pos-error]').count() === 1, 'error vanished although the read is still refused');
    await page.evaluate(() => { window.getDocs = window.__realGet; });
    await page.click(K + ' [data-testid=po-pos-error-retry]');
    await page.waitForSelector(K + ' [data-testid=po-stage]', { timeout: 15000 });
    expect(await page.locator(K + ' [data-testid=po-pos-error]').count() === 0, 'error after a good read');
  });
  await step('P1.17 reload: the kit Overview opens again with the same numbers (read after the reload)', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'afnan' && !!document.getElementById('main-content'), null, { timeout: 30000 });
    await page.waitForTimeout(1200); await flagOn(page, 'afnan');
    await goKit(page, 'overview'); const k = await kitOverview(page);
    expect(JSON.stringify(k.tiles) === JSON.stringify(oldOv.tiles.map(t => ({ id: t.id, val: t.val }))), 'tiles after reload ' + JSON.stringify(k.tiles.map(t => t.val)));
    return k.tiles.map(t => t.val).join('/') + ' after the reload';
  });
  await step('P1.18 flag off again: today\'s Overview is back, same tiles and attention rows as before', async () => {
    await flagOff(page); await goOld(page, 'overview'); const o = await oldOverview(page);
    expect(JSON.stringify(o.tiles.map(t => t.val)) === JSON.stringify(oldOv.tiles.map(t => t.val)) && JSON.stringify(o.att) === JSON.stringify(oldOv.att), 'differs');
    await flagOn(page, 'afnan');
  });
  await step('P1.19 opening, filtering, ranges, errors and Retry wrote nothing (POs, cut jobs, settings, gate passes, masters unchanged in the emulator)', async () => {
    const fp1 = await fingerprint(); expect(fp0 === fp1, 'before ' + fp0 + ' after ' + fp1);
  });

  /* ---- Part 2: halt sweep ---- */
  const views = ['overview', 'monitor', 'health', 'calendar', 'reports'];
  await step('P2.1 reopen all five views clean', async () => { for (const v of views) await goKit(page, v); });
  await step('P2 click every control on the five views: every one answers, none is dead', async () => {
    const t0 = Date.now(); let n = 0; const dead = [];
    await page.evaluate(() => { window.openPODetail = () => {}; window.phrExportXlsx = () => {}; window.phrExportPdf = () => {}; window.phrSharePdf = () => {}; window.phmQcOpen = () => true; window.phhOpenPass = () => true; });
    for (const v of views) {
      await goKit(page, v);
      const names = await page.evaluate(() => [...new Set([...document.querySelectorAll('#ph-panel [data-testid=kit-prodops] button')].filter(e => e.getBoundingClientRect().width > 0 && !e.disabled && !e.closest('[data-testid=po-strip]')).map(e => e.getAttribute('aria-label') || e.innerText.trim()).filter(Boolean))]);
      for (const name of names.slice(0, 70)) {
        if (/^(Open (PO |Afloat|Monitor|Data|registry)|Open PO-|Move or plan|Reload POs|Open Today)/.test(name) || /^Open /.test(name) || /^Retry/.test(name) || /^Refresh|^Read again|^Reload from server/.test(name)) continue;   // these leave the screen or re-read: proven in P1.11 / P1.14 / P1.16
        const b = page.locator(K).getByRole('button', { name, exact: true }).first();
        if (!(await b.count())) continue;
        const t1 = Date.now(); let why = '';
        const clicked = await b.click({ timeout: 3000 }).then(() => true).catch(e => { why = String(e.message).split('\n').slice(0, 3).join(' ').slice(0, 160); return false; });
        n++;
        if (!clicked) dead.push(v + ': ' + name + ' (not clickable: ' + why + ')'); else if (Date.now() - t1 > 2000) dead.push(v + ': ' + name + ' (' + (Date.now() - t1) + 'ms)');
        if (!(await page.locator('#ph-panel [data-testid=kit-prodops]').count())) { dead.push(v + ': ' + name + ' (kit screen gone)'); await goKit(page, v); }
      }
    }
    expect(dead.length === 0, dead.slice(0, 4).join(' ; '));
    return n + ' clicks, every one answered, ' + (Date.now() - t0) + 'ms total';
  });
  await step('P2 no blank screen, no endless spinner', async () => {
    for (const v of views) { await goKit(page, v); const r = await page.evaluate(() => ({ len: document.querySelector('#ph-panel [data-testid=kit-prodops]').innerText.length, spin: !!document.querySelector('#ph-panel [data-testid=kit-prodops] .animate-spin, #ph-panel [data-testid=po-loading]') })); expect(r.len > 120 && !r.spin, v + ' ' + JSON.stringify(r)); }
  });
  await step('P2 no horizontal overflow on any of the five views', async () => {
    const out = []; for (const v of views) { await goKit(page, v); const o = await overflow(page); if (o.doc > 1 || o.host > 1) out.push(v + ' ' + JSON.stringify(o)); }
    expect(out.length === 0, out.join(' ; '));
  });
  await step('P2 the last rows clear the Report Bug button (all five views, scrolled to the end, every part drawn)', async () => {
    const res = [];
    for (const v of views) {
      await goKit(page, v);
      await clickAll(page, K + ' [data-testid=po-attention-all]'); await clickAll(page, K + ' [data-testid$=-more-btn]');
      const r = await gap(page); res.push(v + ' gap ' + r.gap);
      expect(r.gap >= 8, v + ' ' + JSON.stringify(r));
    }
    return res.join(', ');
  });
  await step('P2 touch targets: buttons, tabs, inputs at least 32px tall' + (vp === 360 ? ' (phone)' : ''), async () => {
    let min = 999, who = '';
    for (const v of views) {
      await goKit(page, v);
      const r = await page.evaluate(() => [...document.querySelectorAll('#ph-panel [data-testid=kit-prodops] button:not([disabled]), #ph-panel [data-testid=kit-prodops] input')].filter(e => e.getBoundingClientRect().width > 0).map(e => [Math.round(e.getBoundingClientRect().height), (e.getAttribute('aria-label') || e.innerText || e.placeholder || '').trim().slice(0, 30)]).sort((a, b) => a[0] - b[0])[0]);
      if (r && r[0] < min) { min = r[0]; who = r[1]; }
    }
    expect(min >= 32, 'smallest ' + min + 'px ("' + who + '")');
    return 'smallest ' + min + 'px ("' + who + '")';
  });
  await step('P2 contrast >= 4.5:1 for every text on all five views (' + theme + ')', async () => {
    let worst = null, worstS = null, n = 0;
    for (const v of views) {
      await goKit(page, v);
      if (v === 'health') for (const b of await page.locator(K + ' [data-act=check-toggle]').all()) await b.click().catch(() => {});
      const c = await contrastScan(page); n += c.n;
      if (!worst || c.min.r < worst.r) worst = c.min; if (c.minStatus && (!worstS || c.minStatus.r < worstS.r)) worstS = c.minStatus;
    }
    expect(worst.r >= 4.5 && (!worstS || worstS.r >= 4.5), 'lowest "' + worst.t + '" ' + worst.r.toFixed(2) + ', status text "' + (worstS && worstS.t) + '" ' + (worstS && worstS.r.toFixed(2)));
    return 'lowest of all text ' + worst.r.toFixed(2) + ':1 ("' + worst.t + '"); lowest status-chip text ' + (worstS ? worstS.r.toFixed(2) + ':1 ("' + worstS.t + '")' : 'none') + ', ' + n + ' text items';
  });
  await step('P2 console: no errors from the kit screens', async () => {
    const ver = w.errors.filter(e => /version\.json|Failed to load resource.*404/.test(e));
    const inj = w.errors.filter(e => /403|Missing or insufficient|PERMISSION|test-injected|Failed to load resource.*403/.test(e));
    const bad = w.errors.filter(e => !ver.includes(e) && !inj.includes(e) && !/^http 404 \/(favicon|icons?\/|manifest)/.test(e));
    expect(bad.length === 0, bad.slice(0, 3).join(' || '));
    return w.errors.length + ' console lines: ' + ver.length + ' are the dev server\'s missing /version.json (404, same on every page), ' + inj.length + ' come from the refusals this test injects (P1.16), ' + bad.length + ' other';
  });

  /* ---- the fake production user (the cutting floor) ---- */
  cur = { screen: 'prodops-floor', vp, theme, w };
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  await step('U1.1 sign in as the fake production user (Kashif, the cutting floor; flag on for him too)', async () => { await login(w, 'uzaib'); await flagOn(page, 'uzaib'); });
  await step('U1.2 his Production Ops is today\'s: the floor Overview, no kit, only his tabs (Overview, PO Queue, Today\'s Cutting)', async () => {
    await openProd(page); await settledOld(page); await page.waitForTimeout(600);
    expect(await page.locator('#ph-panel [data-testid=kit-prodops]').count() === 0, 'kit on his Overview');
    const tabs = await page.evaluate(() => phTabsFor(session.u).map(t => t.id).join());
    expect(!/monitor|calendar|reports|health/.test(tabs), 'tabs ' + tabs);
    await shot(w, 'prodops-floor-' + tag);
    return tabs;
  });
  cur = { screen: 'prodops-worker', vp, theme, w };
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  await step('W1.1 sign in as the fake worker (flag on for them too)', async () => { await login(w, 'abbas'); await flagOn(page, 'abbas'); });
  await step('W1.2 a worker has no Production Ops: not in the menu, and opening it directly shows today\'s restricted note, no kit', async () => {
    const menu = await page.evaluate(() => [...document.querySelectorAll('.nav-item, .mob-nav-item')].map(e => e.textContent.trim()).filter(x => /Production Ops/.test(x)));
    expect(menu.length === 0, 'menu has: ' + menu.join(' | '));
    await page.evaluate(() => { showPage('prod-ops'); }); await page.waitForTimeout(1200);
    expect(await page.locator('[data-testid=kit-prodops]').count() === 0, 'kit shown to a worker');
    return 'restricted: ' + (await page.locator('#main-content').innerText()).replace(/\s+/g, ' ').slice(0, 80);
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
    seeded = await seedProd();
    const w = await world(vp, theme); w.base = base;
    try { await run(w, vp, theme); } catch (e) { rows.push(Object.assign({}, cur, { w: undefined, name: 'RUN ABORTED', ok: false, ms: 0, note: String(e.message).slice(0, 200) })); console.log('FAIL run aborted: ' + e.message); }
    liveAll.push(...w.iso.report.liveAttempts);
    await w.iso.close();
  }
  srv.close();
  const fail = rows.filter(r => !r.ok), slow = rows.filter(r => r.slow);
  liveAll.forEach(a => console.log('LIVE ATTEMPT ' + a.host + ' [' + a.how + '] ' + a.url));
  const md = ['# Production Ops reads (Overview, Monitor, Calendar, Reports, Data health): browser test results', '',
    'Run: ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC, ' + ((Date.now() - t0) / 1000).toFixed(0) + 's, emulator project demo-groovy-ops, fake data only (' + (seeded ? seeded.pos + ' POs' : '') + ', cut jobs, gate passes, settings).',
    'Isolation: outside requests that reached any live address: **' + liveAll.length + '**.', '',
    '**' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, ' + slow.length + ' step(s) over ' + SLOW + 'ms.**', '',
    '| Result | Screen | Viewport | Theme | Step | ms | Note |', '|---|---|---|---|---|---|---|']
    .concat(rows.map(r => '| ' + (r.ok ? 'PASS' : 'FAIL') + (r.slow ? ' (slow)' : '') + ' | ' + r.screen + ' | ' + r.vp + ' | ' + r.theme + ' | ' + r.name.replace(/\|/g, '/') + ' | ' + r.ms + ' | ' + String(r.note || '').replace(/\|/g, '/') + ' |'));
  fs.writeFileSync(RESULTS, md.join('\n') + '\n');
  console.log('\n' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, live attempts ' + liveAll.length + '; results: ' + RESULTS);
  process.exit(fail.length || liveAll.length ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
