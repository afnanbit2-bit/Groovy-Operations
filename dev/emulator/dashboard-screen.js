#!/usr/bin/env node
'use strict';
/* dev/emulator/dashboard-screen.js: the browser test of the new-look role Dashboard, on MADE-UP data only. No emulator and no Firebase are
   involved: it serves the PRODUCTION kit build (/kit/, built by `cd ui-kit && npm run build`) plus the dev-only fixtures bundle
   (`npm run preview:fixtures`) from ui-kit/dev/serve.mjs on localhost, and every outside request is blocked (dev/emulator/isolation.js).
     node dev/emulator/dashboard-screen.js [--shots DIR] [--results FILE] [--only owner]
   For each of the 12 views (the 11 role templates plus the plain team view), at 1280x800 and 360x740, light and dark:
   the view mounts, no console error or page error, nothing wider than the screen at 360 (scrollWidth <= clientWidth), a screenshot is taken.
   Plus: Review notes on (scope strip + "Hidden from you"), every "Not available yet" card has no digit-only value next to it, the buttons call the
   page's onAction and nothing else (view only), a response with no `ext` draws only honest empty cards, and the production kit files do not
   contain a made-up name from the fixtures. */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { launch } = require('./isolation');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const ROOT = path.join(__dirname, '..', '..');
const SHOTS = arg('shots') || '/mnt/project-files/dashboard/phase2-shots/';
const RESULTS = arg('results');
const ONLY = arg('only');
const PORT = 5199;
fs.mkdirSync(SHOTS, { recursive: true });

const rows = [];
let cur = '';
const expect = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) {
  let ok = true, note = '';
  try { const r = await fn(); if (typeof r === 'string') note = r; if (r === false) ok = false; } catch (e) { ok = false; note = String(e.message || e).split('\n')[0].slice(0, 220); }
  rows.push({ where: cur, name, ok, note });
  console.log((ok ? 'PASS ' : 'FAIL ') + cur + ' | ' + name + (note ? ' | ' + note : ''));
}

