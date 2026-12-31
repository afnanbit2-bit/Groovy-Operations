#!/usr/bin/env node
'use strict';
/* dev/emulator/dashboard-flag.js: the legacy page + the flag, in a real browser against the Auth/Firestore EMULATOR (made-up data, every outside request
   blocked). Needs the emulator running and seeded (dev/emulator/README.md), the kit built (cd ui-kit && npm run build) and the fixtures bundle
   (cd ui-kit && npm run preview:fixtures). The dash-summary function is NOT running here: its answer is stubbed on this machine from the made-up fixtures.
   Checks: flag off = the old dashboard, no request to dash-summary, no kit host; flag on + answer = the kit Dashboard with the response as model;
   flag on + the function failing (404, 500) = the old dashboard; console errors 0.
     node dev/emulator/dashboard-flag.js [--shots DIR] */
const fs = require('fs'), path = require('path'), vm = require('vm');
const { launch } = require('./isolation');
const { start } = require('./serve');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const SHOTS = arg('shots') || '/mnt/project-files/dashboard/phase2-shots/';
const PASSWORD = 'Zq7!Kv3#Lm9$Local';
fs.mkdirSync(SHOTS, { recursive: true });
const rows = [];
const check = (name, ok, note) => { rows.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + name + (note ? ' | ' + note : '')); };

(async () => {
  const sb = { }; vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(__dirname, '../../ui-kit/dev/.out/fixtures.js'), 'utf8').replace(/^var /, 'this.'), sb);
  const F = (sb.GRVYDashFixtures || {}).FIXTURES; if (!F) throw new Error('fixtures bundle not built');
  const srv = await start(0); const base = 'http://localhost:' + srv.address().port;
  const L = await launch({ viewport: { width: 1280, height: 800 } });
  const page = await L.context.newPage();
  const errors = [], summaryReqs = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 160)));
  page.on('console', m => { if (m.type() === 'error' && !/dash-summary|Failed to load resource|ws:\/\/127\.0\.0\.1:9000/.test(m.text())) errors.push(m.text().slice(0, 160)); });
  let mode = 'none';
  await L.context.route('**/.netlify/functions/dash-summary', route => {
    summaryReqs.push({ auth: route.request().headers().authorization || '', method: route.request().method() });
    if (mode === 'ok') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(F.owner.model) });
    return route.fulfill({ status: mode === '500' ? 500 : 404, contentType: 'application/json', body: '{}' });
  });
  await page.goto(base + '/?env=emulator', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#l-user', { state: 'visible', timeout: 20000 });
  await page.fill('#l-user', 'afnan'); await page.fill('#l-pass', PASSWORD); await page.click('#login-btn');
  await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'afnan' && !!document.getElementById('main-content'), null, { timeout: 25000 });
  await page.waitForTimeout(1500);
  const openDash = async () => { await page.evaluate(() => showPage('dashboard')); await page.waitForTimeout(2500); };
  const state = () => page.evaluate(() => ({ kitHost: !!document.getElementById('dash-kit-host'), kit: !!document.querySelector('[data-testid=kit-dashboard]'), view: (document.querySelector('[data-testid=kit-dashboard]') || {}).dataset ? document.querySelector('[data-testid=kit-dashboard]').dataset.view : '', len: document.getElementById('main-content').innerHTML.length, text: document.getElementById('main-content').textContent.slice(0, 200) }));
  const oldHtml = await page.evaluate(() => renderDashboard().length);

  await openDash(); let st = await state();
  check('flag off: flag lists are empty and the old dashboard is drawn', await page.evaluate(() => KIT_PILOT_USERS.length === 0 && DASHK_PILOT_USERS.length === 0) && !st.kitHost && !st.kit && st.len > 500, JSON.stringify({ len: st.len, oldHtml }));
  check('flag off: no request to dash-summary', summaryReqs.length === 0);
  await page.screenshot({ path: path.join(SHOTS, 'legacy-flag-off.png') });
  const flagOffLen = st.len;
  // byte for byte: with the flag off, the page holds exactly what renderDashboard() returns (read in the same tick, before any later fill-in)
  const same = await page.evaluate(() => { const want = renderDashboard(); showPage('dashboard'); const m = document.getElementById('main-content'); return { same: m.innerHTML === (function () { const d = document.createElement('div'); d.innerHTML = want; return d.innerHTML; })(), len: want.length }; });
  check('flag off: the dashboard page is byte for byte what renderDashboard() returns', same.same === true && same.len > 500, JSON.stringify(same));

  await page.evaluate(() => { KIT_PILOT_USERS.push('afnan'); DASHK_PILOT_USERS.push('afnan'); });
  mode = '404'; await openDash(); st = await state();
  check('flag on, function answers 404: the old dashboard is drawn (same size as flag off)', !st.kit && st.len > 500 && Math.abs(st.len - flagOffLen) < 400, JSON.stringify({ len: st.len, flagOffLen }));
  check('flag on: one GET with a Bearer token', summaryReqs.length === 1 && /^Bearer .{20,}/.test(summaryReqs[0].auth) && summaryReqs[0].method === 'GET', JSON.stringify(summaryReqs[0] && { m: summaryReqs[0].method, a: summaryReqs[0].auth.slice(0, 12) }));
  mode = '500'; await openDash(); st = await state();
  check('flag on, function answers 500: the old dashboard is drawn', !st.kit && st.len > 500);
  mode = 'ok'; await openDash(); st = await state();
  check('flag on, function answers: the kit Dashboard shows the owner view from the response', st.kit && st.view === 'owner', JSON.stringify({ kit: st.kit, view: st.view }));
  await page.screenshot({ path: path.join(SHOTS, 'legacy-flag-on-stub.png'), fullPage: true });
  await page.evaluate(() => showPage('monitor')); await page.waitForTimeout(1500);
  check('leaving the page unmounts the kit dashboard', !(await state()).kit);
  await page.evaluate(() => { KIT_PILOT_USERS.length = 0; DASHK_PILOT_USERS.length = 0; });
  await openDash(); st = await state();
  check('flag off again: the old dashboard', !st.kit && !st.kitHost && st.len > 500);
  check('no request left this machine', L.report.attempts.length === 0, JSON.stringify(L.report.attempts.slice(0, 2)));
  check('no console or page error', errors.length === 0, errors.slice(0, 2).join(' || '));
  await L.close(); srv.close();
  const bad = rows.filter(x => !x).length; console.log('\n' + (rows.length - bad) + ' of ' + rows.length + ' passed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
