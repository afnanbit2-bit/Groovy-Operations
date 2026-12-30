#!/usr/bin/env node
'use strict';
/* dev/emulator/hub-screen.js: the browser test of Hub phase 0 (the full-height chat) inside the REAL old-app page shell, against the Firebase
   emulator with made-up data and every outside request blocked (dev/emulator/isolation.js). Needs: node dev/emulator/start.js running and the
   kit built (cd ui-kit && npm ci && npm run build).
     node dev/emulator/hub-screen.js [--shots DIR] [--only 360-light]
   For 1280x800, 1280x720 and 360x740 (touch), light and dark, as the fake owner `afnan`: the page does not scroll, the Hub fills the window under
   the top bar, the message area scrolls on its own, the composer is fully visible, jump to latest, typing + Enter sends and groups, Shift+Enter,
   the phone-number warning, the "3 new messages" line, phone: list first, then a full-screen thread, back arrow, bottom bar not over the composer,
   dialogs and sheets stay inside the Hub, keyboard focus visible, no console errors, no horizontal overflow, leaving the page undoes the layout.
   The flags are switched on from the test (KIT_PILOT_USERS and HUB_PILOT_USERS .push in the page); no repo file is edited for it. */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const enforce = require('./hub-enforce');
const { launch } = require('./isolation');
const { start } = require('./serve');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const SHOTS = arg('shots') || '/mnt/project-files/hub-build/proof';
const TODAY_SHOTS = arg('today-shots') || '/mnt/project-files/hub-build/proof-today';
const ONLY = arg('only');
const PASSWORD = 'Zq7!Kv3#Lm9$Local';
fs.mkdirSync(SHOTS, { recursive: true }); fs.mkdirSync(TODAY_SHOTS, { recursive: true });

const rows = []; let cur = {};
async function step(name, fn) {
  let ok = true, note = '';
  try { const r = await fn(); if (typeof r === 'string') note = r; if (r === false) ok = false; } catch (e) { ok = false; note = String(e.message || e).split('\n').slice(0, 2).join(' ').slice(0, 300); }
  rows.push(Object.assign({}, cur, { name, ok, note }));
  console.log((ok ? 'PASS ' : 'FAIL ') + cur.vp + ' ' + cur.theme + ' | ' + name + (note ? ' | ' + note : ''));
}
const expect = (c, m) => { if (!c) throw new Error(m); };
const near = (a, b, t) => Math.abs(a - b) <= (t === undefined ? 1.5 : t);

