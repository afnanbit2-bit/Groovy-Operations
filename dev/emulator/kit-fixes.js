#!/usr/bin/env node
'use strict';
/* dev/emulator/kit-fixes.js: browser test of the two kit fixes (popups without a container, legacy heading rules), on the five screens plus Store.
     node dev/emulator/kit-fixes.js [--no-fix-check]
   (b) Injects a legacy-style bare heading rule (red, capitals, wide letter-spacing, the kind the old app's CSS could carry) into the page and reads the
       computed style of every kit heading that does not ask for capitals itself: it must be unchanged by the rule. Fails on a kit built without the reset.
   (a) A popup (Select, menu) opens on the screens that have one. The no-container case itself is covered by tests/kit-popups.test.js (source guard).
   EMULATOR only, every outside request blocked (dev/emulator/isolation.js). Needs the emulator running + seeded, kit built. */
const path = require('path');
const cp = require('child_process');
const { launch } = require('./isolation');
const { start } = require('./serve');
const PASSWORD = 'Zq7!Kv3#Lm9$Local';
const SCREENS = [['profile', '#profile-kit-host', null], ['activity', '#activity-kit-host', null], ['users', '#users-kit-host', null], ['monitor', '#monitor-kit-host', null],
  ['order-lookup', '#olk-kit-host', null], ['store-dashboard', '#store-kit-host', null], ['store-inventory', '#store-kit-host', '[data-testid=store-inv-sort]']];
(async () => {
  const srv = await start(0); const base = 'http://localhost:' + srv.address().port;
  cp.spawnSync('node', [path.join(__dirname, 'seed.js'), '--small'], { stdio: 'ignore' });
  const iso = await launch({ viewport: { width: 1280, height: 800 } });
  const page = await iso.context.newPage();
  let fail = 0; const out = (ok, m) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + m); };
  await page.goto(base + '/?env=emulator', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#l-user', { state: 'visible', timeout: 20000 });
  await page.fill('#l-user', 'afnan'); await page.fill('#l-pass', PASSWORD); await page.click('#login-btn');
  await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'afnan' && !!document.getElementById('main-content'), null, { timeout: 25000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { KIT_PILOT_USERS.push('afnan'); if (typeof OLK_PILOT_USERS !== 'undefined') OLK_PILOT_USERS.push('afnan'); });
  await page.addStyleTag({ content: 'h1,h2,h3,h4,h5,h6{color:rgb(221,0,0);text-transform:uppercase;letter-spacing:.3em}' });   // the legacy-style rule
  let total = 0;
  for (const [id, host, popup] of SCREENS) {
    await page.evaluate(i => showPage(i), id);
    await page.waitForSelector(host + ' .grvy-kit, ' + host + '.grvy-kit', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(700);
    const r = await page.evaluate(h => {
      const root = document.querySelector(h);
      const hs = [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')];
      const bad = hs.filter(e => {
        const cs = getComputedStyle(e);
        const asksCaps = /\buppercase\b/.test(e.className) || (e.closest('[class*=uppercase]') && /\buppercase\b/.test(e.closest('[class*=uppercase]').className));
        return cs.color === 'rgb(221, 0, 0)' || (!asksCaps && cs.textTransform === 'uppercase') || cs.letterSpacing === '4.5px' || /^(4\.5|5\.4|6)px$/.test(cs.letterSpacing);
      }).map(e => e.tagName + ':' + e.textContent.trim().slice(0, 20));
      return { n: hs.length, bad };
    }, host);
    total += r.n;
    out(r.bad.length === 0, '(b) ' + id + ': ' + r.n + ' kit headings, ' + r.bad.length + ' hit by the legacy heading rule' + (r.bad.length ? ' [' + r.bad.slice(0, 3).join(', ') + ']' : ''));
    if (popup) {
      await page.click(host + ' ' + popup);
      const open = await page.waitForSelector(host + ' [data-slot=select-content]', { timeout: 4000 }).then(() => true).catch(() => false);
      out(open, '(a) ' + id + ': the sort select opens inside the kit host');
      await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    }
  }
  out(total >= 20, 'the screens had ' + total + ' kit headings in all (test is not empty)');
  const live = iso.report.liveAttempts; out(live.length === 0, 'isolation: outside requests that reached a live address: ' + live.length);
  await iso.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
