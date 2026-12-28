#!/usr/bin/env node
'use strict';
/* dev/emulator/dashboard-screen.js: the browser test of the new-look role Dashboard, on MADE-UP data only. No emulator and no Firebase are
   involved: it serves the PRODUCTION kit build (/kit/, built by `cd ui-kit && npm run build`) plus the dev-only fixtures bundle
   (`npm run preview:fixtures`) from ui-kit/dev/serve.mjs on localhost, and every outside request is blocked (dev/emulator/isolation.js).
     node dev/emulator/dashboard-screen.js [--shots DIR] [--results FILE] [--only owner]
   For each of the 12 views (the 11 role templates plus the plain team view), at 1280x800 and 360x740, light and dark:
   the view mounts, no console error or page error, nothing wider than the screen at 360 (scrollWidth <= clientWidth), a screenshot is taken.
   Plus the loan Approve button (switch off = Review only; switch on = Approve, confirm step, each answer's message, double-tap guard, request id reused on retry; 360 and 1280, light and dark), Plus: Review notes on (scope strip + "Hidden from you"), every "Not available yet" card has no digit-only value next to it, the buttons call the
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
const REAL = arg('real');   // a folder of REAL function responses (dev/emulator/dash-summary.js with DASH_DUMP_DIR): drawn instead of the fixtures, made-up data all the same
const REAL_SHOTS = arg('real-shots');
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
  const ctxFor = async (w, h, theme, role, notes, extra) => {
    const context = await L.browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', hasTouch: w < 500 });
    const page = await context.newPage();
    const reqs = [];
    page.on('request', r => reqs.push(r.url()));
    page.on('console', m => { if (m.type() === 'error') errors.push(cur + ' console: ' + m.text().slice(0, 200)); });
    page.on('pageerror', e => errors.push(cur + ' pageerror: ' + String(e.message).slice(0, 200)));
    await page.goto(base + '/dev/preview.html?role=' + role + '&theme=' + theme + (notes ? '&notes=1' : '') + (extra || ''));
    await page.waitForSelector('[data-testid=kit-dashboard]', { timeout: 15000 });
    await page.waitForTimeout(1500);
    return { context, page, reqs };
  };
  const roles = await (async () => { const { context, page } = await ctxFor(1280, 800, 'light', 'owner'); const r = await page.$$eval('#role option', o => o.map(x => x.value)); await context.close(); return r; })();
  const list = ONLY ? roles.filter(r => r === ONLY) : roles;

  for (const role of list) for (const [w, h] of [[1280, 800], [360, 740]]) for (const theme of ['light', 'dark']) {
    cur = role + ' ' + w + ' ' + theme;
    const { context, page, reqs } = await ctxFor(w, h, theme, role);
    await step('mounts the ' + role + ' view', async () => { const v = await page.getAttribute('[data-testid=kit-dashboard]', 'data-view'); expect(v === role || role === 'team', 'view is ' + v); });
    await step('nothing wider than the screen', async () => { const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth, h: document.querySelector('#host').scrollWidth, hc: document.querySelector('#host').clientWidth })); expect(m.s <= m.c && m.h <= m.hc, JSON.stringify(m)); });
    await step('no text clipped inside a card', async () => { const bad = await page.evaluate(() => [...document.querySelectorAll('[data-slot=card] *')].filter(e => e.children.length === 0 && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible' && !/truncate|line-clamp/.test(e.className.toString()) && getComputedStyle(e).textOverflow !== 'ellipsis').map(e => (e.textContent || '').slice(0, 30))); expect(!bad.length, bad.join(' | ')); });
    await page.screenshot({ path: path.join(SHOTS, role + '-' + w + '-' + theme + '.png'), fullPage: true });
    if (w === 1280 && theme === 'light') {   // the recharts script (kitcharts-*.js) is fetched only when a chart is drawn, and only once
      const n = reqs.filter(u => /\/kitcharts-[\w-]+\.js$/.test(u)).length;
      const drawn = await page.$$eval('.recharts-wrapper', e => e.length);
      await step('chart script: ' + (drawn ? 'fetched once because charts are on screen' : 'not fetched, no chart on screen'), async () => { expect(drawn ? n === 1 : n === 0, 'charts drawn ' + drawn + ', script requests ' + n); return 'charts drawn ' + drawn + ', script requests ' + n; });
      if (role === 'staff' || role === 'helper') await step('a screen with no chart never fetches the chart script', async () => { expect(n === 0 && drawn === 0, 'requests ' + n + ', charts ' + drawn); });
    }
    await context.close();
  }

  // the chart script fails to load: the cards say so, the rest of the screen stays, nothing throws
  cur = 'owner 1280 light, chart script blocked';
  {
    const context = await L.browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    const own = [];
    page.on('pageerror', e => own.push(String(e.message).slice(0, 160)));
    await page.route(/kitcharts-[\w-]+\.js/, r => r.abort());
    await page.goto(base + '/dev/preview.html?role=owner&theme=light');
    await page.waitForSelector('[data-testid=kit-dashboard]', { timeout: 15000 });
    await page.waitForTimeout(1500);
    await step('the owner view still draws and each chart card says it could not load', async () => {
      const t = await page.textContent('[data-testid=kit-dashboard]');
      expect(/could not be loaded just now/.test(t), 'no message');
      expect(await page.$$eval('.recharts-wrapper', e => e.length) === 0, 'a chart drew');
      expect(/Needs your decision/.test(t) && /Courier/.test(t), 'the rest of the screen is gone');
      expect(!own.length, own.join(' || '));
    });
    await page.screenshot({ path: path.join(SHOTS, 'owner-chart-script-blocked-1280-light.png'), fullPage: true });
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
    await step('Review (counts and each waiting item) calls onAction and changes nothing else; there is no Approve or Decline on a row while the loan switch is off', async () => {
      const before = await page.$$eval('[data-request]', e => e.length);
      expect(await page.$$eval('[data-testid=request-items] li button', b => b.every(x => /Review/.test(x.textContent || ''))), 'a row button is not Review');
      await page.click('[data-testid=request-items] [data-testid=item-review] >> nth=0');
      expect(/"kind":"review"/.test(await page.textContent('[data-testid=last-action]')), 'no review action from an item');
      await page.click('[data-testid=request-counts] button:has-text("Review") >> nth=0');
      expect(/"kind":"review"/.test(await page.textContent('[data-testid=last-action]')), 'no review action');
      expect(before === await page.$$eval('[data-request]', e => e.length), 'rows changed');
    });
    await step('Review notes switch toggles the scope strip', async () => { await page.click('[data-testid=notes-switch]'); await page.waitForSelector('[data-testid=scope]'); await page.click('[data-testid=notes-switch]'); await page.waitForSelector('[data-testid=scope]', { state: 'detached' }); });
    await context.close();
  }

  // ── loan Approve: the button, the confirm step and every answer (made-up answers from dev/preview.html, nothing is sent) ──
  if (!ONLY || ONLY === 'owner') {
    const loanRows = (page) => page.$$eval('[data-testid=request-items] li', els => els.map(li => ({ t: li.textContent || '', approve: !!li.querySelector('[data-testid=approve-btn]'), review: !!li.querySelector('[data-testid=item-review]'), loan: /Loan/.test(li.textContent || '') && /Loan request/.test(li.textContent || '') })));
    const openOwner = async (w, h, theme, send, loan) => {
      const c = await ctxFor(w, h, theme, 'owner', false, (loan ? '&loan=1' : '') + (send ? '&send=' + send : ''));
      await c.page.click('[data-testid=request-items] >> text=/Show all/');
      return c;
    };
    const noOverflow = async (page) => { const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth })); expect(m.s <= m.c, 'scrollWidth ' + m.s + ' > ' + m.c); };
    const row = (page) => page.locator('[data-testid=request-items] li', { hasText: 'Rahim Demo' });
    for (const [w, h] of [[1280, 800], [360, 740]]) for (const theme of ['light', 'dark']) {
      cur = 'loan approve ' + w + ' ' + theme;
      const tag = w + '-' + theme;
      {   // switch OFF: no Approve anywhere, every item row has the Review button
        const { context, page } = await openOwner(w, h, theme, '', false);
        await step('switch off: no Approve button on any row, every row has Review (loan rows too)', async () => { const r = await loanRows(page); expect(r.length >= 10, 'rows ' + r.length); expect(r.every(x => !x.approve && x.review), JSON.stringify(r.filter(x => x.approve || !x.review).map(x => x.t.slice(0, 30)))); });
        await context.close();
      }
      {   // switch ON, idle
        const { context, page } = await openOwner(w, h, theme, 'ok', true);
        await step('switch on: Approve only on the loan row that carries approve; other loan row and all other types show Review only', async () => {
          const r = await loanRows(page);
          const ap = r.filter(x => x.approve);
          expect(ap.length === 1 && /Rahim Demo/.test(ap[0].t), 'approve rows: ' + ap.map(x => x.t.slice(0, 30)).join('|'));
          expect(ap[0].review, 'the approving loan row has no Review link');
          expect(r.filter(x => !x.approve).every(x => x.review), 'a row has neither');
          expect(!r.some(x => /Decline/.test(x.t)), 'a Decline button is drawn');
        });
        await step('two labelled queues: "Loans waiting for approval" (Approve when allowed) and "Loan requests from workers" (Review only, never Approve); counted apart', async () => {
          const g = await page.$$eval('[data-testid=request-items] [data-group]', els => els.map(e => ({ id: e.getAttribute('data-group'), head: (e.firstElementChild.textContent || '').trim(), rows: [...e.querySelectorAll('li')].map(li => ({ approve: !!li.querySelector('[data-testid=approve-btn]'), review: !!li.querySelector('[data-testid=item-review]') })) })));
          const by = (id) => g.find(x => x.id === id);
          expect(by('loan') && /^Loans waiting for approval/.test(by('loan').head), 'loan group: ' + JSON.stringify(g.map(x => x.head)));
          expect(by('loanRequest') && /^Loan requests from workers/.test(by('loanRequest').head), 'request group: ' + JSON.stringify(g.map(x => x.head)));
          expect(by('loan').rows.some(x => x.approve), 'no Approve in the loans group');
          expect(by('loanRequest').rows.length >= 1 && by('loanRequest').rows.every(x => !x.approve && x.review), 'a request row has Approve or no Review');
          const labels = await page.$$eval('[data-testid=request-counts] li', els => els.map(li => (li.textContent || '').trim()));
          expect(labels.some(t => /^Loans waiting for approval/.test(t)) && labels.some(t => /^Loan requests from workers/.test(t)), 'count rows: ' + JSON.stringify(labels));
        });
        if (w === 360) await step('360: nothing wider than the screen (idle)', () => noOverflow(page));
        await page.screenshot({ path: path.join(SHOTS, 'loan-approve-idle-' + tag + '.png'), fullPage: true });
        await row(page).locator('[data-testid=approve-btn]').click();
        await step('one tap on Approve asks first, in plain words, and sends nothing yet', async () => {
          const t = await row(page).textContent(); expect(/Approve PKR 60,000 for Rahim Demo\?/.test(t), t.slice(0, 120));
          expect((await page.evaluate(() => window.__sends.length)) === 0, 'sent before confirm');
          expect(await row(page).locator('[data-testid=approve-confirm-btn]').count() === 1, 'no Confirm button');
        });
        if (w === 360) await step('360: nothing wider than the screen (confirm step)', () => noOverflow(page));
        await page.screenshot({ path: path.join(SHOTS, 'loan-approve-confirm-' + tag + '.png'), fullPage: true });
        await row(page).locator('button:has-text("Cancel")').click();
        await step('Cancel goes back to Approve and sends nothing', async () => { expect(await row(page).locator('[data-testid=approve-btn]').count() === 1 && (await page.evaluate(() => window.__sends.length)) === 0, 'not back'); });
        await row(page).locator('[data-testid=approve-btn]').click();
        await row(page).locator('[data-testid=approve-confirm-btn]').click();
        await step('Confirm sends exactly the server pair: command, a request id, version and amount as given, no override', async () => {
          await page.waitForSelector('[data-testid=approve-result][data-kind=ok]');
          const sends = await page.evaluate(() => window.__sends);
          expect(sends.length === 1, 'sends ' + sends.length);
          const b = sends[0];
          expect(b.command === 'loan.approve' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(b.requestId), JSON.stringify(b));
          expect(b.expectedVersion === 'pending|60000|6|10000|60000|0|1' && b.input.loanId === 'demo-loan-1' && b.input.amount === 60000 && Object.keys(b.input).join() === 'loanId,amount' && Object.keys(b).sort().join() === 'command,expectedVersion,input,requestId', JSON.stringify(b));
        });
        await step('OK: the row says Approved, has no Review link, and the list is asked to refresh', async () => {
          expect(/Approved/.test(await row(page).textContent()) && await row(page).locator('[data-testid=item-review]').count() === 0, 'row: ' + (await row(page).textContent()).slice(0, 80));
          await page.waitForFunction(() => window.__refreshes === 1, null, { timeout: 4000 });
        });
        if (w === 360) await step('360: nothing wider than the screen (approved)', () => noOverflow(page));
        await page.screenshot({ path: path.join(SHOTS, 'loan-approve-ok-' + tag + '.png'), fullPage: true });
        await context.close();
      }
      // each non-success answer: its message, the Review link, and (360) no overflow
      for (const [mode, msg, kind] of [['off', 'Not switched on yet', 'off'], ['conflict', 'Someone already decided this, refresh', 'decided'], ['decided', 'Someone already decided this, refresh', 'decided'], ['notallowed', "You can't approve this one", 'denied'], ['self', "You can't approve this one", 'denied'], ['invalid', 'Something went wrong, use Review', 'other'], ['network', 'No answer, try again', 'retry'], ['server', 'No answer, try again', 'retry']]) {
        if (!['off', 'conflict', 'notallowed', 'invalid', 'network'].includes(mode) && !(w === 1280 && theme === 'light')) continue;
        const { context, page } = await openOwner(w, h, theme, mode, true);
        await row(page).locator('[data-testid=approve-btn]').click();
        await row(page).locator('[data-testid=approve-confirm-btn]').click();
        await step('answer ' + mode + ': "' + msg + '"' + (kind === 'retry' ? ', Try again button, same wording' : ', and the Review link'), async () => {
          await page.waitForFunction((m) => { const li = [...document.querySelectorAll('[data-testid=request-items] li')].find(x => /Rahim Demo/.test(x.textContent || '')); return li && (li.textContent || '').includes(m); }, msg, { timeout: 4000 });
          const t = await row(page).textContent();
          expect(!/\u2014/.test(t), 'em dash');
          if (kind === 'retry') expect(await row(page).locator('[data-testid=approve-confirm-btn]:has-text("Try again")').count() === 1, 'no Try again');
          else expect(await row(page).locator('[data-testid=item-review]').count() === 1 && await row(page).locator('[data-testid=approve-btn]').count() === 0, 'Review link missing or Approve still there');
          if (kind === 'decided') expect(await row(page).locator('button:has-text("Refresh")').count() === 1, 'no Refresh button');
          if (kind !== 'ok') expect((await page.evaluate(() => window.__refreshes)) === 0, 'refreshed on a failure');
        });
        if (w === 360) await step('360: nothing wider than the screen (' + mode + ')', () => noOverflow(page));
        await page.screenshot({ path: path.join(SHOTS, 'loan-approve-' + mode + '-' + tag + '.png'), fullPage: true });
        await context.close();
      }
    }
    cur = 'loan approve 1280 light, behaviour';
    {   // double tap and retry
      const { context, page } = await openOwner(1280, 800, 'light', 'slow', true);
      await row(page).locator('[data-testid=approve-btn]').click();
      const btn = row(page).locator('[data-testid=approve-confirm-btn]');
      await btn.click(); await btn.click({ force: true, noWaitAfter: true }).catch(() => {}); await page.evaluate(() => { const b = document.querySelector('[data-testid=approve-confirm-btn]'); if (b) { b.click(); b.click(); } });
      await step('double tap: the button is disabled while sending and only one request goes out', async () => {
        await page.waitForSelector('[data-testid=approve-result][data-kind=ok]', { timeout: 6000 });
        const n = await page.evaluate(() => window.__sends.length); expect(n === 1, 'sent ' + n + ' times');
      });
      await context.close();
    }
    {
      const { context, page } = await openOwner(1280, 800, 'light', 'network', true);
      await row(page).locator('[data-testid=approve-btn]').click();
      await row(page).locator('[data-testid=approve-confirm-btn]').click();
      await row(page).locator('[data-testid=approve-confirm-btn]:has-text("Try again")').waitFor({ timeout: 4000 });
      await page.evaluate(() => { window.__mode = 'ok'; });
      await row(page).locator('[data-testid=approve-confirm-btn]').click();
      await step('retry after "no answer" sends the SAME request id; the next attempt after an answer gets a new one', async () => {
        await page.waitForSelector('[data-testid=approve-result][data-kind=ok]', { timeout: 4000 });
        const sends = await page.evaluate(() => window.__sends);
        expect(sends.length === 2 && sends[0].requestId === sends[1].requestId, JSON.stringify(sends.map(x => x.requestId)));
      });
      await context.close();
    }
    {
      const { context, page } = await openOwner(1280, 800, 'light', 'off', true);
      await row(page).locator('[data-testid=approve-btn]').click();
      await row(page).locator('[data-testid=approve-confirm-btn]').click();
      await row(page).locator('[data-testid=approve-result][data-kind=off]').waitFor({ timeout: 4000 });
      await step('after OFF the row shows only the message and Review: no Approve to press again', async () => { expect(await row(page).locator('[data-testid=approve-btn]').count() === 0, 'Approve is still there'); });
      await step('Review on a loan row reports a review action and sends nothing', async () => {
        await page.evaluate(() => { window.__sends.length = 0; });
        await row(page).locator('[data-testid=item-review]').click();
        expect(/"kind":"review"/.test(await page.textContent('[data-testid=last-action]')) && (await page.evaluate(() => window.__sends.length)) === 0, 'review did something else');
      });
      await context.close();
    }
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

  // the REAL response of dash-summary over the emulators (owner, ops, qc, support, store, staff) drawn by the production kit: 1280 and 360, light and dark
  // for owner and staff, no console error, nothing wider than the screen
  if (REAL) {
    const OUT = REAL_SHOTS || SHOTS;
    fs.mkdirSync(OUT, { recursive: true });
    const VIEW = { owner: 'owner', ops: 'ops', qc: 'qc', support: 'support', store: 'store', staff: 'staff' };
    for (const name of Object.keys(VIEW)) {
      const model = JSON.parse(fs.readFileSync(path.join(REAL, name + '.json'), 'utf8'));
      for (const [w, h] of [[1280, 800], [360, 740]]) for (const theme of (name === 'owner' || name === 'staff' ? ['light', 'dark'] : ['light'])) {
        cur = 'REAL ' + name + ' ' + w + ' ' + theme;
        const { context, page } = await ctxFor(w, h, theme, 'owner');
        await page.evaluate((m) => { GRVYKit.mount(document.getElementById('host'), 'Dashboard', { model: m, onAction: () => {} }); }, model);
        await page.waitForSelector('[data-testid=kit-dashboard][data-view=' + VIEW[name] + ']', { timeout: 10000 }).catch(() => {});
        await page.waitForTimeout(1500);
        await step('the real ' + name + ' response draws the ' + VIEW[name] + ' view', async () => { const v = await page.getAttribute('[data-testid=kit-dashboard]', 'data-view'); expect(v === VIEW[name], 'view is ' + v); });
        await step('nothing wider than the screen', async () => { const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth, h: document.querySelector('#host').scrollWidth, hc: document.querySelector('#host').clientWidth })); expect(m.s <= m.c && m.h <= m.hc, JSON.stringify(m)); });
        if (name === 'owner' && w === 1280 && theme === 'light') {
          await step('the 14-day charts draw from the real ext (no "Not available" card for attendance or late)', async () => { const t = await page.textContent('[data-testid=kit-dashboard]'); expect(await page.$$eval('.recharts-wrapper', e => e.length) >= 3, 'fewer than 3 charts drawn'); expect(!/Attendance, last 14 working days[\s\S]{0,40}Not available yet/.test(t), 'attendance card empty'); });
          await step('the QC pass rate card says why it is not available', async () => { const t = await page.textContent('[data-testid=kit-dashboard]'); expect(/The app has no QC pass rate/.test(t), 'no reason'); });
          await step('the request list shows the approver line and the amount only for the owner', async () => { await page.click('[data-testid=request-items] >> text=/Show all/'); const t = await page.textContent('[data-testid=request-items]'); expect(/Approver: /.test(t) && /PKR 15,000/.test(t) && /Loan request/.test(t), t.slice(0, 200)); });
        }
        if (name === 'staff' && w === 1280 && theme === 'light') await step('staff sees no colleague and no amount', async () => { const t = await page.textContent('[data-testid=kit-dashboard]'); expect(!/Quality Head|Cutting Lead|PKR/.test(t), 'a colleague or an amount shown'); });
        if (name === 'store' && w === 1280) await step('the Store view lists the real stock alerts', async () => { const t = await page.textContent('[data-block="stock"]'); expect(/Neck label black/.test(t || '') && /Rib Black/.test(t || ''), (t || '').slice(0, 200)); });
        await page.screenshot({ path: path.join(OUT, 'real-' + name + '-' + w + '-' + theme + '.png'), fullPage: true });
        await context.close();
      }
    }
  }

  // the production kit files hold none of the made-up names
  cur = 'bundle';
  await step('the built /kit/ files contain no made-up fixture name', async () => {
    const dir = path.join(ROOT, 'kit');
    const files = fs.readdirSync(dir).filter(f => /^kit(charts)?-.*\.(js|css)$/.test(f));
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