async function world(vp, h, theme) {
  const touch = vp === 360;
  const iso = await launch({ viewport: { width: vp, height: h }, contextOptions: touch ? { hasTouch: true, isMobile: true, deviceScaleFactor: 1 } : { deviceScaleFactor: 1 } });
  await iso.context.addInitScript(t => { try { localStorage.setItem('groovy-theme', t); } catch (e) { /* */ } }, theme);
  const page = await iso.context.newPage();
  const w = { iso, page, errors: [], base: null, touch };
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
const rect = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; }, sel);
const shot = async (w, name) => { await w.page.mouse.move(w.touch ? 0 : 640, w.touch ? 0 : 5); await w.page.waitForTimeout(250); await w.page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const docScroll = page => page.evaluate(() => ({ sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight, sy: window.scrollY, bsh: document.body.scrollHeight, ih: window.innerHeight, sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
const sc = page => page.evaluate(() => { const e = document.querySelector('[data-testid=hub-scroll]'); return e ? { top: e.scrollTop, h: e.scrollHeight, c: e.clientHeight } : null; });
const textareaSel = 'textarea[aria-label^="Message"]';
const mineItems = page => page.evaluate(() => Array.from(document.querySelectorAll('[data-slot=message-scroller-item][data-mine=true]')).map(e => ({ first: e.dataset.first, last: e.dataset.last, text: e.textContent.slice(0, 40) })));
async function hostOverflow(page) {
  return page.evaluate(() => { const h = document.getElementById('hub-host'); const hr = h.getBoundingClientRect(); let worst = 0;
    h.querySelectorAll('*').forEach(e => { const r = e.getBoundingClientRect(); if (r.width && r.right - hr.right > worst && getComputedStyle(e).position !== 'absolute') worst = r.right - hr.right; }); return { worst, doc: document.documentElement.scrollWidth - window.innerWidth }; });
}

async function run(w, vp, h, theme) {
  const { page } = w; const phone = vp === 360;
  cur = { vp: vp + 'x' + h, theme };
  const tag = vp + 'x' + h + '-' + theme;
  await login(w, 'afnan');
  await step('flags are empty in the repo (nobody sees Hub), page shows the fallback message', async () => {
    const r = await page.evaluate(() => { const before = { hub: HUB_PILOT_USERS.length, kit: KIT_PILOT_USERS.length }; showPage('hub'); return { before, txt: document.getElementById('main-content').textContent.trim(), host: !!document.getElementById('hub-host') }; });
    expect(r.before.hub === 0 && r.before.kit === 0, 'lists not empty ' + JSON.stringify(r.before));
    expect(!r.host && /not available/.test(r.txt), JSON.stringify(r));
  });
  // phase 0 test of the SAMPLE data: no live backend (the live-data screen is tested by dev/emulator/hub-live.js)
  await page.evaluate(() => { window.__hubdbSdkKept = window.hubdbSdk; window.hubdbSdk = null; HUB_PILOT_USERS.push('afnan'); KIT_PILOT_USERS.push('afnan'); showPage('hub'); });
  await page.waitForSelector('[data-hub-shell]', { timeout: 15000 });
  await page.waitForTimeout(800);
  await shot(w, 'hub-' + tag + '-1-open');

  await step('the old page does not scroll', async () => { const d = await docScroll(page); const ov = await page.evaluate(() => ({ html: getComputedStyle(document.documentElement).overflowY, body: getComputedStyle(document.body).overflowY, tall: Array.from(document.body.querySelectorAll('*')).filter(e => e.getBoundingClientRect().bottom > window.innerHeight + 2 && !document.getElementById('hub-host').contains(e) && getComputedStyle(e).position !== 'fixed').slice(0, 4).map(e => e.tagName + '#' + e.id + '.' + String(e.className).slice(0, 30) + ' ' + Math.round(e.getBoundingClientRect().bottom)) }));
    expect(d.sy === 0 && ov.html === 'hidden', JSON.stringify({ d, ov })); return JSON.stringify({ d, ov }); });
  await step('Hub fills from just under the top bar to the window bottom' + (phone ? ' (above the bottom bar)' : ''), async () => {
    const tb = await rect(page, '#scr-app .topbar'), hb = await rect(page, '#hub-host'), nav = await rect(page, '#mob-nav'), sb = await rect(page, '#sidebar');
    expect(near(hb.top, tb.bottom), 'top ' + hb.top + ' vs topbar bottom ' + tb.bottom);
    if (phone) { expect(nav && nav.height > 20, 'bottom bar not shown'); expect(near(hb.bottom, nav.top), 'bottom ' + hb.bottom + ' vs nav top ' + nav.top); expect(near(hb.left, 0) && near(hb.right, vp), 'width'); }
    else { expect(near(hb.bottom, h), 'bottom ' + hb.bottom + ' vs ' + h); expect(near(hb.left, sb.right, 2), 'left ' + hb.left + ' vs sidebar right ' + sb.right); }
    return 'topbar ' + Math.round(tb.bottom) + ', host ' + Math.round(hb.top) + '..' + Math.round(hb.bottom) + (phone ? ', nav top ' + Math.round(nav.top) : '');
  });
  await step('top bar is not covered by the Hub', async () => { const ok = await page.evaluate(() => { const e = document.elementFromPoint(window.innerWidth / 2, 20); return !!e.closest('.topbar'); }); expect(ok, 'something covers the top bar'); });


  /* ---- Today: the page Hub opens on ---- */
  const T = sel => page.locator('[data-testid=hub-today] ' + sel);
  const tops = () => page.evaluate(() => Object.fromEntries(['hub-greeting', 'hub-presence', 'hub-headline', 'hub-cols', 'hub-wins', 'hub-needs', 'hub-cards'].map(id => [id, Math.round(document.querySelector('[data-testid=' + id + ']').getBoundingClientRect().top + document.querySelector('[data-testid=hub-today-scroll]').scrollTop)])));
  await step('Hub opens on Today: Today tab selected, Groups not shown', async () => {
    const r = await page.evaluate(() => ({ today: document.getElementById('hub-tab-today').getAttribute('aria-selected'), groups: document.getElementById('hub-tab-groups').getAttribute('aria-selected'), view: document.querySelector('[data-hub-shell]').dataset.view, chat: !!document.querySelector('[data-hub]') && document.querySelector('[data-testid=hub-layer-groups]').offsetParent !== null && getComputedStyle(document.querySelector('[data-testid=hub-layer-groups]')).visibility !== 'hidden', tabs: Array.from(document.querySelectorAll('[role=tab]')).map(e => e.firstChild.textContent) }));   // Groups stays mounted but hidden on Today; its unread badge is a second child
    expect(r.today === 'true' && r.groups === 'false' && r.view === 'today' && !r.chat && r.tabs.join() === 'Today,Groups', JSON.stringify(r)); return r.tabs.join(' | ');
  });
  await step('Today: greeting with the name, six faces and "6 here now"', async () => {
    const g = (await page.textContent('[data-testid=hub-greeting]')).trim(); const p = await page.evaluate(() => ({ t: document.querySelector('[data-testid=hub-presence]').textContent.trim(), faces: document.querySelectorAll('[data-testid=hub-presence] .-space-x-1\\.5 > span').length }));
    expect(g === 'Good afternoon, Afnan' && /6 here now/.test(p.t) && p.faces === 6, JSON.stringify({ g, p })); return g + ' | ' + p.t;
  });
  await step('Today (sample orders, owner): the headline is the dark block, "N orders due today, not booked yet." and "M are waiting on a customer.", no suggestion label, no remove button', async () => {
    const r = await page.evaluate(() => { const e = document.querySelector('[data-testid=hub-headline]'); return { h1: e.querySelector('[data-testid=hub-h1]').textContent, h2: e.querySelector('[data-testid=hub-h2]').textContent, date: e.querySelector('p').textContent, accent: getComputedStyle(e.querySelector('.hub-a-on-dark')).color, bg: getComputedStyle(e).backgroundColor, all: document.querySelector('[data-testid=hub-today]').textContent }; });
    expect(r.h1 === '3 orders due today, not booked yet.' && r.h2 === '2 are waiting on a customer.' && r.date === 'Mon 28 Dec, 15:41 Karachi' && !/uggest|Remove/i.test(r.all), JSON.stringify(r)); return r.h1 + ' ' + r.h2 + ' | ' + r.accent + ' on ' + r.bg;
  });
  await step('Today: the sample is labelled, the refresh note is said once, no old-tool line, one quiet packing note', async () => {
    const r = await page.evaluate(() => { const t = document.querySelector('[data-testid=hub-today]').textContent; return { tag: (document.querySelector('[data-testid=hub-sample-tag]') || {}).textContent, refresh: (t.match(/Refreshes about every 4 hours/g) || []).length, tu: /Trade Unleashed/.test(t), pack: /Packing steps arrive when a live packing feed exists\./.test(t) }; });
    expect(r.tag === 'Sample orders' && r.refresh === 1 && !r.tu && r.pack, JSON.stringify(r));
  });
  await step('Today: the order is greeting, headline, three columns, good things, needs your yes, cards for you', async () => {
    const t = await tops(); const keys = ['hub-greeting', 'hub-headline', 'hub-cols', 'hub-wins', 'hub-needs'];
    expect(keys.every((k, i) => i === 0 || t[k] > t[keys[i - 1]]) && t['hub-cards'] >= t['hub-needs'], JSON.stringify(t)); return JSON.stringify(t);
  });
  await step('Today: three columns (Waiting to go out 7, On hold 3, With the courier 3, and under it 1 booked and 1 with Bridge) with their counts, "Updated 12:20" / "Updated 12:05", due-today orders first with a yellow chip', async () => {
    const r = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid=hub-cols] > section')).map(c => ({ k: c.dataset.testid, title: c.querySelector('h4').textContent, n: c.querySelector('[data-testid=hub-col-count]').textContent, upd: c.querySelector('[data-testid=hub-col-updated]').textContent.trim(), order: Array.from(c.querySelectorAll('[data-order]')).map(o => o.dataset.order), chips: Array.from(c.querySelectorAll('[data-order]')).map(o => (o.querySelector('[data-status]') || {}).textContent || ''), art: c.querySelectorAll('svg[role=img]').length })));
    expect(r.map(x => x.title).join('|') === 'Waiting to go out|On hold|With the courier' && r.map(x => x.n).join() === '7,3,3', JSON.stringify(r));
    const g = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid=hub-col-courier] [data-testid=hub-group-toggle]')).map(e => e.innerText.replace(/\s+/g, ' ')));
    expect(g.join('|') === 'Booked, not picked up yet 1|Bridge, status not tracked here 1', JSON.stringify(g));
    const old = await page.textContent('[data-testid=hub-older]'); expect(old === 'At least 12 older orders are still open in Shopify. They are not in these columns.', old);
    expect(r.map(x => x.upd).join('|') === 'Updated 12:20|Updated 12:20|Updated 12:05', JSON.stringify(r.map(x => x.upd)));
    const w = r[0]; expect(w.order.slice(0, 3).join() === '48213,48190,48133' && w.chips.slice(0, 3).join() === 'Due today,Due today,Past ideal time', JSON.stringify(w));
    expect(r[1].order[0] === '48151' && r[1].chips[0] === 'Due today', JSON.stringify(r[1])); expect(r.every(x => x.art >= x.order.length), 'tiles missing');
    return r.map(x => x.n + ' ' + x.upd + ' ' + x.order.slice(0, 3).join('/')).join(' | ');
  });
  await step('Today: the quiet fourth line "2 orders are waiting for a bank payment" and its list (no column)', async () => {
    const t = (await page.textContent('[data-testid=hub-bank]')).trim(); expect(t === '2 orders are waiting for a bank payment', t);
    await (phone ? page.tap('[data-testid=hub-bank]') : page.click('[data-testid=hub-bank]'));
    await page.waitForSelector('[data-testid=hub-bank-list]', { timeout: 3000 });
    const l = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid=hub-bank-list] [data-order]')).map(e => e.dataset.order + ' ' + e.textContent));
    expect(l.length === 2 && l.every(x => /Payment pending/.test(x)), JSON.stringify(l)); await shot(w, 'hub-' + tag + '-today-bank');
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('[data-testid=hub-bank-list]'), null, { timeout: 3000 }); return l.join(' / ');
  });
  await step('Today: no overdue, late, escalate, enforce anywhere on the page', async () => { const t = await page.evaluate(() => document.querySelector('[data-testid=hub-today]').textContent); expect(!/\b(overdue|late|escalat\w*|enforce)\b/i.test(t), (t.match(/\b(overdue|late|escalat\w*|enforce)\b/i) || [])[0]); });
  await step('Today: no red anywhere (no element is painted in a red hue)', async () => {
    const bad = await page.evaluate(() => { const isRed = c => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c); if (!m) return false; const [r, g, b] = [+m[1], +m[2], +m[3]]; return r > 170 && g < 90 && b < 90; };
      return Array.from(document.querySelectorAll('[data-testid=hub-today] *')).filter(e => { const cs = getComputedStyle(e); return isRed(cs.color) || isRed(cs.backgroundColor) || isRed(cs.borderTopColor) && parseFloat(cs.borderTopWidth) > 0; }).slice(0, 3).map(e => e.tagName + '.' + String(e.className).slice(0, 40)); });
    expect(bad.length === 0, JSON.stringify(bad));
  });
  await step('Today: ' + (phone ? 'on a phone the three columns are a segmented control (one column at a time), the switch is the only control' : 'all three columns sit side by side on a desktop, no segmented control'), async () => {
    const r = await page.evaluate(() => { const seg = document.querySelector('[data-testid=hub-seg]'); const cols = Array.from(document.querySelectorAll('[data-testid=hub-cols] > section')); return { seg: !!seg && getComputedStyle(seg).display !== 'none', visible: cols.filter(c => c.getBoundingClientRect().width > 0 && getComputedStyle(c).display !== 'none').length, lefts: cols.filter(c => getComputedStyle(c).display !== 'none').map(c => Math.round(c.getBoundingClientRect().left)) }; });
    if (phone) {
      expect(r.seg && r.visible === 1, JSON.stringify(r));
      await page.tap('[data-seg=hold]'); await page.waitForTimeout(250);
      const v = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid=hub-cols] > section')).filter(c => getComputedStyle(c).display !== 'none').map(c => c.querySelector('h4').textContent)); expect(v.join() === 'On hold', JSON.stringify(v));
      await page.tap('[data-seg=wait]'); await page.waitForTimeout(200);
    } else expect(!r.seg && r.visible === 3 && r.lefts[0] < r.lefts[1] && r.lefts[1] < r.lefts[2], JSON.stringify(r)); return JSON.stringify(r);
  });
  await step('Today scrolls inside the Hub content area: the page, the top bar and the Today/Groups switch stay still', async () => {
    const sc0 = await page.evaluate(() => { const e = document.querySelector('[data-testid=hub-today-scroll]'); return { top: e.scrollTop, h: e.scrollHeight, c: e.clientHeight, ov: getComputedStyle(e).overflowY }; });
    expect(sc0.h > sc0.c + 100 && sc0.ov === 'auto', JSON.stringify(sc0));
    const tb0 = await rect(page, '#scr-app .topbar'), sw0 = await rect(page, '[role=tablist]');
    if (!phone) { const box = await rect(page, '[data-testid=hub-today-scroll]'); await page.mouse.move(box.left + box.width / 2, box.top + box.height / 2); await page.mouse.wheel(0, 700); } else await page.evaluate(() => { document.querySelector('[data-testid=hub-today-scroll]').scrollTop += 700; });
    await page.waitForTimeout(500);
    const sc1 = await page.evaluate(() => document.querySelector('[data-testid=hub-today-scroll]').scrollTop); const d = await docScroll(page); const tb1 = await rect(page, '#scr-app .topbar'), sw1 = await rect(page, '[role=tablist]');
    expect(sc1 > 300 && d.sy === 0 && near(tb0.top, tb1.top, 0.5) && near(sw0.top, sw1.top, 0.5), JSON.stringify({ sc1, d, sw0, sw1 }));
    await shot(w, 'hub-' + tag + '-today-scrolled');
    await page.evaluate(() => { document.querySelector('[data-testid=hub-today-scroll]').scrollTop = 0; });
    return 'scrollTop 0 -> ' + Math.round(sc1) + ' of ' + sc0.h;
  });
  await step('Today: tapping an order opens its sheet (side sheet on a desktop, full-width on a phone) with garments, payment, courier, timing, hold area and the order chat; Close closes it', async () => {
    await page.locator('[data-order="48190"]').first().scrollIntoViewIfNeeded(); await (phone ? page.tap('[data-order="48190"] button') : page.click('[data-order="48190"] button'));
    await page.waitForSelector('[data-testid=hub-sheet]', { timeout: 3000 }); await page.waitForTimeout(400);
    const r = await page.evaluate(() => { const e = document.querySelector('[data-testid=hub-sheet]'); const b = e.getBoundingClientRect(); return { title: e.querySelector('h2,[data-slot=sheet-title]') && e.querySelector('[data-slot=sheet-title]').textContent, pay: e.querySelector('[data-testid=hub-pay]').textContent, ship: e.querySelector('[data-testid=hub-ship]').textContent, timing: e.querySelector('[data-testid=hub-timing]').textContent, hold: e.querySelector('[data-testid=hub-hold-area]').textContent, thread: !!e.querySelector('[data-testid=hub-thread-input]'), w: Math.round(b.width), h: Math.round(b.height), l: Math.round(b.left) }; });
    expect(r.title === '#48190' && r.pay === 'Paid online' && /Not booked/.test(r.ship) && /^Due today/.test(r.timing) && /No reason added yet\. Umair or Mustafa can add one\./.test(r.hold) && r.thread, JSON.stringify(r));
    if (phone) expect(r.w >= vp - 2 && r.h >= h - 140, 'phone sheet is not full width/height ' + JSON.stringify(r)); else expect(r.w >= 400 && r.w <= 520 && r.l > vp / 2, 'desktop side sheet ' + JSON.stringify(r));
    await shot(w, 'hub-' + tag + '-today-sheet');
    await (phone ? page.tap('[data-testid=hub-sheet] button:has-text("Close")') : page.click('[data-testid=hub-sheet] button:has-text("Close")')); await page.waitForFunction(() => !document.querySelector('[data-testid=hub-sheet]'), null, { timeout: 3000 });
    return JSON.stringify({ w: r.w, h: r.h });
  });
  await step('Today (sample): an owner adds a reason from the sheet and the order moves to On hold; the quiet toast says so', async () => {
    await page.locator('[data-order="48177"]').first().scrollIntoViewIfNeeded(); await (phone ? page.tap('[data-order="48177"] button') : page.click('[data-order="48177"] button'));
    await page.waitForSelector('[data-testid=hub-add-reason]', { timeout: 3000 });
    await (phone ? page.tap('[data-testid=hub-add-reason]') : page.click('[data-testid=hub-add-reason]'));
    await page.waitForSelector('[data-testid=hub-reason-form]'); const save0 = await page.evaluate(() => document.querySelector('[data-testid=hub-save-reason]').disabled); expect(save0, 'save is enabled before a reason is picked');
    await (phone ? page.tap('label:has([data-reason="Waiting stock"])') : page.click('label:has([data-reason="Waiting stock"])'));
    await page.fill('[aria-label="Note"]', 'back Tuesday'); await (phone ? page.tap('[data-testid=hub-save-reason]') : page.click('[data-testid=hub-save-reason]'));
    await page.waitForFunction(() => document.querySelector('[data-testid=hub-hold-set]'), null, { timeout: 4000 });
    const h = await page.textContent('[data-testid=hub-hold-set]'); expect(/Waiting for stock/.test(h) && /back Tuesday/.test(h) && /set by Afnan/.test(h), h);
    await shot(w, 'hub-' + tag + '-today-sheet-reason');
    await (phone ? page.tap('[data-testid=hub-sheet] button:has-text("Close")') : page.click('[data-testid=hub-sheet] button:has-text("Close")')); await page.waitForFunction(() => !document.querySelector('[data-testid=hub-sheet]'), null, { timeout: 3000 });
    const c = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid=hub-cols] > section')).map(x => x.querySelector('[data-testid=hub-col-count]').textContent + ':' + !!x.querySelector('[data-order="48177"]')));
    expect(c.join() === '6:false,4:true,3:false', JSON.stringify(c)); return c.join(' ');
  });
  await step('Today (sample): the Viewing as switch (owners only) changes the headline and columns for Sami and Umair, and says it is a preview', async () => {
    const lab = await page.textContent('[data-testid=hub-viewas]'); expect(/Viewing as/.test(lab) && /Everything/.test(lab) && /Sami/.test(lab) && /Umair/.test(lab), lab);
    const tapv = v => phone ? page.tap('[data-view=' + v + ']') : page.click('[data-view=' + v + ']');
    await tapv('sami'); await page.waitForTimeout(300);
    const s1 = await page.evaluate(() => ({ h1: document.querySelector('[data-testid=hub-h1]').textContent, h2: document.querySelector('[data-testid=hub-h2]').textContent, cols: Array.from(document.querySelectorAll('[data-testid=hub-cols] > section h4')).map(e => e.textContent), rest: (document.querySelector('[data-testid=hub-rest]') || {}).textContent }));
    expect(s1.h1 === '3 orders are waiting on a customer.' && s1.cols.join() === 'Waiting on a customer' && /Umair has these\.$/.test(s1.rest), JSON.stringify(s1)); await shot(w, 'hub-' + tag + '-today-sami');
    await tapv('umair'); await page.waitForTimeout(300);
    const s2 = await page.evaluate(() => ({ h1: document.querySelector('[data-testid=hub-h1]').textContent, h2: document.querySelector('[data-testid=hub-h2]').textContent, cols: Array.from(document.querySelectorAll('[data-testid=hub-cols] > section h4')).map(e => e.textContent) }));
    expect(/to leave today\.$/.test(s2.h1) && s2.cols.join() === 'Has to leave,On hold,With the courier', JSON.stringify(s2)); await shot(w, 'hub-' + tag + '-today-umair');
    await tapv('all'); await page.waitForTimeout(300); return s1.h1 + ' | ' + s2.h1;
  });
  await step('Today: "Say thanks" and "High five" on a win show their toast and a small celebration', async () => {
    const wins = await page.evaluate(() => Array.from(document.querySelectorAll('[data-win]')).map(e => ({ k: e.dataset.win, b: Array.from(e.querySelectorAll('button')).map(b => b.textContent.trim()) })));
    expect(wins.length === 3 && wins.every(x => x.b.join() === 'Say thanks,High five'), JSON.stringify(wins));
    const tap = sel => phone ? page.tap(sel) : page.click(sel);
    await page.locator('[data-win=umair]').scrollIntoViewIfNeeded();
    await tap('[data-win=umair] button:has-text("High five")'); await page.waitForSelector('[data-testid=hub-toast]', { timeout: 2000 });
    const t1 = await page.textContent('[data-testid=hub-toast]'); const c1 = await page.locator('[data-testid=hub-confetti] i').count();
    expect(t1 === 'High five sent to Umair' && c1 > 5, JSON.stringify({ t1, c1 })); await shot(w, 'hub-' + tag + '-today-high-five');
    await page.waitForTimeout(2000);
    await tap('[data-win=haris] button:has-text("Say thanks")'); await page.waitForSelector('[data-testid=hub-toast]', { timeout: 2000 });
    const t2 = await page.textContent('[data-testid=hub-toast]'); expect(t2 === 'Thanks sent to Haris', t2);
    await page.waitForFunction(() => !document.querySelector('[data-testid=hub-confetti]'), null, { timeout: 4000 });
    return t1 + ' | ' + t2 + ' | ' + c1 + ' confetti pieces';
  });
  await step('Today: with reduced motion the thanks still toast but no confetti is drawn', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('[data-win=sami]').scrollIntoViewIfNeeded(); await (phone ? page.tap('[data-win=sami] button:has-text("High five")') : page.click('[data-win=sami] button:has-text("High five")'));
    await page.waitForSelector('[data-testid=hub-toast]', { timeout: 2000 }); const t = await page.textContent('[data-testid=hub-toast]'); const c = await page.locator('[data-testid=hub-confetti]').count();
    await page.emulateMedia({ reducedMotion: 'no-preference' }); expect(t === 'High five sent to Sami' && c === 0, JSON.stringify({ t, c }));
  });
  await step('Today: "Needs your yes" takes one answer, and "Cards for you" lists three cards', async () => {
    await page.locator('[data-testid=hub-needs]').scrollIntoViewIfNeeded();
    const dis = await page.evaluate(() => document.querySelector('[data-testid=hub-needs] button[type=submit]').disabled); expect(dis, 'send is enabled before choosing');
    await (phone ? page.tap('[data-testid=hub-needs] label:has-text("Yes, go ahead")') : page.click('[data-testid=hub-needs] label:has-text("Yes, go ahead")'));
    await (phone ? page.tap('[data-testid=hub-needs] button[type=submit]') : page.click('[data-testid=hub-needs] button[type=submit]'));
    await page.waitForFunction(() => /Answer sent/.test(document.querySelector('[data-testid=hub-needs]').textContent), null, { timeout: 2000 });
    const n = await page.locator('[data-testid=hub-cards] [data-card]').count(); expect(n === 3, 'cards ' + n);
    await page.locator('[data-testid=hub-cards]').scrollIntoViewIfNeeded(); await shot(w, 'hub-' + tag + '-today-needs-cards');
  });
  await step('Today: no horizontal overflow in the Hub or the page', async () => { const o = await hostOverflow(page); expect(o.doc <= 1 && o.worst <= 1, JSON.stringify(o)); });
  await step('Today: proof screenshots (top of the page, and the whole content in one tall window)', async () => {
    await page.evaluate(() => { document.querySelector('[data-testid=hub-today-scroll]').scrollTop = 0; });
    await page.waitForTimeout(3000);   // let the toast go
    const base = (vp === 1280 ? 'today-1280' : 'today-' + vp) + (h === 720 ? 'x720' : '') + '-' + theme;
    await page.mouse.move(phone ? 0 : 640, phone ? 0 : 5); await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(TODAY_SHOTS, base + (phone ? '-top' : '') + '.png') });
    const need = await page.evaluate(() => { const e = document.querySelector('[data-testid=hub-today-scroll]'); return e.scrollHeight - e.clientHeight; });
    if (phone || h === 800) {
      await page.setViewportSize({ width: vp, height: h + need + 4 }); await page.waitForTimeout(1200);
      const fit = await page.evaluate(() => { const e = document.querySelector('[data-testid=hub-today-scroll]'); return { sh: e.scrollHeight, ch: e.clientHeight, ih: window.innerHeight }; });
      await page.screenshot({ path: path.join(TODAY_SHOTS, base + (phone ? '' : '-full') + '.png') });
      await page.setViewportSize({ width: vp, height: h }); await page.waitForTimeout(800);
      expect(fit.sh <= fit.ch + 2, 'content did not fit the tall window ' + JSON.stringify(fit)); return 'content height ' + fit.sh + ' (window needed ' + (h + need) + ')';
    }
  });
  await step('switch to Groups and back to Today (and the Groups chat shows)', async () => {
    await page.click('[data-testid=hub-tab-groups]'); await page.waitForSelector('[data-hub]', { timeout: 5000 });
    const a = await page.evaluate(() => ({ view: document.querySelector('[data-hub-shell]').dataset.view, today: getComputedStyle(document.querySelector('[data-testid=hub-layer-today]')).visibility !== 'hidden', groups: document.querySelectorAll('[data-group]').length }));
    expect(a.view === 'groups' && !a.today && a.groups === 4, JSON.stringify(a));
    await page.click('[data-testid=hub-tab-today]'); await page.waitForSelector('[data-testid=hub-today]', { timeout: 5000 });
    const b = await page.evaluate(() => ({ view: document.querySelector('[data-hub-shell]').dataset.view, chat: getComputedStyle(document.querySelector('[data-testid=hub-layer-groups]')).visibility !== 'hidden', thread: document.getElementById('hub-host').dataset.thread }));
    expect(b.view === 'today' && !b.chat && b.thread !== 'open', JSON.stringify(b));
    await page.click('[data-testid=hub-tab-groups]'); await page.waitForSelector('[data-hub]', { timeout: 5000 }); await page.waitForTimeout(600);
  });
  await step('Groups: no read-only line for a normal login, and the composer is enabled', async () => {
    const r = await page.evaluate(() => ({ line: document.querySelectorAll('[data-testid=hub-readonly]').length, ta: (document.querySelector('textarea') || {}).disabled }));
    expect(r.line === 0 && r.ta === false, JSON.stringify(r));
  });

  if (phone) {
    await step('phone: the list of groups shows first, thread hidden, 4 groups', async () => {
      const r = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-group]').length, composer: !!document.querySelector('[data-testid=hub-composer]') && document.querySelector('[data-testid=hub-composer]').offsetParent !== null, aside: document.querySelector('aside[aria-label=Groups]').offsetParent !== null, names: Array.from(document.querySelectorAll('[data-group]')).map(e => e.textContent.slice(0, 40)) }));
      expect(r.rows === 4 && r.aside && !r.composer, JSON.stringify(r)); return r.names.join(' / ');
    });
    await step('phone: unread badges on the list (CSR 3, Operations 2, Owners 2)', async () => {
      const b = await page.evaluate(() => Object.fromEntries(Array.from(document.querySelectorAll('[data-group]')).map(e => [e.dataset.group, (e.querySelector('[data-testid=hub-badge]') || {}).textContent || ''])));
      expect(b.csr === '3' && b.ops === '2' && b.own === '2' && b.perf === '', JSON.stringify(b));
    });
    await step('phone: list rows are at least 44px tall (touch targets)', async () => { const hs = await page.evaluate(() => Array.from(document.querySelectorAll('[data-group]')).map(e => e.getBoundingClientRect().height)); expect(hs.every(x => x >= 44), JSON.stringify(hs)); });
    await shot(w, 'hub-' + tag + '-2-list');
    await page.tap('[data-group=csr]');
    await page.waitForSelector('[data-testid=hub-unread]', { timeout: 8000 });
    await page.waitForTimeout(700);
    await step('phone: opening CSR shows the thread full screen with the "3 new messages" line in view', async () => {
      const r = await page.evaluate(() => { const u = document.querySelector('[data-testid=hub-unread]'); const v = document.querySelector('[data-testid=hub-scroll]').getBoundingClientRect(); const ur = u.getBoundingClientRect(); return { txt: u.textContent, inView: ur.top >= v.top - 1 && ur.bottom <= v.bottom + 1, list: document.querySelector('aside[aria-label=Groups]').offsetParent !== null, attr: document.getElementById('hub-host').dataset.thread }; });
      expect(/3 new messages/.test(r.txt) && r.inView && !r.list && r.attr === 'open', JSON.stringify(r)); return r.txt;
    });
    await step('phone: bottom bar is hidden and the composer sits on the window bottom edge, fully visible', async () => {
      const nav = await page.evaluate(() => getComputedStyle(document.getElementById('mob-nav')).display);
      const c = await rect(page, '[data-testid=hub-composer]'), hb = await rect(page, '#hub-host'), ta = await rect(page, textareaSel);
      expect(nav === 'none', 'nav ' + nav); expect(near(hb.bottom, h), 'host bottom ' + hb.bottom); expect(near(c.bottom, h) && c.top > 0 && ta.bottom <= h && ta.top >= 0, JSON.stringify({ c, ta }));
    });
    await shot(w, 'hub-' + tag + '-3-thread-new-line');
  } else {
    // coming back to Groups from Today moves the line to what is new since you left (the earlier tab-switch step read CSR), so the first-open line needs a fresh page
    await page.evaluate(() => showPage('hub')); await page.waitForSelector('[data-hub-shell]', { timeout: 15000 }); await page.click('[data-testid=hub-tab-groups]'); await page.waitForSelector('[data-testid=hub-unread]', { timeout: 8000 }); await page.waitForTimeout(500);
    await step('desktop: list and thread side by side, CSR open with the "3 new messages" line', async () => {
      const r = await page.evaluate(() => ({ list: document.querySelector('aside[aria-label=Groups]').offsetParent !== null, line: (document.querySelector('[data-testid=hub-unread]') || {}).textContent }));
      expect(r.list && /3 new messages/.test(r.line), JSON.stringify(r));
    });
    await step('desktop: unread badges on the other groups (Operations 2, Owners 2), none on the open one', async () => {
      const b = await page.evaluate(() => Object.fromEntries(Array.from(document.querySelectorAll('[data-group]')).map(e => [e.dataset.group, (e.querySelector('[data-testid=hub-badge]') || {}).textContent || ''])));
      expect(b.csr === '' && b.ops === '2' && b.own === '2', JSON.stringify(b));
    });
  }

  await step('composer fully visible at the bottom of the window', async () => {
    const c = await rect(page, '[data-testid=hub-composer]'), ta = await rect(page, textareaSel); const wallBox = await rect(page, '[data-testid=hub-wall]');
    expect(c && ta, 'no composer'); const lim = phone ? h : h;
    expect(c.top >= 0 && c.bottom <= lim + 1 && ta.top >= wallBox.bottom - 1 && ta.bottom <= c.bottom, JSON.stringify({ c, ta, wallBox })); return 'composer ' + Math.round(c.top) + '..' + Math.round(c.bottom) + ' of ' + h;
  });
  await step('message area scrolls on its own, the page and the composer stay still', async () => {
    const before = await sc(page); const c0 = await rect(page, '[data-testid=hub-composer]'); const t0 = await rect(page, '#scr-app .topbar');
    expect(before.h > before.c + 100, 'message area does not overflow: ' + JSON.stringify(before));
    if (!phone) { const box = await rect(page, '[data-testid=hub-scroll]'); await page.mouse.move(box.left + box.width / 2, box.top + box.height / 2); await page.mouse.wheel(0, -600); }
    else await page.evaluate(() => { document.querySelector('[data-testid=hub-scroll]').scrollTop -= 600; });
    await page.waitForTimeout(400);
    const after = await sc(page); const c1 = await rect(page, '[data-testid=hub-composer]'); const t1 = await rect(page, '#scr-app .topbar'); const d = await docScroll(page);
    expect(after.top < before.top - 100, 'did not scroll ' + JSON.stringify({ before, after })); expect(d.sy === 0, 'page scrolled ' + JSON.stringify(d)); expect(near(c0.top, c1.top, 0.5) && near(t0.top, t1.top, 0.5), 'composer or top bar moved');
    return 'scrollTop ' + Math.round(before.top) + ' -> ' + Math.round(after.top) + ' of ' + before.h;
  });
  await step('jump to latest button appears when scrolled up and takes me to the end', async () => {
    await page.evaluate(() => { document.querySelector('[data-testid=hub-scroll]').scrollTop = 0; });
    await page.waitForTimeout(500);
    const a = await page.evaluate(() => { const b = document.querySelector('[data-testid=hub-jump]'); const r = b.getBoundingClientRect(); const wr = document.querySelector('[data-testid=hub-wall]').getBoundingClientRect(); return { active: b.dataset.active, inside: r.bottom <= wr.bottom && r.top >= wr.top, w: r.width }; });
    expect(a.active === 'true' && a.inside, JSON.stringify(a));
    await shot(w, 'hub-' + tag + '-4-scrolled-up-jump');
    if (phone) await page.tap('[data-testid=hub-jump]'); else await page.click('[data-testid=hub-jump]');
    await page.waitForTimeout(1200);
    const s = await sc(page); expect(s.top + s.c >= s.h - 6, 'not at the end ' + JSON.stringify(s));
    const after = await page.evaluate(() => document.querySelector('[data-testid=hub-jump]').dataset.active); expect(after === 'false', 'button still shown: ' + after);
  });
  await step('typing and Enter sends; two quick messages are grouped (one run, one avatar-less second bubble)', async () => {
    const n0 = (await mineItems(page)).length;
    await page.click(textareaSel);
    await page.keyboard.type('Pehla message');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);
    await page.keyboard.type('Dusra message');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(700);
    const m = await mineItems(page); expect(m.length === n0 + 2, 'count ' + m.length + ' vs ' + (n0 + 2));
    const [a, b] = m.slice(-2);
    expect(a.first === 'true' && a.last === 'false' && b.first === 'false' && b.last === 'true', JSON.stringify([a, b]));
    const empty = await page.evaluate(s => document.querySelector(s).value, textareaSel); expect(empty === '', 'textarea not cleared');
    const vis = await page.evaluate(() => { const items = Array.from(document.querySelectorAll('[data-slot=message-scroller-item][data-mine=true]')); const l = items[items.length - 1].getBoundingClientRect(); const v = document.querySelector('[data-testid=hub-scroll]').getBoundingClientRect(); return l.bottom <= v.bottom + 1 && l.top >= v.top; });
    expect(vis, 'the new message is not in view');
    return a.text + ' | ' + b.text;
  });
  await step('Shift+Enter makes a new line and does not send; the box grows', async () => {
    const n0 = (await mineItems(page)).length;
    const h0 = (await rect(page, textareaSel)).height;
    await page.click(textareaSel); await page.keyboard.type('line one'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.keyboard.type('line two');
    await page.waitForTimeout(200);
    const v = await page.evaluate(s => document.querySelector(s).value, textareaSel); const h1 = (await rect(page, textareaSel)).height; const n1 = (await mineItems(page)).length;
    expect(v === 'line one\nline two' && n1 === n0 && h1 > h0, JSON.stringify({ v, n0, n1, h0, h1 }));
    const c = await rect(page, '[data-testid=hub-composer]'); expect(c.bottom <= h + 1, 'composer pushed out: ' + c.bottom);
    await shot(w, 'hub-' + tag + '-5-two-line-composer');
    await page.fill(textareaSel, '');
  });
  await step('phone number shows the warning; an order number does not', async () => {
    await page.fill(textareaSel, 'order 48213 is packed'); await page.waitForTimeout(150);
    expect((await page.locator('[data-testid=hub-phone-warning]').count()) === 0, 'warned on an order number');
    await page.fill(textareaSel, 'call 0300 1234567 please'); await page.waitForTimeout(200);
    const t = await page.locator('[data-testid=hub-phone-warning]').textContent(); expect(/That looks like a phone number\. Customer details stay in GRVY Ops, not in chat\./.test(t), 'text: ' + t);
    const c = await rect(page, '[data-testid=hub-composer]'); expect(c.bottom <= h + 1, 'composer pushed out');
    await shot(w, 'hub-' + tag + '-6-phone-warning');
    await page.fill(textareaSel, '');
  });
  await step('typing indicator shows after a send (demo reply) and the reply arrives', async () => {
    await page.click(textareaSel); await page.keyboard.type('check karo'); await page.keyboard.press('Enter');
    await page.waitForSelector('[aria-label$="is typing"]', { timeout: 4000 }); await shot(w, 'hub-' + tag + '-7-typing');
    await page.waitForFunction(() => !document.querySelector('[aria-label$="is typing"]'), null, { timeout: 5000 });
  });
  await step('group info sheet opens inside the Hub (under the top bar), closes with Escape', async () => {
    await page.click('[aria-label="Group info"]'); await page.waitForSelector('[data-slot=sheet-content]', { timeout: 4000 }); await page.waitForTimeout(400);
    const r = await page.evaluate(() => { const s = document.querySelector('[data-slot=sheet-content]').getBoundingClientRect(); const hb = document.getElementById('hub-host').getBoundingClientRect(); const tb = document.querySelector('#scr-app .topbar').getBoundingClientRect(); const inHost = document.getElementById('hub-host').contains(document.querySelector('[data-slot=sheet-content]')); return { s, hb: { top: hb.top, bottom: hb.bottom, left: hb.left, right: hb.right }, tbBottom: tb.bottom, inHost }; });
    expect(r.inHost && r.s.top >= r.tbBottom - 1 && r.s.bottom <= r.hb.bottom + 1 && r.s.left >= r.hb.left - 1 && r.s.right <= r.hb.right + 1, JSON.stringify(r));
    await shot(w, 'hub-' + tag + '-8-group-info');
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('[data-slot=sheet-content]'), null, { timeout: 3000 });
  });
  await step('keyboard focus is visible on the composer, the send, the attach, the back or search buttons and a group row', async () => {
    const results = [];
    const probe = async label => { const r = await page.evaluate(() => { const e = document.activeElement; const cs = getComputedStyle(e); return { tag: e.tagName, label: e.getAttribute('aria-label') || e.getAttribute('data-group') || '', ring: cs.boxShadow !== 'none' && /\d+px/.test(cs.boxShadow), outline: cs.outlineStyle !== 'none' && cs.outlineWidth !== '0px' }; }); results.push(label + ':' + (r.ring || r.outline ? 'ok' : 'NONE') + ' (' + r.tag + ' ' + r.label + ')'); return r.ring || r.outline; };
    // reach elements with the keyboard, so :focus-visible applies
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    const seen = []; let okAll = true;
    await page.focus(textareaSel); await page.keyboard.press('Shift+Tab'); okAll = (await probe('before textarea')) && okAll; await page.keyboard.press('Tab'); okAll = (await probe('textarea')) && okAll;
    await page.fill(textareaSel, 'x'); await page.keyboard.press('Tab'); okAll = (await probe('after textarea (send)')) && okAll; await page.fill(textareaSel, '');
    await page.focus('[aria-label="Search in this group"]'); await page.keyboard.press('Shift+Tab'); okAll = (await probe('header button before search')) && okAll;
    await page.keyboard.press('Tab'); okAll = (await probe('search')) && okAll;
    await page.evaluate(() => { const g = document.querySelector('[data-group=ops]'); g.focus(); }); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); okAll = (await probe('group row')) && okAll;
    seen.push(...results); expect(okAll, results.join('; ')); return results.join('; ');
  });
  if (!phone) await step('the side menu still scrolls inside itself (its last entries stay reachable)', async () => {
    const r = await page.evaluate(() => { const e = document.getElementById('sidebar'); const before = e.scrollTop; e.scrollTop = 9999; return { over: e.scrollHeight > e.clientHeight, moved: e.scrollTop > before, sy: window.scrollY }; });
    expect(r.over ? r.moved : true, JSON.stringify(r)); expect(r.sy === 0, 'document moved'); await page.evaluate(() => { document.getElementById('sidebar').scrollTop = 0; }); return JSON.stringify(r);
  });
  if (phone) {
    /* ON-SCREEN KEYBOARD, SIMULATED. Playwright has no real keyboard: window.visualViewport.height is overridden (h - 300) and a resize event is
       dispatched on it, which is what iOS Safari and Android Chrome do. This proves the LOGIC of js/hub.js (hubKbOn/hubKbFit/hubKbOff) and the css; it does
       NOT prove a real iPhone or Android keyboard: that is still untested. */
    const KB = 300;
    await page.evaluate(() => { const vv = window.visualViewport; window.__kbSpy = { on: 0, off: 0 }; const a = vv.addEventListener.bind(vv), r = vv.removeEventListener.bind(vv);
      vv.addEventListener = (t, f, o) => { window.__kbSpy.on++; return a(t, f, o); }; vv.removeEventListener = (t, f, o) => { window.__kbSpy.off++; return r(t, f, o); }; });
    const kbOn = async (offsetTop) => page.evaluate(([hh, off]) => { const vv = window.visualViewport; Object.defineProperty(vv, 'height', { get: () => hh, configurable: true }); Object.defineProperty(vv, 'offsetTop', { get: () => off, configurable: true }); vv.dispatchEvent(new Event('resize')); }, [h - KB, offsetTop || 0]);
    const kbReset = async () => page.evaluate(() => { const vv = window.visualViewport; delete vv.height; delete vv.offsetTop; });
    const active = () => page.evaluate(() => window.__kbSpy.on - window.__kbSpy.off);
    await step('phone keyboard (simulated): composer stays above the keyboard, the message area shrinks, the last message is still in view', async () => {
      await page.evaluate(() => { const e = document.querySelector('[data-testid=hub-scroll]'); e.scrollTop = e.scrollHeight; });
      await page.waitForTimeout(300);
      const full = await sc(page); const nav0 = await active();
      expect(nav0 === 0, 'listeners before focus: ' + nav0);
      await page.tap(textareaSel); await page.waitForTimeout(200);
      await kbOn(0); await page.waitForTimeout(500);
      const vvh = h - KB;
      const hb = await rect(page, '#hub-host'), c = await rect(page, '[data-testid=hub-composer]'), ta = await rect(page, textareaSel), s2 = await sc(page);
      expect(near(hb.bottom, vvh, 1.5), 'host bottom ' + hb.bottom + ' vs ' + vvh);
      expect(c.bottom <= vvh + 1 && ta.bottom <= vvh + 1 && ta.top >= 0, JSON.stringify({ c, ta, vvh }));
      expect(s2.c < full.c - 200, 'message area did not shrink: ' + full.c + ' -> ' + s2.c);
      const last = await page.evaluate(() => { const items = Array.from(document.querySelectorAll('[data-slot=message-scroller-item]')); const l = items[items.length - 1].getBoundingClientRect(); const v = document.querySelector('[data-testid=hub-scroll]').getBoundingClientRect(); return { lb: l.bottom, lt: l.top, vb: v.bottom, vt: v.top }; });
      expect(last.lb <= last.vb + 1 && last.lt >= last.vt - 1, 'last message out of view ' + JSON.stringify(last));
      expect((await active()) === 2, 'expected 2 visualViewport listeners while focused, got ' + (await active()));
      await shot(w, 'hub-' + tag + '-11-keyboard-simulated');
      return 'host bottom ' + Math.round(hb.bottom) + ', composer bottom ' + Math.round(c.bottom) + ', message area ' + full.c + ' -> ' + s2.c;
    });
    await step('phone keyboard (simulated): the visual viewport scrolled down (offsetTop 40) keeps the composer visible', async () => {
      await kbOn(40); await page.waitForTimeout(300);
      const vis = await page.evaluate(() => ({ bottom: window.visualViewport.offsetTop + window.visualViewport.height }));
      const c = await rect(page, '[data-testid=hub-composer]'), hb = await rect(page, '#hub-host');
      expect(c.bottom <= vis.bottom + 1 && hb.top >= 40 - 1, JSON.stringify({ c, hb, vis }));
    });
    await step('phone keyboard (simulated): blur restores normal sizing and removes the listeners', async () => {
      await kbReset(); await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.waitForTimeout(300);
      const hb = await rect(page, '#hub-host'), c = await rect(page, '[data-testid=hub-composer]');
      const vars = await page.evaluate(() => [getComputedStyle(document.documentElement).getPropertyValue('--hub-kb'), document.documentElement.style.getPropertyValue('--hub-vtop')]);
      expect(near(hb.bottom, h) && near(c.bottom, h), JSON.stringify({ hb, c }));
      expect(vars[0].trim() === '' && vars[1].trim() === '', 'vars left: ' + JSON.stringify(vars));
      expect((await active()) === 0, 'listeners left: ' + (await active()));
    });
  }
  await step('no horizontal overflow', async () => { const o = await hostOverflow(w.page); expect(o.doc <= 1 && o.worst <= 1, JSON.stringify(o)); });

  if (phone) {
    await step('phone: back arrow returns to the list; bottom bar is back; opened group is now read (no badge on CSR)', async () => {
      await page.tap('[aria-label="Back to groups"]'); await page.waitForTimeout(500);
      const r = await page.evaluate(() => ({ list: document.querySelector('aside[aria-label=Groups]').offsetParent !== null, nav: getComputedStyle(document.getElementById('mob-nav')).display, attr: document.getElementById('hub-host').dataset.thread, csr: (document.querySelector('[data-group=csr] [data-testid=hub-badge]') || {}).textContent || '' }));
      expect(r.list && r.nav !== 'none' && r.attr === 'list' && r.csr === '', JSON.stringify(r));
      const hb = await rect(page, '#hub-host'), nav = await rect(page, '#mob-nav'); expect(near(hb.bottom, nav.top), 'host bottom ' + hb.bottom + ' nav top ' + nav.top);
      await shot(w, 'hub-' + tag + '-9-back-on-list');
    });
    await step('phone: the list preview shows my newest message or the reply, not the old last message', async () => { await page.waitForFunction(() => !/is typing/.test(document.querySelector('[data-group=csr]').textContent), null, { timeout: 7000 }); const t = await page.evaluate(() => document.querySelector('[data-group=csr]').textContent); expect(/(You|Sami|Abdullah): /.test(t) && !/Great work/.test(t), 'stale preview: ' + t); return t.slice(0, 60); });
  } else {
    await step('desktop: opening Operations switches the thread, header shows its members, list marks it as current', async () => {
      await page.click('[data-group=ops]'); await page.waitForTimeout(700);
      const r = await page.evaluate(() => ({ title: document.querySelector('section[aria-label$="thread"]').getAttribute('aria-label'), cur: document.querySelector('[data-group=ops]').getAttribute('aria-current'), line: (document.querySelector('[data-testid=hub-unread]') || {}).textContent }));
      expect(/Operations/.test(r.title) && r.cur === 'true' && /2 new messages/.test(r.line), JSON.stringify(r));
      await shot(w, 'hub-' + tag + '-9-operations');
    });
  }
  await step('photo dialog opens inside the Hub and closes', async () => {
    await page.click('[data-group=csr]'); await page.waitForTimeout(500);
    const btn = page.locator('button[aria-label="Open photo (placeholder art)"]').first(); await btn.scrollIntoViewIfNeeded(); await btn.click();
    await page.waitForSelector('[data-slot=dialog-content]', { timeout: 3000 }); await page.waitForTimeout(300);
    const r = await page.evaluate(() => { const d = document.querySelector('[data-slot=dialog-content]').getBoundingClientRect(); const hb = document.getElementById('hub-host').getBoundingClientRect(); const tb = document.querySelector('#scr-app .topbar').getBoundingClientRect(); return { inHost: document.getElementById('hub-host').contains(document.querySelector('[data-slot=dialog-content]')), ok: d.top >= tb.bottom - 1 && d.bottom <= hb.bottom + 1 && d.left >= hb.left - 1 && d.right <= hb.right + 1 }; });
    expect(r.inHost && r.ok, JSON.stringify(r)); await shot(w, 'hub-' + tag + '-10-photo-dialog');
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('[data-slot=dialog-content]'), null, { timeout: 3000 });
  });
  if (phone) {
    const KB = 300;
    const kbOn = async (offsetTop) => page.evaluate(([hh, off]) => { const vv = window.visualViewport; Object.defineProperty(vv, 'height', { get: () => hh, configurable: true }); Object.defineProperty(vv, 'offsetTop', { get: () => off, configurable: true }); vv.dispatchEvent(new Event('resize')); }, [h - KB, offsetTop || 0]);
    const kbReset = async () => page.evaluate(() => { const vv = window.visualViewport; delete vv.height; delete vv.offsetTop; });
    const active = () => page.evaluate(() => window.__kbSpy.on - window.__kbSpy.off);
    await step('phone keyboard (simulated): leaving the page with the keyboard up cleans up on the next viewport event', async () => {
      await page.tap(textareaSel); await kbOn(0); await page.waitForTimeout(200);
      expect((await active()) === 2, 'not attached');
      await page.evaluate(() => showPage('dashboard')); await page.waitForTimeout(500);
      await page.evaluate(() => window.visualViewport.dispatchEvent(new Event('resize'))); await page.waitForTimeout(200);
      const vars = await page.evaluate(() => document.documentElement.style.getPropertyValue('--hub-kb'));
      expect((await active()) === 0 && vars === '', 'listeners ' + (await active()) + ', var ' + JSON.stringify(vars));
      await kbReset();
      await page.evaluate(() => showPage('hub')); await page.waitForSelector('[data-hub-shell]', { timeout: 8000 }); await page.waitForTimeout(500);
      const hb = await rect(page, '#hub-host'); const nav = await rect(page, '#mob-nav'); expect(near(hb.bottom, nav.top), 'fresh visit sized by a stale value: ' + JSON.stringify({ hb, nav }));
      await page.tap('[data-testid=hub-tab-groups]'); await page.waitForSelector('[data-hub]', { timeout: 5000 }); await page.tap('[data-group=csr]'); await page.waitForTimeout(500);
    });
  }
  await step('QA login (read only): Hub opens, the composer, reactions, forward and attach are disabled, one quiet line says so, nothing can be sent', async () => {
    await page.evaluate(() => { session.qa = true; showPage('hub'); });
    await page.waitForSelector('[data-hub-shell]', { timeout: 8000 }); await page.click('[data-testid=hub-tab-groups]'); await page.waitForSelector('[data-hub]', { timeout: 5000 }); await page.waitForTimeout(500);
    if (phone) { await page.tap('[data-group=csr]'); await page.waitForTimeout(600); }
    const r = await page.evaluate(() => { const dis = sel => Array.from(document.querySelectorAll(sel)).map(e => e.disabled || e.getAttribute('aria-disabled') === 'true'); return {
      line: Array.from(document.querySelectorAll('[data-testid=hub-readonly]')).map(e => e.textContent), ta: document.querySelector('textarea').disabled, attach: dis('[aria-label=Attach]'), mic: dis('[aria-label="Record a voice note"]'),
      react: dis('button[aria-label^="React "]'), reply: dis('button[aria-label=Reply]'), fwd: dis('button[aria-label=Forward]'), chips: dis('[data-slot=bubble-reactions] button'), count: document.querySelectorAll('[data-slot=message-scroller-item][data-mine=true]').length }; });
    expect(r.line.length === 1 && r.line[0] === 'Read only for this login.', JSON.stringify(r.line));
    expect(r.ta && r.attach.length === 1 && r.attach.every(Boolean) && r.mic.every(Boolean), JSON.stringify(r));
    expect(r.react.length > 5 && r.react.every(Boolean) && r.reply.every(Boolean) && r.fwd.length > 0 && r.fwd.every(Boolean), JSON.stringify({ react: r.react.length, reply: r.reply, fwd: r.fwd }));
    expect(r.chips.length > 0 && r.chips.every(Boolean), 'reaction chips not disabled ' + JSON.stringify(r.chips));
    await page.click(textareaSel, { force: true, timeout: 1500 }).catch(() => {}); await page.keyboard.type('should not send'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
    const c = await page.evaluate(() => document.querySelectorAll('[data-slot=message-scroller-item][data-mine=true]').length); expect(c === r.count, 'a message was added: ' + r.count + ' -> ' + c);
    await shot(w, 'hub-' + tag + '-12-read-only');
    await page.evaluate(() => { session.qa = false; });
    return r.line[0];
  });
  /* ---- the same screen on LIVE data with the hub rules ENFORCED (the steps above run on the sample conversation) ---- */
  await step('RULES ENFORCED (real backend, rules on): the owner, as a member of a group, sends from the screen and it is stored; unsigned and non-member reads/writes are refused (403), posting as somebody else is refused, a normal member send is accepted', async () => {
    const gid = 'scr-' + tag.replace(/[^a-z0-9]/g, '');
    await enforce.ownerPut('hub_groups', gid, { name: 'Floor desk', members: ['afnan', 'probe'], createdAt: new Date(Date.now() - 864e5), createdBy: 'afnan' });
    await enforce.ownerPut('hub_groups/' + gid + '/messages', 'm1', { author: 'probe', text: 'Good morning from the floor', createdAt: new Date(Date.now() - 3600e3), kind: 'text', attachments: [] });
    await page.evaluate(() => { window.hubdbSdk = window.__hubdbSdkKept; window.__GV_ENV.hubDatabase = '(default)'; showPage('dashboard'); });
    await page.waitForTimeout(500);
    await page.evaluate(() => showPage('hub')); await page.waitForSelector('[data-hub-shell]', { timeout: 15000 }); await page.waitForTimeout(600);
    await page.click('[data-testid=hub-tab-groups]'); await page.waitForSelector('[data-group=' + gid + ']', { timeout: 8000 });
    expect(!/Sample messages/.test(await page.evaluate(() => document.querySelector('aside[aria-label=Groups]').textContent)), 'the screen still shows the sample conversation');
    await page.click('[data-group=' + gid + ']');
    await page.waitForFunction(() => Array.from(document.querySelectorAll('[data-slot=message-scroller-item][data-status]')).some(e => e.textContent.includes('Good morning from the floor')), null, { timeout: 8000 });
    await page.locator(textareaSel).fill('Parcels for the courier are staged'); await page.locator(textareaSel).press('Enter');
    await page.waitForFunction(() => Array.from(document.querySelectorAll('[data-slot=message-scroller-item][data-status]')).some(e => e.textContent.includes('Parcels for the courier are staged') && e.dataset.status === 'sent'), null, { timeout: 8000 });
    const r = await fetch('http://' + enforce.HOST + '/v1/projects/' + enforce.PROJECT + '/databases/(default)/documents/hub_groups/' + gid + '/messages', { headers: { authorization: 'Bearer owner' } }).then(x => x.json());
    expect((r.documents || []).some(d => d.fields.text.stringValue === 'Parcels for the courier are staged' && d.fields.author.stringValue === 'afnan'), 'the sent message is not stored under the owner\'s name');
    await shot(w, 'hub-' + tag + '-13-live-enforced');
    const m = Object.assign({ name: 'probe' }, await enforce.user('probe')), o = Object.assign({ name: 'outsider' }, await enforce.user('outsider'));
    const nErr = w.errors.length;   // the probe's own refusals are expected 403s, not page errors
    const res = await enforce.proof(page, { gid, tag: 'scr' + tag.replace(/[^a-z0-9]/g, ''), member: m, outsider: o });
    w.errors.length = nErr;
    const bad = res.filter(x => !x.ok); expect(bad.length === 0, bad.map(x => x.name + ' -> ' + x.note).join(' | '));
    await page.evaluate(() => { window.hubdbSdk = null; });
    return res.length + ' checks, all as the rules say';
  });
  await step('leaving the page undoes the layout (Dashboard scrolls normally, nothing fixed)', async () => {
    await page.evaluate(() => showPage('dashboard')); await page.waitForTimeout(800);
    const r = await page.evaluate(() => ({ pos: getComputedStyle(document.getElementById('main-content')).position, ov: getComputedStyle(document.documentElement).overflow, host: !!document.getElementById('hub-host'), nav: getComputedStyle(document.getElementById('mob-nav')).display }));
    expect(r.pos !== 'fixed' && r.ov !== 'hidden' && !r.host && (!phone || r.nav !== 'none'), JSON.stringify(r));
  });
  await step('no console errors, no failed requests, nothing reached a live address', async () => { const bad = w.errors.filter(e => !/^http 404 \/(favicon|icons?\/|manifest|version\.json)|^console: Failed to load resource.*404|127\.0\.0\.1:9000|ERR_CONNECTION_REFUSED/.test(e)); expect(bad.length === 0, bad.join(' ; ')); expect(w.iso.report.liveAttempts.length === 0, JSON.stringify(w.iso.report.liveAttempts)); });
}

