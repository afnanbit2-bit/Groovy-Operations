'use strict';
/* dev/emulator/kit-lib.js: the shared parts of the browser tests of the new-look screens that came after the Store Room one (Bug Tracker, Courier
   Performance, PostEx): step runner with timings, an isolated browser per viewport and theme (dev/emulator/isolation.js: every outside request blocked),
   sign-in, the per-user flag, the results table, and the Part 2 helpers (overflow, room above the Report Bug button, touch targets, contrast).
   EMULATOR only: made-up data is written with the emulator's own Bearer owner token. Nothing here can reach a live address. */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { launch } = require('./isolation');
const { start } = require('./serve');

const PASSWORD = 'Zq7!Kv3#Lm9$Local';
const SLOW = 2000;
const FSP = process.env.EMU_FS_PORT || 8080;
const FS = 'http://127.0.0.1:' + FSP + '/v1/projects/demo-groovy-ops/databases/(default)/documents';
const AUTH = 'http://127.0.0.1:' + (process.env.EMU_AUTH_PORT || 9099) + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo';
const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const expect = (c, m) => { if (!c) throw new Error(m); };

const fv = v => typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : typeof v === 'boolean' ? { booleanValue: v } : v === null ? { nullValue: null } : Array.isArray(v) ? { arrayValue: { values: v.map(fv) } } : v && typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fv(x)])) } } : { stringValue: String(v) };
const put = (col, id, o) => fetch(FS + '/' + col + '/' + id, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fv(v)])) }) }).then(r => { if (!r.ok) throw new Error('seed ' + col + '/' + id + ' ' + r.status); });
const putAll = async jobs => { for (let k = 0; k < jobs.length; k += 40) await Promise.all(jobs.slice(k, k + 40)); };
async function authUser(email, name) {
  const r = await fetch(AUTH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, displayName: name, returnSecureToken: true }) });
  const j = await r.json(); if (!j.localId && !(j.error && /EMAIL_EXISTS/.test(j.error.message))) throw new Error('auth ' + email + ' ' + JSON.stringify(j).slice(0, 150));
}
const wipe = () => fetch('http://127.0.0.1:' + FSP + '/emulator/v1/projects/demo-groovy-ops/databases/(default)/documents', { method: 'DELETE' }).catch(() => {});

