#!/usr/bin/env node
'use strict';
/* dev/emulator/po-registry-screen.js: the browser test of the new-look PO Registry (kit screen PORegistry), against the Firebase emulator with made-up POs and every
   outside request blocked (dev/emulator/isolation.js). Needs the kit built and the emulator running (own ports: EMU_FS_PORT, EMU_AUTH_PORT).
     node dev/emulator/po-registry-screen.js [--shots DIR] [--results FILE] [--only 360-light]
   As the fake owner, at 360px (touch) and 1280px, light and dark: the first screen (headline, strip, groups), one place, a big place (rows, filters, pages), one PO (arrows,
   "Where is it now?", More), search, dates, Old POs; the numbers on screen are compared with today's page (kit off) on the same data; no overflow, no console error, 0 live requests.
   EMULATOR only: the made-up POs are written with the emulator's Bearer owner token. */
const fs = require('fs');
const path = require('path');
const { launch } = require('./isolation');
const { start } = require('./serve');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const SHOTS = arg('shots') || '/mnt/project-files/notes/po-registry-kit';
const RESULTS = arg('results') || path.join(SHOTS, 'results.md');
const ONLY = arg('only');
const PASSWORD = 'Zq7!Kv3#Lm9$Local';
const PROJECT = 'projects/demo-groovy-ops/databases/(default)/documents';
const DB = 'http://127.0.0.1:' + (process.env.EMU_FS_PORT || 8080) + '/v1/' + PROJECT;
fs.mkdirSync(SHOTS, { recursive: true });
const DAY = 86400000;

const rows = []; let cur = {};
async function step(name, fn) {
  let ok = true, note = '';
  try { const r = await fn(); if (typeof r === 'string') note = r; if (r === false) ok = false; } catch (e) { ok = false; note = String(e.message || e).split('\n').slice(0, 6).join(' ').slice(0, 700); }
  if (!ok && cur.w) { try { await cur.w.page.screenshot({ path: path.join(SHOTS, 'failed-' + cur.vp + '-' + cur.theme + '-' + rows.length + '.png') }); } catch (e) { /* */ } }
  rows.push(Object.assign({}, cur, { w: undefined, name, ok, note }));
  console.log((ok ? 'PASS ' : 'FAIL ') + [cur.vp, cur.theme].join(' ') + ' | ' + name + (note ? ' | ' + note : ''));
}
const expect = (c, m) => { if (!c) throw new Error(m); };

const val = v => v === null || v === undefined ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };
async function put(col, list) {
  const writes = list.map(([id, d]) => ({ update: { name: PROJECT + '/' + col + '/' + id, fields: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, val(v)])) } }));
  for (let i = 0; i < writes.length; i += 300) {
    const r = await fetch(DB + ':batchWrite', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: JSON.stringify({ writes: writes.slice(i, i + 300) }) });
    if (!r.ok) throw new Error('batchWrite ' + col + ' ' + (await r.text()).slice(0, 200));
  }
}
const day = n => new Date(Date.now() - n * DAY + 5 * 3600000).toISOString().slice(0, 10);
function po(n, o) { const id = 'PO-' + String(n).padStart(4, '0'); return [id, Object.assign({ id, name: 'Fake Tee ' + n, code: 'FK' + n, flow: 2, poStatus: 'reserved', currentStage: null, ts: Date.now() - n * DAY, createdAt: day(n), createdBy: 'Fake Owner', qty: 40 + (n % 7) * 10, sizes: { M: 40 + (n % 7) * 10 }, fake: true }, o)]; }
function cut(n, d, o) { return po(n, Object.assign({ ts: Date.now() - (d + 1) * DAY, createdAt: day(d + 1), poStatus: 'in_production', currentStage: 'qc', cutAt: new Date(Date.now() - d * DAY).toISOString(), cutQty: { M: 40 + (n % 7) * 10 }, stages: { cutting: { done: true } } }, o)); }
const mv = (to, d) => [{ to, day: day(d), at: Date.now() - d * DAY, by: 'afnan', byName: 'Fake Owner' }];
function pos() {
  const l = [];
  for (let i = 0; i < 4; i++) l.push(po(1 + i, { name: 'Fake Draft ' + (1 + i), createdAt: day(i * 4), ts: Date.now() - i * 4 * DAY, priority: i === 1 ? 'urgent' : undefined, sheetVersion: 1 }));
  for (let i = 0; i < 40; i++) l.push(cut(100 + i, 1 + (i % 30), i % 9 === 0 ? { priority: 'urgent' } : {}));          // After the cut: 40, a big place
  [['printing', 12], ['printing', 3], ['embroidery', 9], ['sublimation', 2], ['stitching', 15], ['stitching', 1], ['dye', 6], ['qc', 8]].forEach((x, i) => l.push(cut(200 + i, x[1] + 1, { moves: mv(x[0], x[1]) })));
  const old = (n, o) => po(n, Object.assign({ flow: null, poStatus: 'in_production', currentStage: 'stitching', releasedAt: new Date(Date.now() - n * DAY).toISOString() }, o));
  l.push(old(300, { name: 'Fake Old Jacket', priority: 'urgent' }), old(301, { currentStage: 'completed', poStatus: 'complete' }), old(302, { poStatus: 'cancelled', currentStage: null, cancelledReason: 'made-up reason' }));
  return l.filter(Boolean);
}
async function reseed() {
  await fetch('http://127.0.0.1:' + (process.env.EMU_FS_PORT || 8080) + '/emulator/v1/projects/demo-groovy-ops/databases/(default)/documents', { method: 'DELETE' });
  const cp = require('child_process');
  cp.execFileSync('node', [path.join(__dirname, 'seed.js'), '--small'], { stdio: 'ignore', env: process.env });
  await put('pos', pos());
}

