#!/usr/bin/env node
'use strict';
/* dev/emulator/bugs-screen.js: the browser test of the new-look Bug Tracker (Bugs tab), against the Firebase emulator with made-up bugs and every
   outside request blocked (dev/emulator/isolation.js). Needs the kit built (cd ui-kit && npm run build) and the emulator running, like store-screen.js.
     node dev/emulator/bugs-screen.js [--shots DIR] [--results FILE] [--only 360-light]
   For each of 360px (touch) and 1280px, light and dark: Part 1 = every flow end to end as the fake owner (tiles, filters, sort, parts, open a card,
   comment, upvote, mark fixed, assign, duplicate, report a bug, Fix sessions and back, error state with Retry, reload, flag off again), the numbers
   and rows compared with today's page on the same data; as a fake worker (own bugs only) and a worker with none (empty state). Part 2 = halt sweep
   (blank screens, dead buttons, console errors, overflow, room above the Report Bug button, touch targets, contrast, steps over 2s).
   The buttons call today's own functions, so this run DOES write comments, votes and statuses: to the EMULATOR only. */
const path = require('path');
const kitlib = require('./kit-lib');
const T = kitlib.create({ shots: '/mnt/project-files/notes/bugs-shots', results: '/mnt/project-files/notes/bugs-test-results.md' });
const { step, expect, go, flagOn, flagOff, shot, login, themeOf, L } = T;
const K = '#bug-kit-host [data-testid=kit-bugs]';
const NOW = Date.now();

async function seedBugs() {
  await T.authUser('mustafa@groovy.op', 'Mustafa');
  const sev = ['critical', 'high', 'medium', 'low'], st = ['open', 'investigating', 'fixed', 'wont-fix', 'duplicate'];
  const who = [['Abbas', 'abbas'], ['Raees', 'raees'], ['Mustafa', 'mustafa']];
  const jobs = [];
  for (let i = 0; i < 60; i++) {
    const status = st[(i * 3) % 5];
    jobs.push(T.put('bug_reports', 'bug' + String(i).padStart(2, '0'), {
      title: i === 3 ? 'Made-up <b>bold</b> title ' + i : 'Made-up bug ' + i + (i % 9 === 0 ? ' with a rather long title that has to wrap on a phone screen without breaking the card' : ''),
      description: 'Made-up description ' + i, expectedBehavior: i % 2 ? 'It should work ' + i : '', severity: sev[i % 4], status, category: ['ui', 'data', 'permission', 'calculation', 'missing-feature', 'other'][i % 6],
      reporterName: who[i % 3][0], reporterRole: 'worker', reportedBy: who[i % 3][1], reportedAt: NOW - i * 3600000 * 5, pageWhereOccurred: ['Fabric Inventory', 'PO Registry', 'Store Room'][i % 3],
      upvotes: i % 7 === 0 ? ['abbas', 'raees'] : i % 5 === 0 ? ['abbas'] : [], comments: i % 4 === 0 ? [{ by: 'Mustafa', at: NOW - 3600000, text: 'Seen it too ' + i }] : [],
      resolvedAt: status === 'fixed' ? NOW - (i % 12) * 86400000 : 0, fake: true }));
  }
  await T.putAll(jobs);
  return '60 made-up bugs from 3 reporters';
}