function create(cfg) {
  const SHOTS = arg('shots') || cfg.shots;
  const RESULTS = arg('results') || cfg.results;
  const ONLY = arg('only');
  fs.mkdirSync(SHOTS, { recursive: true });
  const rows = [];
  const L = { cur: {} };
  async function step(name, fn) {
    const t = Date.now();
    let ok = true, note = '';
    try { const r = await fn(); if (typeof r === 'string') note = r; if (r === false) ok = false; } catch (e) {
      ok = false; note = String(e.message || e).split('\n')[0].slice(0, 260);
      if (L.cur.w) { const d = path.join(SHOTS, 'failed'); fs.mkdirSync(d, { recursive: true }); await L.cur.w.page.screenshot({ path: path.join(d, [L.cur.screen, L.cur.vp, L.cur.theme, name.split(' ')[0].replace(/[^\w.-]/g, '')].join('-') + '.png') }).catch(() => {}); }
    }
    const ms = Date.now() - t;
    rows.push(Object.assign({}, L.cur, { w: undefined, name, ok, ms, note, slow: ms > SLOW }));
    console.log((ok ? 'PASS ' : 'FAIL ') + [L.cur.screen, L.cur.vp, L.cur.theme].join(' ') + ' | ' + name + ' | ' + ms + 'ms' + (note ? ' | ' + note : ''));
  }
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

  /* Part 2 helpers. `kitSel` = the data-testid root of the screen, `hostSel` = its host element. */
  const fabGap = (page, kitSel) => page.evaluate(async sel => {
    const sc = document.scrollingElement; sc.scrollTop = sc.scrollHeight; const mc = document.getElementById('main-content'); if (mc) mc.scrollTop = mc.scrollHeight;
    await new Promise(r => setTimeout(r, 150));
    const fab = document.getElementById('bug-report-fab'); const host = document.querySelector(sel);
    if (!fab || getComputedStyle(fab).display === 'none') return { gap: 999, fab: 'hidden' };
    const f = fab.getBoundingClientRect();
    const kids = [...host.querySelectorAll('*')].filter(e => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().width > 0);
    const lastBottom = Math.max(...kids.map(e => e.getBoundingClientRect().bottom));
    return { gap: Math.round(f.top - lastBottom), fabTop: Math.round(f.top), contentBottom: Math.round(lastBottom) };
  }, kitSel);
  const overflow = (page, hostSel) => page.evaluate(h => { const d = document.documentElement; const el = document.querySelector(h); return { doc: d.scrollWidth - d.clientWidth, host: el ? el.scrollWidth - el.clientWidth : 0 }; }, hostSel);
  const touchMin = (page, kitSel) => page.evaluate(sel => [...document.querySelectorAll(sel + ' button:not([disabled]):not([role=switch]), ' + sel + ' [role=tab], ' + sel + ' input, ' + sel + ' label[for]')].filter(e => e.getBoundingClientRect().width > 0).map(e => [Math.round(e.getBoundingClientRect().height), (e.innerText || e.getAttribute('aria-label') || e.placeholder || '').trim().slice(0, 20)]).sort((a, b) => a[0] - b[0])[0], kitSel);
  const contrastScan = (page, kitSel) => page.evaluate(sel => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
    const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = 'rgba(0,0,0,0)'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
    const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const bgOf = el => { const chain = []; for (let e = el; e; e = e.parentElement) chain.unshift(getComputedStyle(e).backgroundColor); let base = [255, 255, 255, 1]; const root = getComputedStyle(document.documentElement).backgroundColor; if (root) base = over(rgba(root), base); const bb = getComputedStyle(document.body).backgroundColor; if (bb) base = over(rgba(bb), base); chain.forEach(c => { base = over(rgba(c), base); }); return base; };
    const out = [];
    document.querySelector(sel).querySelectorAll('*').forEach(el => {
      const own = [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim()).join(' ');
      if (!own || !el.getBoundingClientRect().width) return;
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity === 0) return;
      const bg = bgOf(el); const fg = over(rgba(cs.color), bg);
      out.push({ t: own.slice(0, 40), r: ratio(fg, bg), level: !!el.closest('[data-level],[data-status],[data-tone]') });
    });
    out.sort((a, b) => a.r - b.r);
    const lv = out.filter(o => o.level);
    return { min: out[0], minLevel: lv[0], n: out.length, nLevel: lv.length };
  }, kitSel);
  /* Standard Part 2 steps for one set of pages: pages = [[showPage id, readySelector, label]], kitSel / hostSel as above. `open(page,id,ready)` replaces showPage when a page is a tab inside one page. */
  async function sweep(w, vp, theme, pages, kitSel, hostSel, prep, open) {
    const { page } = w;
    const visit = async (id, ready) => { await (open ? open(page, id, ready) : go(page, id, ready)); if (prep) await prep(page, id); };
    await step('S2 no horizontal overflow on any page', async () => {
      const out = [];
      for (const [id, ready, label] of pages) { await visit(id, ready); const o = await overflow(page, hostSel); if (o.doc > 1 || o.host > 1) out.push(label + ' ' + JSON.stringify(o)); }
      expect(out.length === 0, out.join('; ')); return pages.length + ' pages, no overflow';
    });
    await step('S2 the last rows clear the Report Bug button (scrolled to the end)', async () => {
      const res = [];
      for (const [id, ready, label] of pages) { await visit(id, ready); const r = await fabGap(page, kitSel); res.push(label + ' ' + r.gap); expect(r.gap >= 8, label + ' ' + JSON.stringify(r)); }
      return 'gaps: ' + res.join(', ');
    });
    await step('S2 touch targets at least 32px tall' + (vp === 360 ? ' (phone)' : ''), async () => {
      let min = 999, who = '';
      for (const [id, ready] of pages) { await visit(id, ready); const r = await touchMin(page, kitSel); if (r && r[0] < min) { min = r[0]; who = r[1]; } }
      expect(min >= 32, 'smallest ' + min + 'px ("' + who + '")'); return 'smallest ' + min + 'px ("' + who + '")';
    });
    await step('S2 contrast >= 4.5:1 for every text on every page (' + theme + ')', async () => {
      let worst = null, worstL = null, n = 0;
      for (const [id, ready] of pages) { await visit(id, ready); const c = await contrastScan(page, kitSel); n += c.n; if (!worst || c.min.r < worst.r) worst = c.min; if (c.minLevel && (!worstL || c.minLevel.r < worstL.r)) worstL = c.minLevel; }
      expect(worst.r >= 4.5 && (!worstL || worstL.r >= 4.5), 'lowest "' + worst.t + '" ' + worst.r.toFixed(2) + ', status text "' + (worstL && worstL.t) + '" ' + (worstL && worstL.r.toFixed(2)));
      return 'lowest of all text ' + worst.r.toFixed(2) + ':1 ("' + worst.t + '"); lowest status text ' + (worstL ? worstL.r.toFixed(2) + ':1 ("' + worstL.t + '")' : 'none') + ', ' + n + ' text items';
    });
  }
  async function main(o) {   // o: { title, seed(): data summary, run(w, vp, theme), blurb }
    const srv = await start(0);
    const base = 'http://localhost:' + srv.address().port;
    const t0 = Date.now();
    const combos = [[360, 'light'], [360, 'dark'], [1280, 'light'], [1280, 'dark']].filter(c => !ONLY || ONLY === c[0] + '-' + c[1]);
    const liveAll = [];
    let seeded = null;
    for (const [vp, theme] of combos) {
      await wipe();
      cp.spawnSync('node', [path.join(__dirname, 'seed.js'), '--small'], { stdio: 'ignore' });
      seeded = await o.seed();
      const w = await world(vp, theme); w.base = base;
      try { await o.run(w, vp, theme); } catch (e) { rows.push(Object.assign({}, L.cur, { w: undefined, name: 'RUN ABORTED', ok: false, ms: 0, note: String(e.message).slice(0, 200) })); console.log('FAIL run aborted: ' + e.message); }
      liveAll.push(...w.iso.report.liveAttempts);
      await w.iso.close();
    }
    srv.close();
    const fail = rows.filter(r => !r.ok), slow = rows.filter(r => r.slow);
    liveAll.forEach(a => console.log('LIVE ATTEMPT ' + a.host + ' [' + a.how + '] ' + a.url));
    const md = ['# ' + o.title + ': browser test results', '',
      'Run: ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC, ' + ((Date.now() - t0) / 1000).toFixed(0) + 's, emulator project demo-groovy-ops, fake data only' + (seeded ? ' (' + seeded + ')' : '') + '.',
      'Isolation: outside requests that reached any live address: **' + liveAll.length + '**.', '',
      '**' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, ' + slow.length + ' step(s) over ' + SLOW + 'ms.**', '',
      o.blurb || '', '',
      '| Result | Screen | Viewport | Theme | Step | ms | Note |', '|---|---|---|---|---|---|---|']
      .concat(rows.map(r => '| ' + (r.ok ? 'PASS' : 'FAIL') + (r.slow ? ' (slow)' : '') + ' | ' + r.screen + ' | ' + r.vp + ' | ' + r.theme + ' | ' + r.name.replace(/\|/g, '/') + ' | ' + r.ms + ' | ' + String(r.note || '').replace(/\|/g, '/') + ' |'));
    fs.writeFileSync(RESULTS, md.join('\n') + '\n');
    console.log('\n' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, live attempts ' + liveAll.length + '; results: ' + RESULTS);
    process.exit(fail.length || liveAll.length ? 1 : 0);
  }
  return { step, expect, world, login, flagOn, flagOff, go, shot, themeOf, sweep, main, L, rows, SLOW, FS, put, putAll, authUser, fv };
}
const fingerprint = async cols => { const out = []; for (const c of cols) { let tok = '', docs = []; do { const r = await fetch(FS + '/' + c + '?pageSize=500' + (tok ? '&pageToken=' + tok : ''), { headers: { Authorization: 'Bearer owner' } }).then(x => x.json()); docs = docs.concat(r.documents || []); tok = r.nextPageToken || ''; } while (tok); out.push(c + ':' + docs.length + ':' + require('crypto').createHash('md5').update(docs.map(d => d.name + d.updateTime).sort().join()).digest('hex').slice(0, 10)); } return out.join('|'); };
module.exports = { fingerprint, create, put, putAll, authUser, PASSWORD, FS, expect, arg };