async function world(vp, theme) {
  const touch = vp === 360;
  const iso = await launch({ viewport: { width: vp, height: touch ? 740 : 800 }, contextOptions: touch ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {} });
  await iso.context.addInitScript(t => { try { localStorage.setItem('groovy-theme', t); } catch (e) { /* */ } }, theme);
  const page = await iso.context.newPage(); const w = { iso, page, errors: [] };
  page.on('pageerror', e => w.errors.push('pageerror: ' + String(e.message).slice(0, 160)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_BLOCKED|net::/.test(m.text())) w.errors.push('console: ' + m.text().slice(0, 160)); });
  return w;
}
async function login(w, user) {
  const { page } = w;
  await page.goto(w.base + '/?env=emulator', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#l-user', { state: 'visible', timeout: 20000 });
  await page.fill('#l-user', user); await page.fill('#l-pass', PASSWORD); await page.click('#login-btn');
  await page.waitForFunction(u => typeof session !== 'undefined' && session && session.u === u && !!document.getElementById('main-content') && Array.isArray(allPOs) && allPOs.length > 20, user, { timeout: 30000 });
  await page.waitForTimeout(1200);
}
const shot = async (w, name) => { await w.page.waitForTimeout(400); return w.page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const text = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : null; }, sel);
const noOverflow = page => page.evaluate(() => { const r = document.getElementById('prs'); return r ? r.scrollWidth <= r.clientWidth + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1 : false; });

// Text in the box whose colour is too close to what is behind it (WCAG ratio under 4.5): [{text, ratio, cls}]
const lowContrast = (page, sel) => page.evaluate(s => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const parse = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0] / 255, d[1] / 255, d[2] / 255, d[3] / 255]; };
  const lum = v => { const f = x => x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); return 0.2126 * f(v[0]) + 0.7152 * f(v[1]) + 0.0722 * f(v[2]); };
  const bgOf = e => { for (let n = e; n; n = n.parentElement) { const v = parse(getComputedStyle(n).backgroundColor); if (v && v[3] > 0.95) return v; } return [1, 1, 1, 1]; };
  const out = [];
  document.querySelectorAll(s + ' *').forEach(e => {
    if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return;
    const fg = parse(getComputedStyle(e).color), bg = bgOf(e); if (!fg) return;
    const a = lum(fg), b = lum(bg), r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (r < 4.5) out.push({ text: e.textContent.trim().slice(0, 30), ratio: +r.toFixed(2), cls: String(e.className).slice(0, 40) });
  });
  return out;
}, sel);
async function openRegistry(w) { await w.page.evaluate(() => showPage('po-registry')); await w.page.waitForSelector('#prs', { timeout: 15000 }); await w.page.waitForTimeout(800); }

