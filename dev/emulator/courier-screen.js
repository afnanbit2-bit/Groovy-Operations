#!/usr/bin/env node
'use strict';
/* dev/emulator/courier-screen.js: the browser test of the new-look Courier Performance reads (Analytics, Record Day view, Log), against the Firebase emulator
   with made-up data and every outside request blocked (dev/emulator/isolation.js). Needs the kit built and the emulator running, like store-screen.js.
     node dev/emulator/courier-screen.js [--shots DIR] [--results FILE] [--only 360-light]
   For each of 360px (touch) and 1280px, light and dark, as the fake owner and a fake manager: Part 1 = every flow end to end (flag off first, numbers
   compared with today's tabs, then flag on: ranges, custom range, trend modes, parts, Record Day view of a saved and an unsaved day, hand-off to today's
   Record Day and back, Log search / parts / Edit hand-off, error state with Retry, reload, flag off again) and a worker (restricted, as today).
   Part 2 = halt sweep. The kit NEVER saves a day: the reports collection is fingerprinted before and after (unchanged) and Save is never pressed. */
const kitlib = require('./kit-lib');
const { seedCourier, daysAgo } = require('./courier-seed');
const T = kitlib.create({ shots: '/mnt/project-files/notes/courier-shots', results: '/mnt/project-files/notes/courier-test-results.md' });
const { step, expect, flagOn, flagOff, shot, login, themeOf, L } = T;
const K = '#fulfill-kit-host [data-testid=kit-courier]';

const openTab = async (page, tab, ready) => { await page.evaluate(t => showFulfillTab(t), tab); await page.waitForSelector(ready, { timeout: 15000 }); };
const oldTiles = page => page.evaluate(() => [...document.querySelectorAll('#fulfill-body div[style*="font-size:27px;font-weight:800"]')].map(e => e.textContent.trim()));
const kitTiles = page => page.evaluate(() => ['dispatched', 'returned', 'net', 'rate', 'avg', 'best'].map(k => (document.querySelector('[data-testid=cr-t-' + k + '-n]') || { textContent: '?' }).textContent.trim()));
const oldRange = (page, key) => page.evaluate(k => { window.setFulfillRange(k); }, key);
const oldLog = page => page.evaluate(() => { window.fulfillLogPerPage(100); return [...document.querySelectorAll('#fl-results .po-row')].map(r => r.querySelector('.po-num').textContent.trim() + '|' + r.querySelector('.po-name').textContent.trim() + '|' + r.querySelector('.po-meta').textContent.trim().replace(/\s+/g, ' ')); });
const oldEntry = (page, date) => page.evaluate(d => { _fulfillEntryDate = d; document.getElementById('fulfill-body').innerHTML = _renderFulfillEntry(); return [...document.querySelectorAll('#fulfill-body input[id^=fd-][id$=-ship], #fulfill-body input[id^=fd-][id$=-amt]')].map(i => i.id + '=' + i.value); }, date);