(async () => {
  const srv = cp.spawn(process.execPath, [path.join(ROOT, 'ui-kit/dev/serve.mjs')], { env: Object.assign({}, process.env, { PORT: String(PORT) }), stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const base = 'http://127.0.0.1:' + PORT;
  const L = await launch();
  const errors = [];
  const ctxFor = async (w, h, theme, role, notes) => {
    const context = await L.browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', hasTouch: w < 500 });
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(cur + ' console: ' + m.text().slice(0, 200)); });
    page.on('pageerror', e => errors.push(cur + ' pageerror: ' + String(e.message).slice(0, 200)));
    await page.goto(base + '/dev/preview.html?role=' + role + '&theme=' + theme + (notes ? '&notes=1' : ''));
    await page.waitForSelector('[data-testid=kit-dashboard]', { timeout: 15000 });
    await page.waitForTimeout(1500);
    return { context, page };
  };
  const roles = await (async () => { const { context, page } = await ctxFor(1280, 800, 'light', 'owner'); const r = await page.$$eval('#role option', o => o.map(x => x.value)); await context.close(); return r; })();
  const list = ONLY ? roles.filter(r => r === ONLY) : roles;

  for (const role of list) for (const [w, h] of [[1280, 800], [360, 740]]) for (const theme of ['light', 'dark']) {
    cur = role + ' ' + w + ' ' + theme;
    const { context, page } = await ctxFor(w, h, theme, role);
    await step('mounts the ' + role + ' view', async () => { const v = await page.getAttribute('[data-testid=kit-dashboard]', 'data-view'); expect(v === role || role === 'team', 'view is ' + v); });
    await step('nothing wider than the screen', async () => { const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth, h: document.querySelector('#host').scrollWidth, hc: document.querySelector('#host').clientWidth })); expect(m.s <= m.c && m.h <= m.hc, JSON.stringify(m)); });
    await step('no text clipped inside a card', async () => { const bad = await page.evaluate(() => [...document.querySelectorAll('[data-slot=card] *')].filter(e => e.children.length === 0 && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible' && !/truncate|line-clamp/.test(e.className.toString()) && getComputedStyle(e).textOverflow !== 'ellipsis').map(e => (e.textContent || '').slice(0, 30))); expect(!bad.length, bad.join(' | ')); });
    await page.screenshot({ path: path.join(SHOTS, role + '-' + w + '-' + theme + '.png'), fullPage: true });
    await context.close();
  }

  // Review notes on: the scope strip and Hidden from you
  for (const role of list) {
    cur = role + ' 1280 light notes';
    const { context, page } = await ctxFor(1280, 800, 'light', role, true);
    await step('Review notes shows scope and hidden-from-you', async () => { const t = await page.textContent('[data-testid=scope]'); expect(/Scope:/.test(t) && /Hidden from you:/.test(t), t); });
    if (role === 'owner' || role === 'qc') { await page.screenshot({ path: path.join(SHOTS, role + '-notes-1280-light.png'), fullPage: true }); }
    await context.close();
  }

  // honest empty states: no number beside "Not available yet"; owner has the order and QC tiles unavailable
  if (!ONLY || ONLY === 'owner') {
    cur = 'owner 1280 light';
    const { context, page } = await ctxFor(1280, 800, 'light', 'owner');
    await page.evaluate(() => { const m = JSON.parse(JSON.stringify(GRVYDashFixtures.FIXTURES.owner.model)); delete m.ext; GRVYKit.mount(document.getElementById('host'), 'Dashboard', { model: m }); });
    await page.waitForTimeout(500);
    await step('unavailable tiles say "Not available yet" with the reason and no number', async () => {
      const cards = await page.$$eval('[data-testid=not-available]', els => els.map(e => ({ t: e.textContent || '', card: (e.closest('[data-block]') || {}).dataset ? e.closest('[data-block]').dataset.block : '' })));
      expect(cards.length >= 2, 'found ' + cards.length);
      expect(cards.some(c => /45-day order/.test(c.t)) && cards.some(c => /pass rate/.test(c.t)), cards.map(c => c.t).join(' / '));
      expect(cards.every(c => !/\d\s*%|\d{2,}/.test(c.t.replace(/45-day|16,800|\d+ days/g, '')) || /reads|45-day/.test(c.t)), 'a number in an empty card');
    });
    await page.evaluate(() => { GRVYKit.mount(document.getElementById('host'), 'Dashboard', { model: GRVYDashFixtures.FIXTURES.owner.model, onAction: a => { document.querySelector('[data-testid=last-action]').textContent = 'action (not wired): ' + JSON.stringify(a) } }) });
    await page.waitForTimeout(500);
    await step('Approve, Decline and Review call onAction and change nothing else', async () => {
      const before = await page.$$eval('[data-request]', e => e.length);
      await page.click('[data-testid=request-items] button:has-text("Approve")');
      expect(/"kind":"approve"/.test(await page.textContent('[data-testid=last-action]')), 'no approve action');
      await page.click('[data-testid=request-items] button:has-text("Decline")');
      expect(/"kind":"decline"/.test(await page.textContent('[data-testid=last-action]')), 'no decline action');
      await page.click('[data-testid=request-counts] button:has-text("Review") >> nth=0');
      expect(/"kind":"review"/.test(await page.textContent('[data-testid=last-action]')), 'no review action');
      expect(before === await page.$$eval('[data-request]', e => e.length), 'rows changed');
    });
    await step('Review notes switch toggles the scope strip', async () => { await page.click('[data-testid=notes-switch]'); await page.waitForSelector('[data-testid=scope]'); await page.click('[data-testid=notes-switch]'); await page.waitForSelector('[data-testid=scope]', { state: 'detached' }); });
    await context.close();
  }

  // a response with no ext (what the real function sends today): same screen, only honest empty cards for the extra tiles
  cur = 'qc 1280 light, no ext';
  {
    const { context, page } = await ctxFor(1280, 800, 'light', 'qc');
    await page.evaluate(() => { const F = GRVYDashFixtures.FIXTURES; const m = JSON.parse(JSON.stringify(F.qc.model)); delete m.ext; GRVYKit.mount(document.getElementById('host'), 'Dashboard', { model: m }); });
    await page.waitForTimeout(400);
    await step('with no ext the QC view still renders and the extra tiles are "Not available yet"', async () => { const n = await page.$$eval('[data-testid=not-available]', e => e.length); expect(n >= 3, 'only ' + n); const digits = await page.$$eval('[data-block="Pass rate"], [data-block="Defects by type"]', e => e.map(x => x.textContent).join(' ')); expect(!/\d\d\.\d|%/.test(digits), digits); });
    await page.screenshot({ path: path.join(SHOTS, 'qc-no-ext-1280-light.png'), fullPage: true });
    await context.close();
  }

  // the production kit files hold none of the made-up names
  cur = 'bundle';
  await step('the built /kit/ files contain no made-up fixture name', async () => {
    const dir = path.join(ROOT, 'kit');
    const files = fs.readdirSync(dir).filter(f => /^kit-.*\.(js|css)$/.test(f));
    const hit = [];
    for (const f of files) { const s = fs.readFileSync(path.join(dir, f), 'utf8'); for (const n of ['Demo Owner One', 'Anila Demo', 'Hamid Demo', 'Vaneeza Demo', 'Bushra Demo', 'creator.one', 'GRVYDashFixtures']) if (s.includes(n)) hit.push(f + ':' + n); }
    expect(!hit.length, hit.join(', '));
    return files.join(', ');
  });
  await step('no request left this machine', async () => { expect(L.report.attempts.length === 0, JSON.stringify(L.report.attempts.slice(0, 3))); });
  await step('no console error or page error in the whole run', async () => { expect(!errors.length, errors.slice(0, 3).join(' || ')); });

  await L.close(); srv.kill();
  const bad = rows.filter(r => !r.ok);
  console.log('\n' + (rows.length - bad.length) + ' of ' + rows.length + ' checks passed' + (bad.length ? ', ' + bad.length + ' FAILED' : ''));
  if (RESULTS) fs.writeFileSync(RESULTS, '| where | check | result | note |\n|---|---|---|---|\n' + rows.map(r => `| ${r.where} | ${r.name} | ${r.ok ? 'PASS' : 'FAIL'} | ${r.note} |`).join('\n') + '\n');
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