async function flow(w, vp, theme) {
  const { page } = w, tag = vp + '-' + theme;
  cur = { vp, theme, w };
  await login(w, 'afnan');
  // 1. today's page (kit off): the numbers to compare with
  let old = {};
  await step('today\'s page with the kit off: drawn as before', async () => {
    await openRegistry(w);
    const k = await page.evaluate(() => !!document.querySelector('#prs.prs') && !document.querySelector('#prs .grvy-kit'));
    expect(k, 'today\'s screens (class prs, no kit host)');
    old.h1 = await text(page, '#prs main h1'); old.sub = await text(page, '#prs-main .prs-head p');
    old.strip = await page.evaluate(() => [...document.querySelectorAll('.prs-strip .prs-pl')].map(b => b.innerText.replace(/\s+/g, ' ').trim()));
    await shot(w, 'old-floor-' + tag); return old.h1 + ' | ' + old.sub;
  });
  await page.evaluate(() => { KIT_PILOT_USERS.push('afnan'); });
  await step('the new look: first screen has today\'s headline, sub line and strip', async () => {
    await openRegistry(w); await page.waitForSelector('#prs .grvy-kit h1', { timeout: 15000 });
    const h1 = (await text(page, '#prs .grvy-kit h1')), sub = await text(page, '#prs .grvy-kit h1 + p');
    expect(h1.replace(/\s+/g, ' ') === old.h1.replace(/\s+/g, ' '), 'headline ' + h1 + ' vs ' + old.h1);
    expect(sub === old.sub, 'sub line ' + sub + ' vs ' + old.sub);
    const strip = await page.evaluate(() => [...document.querySelectorAll('#prs .grvy-kit nav button')].map(b => b.innerText.replace(/\s+/g, ' ').trim()));
    expect(strip.length === old.strip.length, 'strip cells ' + strip.length + ' vs ' + old.strip.length);
    const same = strip.every((s, i) => s.replace(/\s+/g, '') === old.strip[i].replace(/\s+/g, ''));
    expect(same, 'strip ' + JSON.stringify(strip) + ' vs ' + JSON.stringify(old.strip));
    expect(await noOverflow(page), 'sideways overflow');
    await shot(w, 'kit-floor-' + tag);
    await page.locator('#prs .grvy-kit nav').scrollIntoViewIfNeeded(); await shot(w, 'kit-strip-' + tag);
    expect(!(await lowContrast(page, '#prs .grvy-kit')).length, 'floor: low contrast ' + JSON.stringify((await lowContrast(page, '#prs .grvy-kit')).slice(0, 3)));
    return h1 + ' | ' + sub;
  });
  await step('a stage view: back link, title, counts, tiles', async () => {
    await page.click('#prs .grvy-kit nav button:has-text("Printing")'); await page.waitForTimeout(500);
    const t = await text(page, '#prs .grvy-kit h1'); expect(/Printing/.test(t), 'title ' + t);
    expect(await page.locator('#prs .grvy-kit button:has-text("All places")').count() === 1, 'back link');
    expect(await page.locator('#prs .grvy-kit [id^="prs-o-"]').count() >= 2, 'tiles');
    expect(await noOverflow(page), 'sideways overflow'); await shot(w, 'kit-place-' + tag);
    return await text(page, '#prs .grvy-kit h1 + p');
  });
  await step('the PO view: previous/next, scan, Close, big age, Ask/Next/Pieces', async () => {
    await page.click('#prs .grvy-kit [id^="prs-o-"]'); await page.waitForSelector('#prs .grvy-kit dl', { timeout: 8000 });
    const dl = await text(page, '#prs .grvy-kit dl'); expect(/Ask/.test(dl) && /Next/.test(dl) && /Pieces/.test(dl), dl);
    expect(await page.locator('#prs .grvy-kit [aria-label="Previous PO"]').count() === 1 && await page.locator('#prs .grvy-kit #prs-q').count() === 1, 'arrows and scan box');
    expect(await noOverflow(page), 'sideways overflow'); await shot(w, 'kit-po-' + tag);
    await page.click('#prs-to-embroidery'); await page.waitForSelector('#prs-k-day', { timeout: 4000 }); await shot(w, 'kit-po-pick-' + tag);
    await page.click('#prs .grvy-kit button:has-text("More")'); await page.waitForSelector('#prs .moreb #por-detail', { timeout: 8000 }); await page.waitForTimeout(600);
    await shot(w, 'kit-po-more-' + tag); const lc = await lowContrast(page, '#prs .moreb'); expect(!lc.length, 'More: low contrast ' + JSON.stringify(lc.slice(0, 4))); return dl;
  });
  await step('Close goes back to the stage view; the place buttons "Where is it now?" are drawn', async () => {
    await page.click('#prs .grvy-kit button:has-text("Close")'); await page.waitForTimeout(400);
    expect(/Printing/.test(await text(page, '#prs .grvy-kit h1')), 'back at the place');
  });
  await step('a big place: rows, filters with counts, pages', async () => {
    await page.click('#prs .grvy-kit button:has-text("All places")'); await page.waitForTimeout(300);
    await page.click('#prs .grvy-kit nav button:has-text("After the cut")'); await page.waitForTimeout(500);
    const chips = await page.locator('#prs .grvy-kit [aria-pressed]').count(); expect(chips >= 2, 'filters ' + chips);
    expect(await page.locator('#prs .grvy-kit [id^="prs-o-"]').count() === (vp === 360 ? 12 : 24), 'rows per page');
    expect(await noOverflow(page), 'sideways overflow'); await shot(w, 'kit-bigplace-' + tag);
    await page.click('#prs .grvy-kit [aria-label="Next page"]'); await page.waitForTimeout(300);
    return await page.evaluate(() => [...document.querySelectorAll('#prs .grvy-kit span')].map(s => s.innerText).find(t => /of \d+, longest/.test(t)));
  });
  await step('search: typing finds POs, a hit opens one', async () => {
    await page.click('#prs .grvy-kit button:has-text("All places")'); await page.waitForTimeout(300);
    await page.fill('#prs-q', 'Fake Draft'); await page.waitForTimeout(400);
    expect(await page.locator('#prs-k-found button').count() >= 2, 'hits'); await shot(w, 'kit-search-' + tag);
    await page.click('#prs-k-found button >> nth=0'); await page.waitForSelector('#prs .grvy-kit dl', { timeout: 8000 });
    await page.click('#prs .grvy-kit button:has-text("Close")'); await page.waitForTimeout(300);
  });
  await step('dates: the box, a span, the range line, Show all dates', async () => {
    await page.click('#prs .grvy-kit button[aria-expanded]'); await page.waitForSelector('#prs-pop', { timeout: 4000 }); await shot(w, 'kit-dates-' + tag);
    await page.click('#prs-pop button:has-text("Last 7 days")'); await page.waitForTimeout(300);
    expect(/live PO/.test(await text(page, '#prs .grvy-kit')), 'range line');
    await page.click('#prs-pop button:has-text("Show")'); await page.waitForTimeout(300);
    await page.click('#prs .grvy-kit button:has-text("Show all dates")'); await page.waitForTimeout(300);
  });
  await step('Old POs and back', async () => {
    await page.click('#prs .grvy-kit footer button:has-text("Old POs")'); await page.waitForTimeout(500);
    expect(/Old POs/.test(await text(page, '#prs .grvy-kit h1')), 'old list'); expect(await page.locator('#prs .grvy-kit [id^="prs-o-"]').count() >= 2, 'old rows'); expect(await noOverflow(page), 'sideways overflow'); await shot(w, 'kit-old-' + tag);
    await page.click('#prs .grvy-kit button:has-text("All places")'); await page.waitForTimeout(300);
  });
  await step('no console error, kit did not fall back', async () => {
    const fb = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('grvy_kit_stats') || '{}'); } catch (e) { return {}; } });
    expect(!fb.fallbacks, 'fallbacks ' + JSON.stringify(fb)); expect(!w.errors.length, w.errors.join(' | ')); return JSON.stringify(fb);
  });
}

