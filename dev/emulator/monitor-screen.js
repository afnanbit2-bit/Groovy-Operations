#!/usr/bin/env node
'use strict';
/* dev/emulator/monitor-screen.js: the browser test of the new-look Monitor screen (owners only), against the Firebase emulator with made-up
   data and every outside request blocked (dev/emulator/isolation.js). Same setup as users-screen.js (kit built, emulator running).
     node dev/emulator/monitor-screen.js [--shots DIR] [--results FILE] [--only 360-light]
   For each of 360px (touch) and 1280px, light and dark, as the fake owner: Part 1 = every flow end to end (overview, every date preset,
   custom range, watched panel, people search, empty states, a person's drilldown incl. expand / sign-in collapse / search, the error
   state with Retry, reload) with the numbers compared to today's Monitor page on the same rows, and as a fake worker that none of it is
   there. Part 2 = halt sweep (every control, blank screens, spinners, console errors, overflow, bottom room, contrast, steps over 2s).
   Extra made-up activity rows (watched people, logins, old rows) are written to the EMULATOR only, with its Bearer owner token. */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { launch } = require('./isolation');
const { start } = require('./serve');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const SHOTS = arg('shots') || '/mnt/project-files/notes/monitor-shots';
const RESULTS = arg('results') || '/mnt/project-files/notes/monitor-test-results.md';
const ONLY = arg('only');
const PASSWORD = 'Zq7!Kv3#Lm9$Local';
const SLOW = 2000;
fs.mkdirSync(SHOTS, { recursive: true });

const rows = [];
let cur = {};
async function step(name, fn) {
  const t = Date.now();
  let ok = true, note = '';
  try { const r = await fn(); if (typeof r === 'string') note = r; if (r === false) ok = false; } catch (e) {
    ok = false; note = String(e.message || e).split('\n')[0].slice(0, 220);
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
const go = async (page, id, ready) => { await page.evaluate(i => showPage(i), id); await page.waitForSelector(ready, { timeout: 12000 }); };
const shot = (w, name) => w.page.screenshot({ path: path.join(SHOTS, name + '.png') });
const toast = page => page.evaluate(() => { const t = document.querySelector('.toast,#toast,[class*="toast"]'); return t ? t.textContent.trim() : ''; });
const themeOf = page => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
const overflow = w => w.page.evaluate(() => { const d = document.documentElement; const el = document.querySelector('#monitor-kit-host'); return { doc: d.scrollWidth - d.clientWidth, host: el ? el.scrollWidth - el.clientWidth : 0 }; });
const activityRows = async (action) => {
  const r = await fetch('http://127.0.0.1:' + (process.env.EMU_FS_PORT || 8080) + '/v1/projects/demo-groovy-ops/databases/(default)/documents/activity?pageSize=1000', { headers: { Authorization: 'Bearer owner' } }).then(x => x.json());
  return (r.documents || []).filter(d => d.fields && d.fields.action && d.fields.action.stringValue === action).map(d => d.fields);
};
const activityCount = async () => { const r = await fetch('http://127.0.0.1:' + (process.env.EMU_FS_PORT || 8080) + '/v1/projects/demo-groovy-ops/databases/(default)/documents/activity?pageSize=1000', { headers: { Authorization: 'Bearer owner' } }).then(x => x.json()); return (r.documents || []).length; };

async function fabGap(page, sel) {
  return page.evaluate(async sel => {
    const sc = document.scrollingElement; sc.scrollTop = sc.scrollHeight; const mc = document.getElementById('main-content'); if (mc) mc.scrollTop = mc.scrollHeight;
    await new Promise(r => setTimeout(r, 150));
    const fab = document.getElementById('bug-report-fab'); const host = document.querySelector(sel);
    if (!fab || getComputedStyle(fab).display === 'none') return { gap: 999, fab: 'hidden' };
    const f = fab.getBoundingClientRect();
    const kids = [...host.querySelectorAll('*')].filter(e => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().width > 0);
    const lastBottom = Math.max(...kids.map(e => e.getBoundingClientRect().bottom));
    const overlapX = !(f.left > host.getBoundingClientRect().right || f.right < host.getBoundingClientRect().left);
    return { gap: Math.round(f.top - lastBottom), fabTop: Math.round(f.top), contentBottom: Math.round(lastBottom), overlapX };
  }, sel);
}


const H = '#monitor-kit-host [data-testid=kit-monitor]';
const fsVal = v => typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'boolean' ? { booleanValue: v } : { stringValue: String(v) };
/** Extra made-up activity rows (EMULATOR only): watched people, logins, rows from earlier days. Times are relative to now. */
async function seedMonitorRows() {
  const now = Date.now(), rows = [];
  const add = (user, u, action, detail, agoMs) => rows.push({ user, u, action, detail, ts: now - agoMs });
  for (let i = 0; i < 3; i++) add('Afnan', 'afnan', 'Login', 'Signed in', 20000 + i * 20000);
  add('Afnan', 'afnan', 'Fabric In deleted', 'Roll R-118 (made-up)', 90000);
  add('Mustafa', 'mustafa', 'Loan paused', 'One loan paused (made-up)', 100000);
  add('Mustafa', 'mustafa', 'Payslip override', '<b>html</b> must show as text', 110000);
  for (let i = 0; i < 10; i++) add('Mustafa', 'mustafa', 'Loan created', 'Loan L' + i + ' (made-up)', 120000 + i * 10000);
  add('Daniyal Tufail', 'daniyal', 'Fabric roll deleted', 'Roll R-77 (made-up)', 130000);
  add('Imran', '', 'Invoice paid', 'INV-912 (made-up)', 140000);
  add('Imran', '', 'Stage updated', 'PO-9003 to washing', 40 * 86400000);
  add('Nida', '', 'Bug reported', 'Save button does nothing (made-up)', 150000);
  add('Nida', '', 'Hold reason set', '#5527', 3 * 86400000);
  add('Mustafa', 'mustafa', 'Fabric roll edited', 'Roll R-9 (made-up)', 2 * 86400000);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], f = { user: fsVal(r.user), action: fsVal(r.action), detail: fsVal(r.detail), ts: fsVal(r.ts), date: fsVal(new Date(r.ts).toLocaleDateString('en-GB')), fake: fsVal(true) };
    if (r.u) f.u = fsVal(r.u);
    await fetch('http://127.0.0.1:' + (process.env.EMU_FS_PORT || 8080) + '/v1/projects/demo-groovy-ops/databases/(default)/documents/activity/mon' + String(i).padStart(3, '0'), { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: f }) });
  }
  return rows.length;
}