(async () => {
  await enforce.load();   // hub rules candidate ENFORCED on the emulator's default database (see hub-enforce.js)
  const srv = await start(0);
  const base = 'http://localhost:' + srv.address().port;
  const combos = [[1280, 800], [1280, 720], [360, 740]].flatMap(v => ['light', 'dark'].map(t => [v[0], v[1], t])).filter(c => !ONLY || ONLY.split(',').some(o => o === c[0] + '-' + c[2] || o === c[0] + 'x' + c[1] + '-' + c[2]));
  for (const [vp, h, theme] of combos) {
    await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-groovy-ops/databases/(default)/documents', { method: 'DELETE' }).catch(() => {});
    cp.spawnSync('node', [path.join(__dirname, 'seed.js'), '--small'], { stdio: 'ignore' });
    const w = await world(vp, h, theme); w.base = base;
    try { await run(w, vp, h, theme); } catch (e) { rows.push({ vp: vp + 'x' + h, theme, name: 'RUN ABORTED', ok: false, note: String(e.message).slice(0, 250) }); console.log('FAIL run aborted: ' + e.message); try { await w.page.screenshot({ path: path.join(SHOTS, 'aborted-' + vp + 'x' + h + '-' + theme + '.png') }); } catch (x) { /* */ } }
    await w.iso.close();
  }
  srv.close();
  const fail = rows.filter(r => !r.ok);
  console.log('\n' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed');
  fail.forEach(r => console.log('  FAIL ' + r.vp + ' ' + r.theme + ' | ' + r.name + ' | ' + r.note));
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