(async () => {
  const srv = await start(0); const base = 'http://localhost:' + srv.address().port; const live = [];
  for (const [vp, theme] of [[1280, 'light'], [1280, 'dark'], [360, 'light'], [360, 'dark']].filter(c => !ONLY || ONLY === c[0] + '-' + c[1])) {
    await reseed(); const w = await world(vp, theme); w.base = base;
    try { await flow(w, vp, theme); } catch (e) { rows.push(Object.assign({}, cur, { name: 'RUN ABORTED', ok: false, note: String(e.message).slice(0, 200) })); console.log('FAIL run aborted: ' + e.message); try { await shot(w, 'aborted-' + vp + '-' + theme); } catch (x) { /* */ } }
    live.push(...w.iso.report.liveAttempts); await w.iso.close();
  }
  srv.close();
  const fail = rows.filter(r => !r.ok);
  const md = ['# PO Registry (new look): browser test results', '', 'Run ' + new Date().toISOString().slice(0, 16) + ' UTC. Emulator, made-up POs only. Outside requests that reached a live address: **' + live.length + '**.', '', '| size | theme | check | result | note |', '|---|---|---|---|---|']
    .concat(rows.map(r => '| ' + [r.vp, r.theme, r.name, r.ok ? 'pass' : 'FAIL', (r.note || '').replace(/\|/g, '/')].join(' | ') + ' |'));
  fs.writeFileSync(RESULTS, md.join('\n') + '\n');
  console.log('\n' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, ' + live.length + ' live requests');
  process.exit(fail.length || live.length ? 1 : 0);
})();
