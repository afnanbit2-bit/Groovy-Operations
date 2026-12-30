#!/usr/bin/env node
'use strict';
/* dev/emulator/postex-screen.js: the browser test of the new-look PostEx tab (Overview and Return rate), against the Firebase emulator with made-up parcels and every
   outside request blocked. Pipeline, COD and CPR have no mockup: they stay today's views, reached by hand-off, and this test checks only that hand-off and the way back.
     node dev/emulator/postex-screen.js [--shots DIR] [--results FILE] [--only 360-light]
   Counts are compared with today's own functions (_postexOverview, _postexCohorts) on the same data and with today's tab drawn with the flag off. Sync now: the
   background function URL is answered locally (202) and the request is counted; the real sync is never reached. Nothing is written to any collection (fingerprinted). */
const kitlib = require('./kit-lib');
const { seedCourier } = require('./courier-seed');
const T = kitlib.create({ shots: '/mnt/project-files/notes/postex-shots', results: '/mnt/project-files/notes/postex-test-results.md' });
const { step, expect, flagOn, flagOff, shot, login, themeOf, L } = T;
const K = '#postex-kit-host [data-testid=kit-postex]';
const openPx = async (page, tab, ready) => { await page.evaluate(t => { _postexTab = t; showFulfillTab('postex'); }, tab); await page.waitForSelector(ready, { timeout: 20000 }); };
const nums = (page, ids) => page.evaluate(i => i.map(x => (document.querySelector('[data-testid=' + x + '-n]') || { textContent: '?' }).textContent.trim()), ids);