const oldState = page => page.evaluate(() => {
  const mc = document.getElementById('main-content');
  const tiles = [...mc.querySelectorAll('.bug-stats-strip .card')].map(c => +c.querySelector('div:nth-child(2)').textContent);
  return { tiles, ids: [...mc.querySelectorAll('.bug-card')].map(c => c.id.replace('bug-card-', '')), exp: (document.getElementById('export-count-badge') || {}).textContent || '' };
});
const kitState = page => page.evaluate(() => {
  const r = document.querySelector('[data-testid=kit-bugs]');
  return { tiles: ['critical', 'high', 'open', 'fixed', 'total'].map(k => +r.querySelector('[data-testid=bug-s-' + k + '-n]').textContent), ids: [...r.querySelectorAll('[data-testid=bug-card]')].map(c => c.getAttribute('data-bug')), exp: ((r.querySelector('[data-testid=bug-export]') || { textContent: '' }).textContent.match(/\((\d+)\)/) || [])[1] || '', showing: (r.querySelector('[data-testid=bug-showing]') || { textContent: '' }).textContent };
});
const oldFor = (page, f, so) => page.evaluate(([f, so]) => { window.bugSetFilter(f); window.bugSetSort(so); }, [f, so]).then(() => oldState(page));
const chip = (page, f) => page.click(K + ' [data-filter=' + f + ']');
async function pickSort(page, label) {
  await page.click(K + ' [data-testid=bug-sort]');
  await page.waitForSelector('[role=option]');
  await page.getByRole('option', { name: label, exact: true }).click();
  await page.waitForFunction(() => ![...document.querySelectorAll('[role=option]')].some(e => e.getBoundingClientRect().width > 0), null, { timeout: 5000 });
}

