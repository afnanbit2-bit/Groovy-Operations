#!/usr/bin/env node
'use strict';
/* dev/emulator/fix-round-shots.js: shots + measurements of the chosen/unchosen toggle states (Monitor presets, Order Lookup filters + tab bar,
   Profile appearance) and the 360px tab bar, EMULATOR only, outside requests blocked. Needs the emulator running and the kit built.
     node dev/emulator/fix-round-shots.js --out DIR --tag before|after [--json FILE] */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { launch } = require('./isolation');
const { start } = require('./serve');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const OUT = arg('out') || '/tmp/fix-shots', TAG = arg('tag') || 'after', JSONF = arg('json');
fs.mkdirSync(OUT, { recursive: true });
const PASSWORD = 'Zq7!Kv3#Lm9$Local';
const K = '[data-testid=kit-order-lookup]';
const measure = `(sels) => {
  const cv = document.createElement('canvas').getContext('2d');
  const rgb = c => { cv.clearRect(0,0,1,1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0,0,1,1); const d = cv.getImageData(0,0,1,1).data; return [d[0],d[1],d[2],d[3]/255]; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); }; return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2]); };
  const bgOf = el => { let stack = []; for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c[3] > 0) { stack.push(c); if (c[3] >= 0.999) break; } } let base = [255,255,255]; const root = rgb(getComputedStyle(document.body).backgroundColor); if (root[3] > 0) base = root; for (let i = stack.length - 1; i >= 0; i--) { const c = stack[i], a = c[3]; base = [c[0]*a+base[0]*(1-a), c[1]*a+base[1]*(1-a), c[2]*a+base[2]*(1-a)]; } return base; };
  const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05); };
  return sels.map(s => { const el = document.querySelector(s); if (!el) return { sel: s, missing: true }; const cs = getComputedStyle(el); const bg = bgOf(el); const fg = rgb(cs.color); const fgm = [fg[0]*fg[3]+bg[0]*(1-fg[3]), fg[1]*fg[3]+bg[1]*(1-fg[3]), fg[2]*fg[3]+bg[2]*(1-fg[3])]; return { sel: s, text: el.textContent.trim().slice(0,24), fg: fgm.map(Math.round).join(','), bg: bg.map(Math.round).join(','), contrast: +ratio(fgm, bg).toFixed(2), weight: cs.fontWeight, bgLum: +lum(bg).toFixed(3) }; });
}`;
async function main() {
  cp.spawnSync('node', [path.join(__dirname, 'seed.js'), '--small'], { stdio: 'ignore' });
  const srv = await start(8000), base = 'http://localhost:8000';
  const res = { tag: TAG, measures: {} };
  for (const vp of [360, 1280]) for (const theme of ['light', 'dark']) {
    const touch = vp === 360;
    const iso = await launch({ viewport: { width: vp, height: touch ? 740 : 800 }, contextOptions: touch ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {} });
    await iso.context.addInitScript(t => { try { localStorage.setItem('groovy-theme', t); } catch (e) { /* */ } }, theme);
    const page = await iso.context.newPage();
    await page.goto(base + '/?env=emulator', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#l-user', { state: 'visible', timeout: 20000 });
    await page.fill('#l-user', 'afnan'); await page.fill('#l-pass', PASSWORD); await page.click('#login-btn');
    await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'afnan' && !!document.getElementById('main-content'), null, { timeout: 25000 });
    await page.waitForTimeout(1200);
    await page.evaluate(() => { KIT_PILOT_USERS.push('afnan'); OLK_PILOT_USERS.push('afnan'); });
    await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' });
    const name = (s) => `${s}-${vp}-${theme}-${TAG}.png`;
    const key = `${vp}-${theme}`; res.measures[key] = {};
    const shotEl = async (sel, file) => { await page.mouse.move(0, 0); const el = page.locator(sel).first(); await el.scrollIntoViewIfNeeded(); await el.screenshot({ path: path.join(OUT, file) }); };
    // Monitor
    await page.evaluate(() => showPage('monitor')); await page.waitForSelector('[data-preset=today]', { timeout: 12000 });
    await page.click('[data-preset=today]'); await page.waitForTimeout(400);
    await shotEl('[data-preset=today] >> xpath=..', name('filter-monitor'));
    await page.mouse.move(0, 0); await page.waitForTimeout(150); res.measures[key].monitor = await page.evaluate(`(${measure})(['[data-preset=today]','[data-preset=week]','[data-preset=custom]'])`).catch(e => String(e));
    // Order Lookup
    await page.evaluate(() => showPage('order-lookup')); await page.waitForSelector(K, { timeout: 12000 });
    await page.click(K + ' [data-tab=late]');
    await page.waitForSelector(K + ' [data-filter=all]', { timeout: 60000 }).catch(() => {});
    if (await page.locator(K + ' [data-filter=all]').count()) {
      await shotEl(K + ' [role=group][aria-label=Filter]', name('filter-late'));
      res.measures[key].late = await page.evaluate(`(${measure})(['${K} [data-filter=all]','${K} [data-filter=held]'].concat(Array.from(document.querySelectorAll('${K} [data-filter]')).map(b => '${K} [data-filter=' + b.dataset.filter + ']').slice(1,2)))`);
    } else res.measures[key].late = 'no filter group (no late orders in small seed)';
    await page.click(K + ' [data-tab=late]'); await page.waitForTimeout(300);
    await shotEl(K + ' [role=tablist]', name('tabs-orderlookup'));
    const tl = await page.evaluate(() => { const t = document.querySelector('[data-testid=kit-order-lookup] [role=tablist]'); const d = document.documentElement; return { doc: d.scrollWidth - d.clientWidth, barScrollW: t.scrollWidth, barClientW: t.clientWidth, scrollLeft: t.scrollLeft, tabs: [...t.querySelectorAll('[role=tab]')].map(b => { const r = b.getBoundingClientRect(), tr = t.getBoundingClientRect(); return { n: b.textContent.trim(), left: Math.round(r.left - tr.left), right: Math.round(tr.right - r.right), scrollW: b.scrollWidth, clientW: b.clientWidth }; }) }; });
    res.measures[key].tabbar = tl;
    res.measures[key].tabs = await page.evaluate(`(${measure})(['${K} [data-tab=lookup]','${K} [data-tab=late]','${K} [data-tab=hold]'])`);
    res.measures[key].tabEach = {};
    for (const t of ['lookup', 'late', 'hold']) { await page.click(K + ' [data-tab=' + t + ']'); await page.waitForTimeout(250); res.measures[key].tabEach[t] = await page.evaluate(() => { const b = document.querySelector('[data-testid=kit-order-lookup] [role=tablist]'); const d = document.documentElement; return { barOverflow: b.scrollWidth - b.clientWidth, pageOverflow: d.scrollWidth - d.clientWidth, minRight: Math.min(...[...b.querySelectorAll('[role=tab]')].map(x => Math.round(b.getBoundingClientRect().right - x.getBoundingClientRect().right))) }; }); }
    await page.click(K + ' [data-tab=late]'); await page.waitForTimeout(250);
    // Profile
    await page.evaluate(() => showPage('profile')); await page.waitForSelector('[data-testid=theme-light]', { timeout: 12000 });
    await shotEl('[data-testid=theme-light] >> xpath=..', name('toggle-profile-appearance'));
    res.measures[key].profile = await page.evaluate(`(${measure})(['[data-testid=theme-light]','[data-testid=theme-dark]','[data-testid=theme-auto]'])`);
    res.measures[key].live = iso.report.liveAttempts.length; res.measures[key].outside = iso.report.attempts.length;
    await iso.close();
  }
  srv.close();
  if (JSONF) fs.writeFileSync(JSONF, JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 1));
}
main().catch(e => { console.error('ERROR', e); process.exit(1); });