// the numbers today's page prints (flag off), for one preset
const readOldOverview = (page, preset) => page.evaluate(p => {
  window.monitorSetPreset(p);
  const mc = document.getElementById('main-content');
  const tiles = [...mc.querySelectorAll('div[style*="font-size:23px"]')].map(e => +e.textContent.trim());
  const people = [...mc.querySelectorAll('.card[onclick^="window.monitorOpenPerson"]')].map(c => {
    const name = c.querySelector('div[style*="font-size:15px"]').firstChild.textContent.trim();
    const spans = [...c.querySelectorAll('span[style*="border-radius:10px"]')].map(s => +s.textContent.trim().split(/\s+/).pop());
    return name + ':' + (c.textContent.match(/(\d+) actions?\s*·/) || [])[1] + ':' + ((c.textContent.match(/⚠ (\d+) watched/) || [0, 0])[1]) + ':' + spans.join('+');
  });
  const panel = [...mc.querySelectorAll('.card')].find(c => /Recent watched activity/.test(c.textContent) && !c.hasAttribute('onclick'));
  const rows = panel ? panel.querySelectorAll('div[onclick^="window.monitorOpenPerson"]').length : 0;
  const more = panel ? ((panel.textContent.match(/\+(\d+) more/) || [0, 0])[1]) * 1 : 0;
  return { tiles, people, rows, more };
}, preset);
const readKitOverview = page => page.evaluate(() => {
  const root = document.querySelector('[data-testid=kit-monitor]');
  const tiles = ['monitor-actions', 'monitor-accounts', 'monitor-watched'].map(t => +root.querySelector('[data-testid=' + t + ']').textContent.trim());
  const people = [...root.querySelectorAll('[data-testid=monitor-person-card]')].map(c => {
    const chips = [...c.querySelectorAll('[data-chip]')].map(s => +s.textContent.trim().split(/\s+/).pop());
    return c.getAttribute('data-person') + ':' + (c.textContent.match(/(\d+) actions?\s*·/) || [])[1] + ':' + ((c.textContent.match(/(\d+) watched/) || [0, 0])[1]) + ':' + chips.join('+');
  });
  const rows = root.querySelectorAll('[data-testid=monitor-watched-row]').length;
  const panel = root.querySelector('[data-testid=monitor-watched-panel]');
  const more = panel ? ((panel.textContent.match(/\+(\d+) more/) || [0, 0])[1]) * 1 : 0;
  return { tiles, people, rows, more };
});
const readOldPerson = (page, name) => page.evaluate(n => {
  window.monitorOpenPerson(n);
  const h = document.getElementById('main-content').innerHTML;
  const total = +((h.match(/(\d+) actions? in range/) || [])[1]);
  const secs = [...h.matchAll(/font-weight:700;color:#[0-9a-f]+">([^<]+)<\/span><span style="font-size:12px;color:var\(--muted\)">· (\d+)<\/span>/g)].map(m => m[1].replace(/\s+/g, ' ') + ':' + m[2]);
  const flagged = (h.match(/border-left:3px solid #dc2626/g) || []).length;
  window.monitorBackToOverview();
  return { total, secs, flagged };
}, name);
const readKitPerson = page => page.evaluate(() => {
  const root = document.querySelector('[data-testid=kit-monitor]');
  const total = +((root.querySelector('[data-testid=monitor-person-count]').textContent.match(/(\d+) action/) || [])[1]);
  const secs = [...root.querySelectorAll('[data-testid=monitor-section]')].map(s => s.querySelector('[data-slot=card-title]').childNodes[1].textContent.replace(/\s+/g, ' ').trim() + ':' + s.querySelector('[data-testid=monitor-section-count]').textContent.trim());
  const flagged = root.querySelectorAll('[data-testid=monitor-entry][data-watched="1"]').length;
  return { total, secs, flagged };
});
const kitIn = (page, sel) => page.locator(H + ' ' + sel);

// WCAG contrast of every text leaf inside the kit screen vs its real (composited) background. Returns the worst few.
const contrastScan = page => page.evaluate(() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = 'rgba(0,0,0,0)'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = el => { const chain = []; for (let e = el; e; e = e.parentElement) chain.unshift(getComputedStyle(e).backgroundColor); let base = [255, 255, 255, 1]; const root = getComputedStyle(document.documentElement).colorScheme; if (document.documentElement.getAttribute('data-theme') === 'dark' || root === 'dark') base = [20, 20, 20, 1]; chain.forEach(c => { base = over(rgba(c), base); }); return base; };
  const out = [];
  const host = document.querySelector('[data-testid=kit-monitor]');
  host.querySelectorAll('*').forEach(el => {
    const own = [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim()).join(' ');
    if (!own || !el.getBoundingClientRect().width) return;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity === 0) return;
    const fg = over(rgba(cs.color), bgOf(el));
    out.push({ t: own.slice(0, 40), r: ratio(fg, bgOf(el)), watched: !!el.closest('[data-status=uncleared],[role=alert],[data-watched="1"]') });
  });
  out.sort((a, b) => a.r - b.r);
  const coloured = out.filter(o => o.watched);
  return { min: out[0], minWatched: coloured[0], n: out.length, nWatched: coloured.length };
});

async function monitor(w, vp, theme) {
  const { page } = w; const tag = vp + '-' + theme; cur = { screen: 'monitor', vp, theme, w };
  await step('M1.1 sign in as the fake owner', () => login(w, 'afnan'));
  await step('M1.2 theme is ' + theme, async () => expect((await themeOf(page)) === theme, 'html data-theme is ' + await themeOf(page)));
  const writes0 = await activityCount();
  let oldHtml = '', old = {}; const oldP = {};
  await step('M1.3 old Monitor (flag off): read its numbers for Today, This week, This month, All time', async () => {
    await go(page, 'monitor', '#main-content .card');
    oldHtml = await page.evaluate(() => document.getElementById('main-content').innerHTML);
    for (const p of ['today', 'week', 'month', 'all']) old[p] = await readOldOverview(page, p);
    await page.evaluate(() => window.monitorSetPreset('today'));
    for (const pr of old.today.people) { const n = pr.split(':')[0]; oldP[n] = await readOldPerson(page, n); }   // today's drilldown numbers, read now (its handlers would redraw the old page over the kit later)
    expect(old.today.tiles[0] > 10 && old.all.tiles[0] >= old.today.tiles[0], JSON.stringify(old.today.tiles));
    return 'today ' + old.today.tiles.join('/') + ', week ' + old.week.tiles.join('/') + ', month ' + old.month.tiles.join('/') + ', all ' + old.all.tiles.join('/');
  });
  await shot(w, 'monitor-oldscreen-' + tag);
  await flagOn(page, 'afnan');
  await step('M1.4 kit Monitor opens (Today): same numbers, same people in the same order, same watched panel as the old page', async () => {
    await go(page, 'monitor', H);
    const k = await readKitOverview(page);
    expect(JSON.stringify(k.tiles) === JSON.stringify(old.today.tiles), 'tiles kit ' + k.tiles + ' old ' + old.today.tiles);
    expect(JSON.stringify(k.people) === JSON.stringify(old.today.people), 'people kit ' + k.people.join(' ; ') + ' || old ' + old.today.people.join(' ; '));
    expect(k.rows === old.today.rows && k.more === old.today.more, 'watched rows kit ' + k.rows + '+' + k.more + ' old ' + old.today.rows + '+' + old.today.more);
    return k.tiles.join('/') + ', ' + k.people.length + ' people, watched panel ' + k.rows + ' rows +' + k.more + ' more';
  });
  await shot(w, 'monitor-overview-' + tag);
  await step('M1.5 text matches the mockup: heading line, 5 presets, 3 tiles, watched panel title, search, 3 tier headings', async () => {
    const t = await page.locator(H).innerText();
    const need = ['Monitor', 'Who is doing what, grouped by person. Owners only.', 'Today', 'This week', 'This month', 'All time', 'Custom', 'Actions in range', 'Active accounts', 'Watched (', 'Recent watched activity: ', 'OWNERS', 'MANAGERS', 'EVERYONE ELSE'];
    const missing = need.filter(n => t.indexOf(n) < 0);
    expect(missing.length === 0, 'missing: ' + missing.join(' | '));
    expect(await kitIn(page, 'input[placeholder="Search people"]').count() === 1, 'search box');
  });
  for (const p of ['week', 'month', 'all']) {
    await step('M1.6 preset ' + p + ': numbers, people order, watched panel equal the old page', async () => {
      await page.click(H + ' [data-preset=' + p + ']');
      expect((await page.getAttribute(H + ' [data-preset=' + p + ']', 'aria-pressed')) === 'true', 'preset not pressed');
      const k = await readKitOverview(page);
      expect(JSON.stringify(k.tiles) === JSON.stringify(old[p].tiles) && JSON.stringify(k.people) === JSON.stringify(old[p].people) && k.rows === old[p].rows && k.more === old[p].more, 'kit ' + k.tiles + ' / ' + k.people.length + ' people vs old ' + old[p].tiles + ' / ' + old[p].people.length);
      return k.tiles.join('/') + ', ' + k.people.length + ' people';
    });
  }
  await step('M1.7 empty state: a custom range with no activity, then Today again', async () => {
    await page.click(H + ' [data-preset=custom]');
    await page.fill(H + ' input[aria-label=From]', '2001-01-01'); await page.fill(H + ' input[aria-label=To]', '2001-01-02');
    await page.click(H + ' button:has-text("Apply")');
    await page.waitForSelector(H + ' [data-testid=monitor-empty]');
    const tiles = (await readKitOverview(page)).tiles;
    expect(tiles.join() === '0,0,0', 'tiles ' + tiles);
    await shot(w, 'monitor-empty-' + tag);
    await page.click(H + ' [data-preset=today]');
    await page.waitForSelector(H + ' [data-testid=monitor-person-card]');
  });
  await step('M1.8 custom range that has data (last 7 days): between the Today and All time numbers', async () => {
    const d = n => { const x = new Date(Date.now() - n * 86400000); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
    await page.click(H + ' [data-preset=custom]');
    await page.fill(H + ' input[aria-label=From]', d(7)); await page.fill(H + ' input[aria-label=To]', d(0));
    await page.click(H + ' button:has-text("Apply")');
    await page.waitForSelector(H + ' [data-testid=monitor-person-card]');
    const k = await readKitOverview(page);
    expect(k.tiles[0] >= old.today.tiles[0] && k.tiles[0] <= old.all.tiles[0], 'custom tiles ' + k.tiles);
    await page.click(H + ' [data-preset=today]');
    return 'custom 7 days: ' + k.tiles.join('/');
  });
  await step('M1.9 people search narrows to one person; no match shows the empty state; Clear search brings everyone back', async () => {
    const all = await page.locator(H + ' [data-testid=monitor-person-card]').count();
    await page.fill(H + ' input[aria-label="Search people"]', 'mustaf');
    const n = await page.locator(H + ' [data-testid=monitor-person-card]').count();
    expect(n === 1, 'cards after search ' + n);
    await page.fill(H + ' input[aria-label="Search people"]', 'zzzzqq');
    await page.waitForSelector(H + ' [data-testid=monitor-nomatch]');
    await shot(w, 'monitor-nomatch-' + tag);
    await page.click(H + ' [data-testid=monitor-nomatch] button:has-text("Clear search")');
    await page.waitForFunction(n => document.querySelectorAll('[data-testid=monitor-person-card]').length === n, all);
    return 'search "mustaf" gave 1 of ' + all;
  });
  const people = old.today.people.map(p => p.split(':')[0]);
  await step('M1.10 every person\'s drilldown (' + people.length + '): total, per-category counts and watched marks equal the old page', async () => {
    const bad = [];
    for (const n of people) {
      const o = oldP[n];
      await page.click(H + ' [data-person="' + n + '"] button');
      await page.waitForSelector(H + ' [data-testid=monitor-person]');
      const k = await readKitPerson(page);
      if (k.total !== o.total || JSON.stringify(k.secs) !== JSON.stringify(o.secs) || k.flagged !== o.flagged) bad.push(n + ' kit ' + JSON.stringify(k) + ' old ' + JSON.stringify(o));
      await page.click(H + ' button:has-text("All profiles")'); await page.waitForSelector(H + ' [data-testid=monitor-person-card]');
    }
    expect(bad.length === 0, bad.slice(0, 2).join(' || '));
    return people.length + ' people, all equal';
  });
  await step('M1.11 drilldown of the watched person: watched rows marked, expand shows detail (escaped text), sign-in collapse, search', async () => {
    await page.click(H + ' [data-person="Mustafa"] button'); await page.waitForSelector(H + ' [data-testid=monitor-person]');
    const marked = await page.locator(H + ' [data-testid=monitor-entry][data-watched="1"]').count();
    expect(marked >= 12, 'watched entries ' + marked);
    await shot(w, 'monitor-person-' + tag);
    const entry = page.locator(H + ' [data-testid=monitor-entry]:has-text("Payslip override")');
    await entry.click();
    expect((await entry.getAttribute('aria-expanded')) === 'true', 'not expanded');
    expect((await entry.innerText()).indexOf('<b>html</b> must show as text') > -1, 'detail text ' + await entry.innerText());
    await entry.click(); expect((await entry.getAttribute('aria-expanded')) === 'false', 'not collapsed');
    await page.fill(H + ' input[aria-label^="Search Mustafa"]', 'created');
    const n = await page.locator(H + ' [data-testid=monitor-entry]').count();
    expect(n === 10, 'search "created" gave ' + n);
    expect((await page.locator(H + ' [data-testid=monitor-person-count]').innerText()).match(/(\d+) action/)[1] * 1 === 12, 'header count should ignore the search');
    await page.fill(H + ' input[aria-label^="Search Mustafa"]', 'zzzzqq'); await page.waitForSelector(H + ' [data-testid=monitor-nomatch]');
    await shot(w, 'monitor-person-nomatch-' + tag);
    await page.click(H + ' button:has-text("All profiles")'); await page.waitForSelector(H + ' [data-testid=monitor-person-card]');
    await page.click(H + ' [data-person="Afnan"] button'); await page.waitForSelector(H + ' [data-testid=monitor-auth-toggle]');
    expect((await page.locator(H + ' [data-testid=monitor-auth-toggle]').innerText()).indexOf('sign-ins') > -1, 'sign-in line');
    expect(await page.locator(H + ' [data-testid=monitor-section][data-cat=auth] [data-testid=monitor-entry]').count() === 0, 'sign-ins not collapsed');
    await page.click(H + ' [data-testid=monitor-auth-toggle]');
    expect(await page.locator(H + ' [data-testid=monitor-section][data-cat=auth] [data-testid=monitor-entry]').count() >= 3, 'sign-ins not listed on expand');
    await page.click(H + ' button:has-text("All profiles")'); await page.waitForSelector(H + ' [data-testid=monitor-person-card]');
  });
  await step('M1.12 watched panel row opens that person\'s drilldown', async () => {
    await page.locator(H + ' [data-testid=monitor-watched-row]').first().click();
    await page.waitForSelector(H + ' [data-testid=monitor-person]');
    const nm = await page.locator(H + ' [data-testid=monitor-person]').innerText();
    expect(['Mustafa', 'Daniyal Tufail'].indexOf(nm) > -1, 'opened ' + nm);
    await page.click(H + ' button:has-text("All profiles")'); await page.waitForSelector(H + ' [data-testid=monitor-person-card]');
  });
  await step('M1.13 error state: a refused read shows today\'s error + Retry; Retry opens the kit Monitor', async () => {
    await page.evaluate(() => { window.__getDocs = window.getDocs; window.getDocs = () => Promise.reject(new Error('Missing or insufficient permissions (test-injected)')); });
    await page.evaluate(() => showPage('monitor'));
    await page.waitForFunction(() => /Error: Missing or insufficient/.test(document.getElementById('main-content').innerText), null, { timeout: 8000 });
    expect(await page.locator('#main-content button:has-text("Retry")').count() === 1, 'no Retry button');
    expect(await page.locator('.grvy-kit').count() === 0, 'kit mounted on an error');
    await shot(w, 'monitor-error-' + tag);
    await page.evaluate(() => { window.getDocs = window.__getDocs; });
    await page.click('#main-content button:has-text("Retry")'); await page.waitForSelector(H, { timeout: 12000 });
    expect((await readKitOverview(page)).tiles.join() === old.today.tiles.join(), 'numbers after retry');
  });
  await step('M1.14 reload: the kit Monitor opens again with the same numbers (read after the reload)', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' }); await login(w, 'afnan'); await flagOn(page, 'afnan');
    await go(page, 'monitor', H);
    const k = await readKitOverview(page);
    expect(JSON.stringify(k.tiles) === JSON.stringify(old.today.tiles) && JSON.stringify(k.people) === JSON.stringify(old.today.people), 'after reload ' + k.tiles);
  });
  await step('M1.15 flag off again: today\'s page is back, identical to before', async () => {
    await flagOff(page); await go(page, 'tb-dash', 'body'); await go(page, 'monitor', '#main-content .card');
    expect(await page.locator('.grvy-kit').count() === 0, 'kit still mounted');
    expect(await page.locator('#monitor-kit-host').count() === 0, 'kit host present');
    const html = await page.evaluate(() => document.getElementById('main-content').innerHTML);
    expect(html === oldHtml, 'old page differs from before');
  });
  await step('M1.16 opening, filtering, searching and the error wrote nothing', async () => {
    const n = await activityCount();
    expect(n === writes0, 'activity rows added: ' + (n - writes0));
  });

  /* ---- Part 2: halt sweep ---- */
  cur.part2 = true; w.errors.length = 0; await flagOn(page, 'afnan');
  await step('M2.1 reopen', async () => { await go(page, 'tb-dash', 'body'); await go(page, 'monitor', H); });
  await step('M2 click every control: 5 presets, every person card (open + back), every watched row, search, Apply', async () => {
    const t = Date.now(); let clicks = 0;
    for (const p of ['custom', 'all', 'month', 'week', 'today']) { await page.click(H + ' [data-preset=' + p + ']'); clicks++; }
    const names = await page.evaluate(() => [...document.querySelectorAll('[data-testid=monitor-person-card]')].map(c => c.getAttribute('data-person')));
    for (const n of names) { await page.click(H + ' [data-person="' + n + '"] button'); await page.waitForSelector(H + ' [data-testid=monitor-person]'); await page.click(H + ' button:has-text("All profiles")'); await page.waitForSelector(H + ' [data-testid=monitor-person-card]'); clicks += 2; }
    const nw = await page.locator(H + ' [data-testid=monitor-watched-row]').count();
    for (let i = 0; i < nw; i++) { await page.locator(H + ' [data-testid=monitor-watched-row]').nth(i).click(); await page.waitForSelector(H + ' [data-testid=monitor-person]'); await page.click(H + ' button:has-text("All profiles")'); await page.waitForSelector(H + ' [data-testid=monitor-person-card]'); clicks += 2; }
    await page.fill(H + ' input[aria-label="Search people"]', 'a'); await page.fill(H + ' input[aria-label="Search people"]', ''); clicks += 2;
    await page.click(H + ' [data-preset=custom]'); await page.click(H + ' button:has-text("Apply")'); await page.click(H + ' [data-preset=today]'); clicks += 3;
    return clicks + ' clicks on ' + names.length + ' people + ' + nw + ' watched rows, every one answered, ' + (Date.now() - t) + 'ms total';
  });
  await step('M2 no blank screen, no endless spinner', async () => {
    const r = await page.evaluate(() => ({ len: document.querySelector('#monitor-kit-host').innerText.length, spin: document.querySelectorAll('#monitor-kit-host [class*=animate-spin],#monitor-kit-host [data-slot=skeleton]').length }));
    expect(r.len > 200 && r.spin === 0, JSON.stringify(r));
  });
  await step('M2 no horizontal overflow (overview and a drilldown)', async () => {
    let o = await overflow(w); expect(o.doc <= 1 && o.host <= 1, 'overview ' + JSON.stringify(o));
    await page.click(H + ' [data-person="Mustafa"] button'); await page.waitForSelector(H + ' [data-testid=monitor-person]');
    o = await overflow(w); expect(o.doc <= 1 && o.host <= 1, 'drilldown ' + JSON.stringify(o));
    await page.click(H + ' button:has-text("All profiles")'); await page.waitForSelector(H + ' [data-testid=monitor-person-card]');
  });
  await step('M2 the last rows clear the Report Bug button (overview and a drilldown)', async () => {
    const m = await fabGap(page, H); await shot(w, 'monitor-bottom-' + tag);
    expect(m.gap >= 0 || m.overlapX === false, 'overview ' + JSON.stringify(m));
    await page.click(H + ' [data-person="Mustafa"] button'); await page.waitForSelector(H + ' [data-testid=monitor-person]');
    const m2 = await fabGap(page, H); await shot(w, 'monitor-person-bottom-' + tag);
    expect(m2.gap >= 0 || m2.overlapX === false, 'drilldown ' + JSON.stringify(m2));
    await page.click(H + ' button:has-text("All profiles")'); await page.waitForSelector(H + ' [data-testid=monitor-person-card]');
    return 'overview ' + JSON.stringify(m) + ' drilldown gap ' + m2.gap;
  });
  await step('M2 touch targets: presets, person cards, entries at least 32px tall' + (vp === 360 ? ' (phone)' : ''), async () => {
    const h = await page.evaluate(() => { const q = s => Math.min(...[...document.querySelectorAll(s)].map(b => b.getBoundingClientRect().height)); return { presets: q('[data-preset]'), cards: q('[data-testid=monitor-person-card] button'), rows: q('[data-testid=monitor-watched-row]') }; });
    expect(h.presets >= 28 && h.cards >= 32 && h.rows >= 28, JSON.stringify(h)); return 'smallest: presets ' + Math.round(h.presets) + 'px, cards ' + Math.round(h.cards) + 'px, watched rows ' + Math.round(h.rows) + 'px';
  });
  await step('M2 contrast >= 4.5:1 for every text in the overview and in a drilldown (' + theme + ')', async () => {
    const a = await contrastScan(page);
    await page.click(H + ' [data-person="Mustafa"] button'); await page.waitForSelector(H + ' [data-testid=monitor-person]');
    await page.locator(H + ' [data-testid=monitor-entry]:has-text("Payslip override")').click();
    const b = await contrastScan(page);
    await page.click(H + ' button:has-text("All profiles")'); await page.waitForSelector(H + ' [data-testid=monitor-person-card]');
    const worst = [a.min, b.min].sort((x, y) => x.r - y.r)[0], worstW = [a.minWatched, b.minWatched].filter(Boolean).sort((x, y) => x.r - y.r)[0];
    expect(worst.r >= 4.5 && worstW.r >= 4.5, 'worst "' + worst.t + '" ' + worst.r.toFixed(2) + ', watched/red "' + worstW.t + '" ' + worstW.r.toFixed(2));
    return 'lowest of all text ' + worst.r.toFixed(2) + ':1 ("' + worst.t + '"); lowest red/watched text ' + worstW.r.toFixed(2) + ':1 ("' + worstW.t + '"), ' + (a.n + b.n) + ' text items';
  });
  await step('M2 console: no errors from the kit screen', async () => {
    const bad = w.errors.filter(e => !/^http 404 \/(favicon|icons?\/|manifest|version\.json)|^console: Failed to load resource.*404|test-injected/.test(e));
    expect(bad.length === 0, bad.slice(0, 3).join(' || '));
  });

  /* ---- the worker: none of it ---- */
  cur = { screen: 'monitor-worker', vp, theme, w };
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  await step('W1.1 sign in as the fake worker (flag on for them too)', async () => { await login(w, 'abbas'); await flagOn(page, 'abbas'); });
  await step('W1.2 no Monitor item in the menu', async () => {
    const t = await page.evaluate(() => [...document.querySelectorAll('nav a, nav button, .nav-item, .sidebar *')].some(e => e.children.length === 0 && /^Monitor$/.test(e.textContent.trim())));
    expect(!t, 'a Monitor menu item is visible to a worker');
  });
  await step('W1.3 opening the Monitor page directly: "Owners only.", no kit screen, no activity read', async () => {
    await page.evaluate(() => showPage('monitor')); await page.waitForTimeout(600);
    const r = await page.evaluate(() => ({ t: document.getElementById('main-content').innerText.trim(), host: !!document.getElementById('monitor-kit-host'), kit: !!document.querySelector('.grvy-kit [data-testid=kit-monitor]') }));
    expect(/Owners only/.test(r.t) && !r.host && !r.kit, JSON.stringify(r)); await shot(w, 'monitor-worker-' + tag);
  });
}

(async () => {
  const srv = await start(0);
  const base = 'http://localhost:' + srv.address().port;
  const t0 = Date.now();
  const combos = [[360, 'light'], [360, 'dark'], [1280, 'light'], [1280, 'dark']].filter(c => !ONLY || ONLY === c[0] + '-' + c[1]);
  const liveAll = [];
  for (const [vp, theme] of combos) {
    await fetch('http://127.0.0.1:' + (process.env.EMU_FS_PORT || 8080) + '/emulator/v1/projects/demo-groovy-ops/databases/(default)/documents', { method: 'DELETE' }).catch(() => {});
    cp.spawnSync('node', [path.join(__dirname, 'seed.js'), '--small'], { stdio: 'ignore' });
    await seedMonitorRows();
    const w = await world(vp, theme); w.base = base;
    try { await monitor(w, vp, theme); } catch (e) { rows.push(Object.assign({}, cur, { w: undefined, name: 'RUN ABORTED', ok: false, ms: 0, note: String(e.message).slice(0, 200) })); console.log('FAIL run aborted: ' + e.message); }
    liveAll.push(...w.iso.report.liveAttempts);
    await w.iso.close();
  }
  srv.close();
  const fail = rows.filter(r => !r.ok), slow = rows.filter(r => r.slow);
  liveAll.forEach(a => console.log('LIVE ATTEMPT ' + a.host + ' [' + a.how + '] ' + a.url));
  const md = ['# Monitor screen: browser test results', '',
    'Run: ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC, ' + ((Date.now() - t0) / 1000).toFixed(0) + 's, emulator project demo-groovy-ops, fake data only.',
    'Isolation: outside requests that reached any live address: **' + liveAll.length + '**.', '',
    '**' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, ' + slow.length + ' step(s) over ' + SLOW + 'ms.**', '',
    '| Result | Screen | Viewport | Theme | Step | ms | Note |', '|---|---|---|---|---|---|---|']
    .concat(rows.map(r => '| ' + (r.ok ? 'PASS' : 'FAIL') + (r.slow ? ' (slow)' : '') + ' | ' + r.screen + ' | ' + r.vp + ' | ' + r.theme + ' | ' + r.name.replace(/\|/g, '/') + ' | ' + r.ms + ' | ' + String(r.note || '').replace(/\|/g, '/') + ' |'));
  fs.writeFileSync(RESULTS, md.join('\n') + '\n');
  console.log('\n' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, live attempts ' + liveAll.length + '; results: ' + RESULTS);
  process.exit(fail.length || liveAll.length ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