async function run(w, vp, theme) {
  const { page } = w; const tag = vp + '-' + theme; L.cur = { screen: 'postex', vp, theme, w };
  const fp0 = await kitlib.fingerprint(['postex_orders', 'postex_sync_meta']);
  let syncHits = 0;
  await page.route('**/.netlify/functions/postex-sync-background', r => { syncHits++; return r.fulfill({ status: 202, body: '' }); });
  await step('P1.1 sign in as the fake owner', () => login(w, 'afnan'));
  await step('P1.2 theme is ' + theme, async () => expect((await themeOf(page)) === theme, await themeOf(page)));
  const old = {};
  await step('P1.3 today\'s PostEx tab (flag off): Overview counts and Return rate figures from today\'s own functions; today\'s DOM shows the same', async () => {
    await openPx(page, 'overview', '#fulfill-body .tab-btn');
    await page.waitForFunction(() => /total parcels/i.test(document.getElementById('fulfill-body').innerText), null, { timeout: 20000 });
    old.ov = await page.evaluate(() => { const s = _postexOverview(); return { total: s.total, delivered: s.delivered, returned: s.returned, transit: s.in_transit + s.pending, dispatched: s.dispatched, cod: s.codDelivered, flight: s.codInTransit }; });
    const dom = await page.evaluate(() => document.getElementById('fulfill-body').innerText.replace(/\s+/g, ' '));
    const fm = n => Number(n).toLocaleString('en-US');
    expect(dom.includes('Total parcels ' + fm(old.ov.total)) || dom.includes(fm(old.ov.total)), 'old DOM total');
    old.co = await page.evaluate(() => ['weekly', 'monthly'].map(p => _postexCohorts(p).map(c => [c.key, c.ship, c.delivered, c.returned, c.inTransit].join('|'))));
    expect(old.ov.total === 400 && old.co[0].length > 5, JSON.stringify(old.ov));
    return 'total ' + old.ov.total + ', delivered ' + old.ov.delivered + ', returned ' + old.ov.returned + ', weekly cohorts ' + old.co[0].length;
  });
  await shot(w, 'postex-old-' + tag);
  await flagOn(page, 'afnan');
  await step('P1.4 kit Overview: the four tiles and the COD figures equal today\'s', async () => {
    await openPx(page, 'overview', K + ' [data-testid=px-overview]');
    const n = await nums(page, ['px-t-total', 'px-t-delivered', 'px-t-transit', 'px-t-returned']);
    const f = x => Number(x.replace(/,/g, ''));
    expect(f(n[0]) === old.ov.total && f(n[1]) === old.ov.delivered && f(n[2]) === old.ov.transit && f(n[3]) === old.ov.returned, 'kit ' + n.join('/') + ' old ' + JSON.stringify(old.ov));
    const cod = await page.evaluate(() => ['px-cod-collected', 'px-cod-flight'].map(t => document.querySelector('[data-testid=' + t + '-n]').textContent.replace(/[^0-9]/g, '')));
    expect(Number(cod[0]) === Math.round(old.ov.cod) && Number(cod[1]) === Math.round(old.ov.flight), 'cod ' + cod.join('/') + ' old ' + old.ov.cod + '/' + old.ov.flight);
    return n.join(' / ');
  });
  await shot(w, 'postex-overview-' + tag);
  await step('P1.5 status rows: one per status that has parcels, counts equal today\'s', async () => {
    const rows = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid=px-status-row]')].map(r => [r.dataset.status, Number(r.querySelector('[data-testid=px-status-n]').textContent.replace(/,/g, ''))])));
    const want = await page.evaluate(() => { const s = _postexOverview(); return { delivered: s.delivered, inTransit: s.in_transit, pending: s.pending, returned: s.returned, cancelled: s.cancelled }; });
    for (const k of Object.keys(want)) if (want[k] > 0) expect(rows[k] === want[k], k + ' kit ' + rows[k] + ' old ' + want[k]);
    expect(Object.values(rows).reduce((a, b) => a + b, 0) === old.ov.total, 'sum of statuses is not the total');
    return JSON.stringify(rows);
  });
  await step('P1.6 a delivered parcel is never late: no "late" wording anywhere on the PostEx tab', async () => {
    const t = await page.locator(K).innerText(); expect(!/\blate\b|overdue/i.test(t), 'late wording found');
  });
  await step('P1.7 sync bar: shows last sync and parcel count; "Sync now" asks the background function once and shows "Syncing"', async () => {
    const txt = await page.locator(K + ' [data-testid=px-sync-text]').innerText(); expect(/400/.test(txt) && /ago|never/i.test(txt), txt);
    await page.click(K + ' [data-testid=px-sync-btn]'); await page.waitForTimeout(400);
    expect(syncHits === 1, 'sync requests ' + syncHits);
    await page.waitForSelector(K + ' [data-testid=px-sync-btn][disabled]', { timeout: 5000 });
    await shot(w, 'postex-syncing-' + tag);
    return txt;
  });
  await step('P1.8 Return rate: the figures and every cohort row equal today\'s (weekly, then monthly); rows come in parts of 25', async () => {
    await page.evaluate(() => { _postexSyncing = false; });
    await openPx(page, 'cohort', K + ' [data-testid=px-cohort]');
    for (const [i, p] of [[0, 'weekly'], [1, 'monthly']]) {
      if (i) { await page.click(K + ' [data-period=monthly]'); await page.waitForTimeout(80); }
      let g = 0; while (await page.locator(K + ' [data-testid=px-more]').count() && g++ < 10) await page.click(K + ' [data-testid=px-more]');
      const kit = await page.evaluate(() => [...document.querySelectorAll('[data-testid=px-cohort-row]')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent.trim())));
      expect(kit.length === old.co[i].length, p + ' rows kit ' + kit.length + ' old ' + old.co[i].length);
      const f = x => Number(String(x).replace(/,/g, ''));
      const oldRows = [...old.co[i]].reverse().map(s => s.split('|'));
      const bad = oldRows.findIndex((o, j) => !(f(kit[j][1]) === +o[1] && f(kit[j][2]) === +o[2] && f(kit[j][3]) === +o[3]));
      expect(bad < 0, p + ' row ' + bad + ' differs: kit ' + (kit[bad] || []).join('|') + ' old ' + oldRows[bad]);
    }
    await shot(w, 'postex-cohort-' + tag);
    const tr = await nums(page, ['px-c-ship', 'px-c-delivered', 'px-c-unresolved']);
    return 'monthly ' + old.co[1].length + ' rows; tiles ' + tr.join('/');
  });
  await step('P1.9 Return rate tiles (weekly): Dispatched, Delivered, Unresolved equal the sums of today\'s cohorts; the rate chip has a word as well as a colour', async () => {
    await page.click(K + ' [data-period=weekly]'); await page.waitForTimeout(80);
    const n = (await nums(page, ['px-c-ship', 'px-c-delivered', 'px-c-unresolved'])).map(x => Number(x.replace(/,/g, '')));
    const want = old.co[0].reduce((a, s) => { const p = s.split('|'); a[0] += +p[1]; a[1] += +p[2]; a[2] += +p[4]; return a; }, [0, 0, 0]);
    expect(n.join() === want.join(), 'kit ' + n + ' old ' + want);
    expect(/High|Watch|Healthy/.test(await page.locator(K + ' [data-testid=px-c-true]').innerText()), 'chip word');
  });
  await step('P1.10 Pipeline, COD and CPR: the tab bar hands over to today\'s view (no kit), and Overview comes back to the kit', async () => {
    for (const t of ['pipeline', 'cod', 'cpr']) {
      await page.click(K + ' [data-tab=' + t + ']'); await page.waitForTimeout(300);
      expect(await page.locator('#postex-kit-host').count() === 0 && (await page.locator('#fulfill-body').innerText()).length > 100, t + ' not today\'s view');
      await page.evaluate(() => { _postexTab = 'overview'; document.getElementById('fulfill-body').innerHTML = _renderPostexTab(); }); await page.waitForSelector(K + ' [data-testid=px-overview]');
    }
  });
  await step('P1.11 empty state: no parcels shows "no parcels" wording, not a blank page', async () => {
    const keep = await page.evaluate(() => { const k = postexOrders; postexOrders = []; _postexIdxCache = null; document.getElementById('fulfill-body').innerHTML = _renderPostexTab(); return k.length; });
    await page.waitForFunction(() => /no postex parcels|cannot read them yet/i.test(document.querySelector('#postex-kit-host').innerText), null, { timeout: 8000 });
    await shot(w, 'postex-empty-' + tag);
    await page.evaluate(() => { _postexLoading = null; postexOrdersLoaded = false; return loadPostexData().then(() => { document.getElementById('fulfill-body').innerHTML = _renderPostexTab(); }); });
    await page.waitForSelector(K + ' [data-testid=px-overview]'); expect(keep === 400, 'kept ' + keep);
  });
  await step('P1.12 error state: a refused read shows an error with Retry (not "no parcels"); Retry brings the parcels back', async () => {
    await page.evaluate(() => { window.__realGetDocs = window.getDocs; window.getDocs = (q, ...r) => { let p = ''; try { p = q._query.path.canonicalString(); } catch (e) { /* */ } if (/postex_orders/.test(p)) { const e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; return Promise.reject(e); } return window.__realGetDocs(q, ...r); }; postexOrdersLoaded = false; _postexLoading = null; _postexCache = null; });
    await page.evaluate(() => loadPostexData().then(() => { document.getElementById('fulfill-body').innerHTML = _renderPostexTab(); }));
    await page.waitForSelector(K + ' [data-testid=px-error]', { timeout: 15000 });
    expect(!/no postex parcels|cannot read them yet/i.test(await page.locator(K).innerText()), 'empty wording under an error');
    await shot(w, 'postex-error-' + tag);
    await page.evaluate(() => { window.getDocs = window.__realGetDocs; });
    await page.click(K + ' [data-testid=px-error] >> text=Try again'); await page.waitForSelector(K + ' [data-testid=px-overview]', { timeout: 20000 });
  });
  await step('P1.13 reload: the Overview opens again with the same total (read after the reload)', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'afnan' && !!document.getElementById('main-content'), null, { timeout: 25000 });
    await page.waitForTimeout(800); await flagOn(page, 'afnan');
    await openPx(page, 'overview', K + ' [data-testid=px-overview]');
    expect(Number((await nums(page, ['px-t-total']))[0].replace(/,/g, '')) === old.ov.total, 'total after reload');
  });
  await step('P1.14 flag off again: today\'s tab is back with the same total', async () => {
    await flagOff(page); await openPx(page, 'overview', '#fulfill-body .tab-btn');
    await page.waitForFunction(() => /total parcels/i.test(document.getElementById('fulfill-body').innerText));
    expect(await page.locator('#postex-kit-host').count() === 0, 'kit host with flag off');
    await flagOn(page, 'afnan');
  });
  await step('P1.15 nothing was written: parcels and sync meta are exactly as seeded', async () => {
    expect(fp0 === await kitlib.fingerprint(['postex_orders', 'postex_sync_meta']), 'collections changed');
  });
  await step('M1.1 a manager (arfat) sees the same Overview; a worker (abbas) gets today\'s restricted message', async () => {
    await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
    await login(w, 'arfat'); await flagOn(page, 'arfat');
    await openPx(page, 'overview', K + ' [data-testid=px-overview]');
    expect(Number((await nums(page, ['px-t-total']))[0].replace(/,/g, '')) === old.ov.total, 'manager total');
    await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
    await login(w, 'abbas'); await flagOn(page, 'abbas');
    await page.evaluate(() => showPage('fulfillment')); await page.waitForTimeout(1500);
    expect(/restricted to owners and managers/i.test(await page.locator('#main-content').innerText()) && await page.locator('#postex-kit-host').count() === 0, 'worker');
  });
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  await step('S2.0 sign in as the fake owner for the sweep', async () => { await login(w, 'afnan'); await flagOn(page, 'afnan'); });
  await step('S2 no blank screen, no endless spinner: Overview and Return rate show content within 2s of opening (5 rounds)', async () => {
    let worst = 0;
    for (let i = 0; i < 5; i++) for (const [tab, ready] of [['overview', K + ' [data-testid=px-overview]'], ['cohort', K + ' [data-testid=px-cohort]']]) {
      await page.evaluate(() => showPage('tb-dash')); await page.waitForTimeout(50);
      const t = Date.now(); await openPx(page, tab, ready); worst = Math.max(worst, Date.now() - t);
    }
    expect(worst < 2000, 'slowest ' + worst + 'ms'); return 'slowest ' + worst + 'ms';
  });
  const open = async (page, tab, ready) => { await openPx(page, tab, ready); };
  await T.sweep(w, vp, theme, [['overview', K + ' [data-testid=px-overview]', 'overview'], ['cohort', K + ' [data-testid=px-cohort]', 'return rate']], K, '#postex-kit-host',
    async page => { let g = 0; while (await page.locator(K + ' [data-testid=px-more]').count() && g++ < 10) await page.click(K + ' [data-testid=px-more]'); }, open);
  await step('S2 console: no errors from the screens', async () => {
    const bad = w.errors.filter(e => !/ERR_CONNECTION_REFUSED|ws:\/\/127\.0\.0\.1:9000|version\.json|Failed to load resource.*40[34]|Missing or insufficient|permission|postex load failed|^http 404/i.test(e));
    expect(bad.length === 0, bad.slice(0, 3).join(' || ')); return w.errors.length + ' console lines, ' + bad.length + ' other than the injected refusal, the worker\'s refused page and dev-server noise';
  });
}
T.main({ title: 'PostEx (Overview, Return rate)', seed: seedCourier, run, blurb: 'Flag per user. Pipeline, COD and CPR have no mockup and stay today\'s views (hand-off). The cohort chart is not in the new look (table only). Not tested: the real PostEx sync and its result (the function URL is answered locally with 202 and counted).' });