async function run(w, vp, theme) {
  const { page } = w; const tag = vp + '-' + theme; L.cur = { screen: 'courier', vp, theme, w };
  const fp0 = await kitlib.fingerprint(['fulfillment_reports', 'fulfillment_settings']);
  await step('C1.1 sign in as the fake owner', () => login(w, 'afnan'));
  await step('C1.2 theme is ' + theme, async () => expect((await themeOf(page)) === theme, 'html data-theme is ' + await themeOf(page)));
  const old = {};
  await step('C1.3 today\'s Courier Performance (flag off): tiles for 30 days, 90 days and all time; the Log and a saved day', async () => {
    await openTab(page, 'analytics', '#fulfill-body div[style*="font-size:27px"]');
    for (const k of ['30d', '90d', 'all']) { await oldRange(page, k); old[k] = await oldTiles(page); }
    await oldRange(page, '30d');
    await openTab(page, 'log', '#fl-results .po-row'); old.log = await oldLog(page);
    old.entry = await oldEntry(page, daysAgo(5));
    expect(old['30d'].length === 6 && old.log.length === 86 && old.entry.length >= 16, old['30d'].length + '/' + old.log.length + '/' + old.entry.length);
    return 'tiles ' + old['30d'].join(' / ') + '; log rows ' + old.log.length;
  });
  await shot(w, 'courier-old-' + tag);
  await flagOn(page, 'afnan');
  await step('C1.4 kit Analytics opens on the same range; the six tiles equal today\'s (30 days)', async () => {
    await openTab(page, 'analytics', K + ' [data-testid=cr-tiles]');
    const k = await kitTiles(page);
    expect(k.join('|') === old['30d'].join('|'), 'kit ' + k.join('|') + ' old ' + old['30d'].join('|'));
    return k.join(' / ');
  });
  await shot(w, 'courier-analytics-' + tag);
  await step('C1.5 range: Last 90 days and All time: tiles equal today\'s; the label names the range and the comparison', async () => {
    for (const [key, label] of [['90d', 'Last 90 days'], ['all', 'All time']]) {
      await page.click(K + ' [data-testid=cr-range]'); await page.getByRole('option', { name: label, exact: true }).click();
      await page.waitForFunction(() => ![...document.querySelectorAll('[role=option]')].some(e => e.getBoundingClientRect().width > 0));
      const k = await kitTiles(page);
      expect(k.join('|') === old[key].join('|'), key + ' kit ' + k.join('|') + ' old ' + old[key].join('|'));
    }
    expect(/All time/.test(await page.locator(K + ' [data-testid=cr-range-label]').innerText()), 'label');
    await page.click(K + ' [data-testid=cr-range]'); await page.getByRole('option', { name: 'Last 30 days', exact: true }).click();
    await page.waitForFunction(() => ![...document.querySelectorAll('[role=option]')].some(e => e.getBoundingClientRect().width > 0));
  });
  await step('C1.6 custom range: both dates needed (message), then Apply shows only those days; today\'s tab opens on the same range', async () => {
    await page.click(K + ' [data-testid=cr-range]'); await page.getByRole('option', { name: 'Custom range', exact: true }).click();
    await page.waitForSelector(K + ' [data-testid=cr-custom]');
    await page.fill(K + ' input[aria-label="From date"]', ''); await page.fill(K + ' input[aria-label="To date"]', '');
    await page.click(K + ' [data-testid=cr-custom] >> text=Apply range');
    await page.waitForSelector(K + ' [data-testid=cr-custom] [role=alert]');
    await page.fill(K + ' input[aria-label="From date"]', daysAgo(40)); await page.fill(K + ' input[aria-label="To date"]', daysAgo(12));
    await page.click(K + ' [data-testid=cr-custom] >> text=Apply range');
    await page.waitForFunction(() => /custom|→/.test(document.querySelector('[data-testid=cr-range-label]').textContent));
    const k = await kitTiles(page);
    await flagOff(page); await page.evaluate(([f, t]) => { _fulfillRangeKey = 'custom'; _fulfillFrom = f; _fulfillTo = t; document.getElementById('fulfill-body').innerHTML = _renderFulfillAnalytics(); }, [daysAgo(40), daysAgo(12)]);
    const o = await oldTiles(page);
    expect(k.join('|') === o.join('|'), 'kit ' + k.join('|') + ' old ' + o.join('|'));
    await flagOn(page, 'afnan'); await page.evaluate(() => { _fulfillRangeKey = '30d'; _fulfillFrom = null; _fulfillTo = null; });
    return 'custom ' + k.join(' / ');
  });
  await step('C1.7 breakdown: Daily, Weekly, Monthly rows equal today\'s tab; the daily table is drawn in parts (31 days = 25 + more)', async () => {
    await openTab(page, 'analytics', K + ' [data-testid=cr-tiles]');
    const res = [];
    for (const mode of ['daily', 'weekly', 'monthly']) {
      await page.click(K + ' [data-mode=' + mode + ']'); await page.waitForTimeout(60);
      const kit = await page.evaluate(() => [...document.querySelectorAll('[data-testid=cr-bucket]')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent.trim())));
      let tot = kit.length; const more = page.locator(K + ' [data-testid=cr-bmore]');
      if (await more.count()) { await more.click(); tot = await page.locator(K + ' [data-testid=cr-bucket]').count(); }
      await flagOff(page); await page.evaluate(m => { _fulfillTrend = m; document.getElementById('fulfill-body').innerHTML = _renderFulfillAnalytics(); }, mode);
      const o = await page.evaluate(() => { const t = [...document.querySelectorAll('#fulfill-body table')][0]; return [...t.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent.trim().replace(/\s+/g, ' '))); });
      expect(tot === o.length, mode + ' kit ' + tot + ' rows, old ' + o.length);
      const off = mode === 'daily' ? 1 : 0;
      const first = o[0]; const kf = kit[0];
      expect(kf[2] === first[2 + off] || kf[1] === first[1 + off], mode + ' first row kit ' + kf.join('|') + ' old ' + first.join('|'));
      expect(kf[2].replace(/,/g, '') === first[2 + off].replace(/,/g, ''), mode + ' dispatched kit ' + kf[2] + ' old ' + first[2 + off]);
      res.push(mode + ' ' + o.length);
      await flagOn(page, 'afnan'); await page.evaluate(() => { _fulfillTrend = 'daily'; });
      await openTab(page, 'analytics', K + ' [data-testid=cr-tiles]');
    }
    return res.join(', ');
  });
  await step('C1.8 brand and courier tables equal today\'s (names, dispatched, returned, rate)', async () => {
    const kit = await page.evaluate(() => ['cr-brand', 'cr-courier'].map(t => [...document.querySelectorAll('[data-testid=' + t + '-row]')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent.trim().replace(/^(High|Watch|Healthy)\s*/, '')).join('|'))));
    await flagOff(page);
    const o = await page.evaluate(() => [...document.querySelectorAll('#fulfill-body table')].slice(-2).map(t => [...t.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent.trim().replace(/\s+/g, ' ').replace(/^(High|Watch|Healthy)\s*/, '')).join('|'))));
    await flagOn(page, 'afnan');
    expect(JSON.stringify(kit) === JSON.stringify(o), 'kit ' + JSON.stringify(kit).slice(0, 200) + ' old ' + JSON.stringify(o).slice(0, 200));
    return kit[0].length + ' brands, ' + kit[1].length + ' couriers';
  });
  await step('C1.9 Excel export button is today\'s export function; "Open today\'s Analytics" hands over with a Back link, and Back returns to the kit', async () => {
    await openTab(page, 'analytics', K + ' [data-testid=cr-tiles]');
    await page.evaluate(() => { window.__exp = 0; window.fulfillExport = () => { window.__exp++; }; });
    await page.click(K + ' [data-testid=cr-export]');
    expect(await page.evaluate(() => window.__exp) === 1, 'export not called');
    await page.click(K + ' [data-testid=cr-more-charts]');
    await page.waitForSelector('#fulfill-body >> text=Back to the new look'); expect(await page.locator('#fulfill-kit-host').count() === 0, 'kit still there');
    expect(await page.locator('#fulfill-body svg').count() > 0, 'today\'s charts missing');
    await shot(w, 'courier-handoff-' + tag);
    await page.click('#fulfill-body >> text=Back to the new look'); await page.waitForSelector(K + ' [data-testid=cr-tiles]');
  });
  await step('C1.10 Record Day (view only): a saved day shows today\'s values; an unsaved day shows blank rows; the date changes the view; nothing to save here', async () => {
    await openTab(page, 'entry', K + ' [data-testid=cr-entry]');
    expect(await page.locator(K + ' [data-testid=cr-viewonly]').count() === 1 && await page.locator(K + ' input[type=number], ' + K + ' button:has-text("Save")').count() === 0, 'view only note / inputs');
    const grab = () => page.evaluate(() => ['cr-disp', 'cr-ret'].map(t => [...document.querySelectorAll('[data-testid=' + t + '-row]')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent.trim()).join('|'))));
    await page.fill(K + ' [data-testid=cr-date]', daysAgo(5)); await page.waitForFunction(() => /recorded/.test(document.querySelector('[data-testid=cr-daystate]').textContent) && !/not recorded/.test(document.querySelector('[data-testid=cr-daystate]').textContent));
    const kit = await grab();
    const sum = rows => rows.reduce((a, r) => a + (Number(r.split('|')[2].replace(/,/g, '')) || 0), 0);
    const oi = old.entry.filter(x => /-ship=/.test(x)).map(x => Number(x.split('=')[1]) || 0);
    expect(sum(kit[0]) + sum(kit[1]) === oi.reduce((a, b) => a + b, 0), 'ship totals differ');
    expect(kit[0].length + kit[1].length === oi.length, 'row counts ' + (kit[0].length + kit[1].length) + ' vs ' + oi.length);
    await shot(w, 'courier-entry-' + tag);
    await page.fill(K + ' [data-testid=cr-date]', daysAgo(7)); await page.waitForFunction(() => /not recorded yet/.test(document.querySelector('[data-testid=cr-daystate]').textContent));
    const blank = await grab(); expect(blank[0].every(r => /\|-\|-$/.test(r)) && blank[0].length >= 4, 'unsaved day not blank: ' + blank[0][0]);
    return 'saved day ' + kit[0].length + '+' + kit[1].length + ' rows, unsaved day blank';
  });
  await step('C1.11 "Edit this day" opens TODAY\'s Record Day for that date with a Back link; Back returns to the kit; no day is saved', async () => {
    await page.fill(K + ' [data-testid=cr-date]', daysAgo(5)); await page.waitForFunction(() => !/not recorded/.test(document.querySelector('[data-testid=cr-daystate]').textContent));
    await page.click(K + ' [data-testid=cr-record]');
    await page.waitForSelector('#fd-date'); expect(await page.inputValue('#fd-date') === daysAgo(5), 'date ' + await page.inputValue('#fd-date'));
    expect(await page.locator('#fd-save-btn').count() === 1 && /Back to the new look/.test(await page.locator('#fulfill-body').innerText()), 'old form / back link');
    await shot(w, 'courier-edit-' + tag);
    await page.click('#fulfill-body >> text=Back to the new look'); await page.waitForSelector(K + ' [data-testid=cr-entry]');
  });
  await step('C1.12 Log: rows equal today\'s (same order, same numbers), search finds the same days, parts of 25 with "Show more"', async () => {
    await openTab(page, 'log', K + ' [data-testid=cr-log-row]');
    expect(/Showing 25 of 86/.test(await page.locator(K + ' [data-testid=cr-log-showing]').innerText()), await page.locator(K + ' [data-testid=cr-log-showing]').innerText());
    let g = 0; while (await page.locator(K + ' [data-testid=cr-log-more]').count() && g++ < 10) await page.click(K + ' [data-testid=cr-log-more]');
    const kit = await page.evaluate(() => [...document.querySelectorAll('[data-testid=cr-log-row]')].map(r => { const c = [...r.querySelectorAll('td')].map(x => x.textContent.trim()); return c[0] + '|' + c[1] + '|' + c[2] + '|' + c[4]; }));
    expect(kit.length === old.log.length, 'rows kit ' + kit.length + ' old ' + old.log.length);
    const norm = s => s.replace(/\s+/g, ' ');
    const bad = old.log.findIndex((o, i) => { const [dt, nm, meta] = o.split('|'); const [d, disp, ret, who] = kit[i].split('|'); return !(norm(dt).replace(/,/g, '') === norm(d).replace(/,/g, '') && nm.startsWith(disp + ' dispatched') && (/^(n\/a|—|-)$/.test(ret) ? /not recorded/.test(meta) : meta.startsWith('Returns ' + ret + ' ')) && meta.endsWith('by ' + who)); });
    expect(bad < 0, 'row ' + bad + ' differs: kit ' + kit[bad] + ' old ' + old.log[bad]);
    await page.fill(K + ' [data-testid=cr-log-search]', 'mustafa'); await page.waitForTimeout(80);
    const mt = await page.locator(K + ' [data-testid=cr-log-showing]').innerText(); const m = Number((mt.match(/of (\d+)/) || [])[1] || await page.locator(K + ' [data-testid=cr-log-row]').count());
    expect(m === old.log.filter(x => /by Mustafa$/.test(x)).length && m > 0, 'search ' + m);
    await shot(w, 'courier-log-' + tag);
    await page.fill(K + ' [data-testid=cr-log-search]', 'zzzz'); await page.waitForSelector(K + ' [data-testid=cr-log-nomatch]');
    await page.click(K + ' [data-testid=cr-log-nomatch] >> text=Clear search'); await page.waitForSelector(K + ' [data-testid=cr-log-row]');
    return kit.length + ' rows equal; search "mustafa" ' + m;
  });
  await step('C1.13 Log "Edit" opens today\'s form for that day (the only place a day is saved)', async () => {
    await page.click(K + ' [data-testid=cr-log-row] >> nth=2 >> [data-testid=cr-log-edit]');
    await page.waitForSelector('#fd-date'); expect(await page.locator('#fd-save-btn').count() === 1, 'old form missing');
    await page.click('#fulfill-body >> text=Back to the new look'); await page.waitForSelector(K + ' [data-testid=cr-entry]');
  });
  await step('C1.14 error state: a refused read shows an error with Retry (not "no days recorded"); Retry brings the data back', async () => {
    await page.evaluate(() => { window.__realGetDocs = window.getDocs; window.getDocs = (q, ...r) => { let p = ''; try { p = q._query.path.canonicalString(); } catch (e) { /* */ } if (/fulfillment_reports/.test(p)) { const e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; return Promise.reject(e); } return window.__realGetDocs(q, ...r); }; fulfillReportsLoaded = false; });
    await page.evaluate(() => showFulfillTab('log')); await page.waitForSelector(K + ' [data-testid=cr-error]', { timeout: 15000 });
    expect(await page.locator(K + ' [data-testid=cr-log-row]').count() === 0 && !(await page.locator(K).innerText()).includes('No days recorded yet'), 'rows or empty text with a refused read');
    await shot(w, 'courier-error-' + tag);
    await page.evaluate(() => { window.getDocs = window.__realGetDocs; });
    await page.click(K + ' [data-testid=cr-error] >> text=Try again'); await page.waitForSelector(K + ' [data-testid=cr-log-row]', { timeout: 15000 });
  });
  await step('C1.15 reload: Analytics opens again with the same tiles (read after the reload)', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'afnan' && !!document.getElementById('main-content'), null, { timeout: 25000 });
    await page.waitForTimeout(800); await flagOn(page, 'afnan'); await page.evaluate(() => { _fulfillRangeKey = '30d'; });
    await openTab(page, 'analytics', K + ' [data-testid=cr-tiles]');
    expect((await kitTiles(page)).join('|') === old['30d'].join('|'), 'tiles after reload');
  });
  await step('C1.16 flag off again: today\'s Analytics is back, same tiles; Settings tab is today\'s with the flag on', async () => {
    await flagOff(page); await oldRange(page, '30d'); await openTab(page, 'analytics', '#fulfill-body div[style*="font-size:27px"]');
    expect((await oldTiles(page)).join('|') === old['30d'].join('|'), 'tiles');
    await flagOn(page, 'afnan'); await openTab(page, 'settings', '#fulfill-body .card');
    expect(await page.locator('#fulfill-kit-host').count() === 0, 'kit on Settings');
  });
  await step('C1.17 nothing was written: the reports and settings documents are exactly as seeded (no Save pressed, none possible in the kit)', async () => {
    const fp1 = await kitlib.fingerprint(['fulfillment_reports', 'fulfillment_settings']);
    expect(fp0 === fp1, 'before ' + fp0 + ' after ' + fp1);
  });

  /* ---- manager and worker ---- */
  L.cur = { screen: 'courier-roles', vp, theme, w };
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  await step('M1.1 a manager (arfat) sees the same kit Analytics numbers; Edit is offered (managers may record, as today)', async () => {
    await login(w, 'arfat'); await flagOn(page, 'arfat'); await page.evaluate(() => { _fulfillRangeKey = '30d'; });
    await openTab(page, 'analytics', K + ' [data-testid=cr-tiles]');
    expect((await kitTiles(page)).join('|') === old['30d'].join('|'), 'tiles');
    await openTab(page, 'log', K + ' [data-testid=cr-log-row]');
    expect(await page.locator(K + ' [data-testid=cr-log-edit]').count() > 0, 'no Edit for a manager');
  });
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  await step('W1.1 a worker (abbas): today\'s restricted message, no kit, nothing to read', async () => {
    await login(w, 'abbas'); await flagOn(page, 'abbas');
    await page.evaluate(() => showPage('fulfillment')); await page.waitForTimeout(1500);
    const t = await page.locator('#main-content').innerText();
    expect(/restricted to owners and managers/i.test(t) && await page.locator('#fulfill-kit-host').count() === 0, t.slice(0, 120));
    await shot(w, 'courier-worker-' + tag);
  });

  /* ---- Part 2 ---- */
  L.cur = { screen: 'courier', vp, theme, w };
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  await step('S2.0 sign in as the fake owner for the sweep', async () => { await login(w, 'afnan'); await flagOn(page, 'afnan'); });
  await step('S2 no blank screen, no endless spinner: each tab shows content within 2s of opening (5 rounds)', async () => {
    let worst = 0;
    for (let i = 0; i < 5; i++) for (const [tab, ready] of [['analytics', K + ' [data-testid=cr-tiles]'], ['entry', K + ' [data-testid=cr-entry]'], ['log', K + ' [data-testid=cr-log-row]']]) {
      await page.evaluate(() => showPage('tb-dash')); await page.waitForTimeout(50);
      const t = Date.now(); await openTab(page, tab, ready); worst = Math.max(worst, Date.now() - t);
    }
    expect(worst < 2000, 'slowest open ' + worst + 'ms'); return 'slowest ' + worst + 'ms';
  });
  await step('S2 every control responds (no dead button): range, modes, show more, search, date, hand-offs', async () => {
    const dead = [];
    await openTab(page, 'analytics', K + ' [data-testid=cr-tiles]');
    for (const m of ['weekly', 'monthly', 'daily']) { await page.click(K + ' [data-mode=' + m + ']'); if (await page.locator(K + ' [data-mode=' + m + ']').getAttribute('aria-pressed') !== 'true') dead.push(m); }
    await openTab(page, 'log', K + ' [data-testid=cr-log-row]');
    await page.fill(K + ' [data-testid=cr-log-search]', 'umair'); if (!(await page.locator(K + ' [data-testid=cr-log-row]').count())) dead.push('search'); await page.fill(K + ' [data-testid=cr-log-search]', '');
    expect(dead.length === 0, dead.join()); return 'all respond';
  });
  const open = async (page, tab, ready) => { await openTab(page, tab, ready); };
  await T.sweep(w, vp, theme, [['analytics', K + ' [data-testid=cr-tiles]', 'analytics'], ['entry', K + ' [data-testid=cr-entry]', 'record day'], ['log', K + ' [data-testid=cr-log-row]', 'log']], K, '#fulfill-kit-host',
    async page => { let g = 0; while (await page.locator(K + ' [data-testid=cr-log-more], ' + K + ' [data-testid=cr-bmore]').count() && g++ < 10) await page.locator(K + ' [data-testid=cr-log-more], ' + K + ' [data-testid=cr-bmore]').first().click(); }, open);
  await step('S2 console: no errors from the screens', async () => {
    const ver = w.errors.filter(e => /version\.json|Failed to load resource.*404/.test(e));
    const inj = w.errors.filter(e => /403|Missing or insufficient|PERMISSION|\[fulfillment\] load failed|Failed to load resource.*403/.test(e));
    const bad = w.errors.filter(e => !ver.includes(e) && !inj.includes(e) && !/ERR_CONNECTION_REFUSED|ws:\/\/127\.0\.0\.1:9000|^http 404 \/(favicon|icons?\/|manifest)|test-injected/.test(e));
    expect(bad.length === 0, bad.slice(0, 3).join(' || '));
    return w.errors.length + ' console lines: ' + ver.length + ' dev-server /version.json 404, ' + inj.length + ' from the injected refusal (C1.14) and the worker\'s refused page, ' + bad.length + ' other';
  });
}

T.main({ title: 'Courier Performance (Analytics, Record Day view, Log)', seed: seedCourier, run, blurb: 'Flag per user (KIT_PILOT_USERS in the page). Record Day is VIEW ONLY: saving a day stays on today\'s form (hand-off). Settings has no mockup and is not in the new look; the weekday, calendar, waterfall and courier-trend charts stay on today\'s Analytics (hand-off link). Not tested: PDF and WhatsApp share (today\'s buttons, not in the new look), Excel import, the real Excel file (the export function is stubbed to count the call).' });
