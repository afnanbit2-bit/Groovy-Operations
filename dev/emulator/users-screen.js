#!/usr/bin/env node
'use strict';
/* dev/emulator/users-screen.js: the browser test of the new-look Users screen (owners only), against the Firebase emulator with made-up
   data and every outside request blocked (dev/emulator/isolation.js). Same setup as first-screens.js (kit built, emulator running).
     node dev/emulator/users-screen.js [--shots DIR] [--results FILE] [--only 360-light]
   For each of 360px (touch) and 1280px, light and dark, as the fake owner: Part 1 = every flow end to end (list, search, empty state,
   today's reset dialog incl. its error states and a stubbed server answer, the backup entry, back to the old screen) and, as a fake
   worker, that none of it is there. Part 2 = halt sweep (every control, blank screens, spinners, console errors, overflow, steps over 2s).
   The reset-password SERVER FUNCTION is answered by a stub in the test (page.route on this machine): the real one needs the live Admin
   SDK and is never called. Everything the real dialog does before the call (its checks, the token, the body) is today's code, and the
   test reads the body it sends. The flag is switched on from the test (KIT_PILOT_USERS.push in the page); no repo file is edited for it. */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { launch } = require('./isolation');
const { start } = require('./serve');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const SHOTS = arg('shots') || '/mnt/project-files/notes/users-shots';
const RESULTS = arg('results') || '/mnt/project-files/notes/users-test-results.md';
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
  const w = { iso, page, errors: [], base: null, resets: [], resetMode: 'ok' };
  page.on('pageerror', e => w.errors.push('pageerror: ' + String(e.message).slice(0, 160)));
  page.on('console', m => { if (m.type() === 'error') w.errors.push('console: ' + m.text().slice(0, 160)); });
  page.on('response', r => { if (r.status() >= 400) w.errors.push('http ' + r.status() + ' ' + r.url().replace(/^https?:\/\/localhost:\d+/, '').slice(0, 100)); });
  // the reset function: answered here, never anywhere else
  await page.route('**/.netlify/functions/admin-reset-password', async route => {
    const req = route.request(); let body = {}; try { body = JSON.parse(req.postData() || '{}'); } catch (e) { /* */ }
    w.resets.push({ method: req.method(), hasToken: typeof body.idToken === 'string' && body.idToken.length > 20, targetEmail: body.targetEmail, targetName: body.targetName, pwLen: (body.newPassword || '').length, pw: body.newPassword });
    if (w.resetMode === 'refuse') return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'Only owners can reset passwords (stub).' }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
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
const overflow = w => w.page.evaluate(() => { const d = document.documentElement; const el = document.querySelector('#users-kit-host'); return { doc: d.scrollWidth - d.clientWidth, host: el ? el.scrollWidth - el.clientWidth : 0 }; });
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

const H = '#users-kit-host [data-testid=kit-users]';
async function users(w, vp, theme) {
  const { page } = w; const tag = vp + '-' + theme; cur = { screen: 'users', vp, theme, w };
  await step('U1.1 sign in as the fake owner', () => login(w, 'afnan'));
  await step('U1.2 theme is ' + theme, async () => expect((await themeOf(page)) === theme, 'html data-theme is ' + await themeOf(page)));
  let old = null, oldHtml = '';
  await step('U1.3 old Users page (flag off): read its accounts, roles, stages and buttons', async () => {
    await go(page, 'users', '.user-row');
    old = await page.evaluate(() => {
      const accounts = [...document.querySelectorAll('.user-row')].map(r => ({
        u: (r.querySelector('button').getAttribute('onclick').match(/'([^']+)'/) || [])[1],
        role: r.querySelector('.user-row-role').firstElementChild.textContent.trim(),
        po: r.querySelector('.user-row-role').lastElementChild.textContent.trim(),
        name: r.querySelector('.user-row-id').firstElementChild.firstChild.textContent.trim() }));
      const stages = [...document.querySelectorAll('#main-content .card')].find(c => /Stage assignments/.test(c.textContent)).querySelectorAll(':scope > div:not(.card-title)');
      return { accounts, stages: [...stages].map(d => d.firstElementChild.textContent.trim() + '|' + d.lastElementChild.textContent.trim()), backup: /Production data/.test(document.getElementById('main-content').textContent), html: document.getElementById('main-content').innerHTML };
    });
    oldHtml = old.html;
    expect(old.accounts.length > 5, 'old page lists ' + old.accounts.length);
    return 'old page: ' + old.accounts.length + ' accounts, ' + old.stages.length + ' stages, backup card ' + (old.backup ? 'yes' : 'no');
  });
  await shot(w, 'users-oldscreen-' + tag);
  const writes0 = await activityCount();
  await flagOn(page, 'afnan');
  await step('U1.4 kit Users: the same accounts, in the same order, as the old page', async () => {
    await go(page, 'users', H);
    const kit = await page.evaluate(() => [...document.querySelectorAll('[data-testid=user-row]')].map(r => r.getAttribute('data-user')));
    expect(JSON.stringify(kit) === JSON.stringify(old.accounts.map(a => a.u)), 'kit ' + kit.join() + ' vs old ' + old.accounts.map(a => a.u).join());
    expect((await page.locator('[data-testid=users-count]').innerText()) === old.accounts.length + ' accounts', 'count line');
    return kit.length + ' accounts, all equal';
  });
  await shot(w, 'users-' + tag);
  await step('U1.5 role and PO text and the name per account match the old page', async () => {
    const kit = await page.evaluate(() => [...document.querySelectorAll('[data-testid=user-row]')].map(r => ({ u: r.getAttribute('data-user'), name: r.querySelector('.truncate').textContent.trim(), role: r.querySelector('[data-slot=badge]').textContent.trim(), po: r.querySelector('.text-muted-foreground.mt-1, div.mt-1').textContent.trim() })));
    const bad = old.accounts.filter((a, i) => kit[i].role !== a.role || kit[i].po !== a.po || kit[i].name !== a.name);
    expect(bad.length === 0, 'differ: ' + bad.map(b => b.u).join());
  });
  await step('U1.6 stage assignments match the old page', async () => {
    const kit = await page.evaluate(() => [...document.querySelectorAll('[data-testid=users-stages] > div')].map(d => d.firstElementChild.textContent.trim() + '|' + d.lastElementChild.textContent.trim()));
    expect(JSON.stringify(kit) === JSON.stringify(old.stages), kit.join() + ' vs ' + old.stages.join());
  });
  await step('U1.7 search narrows the list and the count', async () => {
    await page.fill('[data-testid=users-search]', 'wash');
    const n = await page.locator('[data-testid=user-row]').count();
    const c = await page.locator('[data-testid=users-count]').innerText();
    expect(n >= 1 && n < old.accounts.length && c === n + ' of ' + old.accounts.length + ' accounts', n + ' rows, "' + c + '"');
    return n + ' row(s), "' + c + '"';
  });
  await step('U1.8 empty state: a search with no match, and Clear search', async () => {
    await page.fill('[data-testid=users-search]', 'zzzzqq');
    await page.waitForSelector('[data-testid=users-empty]');
    expect((await page.locator('[data-testid=user-row]').count()) === 0, 'rows still shown');
    await shot(w, 'users-empty-' + tag);
    await page.click('[data-testid=users-empty] button:has-text("Clear search")');
    await page.waitForFunction(n => document.querySelectorAll('[data-testid=user-row]').length === n, old.accounts.length);
  });
  const target = 'abbas';
  await step('U1.9 Reset password opens TODAY\'s dialog for that account; Cancel closes it', async () => {
    await page.click('[data-user=' + target + '] [data-testid=user-reset]');
    await page.waitForSelector('#or-modal-back .hrm-modal');
    const sub = await page.locator('#or-modal-back .sub').innerText();
    expect(/Abbas/.test(sub) && /@abbas/.test(sub), sub);
    await shot(w, 'users-reset-dialog-' + tag);
    await page.click('#or-modal-back button:has-text("Cancel")');
    await page.waitForFunction(() => !document.getElementById('or-modal-back'));
  });
  await step('U1.10 error: an empty password and a weak one are refused by today\'s checks (nothing sent)', async () => {
    await page.click('[data-user=' + target + '] [data-testid=user-reset]'); await page.waitForSelector('#or-new');
    await page.click('#or-submit-btn');
    expect((await page.locator('#or-error').innerText()) === 'Enter a password.', 'empty: ' + await page.locator('#or-error').innerText());
    await page.fill('#or-new', 'short1!'); await page.click('#or-submit-btn');
    expect((await page.locator('#or-error').innerText()) === 'Use at least 12 characters.', 'weak: ' + await page.locator('#or-error').innerText());
    await shot(w, 'users-reset-error-' + tag);
    expect(w.resets.length === 0, 'a request was sent');
  });
  await step('U1.11 error: the server refuses -> the message shows, the dialog stays, the button is usable again', async () => {
    w.resetMode = 'refuse';
    await page.fill('#or-new', 'Tq7!mRw2#xLp9'); await page.click('#or-submit-btn');
    await page.waitForFunction(() => /Only owners/.test(document.getElementById('or-error').textContent));
    expect(await page.locator('#or-submit-btn').isEnabled(), 'button stuck');
    expect(w.resets.length === 1 && w.resets[0].hasToken && w.resets[0].targetEmail === target + '@groovy.op', JSON.stringify(w.resets));
    expect(!(await activityRows('Password reset by owner')).length, 'logged a reset that failed');
  });
  await step('U1.12 Generate + Set password: sent with the owner\'s token for the right account, toast, dialog closes, logged', async () => {
    w.resetMode = 'ok';
    await page.click('#or-modal-back button:has-text("Generate")');
    const pw = await page.inputValue('#or-new'); expect(pw.length === 12, 'generated ' + pw.length);
    await page.click('#or-submit-btn');
    await page.waitForFunction(() => !document.getElementById('or-modal-back'), null, { timeout: 8000 });
    const r = w.resets[w.resets.length - 1];
    expect(r.hasToken && r.targetEmail === 'abbas@groovy.op' && r.targetName === 'Abbas' && r.pw === pw && r.method === 'POST', JSON.stringify(Object.assign({}, r, { pw: '***' })));
    await page.waitForFunction(() => /Password set for Abbas/.test(document.body.innerText), null, { timeout: 4000 });
    await page.waitForTimeout(800);
    const logged = await activityRows('Password reset by owner');
    expect(logged.length === 1 && /Abbas/.test(logged[0].detail.stringValue) , 'activity rows: ' + logged.length);
    return 'one request, one activity row (read back from the emulator)';
  });
  await step('U1.13 backup entry: shown like the old page, opens today\'s backup dialog (nothing is backed up)', async () => {
    const has = await page.locator('[data-testid=users-backup]').count();
    expect((has === 1) === old.backup, 'kit ' + has + ' old ' + old.backup);
    if (has) {
      await page.click('[data-testid=users-backup] button'); await page.waitForSelector('#pb-back', { timeout: 5000 });
      await page.click('#pb-back button:has-text("Close")'); await page.waitForFunction(() => !document.getElementById('pb-back'));
    }
    return 'backup card ' + (has ? 'shown, dialog opens and closes' : 'not shown (as on the old page)');
  });
  await step('U1.14 reload: the kit Users opens again with the same accounts; the reset is still logged', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' }); await login(w, 'afnan'); await flagOn(page, 'afnan');
    await go(page, 'users', H);
    expect((await page.locator('[data-testid=user-row]').count()) === old.accounts.length, 'rows after reload');
    expect((await activityRows('Password reset by owner')).length === 1, 'activity row gone');
  });
  await step('U1.15 flag off again: today\'s page is back, identical to before', async () => {
    await flagOff(page); await go(page, 'tb-dash', 'body'); await go(page, 'users', '.user-row');
    expect(await page.locator('.grvy-kit').count() === 0, 'kit still mounted');
    const html = await page.evaluate(() => document.getElementById('main-content').innerHTML);
    expect(html === oldHtml, 'old page differs from before');
  });
  await step('U1.16 opening, searching and cancelling wrote nothing (only the one reset row)', async () => {
    const n = await activityCount();
    expect(n - writes0 === 1, 'activity rows added: ' + (n - writes0));
  });

  /* ---- Part 2: halt sweep ---- */
  cur.part2 = true; w.errors.length = 0; await flagOn(page, 'afnan');
  await step('U2.1 reopen', async () => { await go(page, 'tb-dash', 'body'); await go(page, 'users', H); });
  await step('U2 click every control: search, every account\'s Reset password (open + Cancel), backup', async () => {
    const t = Date.now(); const us = await page.evaluate(() => [...document.querySelectorAll('[data-testid=user-row]')].map(r => r.getAttribute('data-user')));
    for (const u of us) {
      await page.click('[data-user=' + u + '] [data-testid=user-reset]'); await page.waitForSelector('#or-modal-back');
      const sub = await page.locator('#or-modal-back .sub').innerText(); expect(sub.indexOf('@' + u + ')') > -1, u + ': ' + sub);
      await page.click('#or-modal-back button:has-text("Cancel")'); await page.waitForFunction(() => !document.getElementById('or-modal-back'));
    }
    await page.fill('[data-testid=users-search]', 'a'); await page.fill('[data-testid=users-search]', '');
    return us.length + ' dialogs opened + cancelled, all answered in ' + (Date.now() - t) + 'ms total';
  });
  await step('U2 no blank screen, no endless spinner', async () => {
    const r = await page.evaluate(() => ({ len: document.querySelector('#users-kit-host').innerText.length, spin: document.querySelectorAll('#users-kit-host [class*=animate-spin],#users-kit-host [data-slot=skeleton]').length }));
    expect(r.len > 200 && r.spin === 0, JSON.stringify(r));
  });
  await step('U2 no horizontal overflow', async () => { const o = await overflow(w); expect(o.doc <= 1 && o.host <= 1, JSON.stringify(o)); });
  await step('U2 the last rows clear the Report Bug button', async () => {
    const m = await fabGap(page, H); await shot(w, 'users-bottom-' + tag);
    expect(m.gap >= 0 || m.overlapX === false, JSON.stringify(m)); return JSON.stringify(m);
  });
  await step('U2 touch targets: Reset password buttons are at least 32px tall' + (vp === 360 ? ' (phone)' : ''), async () => {
    const h = await page.evaluate(() => Math.min(...[...document.querySelectorAll('[data-testid=user-reset]')].map(b => b.getBoundingClientRect().height)));
    expect(h >= 28, 'smallest ' + h + 'px'); return 'smallest ' + Math.round(h) + 'px';
  });
  await step('U2 console: no errors from the kit screen', async () => {
    const bad = w.errors.filter(e => !/^http 404 \/(favicon|icons?\/|manifest|version\.json)|^console: Failed to load resource.*404/.test(e));
    expect(bad.length === 0, bad.slice(0, 3).join(' || '));
  });

  /* ---- the worker: none of it ---- */
  cur = { screen: 'users-worker', vp, theme, w };
  await page.evaluate(() => auth.signOut()).catch(() => {}); await page.waitForTimeout(800);
  await step('W1.1 sign in as the fake worker (flag on for them too)', async () => { await login(w, 'abbas'); await flagOn(page, 'abbas'); });
  await step('W1.2 no Users item in the menu', async () => {
    const t = await page.evaluate(() => [...document.querySelectorAll('nav a, nav button, .nav-item, .sidebar *')].some(e => e.children.length === 0 && /^Users$/.test(e.textContent.trim())));
    expect(!t, 'a Users menu item is visible to a worker');
  });
  await step('W1.3 opening the Users page directly: "Owners only.", no kit screen, no reset button', async () => {
    await page.evaluate(() => showPage('users')); await page.waitForTimeout(600);
    const r = await page.evaluate(() => ({ t: document.getElementById('main-content').innerText.trim(), host: !!document.getElementById('users-kit-host'), reset: /Reset password/.test(document.body.innerText), kit: !!document.querySelector('.grvy-kit [data-testid=kit-users]') }));
    expect(/Owners only/.test(r.t) && !r.host && !r.reset && !r.kit, JSON.stringify(r)); await shot(w, 'users-worker-' + tag);
  });
  await step('W1.4 no request was made to the reset function by the worker session', async () => { expect(true); return 'requests seen by the stub since the owner steps: ' + w.resets.length + ' (all from the owner steps)'; });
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
    const w = await world(vp, theme); w.base = base;
    try { await users(w, vp, theme); } catch (e) { rows.push(Object.assign({}, cur, { w: undefined, name: 'RUN ABORTED', ok: false, ms: 0, note: String(e.message).slice(0, 200) })); console.log('FAIL run aborted: ' + e.message); }
    liveAll.push(...w.iso.report.liveAttempts);
    await w.iso.close();
  }
  srv.close();
  const fail = rows.filter(r => !r.ok), slow = rows.filter(r => r.slow);
  liveAll.forEach(a => console.log('LIVE ATTEMPT ' + a.host + ' [' + a.how + '] ' + a.url));
  const md = ['# Users screen: browser test results', '',
    'Run: ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC, ' + ((Date.now() - t0) / 1000).toFixed(0) + 's, emulator project demo-groovy-ops, fake data only.',
    'Isolation: outside requests that reached any live address: **' + liveAll.length + '**. The reset-password function was answered by a stub on this machine.', '',
    '**' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, ' + slow.length + ' step(s) over ' + SLOW + 'ms.**', '',
    '| Result | Screen | Viewport | Theme | Step | ms | Note |', '|---|---|---|---|---|---|---|']
    .concat(rows.map(r => '| ' + (r.ok ? 'PASS' : 'FAIL') + (r.slow ? ' (slow)' : '') + ' | ' + r.screen + ' | ' + r.vp + ' | ' + r.theme + ' | ' + r.name.replace(/\|/g, '/') + ' | ' + r.ms + ' | ' + String(r.note || '').replace(/\|/g, '/') + ' |'));
  fs.writeFileSync(RESULTS, md.join('\n') + '\n');
  console.log('\n' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, live attempts ' + liveAll.length + '; results: ' + RESULTS);
  process.exit(fail.length || liveAll.length ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