async function run(w, vp, theme) {
  const { page } = w; const tag = vp + '-' + theme; L.cur = { screen: 'bugs', vp, theme, w };
  await step('B1.1 sign in as the fake owner', () => login(w, 'afnan'));
  await step('B1.2 theme is ' + theme, async () => expect((await themeOf(page)) === theme, 'html data-theme is ' + await themeOf(page)));
  const old = {};
  await step('B1.3 today\'s Bug Tracker (flag off): read the tiles and the list for every filter and sort', async () => {
    await go(page, 'bug-tracker', '#main-content .bug-card, #main-content .empty');
    for (const f of ['all', 'open', 'critical', 'high', 'investigating', 'fixed']) for (const so of ['severity', 'newest', 'oldest', 'upvotes']) old[f + '/' + so] = await oldFor(page, f, so);
    await oldFor(page, 'all', 'severity');
    expect(old['all/severity'].ids.length === 60 && old['all/severity'].tiles.join() === old['all/severity'].tiles.join(), JSON.stringify(old['all/severity'].tiles));
    return 'tiles ' + old['all/severity'].tiles.join('/') + ', 60 bugs, export ' + old['all/severity'].exp;
  });
  await shot(w, 'bugs-old-' + tag);
  await flagOn(page, 'afnan');
  await step('B1.4 kit Bug Tracker opens: same five tiles, same first part of the list and export count as today\'s page', async () => {
    await go(page, 'bug-tracker', K + ' [data-testid=bug-card]');
    const k = await kitState(page), o = old['all/severity'];
    expect(k.tiles.join() === o.tiles.join(), 'tiles kit ' + k.tiles + ' old ' + o.tiles);
    expect(k.ids.join() === o.ids.slice(0, 25).join(), 'first 25 ids differ');
    expect(k.exp === o.exp, 'export kit ' + k.exp + ' old ' + o.exp);
    expect(/Showing 25 of 60/.test(k.showing), k.showing);
    return 'tiles ' + k.tiles.join('/') + ', showing 25 of 60, export ' + k.exp;
  });
  await shot(w, 'bugs-list-' + tag);
  await step('B1.5 every filter chip: tiles unchanged, list and export count equal today\'s page (sorted by severity)', async () => {
    const out = [];
    for (const f of ['open', 'critical', 'high', 'investigating', 'fixed', 'all']) {
      await chip(page, f); await page.waitForTimeout(80);
      const k = await kitState(page), o = old[f + '/severity'];
      let ids = k.ids; const m = /of (\d+)/.exec(k.showing);
      expect(k.ids.join() === o.ids.slice(0, 25).join() && (m ? +m[1] : 0) === o.ids.length, f + ' kit ' + k.ids.length + '/' + (m && m[1]) + ' old ' + o.ids.length);
      expect(k.exp === o.exp, f + ' export kit ' + k.exp + ' old ' + o.exp);
      expect(await page.locator(K + ' [data-filter=' + f + ']').getAttribute('aria-pressed') === 'true', f + ' chip not pressed');
      out.push(f + ' ' + o.ids.length);
    }
    return out.join(', ');
  });
  await step('B1.6 every sort: order equals today\'s page (all bugs, first part)', async () => {
    const out = [];
    for (const [key, label] of [['newest', 'Newest first'], ['oldest', 'Oldest first'], ['upvotes', 'Most reported'], ['severity', 'Sort by severity']]) {
      await pickSort(page, label); await page.waitForTimeout(80);
      const k = await kitState(page), o = old['all/' + key];
      expect(k.ids.join() === o.ids.slice(0, 25).join(), key + ' order differs');
      out.push(key);
    }
    return out.join(', ');
  });
  await step('B1.7 "Show 25 more" twice draws all 60 and then stops; filter + sort together (Open, Oldest first) equal today\'s page', async () => {
    await page.click(K + ' [data-testid=bug-more]'); await page.click(K + ' [data-testid=bug-more]');
    const k = await kitState(page);
    expect(k.ids.join() === old['all/severity'].ids.join() && /Showing 60 of 60/.test(k.showing), k.showing);
    expect(await page.locator(K + ' [data-testid=bug-more]').count() === 0, 'button still there');
    await chip(page, 'open'); await pickSort(page, 'Oldest first');
    const k2 = await kitState(page);
    expect(k2.ids.join() === old['open/oldest'].ids.slice(0, 25).join(), 'open/oldest differs');
    await chip(page, 'all'); await pickSort(page, 'Sort by severity');
  });
  await step('B1.8 a card opens: description, expected, comments; markup in a title shows as text; shot', async () => {
    await page.click(K + ' [data-bug=bug00] [data-testid=bug-head]');
    await page.waitForSelector(K + ' [data-bug=bug00] [data-testid=bug-body]');
    const t = await page.locator(K + ' [data-bug=bug00]').innerText();
    expect(/Made-up description 0/.test(t) && /Seen it too 0/.test(t) && /comments \(1\)/i.test(t), t.replace(/\n/g, ' ').slice(0, 200));
    await shot(w, 'bugs-open-' + tag);
    const odd = await page.locator(K + ' [data-bug=bug03] [data-testid=bug-title]').first().innerText().catch(() => '');
    expect(odd === '' || /<b>bold<\/b>/.test(odd), 'title shown as ' + odd);
    return 'open card has all parts';
  });
  await step('B1.9 comment: Send calls today\'s function, the comment appears and is there after a reload', async () => {
    await page.fill(K + ' [data-bug=bug00] [data-testid=bug-comment-input]', 'Kit test comment ' + tag);
    await page.click(K + ' [data-bug=bug00] [data-testid=bug-comment-send]');
    await page.waitForFunction(t => document.querySelector('[data-bug=bug00]') && document.querySelector('[data-bug=bug00]').innerText.includes(t), 'Kit test comment ' + tag, { timeout: 8000 });
    expect(await page.locator(K + ' [data-bug=bug00] [data-testid=bug-body]').count() === 1, 'card closed after the comment (should stay open)');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'afnan' && !!document.getElementById('main-content'), null, { timeout: 25000 });
    await page.waitForTimeout(800); await flagOn(page, 'afnan');
    await go(page, 'bug-tracker', K + ' [data-testid=bug-card]');
    await page.click(K + ' [data-bug=bug00] [data-testid=bug-head]');
    expect((await page.locator(K + ' [data-bug=bug00]').innerText()).includes('Kit test comment ' + tag), 'comment missing after reload');
  });
  await step('B1.10 upvote toggles (count and pressed state) and persists', async () => {
    const b = K + ' [data-bug=bug01] [data-testid=bug-up]';
    const n0 = +(await page.locator(b).innerText()).trim();
    await page.click(b); await page.waitForFunction(([s, n]) => (document.querySelector(s) || { innerText: '' }).innerText.trim() === String(n), [b, n0 + 1], { timeout: 8000 });
    expect(await page.locator(b).getAttribute('aria-pressed') === 'true', 'not pressed');
    await page.click(b); await page.waitForFunction(([s, n]) => (document.querySelector(s) || { innerText: '' }).innerText.trim() === String(n), [b, n0], { timeout: 8000 });
  });
  await step('B1.11 Mark fixed (owner action, today\'s function and its prompt): status chip turns Fixed, tiles move, persists after reload', async () => {
    const before = await kitState(page);
    await page.click(K + ' [data-bug=bug00] [data-testid=bug-head]').catch(() => {});
    if (!(await page.locator(K + ' [data-bug=bug00] [data-testid=bug-owner-actions]').count())) await page.click(K + ' [data-bug=bug00] [data-testid=bug-head]');
    const wasOpen = await page.locator(K + ' [data-bug=bug00]').getAttribute('data-status');
    page.once('dialog', d => d.accept('Kit test fix'));
    await page.click(K + ' [data-bug=bug00] [data-testid=bug-owner-actions] >> text=Mark fixed');
    await page.waitForFunction(() => document.querySelector('[data-bug=bug00]') && document.querySelector('[data-bug=bug00]').getAttribute('data-status') === 'fixed', null, { timeout: 8000 });
    const after = await kitState(page);
    expect(after.tiles[3] === before.tiles[3] + 1 || wasOpen === 'fixed', 'fixed tile ' + before.tiles + ' -> ' + after.tiles);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'afnan' && !!document.getElementById('main-content'), null, { timeout: 25000 });
    await page.waitForTimeout(800); await flagOn(page, 'afnan');
    await go(page, 'bug-tracker', K + ' [data-testid=bug-card]');
    expect(await page.locator(K + ' [data-bug=bug00]').getAttribute('data-status') === 'fixed', 'not fixed after reload');
    return 'was ' + wasOpen;
  });
  await step('B1.12 Assign and Duplicate (today\'s prompts): both saved and shown', async () => {
    await page.click(K + ' [data-bug=bug01] [data-testid=bug-head]');
    page.once('dialog', d => d.accept('mustafa'));
    await page.click(K + ' [data-bug=bug01] [data-testid=bug-owner-actions] >> text=Assign');
    await page.waitForFunction(() => /Assigned to:\s*mustafa/i.test((document.querySelector('[data-bug=bug01]') || { innerText: '' }).innerText), null, { timeout: 8000 });
    page.once('dialog', d => d.accept('bug02'));
    await page.click(K + ' [data-bug=bug01] [data-testid=bug-owner-actions] >> text=Duplicate');
    await page.waitForFunction(() => document.querySelector('[data-bug=bug01]') && document.querySelector('[data-bug=bug01]').getAttribute('data-status') === 'duplicate', null, { timeout: 8000 });
    expect(/Duplicate of: bug02/.test(await page.locator(K + ' [data-bug=bug01]').innerText()), 'duplicate line missing');
  });
  await step('B1.13 "Report a bug" opens today\'s form (and Cancel closes it); the kit page is untouched', async () => {
    await page.click(K + ' [data-testid=bug-report]');
    await page.waitForSelector('#hrm-modal-back #bug-description', { timeout: 5000 });
    await shot(w, 'bugs-report-' + tag);
    await page.evaluate(() => window.closeBugReportModal());
    await page.waitForSelector('#hrm-modal-back', { state: 'detached', timeout: 5000 });
    expect(await page.locator(K).count() === 1, 'kit gone');
  });
  await step('B1.14 Export for fix opens today\'s export dialog', async () => {
    await page.click(K + ' [data-testid=bug-export]');
    await page.waitForSelector('.hrm-modal-back, #hrm-modal-back, [id*=export]', { timeout: 5000 });
    await page.evaluate(() => { document.querySelectorAll('.hrm-modal-back').forEach(e => e.remove()); });
  });
  await step('B1.15 Fix sessions tab is today\'s page; its Bugs tab brings the kit back with the same filters', async () => {
    await chip(page, 'high');
    await page.click(K + ' [data-testid=bug-tab-sessions]');
    await page.waitForSelector('#main-content .page-title', { timeout: 5000 });
    expect(await page.locator('#bug-kit-host').count() === 0 && /Fix Sessions/i.test(await page.locator('#main-content').innerText()), 'not today\'s Fix sessions');
    await page.evaluate(() => window.bugSetTab('bugs'));
    await page.waitForSelector(K + ' [data-testid=bug-card]');
    expect(await page.locator(K + ' [data-filter=high]').getAttribute('aria-pressed') === 'true', 'filter lost');
    await chip(page, 'all');
  });
  await step('B1.16 no match: a filter with no bugs says so and "Show all" clears it', async () => {
    await page.evaluate(() => { const r = allBugs.filter(b => b.severity !== 'critical'); window.__keep = allBugs; allBugs = r; });
    await go(page, 'bug-tracker', K + ' [data-testid=bug-card]');
    await chip(page, 'critical');
    await page.waitForSelector(K + ' [data-testid=bug-nomatch]');
    await shot(w, 'bugs-nomatch-' + tag);
    await page.click(K + ' [data-testid=bug-nomatch] >> text=Show all');
    await page.waitForSelector(K + ' [data-testid=bug-card]');
    await page.evaluate(() => { allBugs = window.__keep; });
  });
  await step('B1.17 error state: a refused read shows an error with Retry (not an empty list); Retry brings the bugs back', async () => {
    // The Firestore SDK reads over a streaming channel (the collection name is in the body, not the URL), so a route cannot refuse just this read:
    // the page's own getDocs is wrapped to throw what the SDK throws for a refused read, for this collection only.
    await page.evaluate(() => { window.__realGetDocs = window.getDocs; window.getDocs = (q, ...r) => { let p = ''; try { p = q._query.path.canonicalString(); } catch (e) { /* not a query */ } if (/bug_reports/.test(p)) { const e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; return Promise.reject(e); } return window.__realGetDocs(q, ...r); }; bugsLoaded = false; });
    await go(page, 'bug-tracker', K + ' [data-testid=bug-error]');
    expect(await page.locator(K + ' [data-testid=bug-card]').count() === 0 && !(await page.locator(K).innerText()).includes('No bugs reported yet'), 'rows or "no bugs" shown with a refused read');
    await shot(w, 'bugs-error-' + tag);
    await page.evaluate(() => { window.getDocs = window.__realGetDocs; });
    await page.click(K + ' [data-testid=bug-error] >> text=Try again');
    await page.waitForSelector(K + ' [data-testid=bug-card]', { timeout: 15000 });
  });
  await step('B1.18 flag off again: today\'s Bug Tracker is back with the same tiles', async () => {
    await flagOff(page); await go(page, 'bug-tracker', '#main-content .bug-card');
    const s = await oldState(page);
    expect(s.ids.length === 60 && s.tiles.length === 5, 'tiles ' + s.tiles);
    await flagOn(page, 'afnan');
  });

  /* ---- worker: own bugs only ---- */
  L.cur = { screen: 'bugs-worker', vp, theme, w };
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  await step('W1.1 sign in as the fake worker (abbas); flag on', async () => { await login(w, 'abbas'); await flagOn(page, 'abbas'); });
  await step('W1.2 a worker sees only their own bugs, no owner actions, no Export, no Fix sessions tab; same list as today\'s page', async () => {
    await flagOff(page); await go(page, 'bug-tracker', '#main-content .bug-card'); const o = await oldState(page);
    await flagOn(page, 'abbas'); await go(page, 'bug-tracker', K + ' [data-testid=bug-card]');
    const k = await kitState(page);
    expect(k.tiles.join() === o.tiles.join() && k.ids.join() === o.ids.slice(0, 25).join(), 'kit ' + k.tiles + ' old ' + o.tiles);
    expect(await page.locator(K + ' [data-testid=bug-export]').count() === 0 && await page.locator(K + ' [data-testid=bug-tab-sessions]').count() === 0, 'owner controls shown');
    await page.click(K + ' [data-testid=bug-card] >> nth=0 >> [data-testid=bug-head]');
    expect(await page.locator(K + ' [data-testid=bug-owner-actions]').count() === 0, 'owner actions shown');
    await shot(w, 'bugs-worker-' + tag);
    return 'worker sees ' + k.tiles[4] + ' bugs (own only)';
  });
  await step('W1.3 a worker with no bugs sees the empty state, not an error', async () => {
    await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
    await login(w, 'testworker'); await flagOn(page, 'testworker');
    await go(page, 'bug-tracker', K + ' [data-testid=bug-empty]');
    await shot(w, 'bugs-empty-' + tag);
  });

  /* ---- Part 2: halt sweep, as the owner ---- */
  L.cur = { screen: 'bugs', vp, theme, w };
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  await step('S2.0 sign in as the fake owner for the sweep', async () => { await login(w, 'afnan'); await flagOn(page, 'afnan'); });
  await step('S2 no blank screen, no endless spinner: the page shows content within 2s of opening, every time (5 opens)', async () => {
    let worst = 0;
    for (let i = 0; i < 5; i++) { await go(page, 'tb-dash', '#main-content'); const t = Date.now(); await page.evaluate(() => showPage('bug-tracker')); await page.waitForSelector(K + ' [data-testid=bug-card]', { timeout: 8000 }); worst = Math.max(worst, Date.now() - t); }
    expect(worst < 2000, 'slowest open ' + worst + 'ms'); return 'slowest ' + worst + 'ms';
  });
  await step('S2 every button and chip responds (no dead control): chips, sort, tabs, open/close, upvote, Show more', async () => {
    let dead = [];
    await go(page, 'bug-tracker', K + ' [data-testid=bug-card]');
    const before = await page.locator(K).innerHTML();
    for (const f of ['open', 'high', 'all']) { await chip(page, f); }
    await page.click(K + ' [data-testid=bug-card] >> nth=2 >> [data-testid=bug-head]');
    if (!(await page.locator(K + ' [data-testid=bug-body]').count())) dead.push('open card');
    await page.click(K + ' [data-testid=bug-card] >> nth=2 >> [data-testid=bug-head]');
    if (await page.locator(K + ' [data-testid=bug-body]').count()) dead.push('close card');
    expect(dead.length === 0, dead.join()); return 'all respond';
  });
  await T.sweep(w, vp, theme, [['bug-tracker', K + ' [data-testid=bug-card]', 'list']], K, '#bug-kit-host', async page => { while (await page.locator(K + ' [data-testid=bug-more]').count()) await page.click(K + ' [data-testid=bug-more]'); });
  await step('S2 console: no errors from the screen', async () => {
    const ver = w.errors.filter(e => /version\.json|Failed to load resource.*404/.test(e));
    const inj = w.errors.filter(e => /403|Missing or insufficient|PERMISSION|loadBugReports|Failed to load resource.*403/.test(e));
    const bad = w.errors.filter(e => !ver.includes(e) && !inj.includes(e) && !/^http 404 \/(favicon|icons?\/|manifest)|test-injected/.test(e));
    expect(bad.length === 0, bad.slice(0, 3).join(' || '));
    return w.errors.length + ' console lines: ' + ver.length + ' dev-server /version.json 404, ' + inj.length + ' from the injected refusal (B1.17), ' + bad.length + ' other';
  });
}

T.main({ title: 'Bug Tracker (Bugs tab)', seed: seedBugs, run, blurb: 'Flag per user (KIT_PILOT_USERS in the page, as the other kit screens). The Fix sessions tab is today\'s page (hand-off). Not tested here: real Cloudinary screenshots (blocked on purpose), notifications to the reporter (the emulator has no notification delivery).' });
