#!/usr/bin/env node
'use strict';
/* dev/emulator/hub-live.js: the browser test of Hub phase 1 (LIVE groups and messages) with TWO people signed in at the same time, each in their own browser
   context (Sami and Umair, made-up users), inside the real old-app page, against the Firebase emulators with every outside request blocked.
   RULES ENFORCED: the hub rules candidate (rules-candidates/hub-db/firestore.hub.rules) is loaded at start (dev/emulator/hub-enforce.js) and the page uses the emulator's
   DEFAULT database through the emulator-only env.hubDatabase seam, because the emulator applies rules to that database only. Seed data goes in with the emulator's bypass token;
   everything the two browsers do goes through their real sign-ins, so the rules decide. One step proves it inside the run (refusals are 403, a member's send is accepted).
   Needs: the emulators on 8080/9099 (node dev/emulator/hub-browser-suites.js starts them) and the kit built (cd ui-kit && npm ci && npm run build).
     node dev/emulator/hub-live.js [--only 1280x800-light] [--shots DIR]
   For 1280x800 and 360x740 (touch), light and dark: type in one browser and see it live in the other; "Sending" then normal; unread badge on the Groups tab
   while on Today; the "new messages" line from the read marker; reactions; photo attach through a FAKE uploader (a tile appears); tab switch Today ->
   Groups -> Today keeps the open group, the draft and the scroll position; older messages load on scroll up; a dropped connection shows "Sending" and
   delivers once; a refused send says "Not sent. Tap to retry.". Writes only to the EMULATOR (refuses any other host). Screenshots go to
   /mnt/project-files/hub-build/proof-data by default (two-people-1280.png, phone-360.png and the rest). */
const fs = require('fs');
const path = require('path');
const { launch } = require('./isolation');
const { start } = require('./serve');
const enforce = require('./hub-enforce');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const SHOTS = arg('shots') || '/mnt/project-files/hub-build/proof-data';
const ONLY = arg('only');
const PASSWORD = 'Zq7!Kv3#Lm9$Local';
const PROJECT = 'demo-groovy-ops';
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
for (const h of [FS_HOST, AUTH_HOST]) if (!/^(127\.0\.0\.1|localhost):\d+$/.test(h)) { console.error('REFUSED: emulator host must be local, got ' + h); process.exit(2); }
fs.mkdirSync(SHOTS, { recursive: true });

// ---- the made-up world (REST, Bearer owner: emulator only) ----
const H = { 'content-type': 'application/json', authorization: 'Bearer owner' };
const val = v => v === null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : v instanceof Date ? { timestampValue: v.toISOString() } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };
async function put(db, col, id, data) {
  const url = 'http://' + FS_HOST + '/v1/projects/' + PROJECT + '/databases/' + db + '/documents/' + col + '/' + id;
  const r = await fetch(url, { method: 'PATCH', headers: H, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, val(v)])) }) });
  if (!r.ok) throw new Error('seed ' + col + '/' + id + ' ' + r.status + ' ' + (await r.text()).slice(0, 120));
}
async function listDocs(db, col) {   // the emulator's own REST list (Bearer owner): what is really stored
  const r = await fetch('http://' + FS_HOST + '/v1/projects/' + PROJECT + '/databases/' + db + '/documents/' + col, { headers: H });
  if (!r.ok) throw new Error('list ' + col + ' ' + r.status);
  const j = await r.json();
  return (j.documents || []).map(d => Object.assign({ _id: d.name.split('/').pop() }, Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, v.stringValue !== undefined ? v.stringValue : v.arrayValue ? JSON.stringify(v.arrayValue) : v.timestampValue || v.integerValue || ''])), { _raw: d.fields }));
}
async function authUser(email, name) {
  const base = 'http://' + AUTH_HOST + '/identitytoolkit.googleapis.com/v1/accounts:';
  let r = await fetch(base + 'signUp?key=demo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, displayName: name, returnSecureToken: true }) });
  let j = await r.json();
  if (j.error && /EMAIL_EXISTS/.test(j.error.message)) { r = await fetch(base + 'signInWithPassword?key=demo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }) }); j = await r.json(); }
  if (!j.localId) throw new Error('auth user ' + email);
  return j.localId;
}
const HUBDB = '(default)';   // ENFORCED mode: the hub collections live in the DEFAULT database of the demo- project, where the emulator applies rules (see hub-enforce.js)
let SEEDLAST = 0;
let OPS = 'ops', CSR = 'csr';   // fresh group ids for every configuration (the emulator keeps what an earlier run wrote)
async function seedWorld() {
  const now = Date.now();
  const k = now.toString(36); OPS = 'ops-' + k; CSR = 'csr-' + k;
  for (const [u, n] of [['sami', 'Sami'], ['umair', 'Umair']]) {
    const uid = await authUser(u + '@groovy.op', n);
    await put('(default)', 'user_accounts', uid, { username: u, role: 'worker', status: 'active', displayName: n, createdAt: now });
    await put('(default)', 'user_profiles', uid, { uid, username: u, updatedAt: now });
  }
  await authUser('afnan@groovy.op', 'Fake Owner');
  // groups of earlier runs keep their data in this emulator: take the two people out of them, so each person has exactly this run's groups
  const old = await (await fetch('http://' + FS_HOST + '/v1/projects/' + PROJECT + '/databases/' + HUBDB + '/documents/hub_groups?pageSize=200', { headers: H })).json();
  for (const d of old.documents || []) await put(HUBDB, 'hub_groups', d.name.split('/').pop(), { name: 'Retired', members: [], createdAt: new Date(now - 864e5 * 9), createdBy: 'afnan' });
  await put(HUBDB, 'hub_groups', OPS, { name: 'Operations', members: ['sami', 'umair'], createdAt: new Date(now - 864e5 * 3), createdBy: 'afnan' });
  await put(HUBDB, 'hub_groups', CSR, { name: 'CSR', members: ['sami'], createdAt: new Date(now - 864e5 * 3), createdBy: 'afnan' });
  const lines = ['Courier pickup is at four', 'Tags for the Eid batch are printed', 'Packing table two is free', 'Zip fault lot is set aside for QC', 'Sticker roll arrives tonight', 'Batch three is packed', 'Hoodies black L are low', 'Counting the cargo stock now'];
  let last = null;
  for (let i = 0; i < 70; i++) {
    const at = new Date(now - (70 - i) * 17 * 60000);
    last = at;
    await put(HUBDB, 'hub_groups/' + OPS + '/messages', 'seed' + String(i).padStart(3, '0'), { author: i % 3 ? 'umair' : 'sami', text: lines[i % lines.length] + ' (' + (i + 1) + ')', createdAt: at, kind: 'text', attachments: [] });
  }
  SEEDLAST = last.getTime();
  await put(HUBDB, 'hub_groups/' + OPS + '/reads', 'umair', { lastRead: last });
  await put(HUBDB, 'hub_groups/' + OPS + '/reads', 'sami', { lastRead: last });
  await put(HUBDB, 'hub_groups/' + CSR + '/messages', 'c1', { author: 'sami', text: 'Confirmation calls are done for today', createdAt: new Date(now - 3600000), kind: 'text', attachments: [] });
  await put(HUBDB, 'hub_groups/' + CSR + '/reads', 'sami', { lastRead: new Date(now - 3600000) });
}

const rows = []; let cur = {};
async function step(name, fn) {
  let ok = true, note = '';
  try { const r = await fn(); if (typeof r === 'string') note = r; if (r === false) ok = false; } catch (e) { ok = false; note = String(e.message || e).split('\n').slice(0, process.env.HUB_DEBUG ? 8 : 2).join(' ').slice(0, process.env.HUB_DEBUG ? 1200 : 300); }
  rows.push(Object.assign({}, cur, { name, ok, note }));
  console.log((ok ? 'PASS ' : 'FAIL ') + cur.vp + ' ' + cur.theme + ' | ' + name + (note ? ' | ' + note : ''));
}
const expect = (c, m) => { if (!c) throw new Error(m || 'expectation failed'); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms, what) { const t0 = Date.now(); let l; while (Date.now() - t0 < (ms || 3000)) { try { l = await fn(); if (l) return l; } catch (e) { l = e; } await sleep(40); } throw new Error('timed out (' + (ms || 3000) + 'ms): ' + what + (l && l.message ? ' ' + l.message : '')); }

const FAKES = () => {   // the FAKE media service (private photos: a message carries a reference; the screen asks for a short-lived link) and the FAKE messaging layer
    const svg = n => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><rect width="160" height="120" fill="#b9c2cf"/><circle cx="80" cy="60" r="28" fill="#eef1f5"/><text x="8" y="14" font-size="9">' + n + '</text></svg>');
    window.__resolves = 0; window.__mediaFail = false; window.__uploads = []; window.__notified = []; window.__permAsked = 0; window.__perm = 'default';
    hubdbSetUploader(async (f, ctx) => { const ref = 'hubmedia:hub/' + 'ab'.repeat(30) + String(window.__uploads.length).padStart(4, '0') + (/heic|heif/.test(f.type) ? '.heic' : '.png'); window.__uploads.push({ gid: ctx && ctx.gid, name: f.name }); return { url: ref, name: f.name, size: f.size, type: f.type }; });
    window.__downloads = [];
    hubdbSetResolver(async (att, o) => { window.__resolves++; if (window.__mediaFail) throw new Error('fake: unavailable'); if (o && o.download) window.__downloads.push(att.url); if (/\.heic$/.test(att.url) && !(o && o.download)) return { url: 'data:image/heic;base64,AAAAGGZ0eXBoZWljAAAAAG1pZjE=', expiresAt: Date.now() + 600000 }; return { url: svg(window.__resolves), expiresAt: Date.now() + 600000 }; });
    window.__hubpushFake = {
      messaging: { supported: async () => true, getToken: async () => 'fake-fcm-token-' + session.u + '-0123456789abcdef', deleteToken: async () => { localStorage.setItem('__fcm_deleted', '1'); } },
      perm: { get: () => window.__perm, request: async () => { window.__permAsked++; window.__perm = 'granted'; return 'granted'; } },
      notify: (gid, mid) => { window.__notified.push(gid + '/' + mid); },
    };
  };
async function person(base, user, vp, h, theme) {
  const touch = vp === 360;
  const iso = await launch({ viewport: { width: vp, height: h }, contextOptions: touch ? { hasTouch: true, isMobile: true, deviceScaleFactor: 1 } : { deviceScaleFactor: 1 } });
  await iso.context.addInitScript(t => { try { localStorage.setItem('groovy-theme', t); } catch (e) { /* */ } }, theme);
  const page = await iso.context.newPage();
  const w = { user, iso, page, errors: [], touch, denied: [] };
  page.on('pageerror', e => w.errors.push('pageerror: ' + String(e.message).slice(0, 160)));
  page.on('console', m => { if (/permission-denied|insufficient permissions/i.test(m.text())) w.denied.push(m.type() + ': ' + m.text().slice(0, 140)); });   // a refusal the screen swallowed would show here
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_|net::|offline/i.test(m.text())) w.errors.push('console: ' + m.text().slice(0, 160)); });
  await page.goto(base + '/?env=emulator', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#l-user', { state: 'visible', timeout: 20000 });
  await page.fill('#l-user', user); await page.fill('#l-pass', PASSWORD); await page.click('#login-btn');
  await page.waitForFunction(u => typeof session !== 'undefined' && session && session.u === u && !!document.getElementById('main-content'), user, { timeout: 25000 });
  await page.waitForTimeout(1000);
  await page.evaluate(u => { HUB_PILOT_USERS.push(u); KIT_PILOT_USERS.push(u); }, user);
  await page.evaluate(() => { window.__GV_ENV.hubDatabase = '(default)'; });   // emulator-only seam (js/hub-data.js hubdbOpen), set before the first Hub open
  await page.evaluate(FAKES);
  return w;
}
const open = async w => { await w.page.evaluate(() => showPage('hub')); await w.page.waitForSelector('[data-hub-shell]', { timeout: 15000 }); await w.page.waitForTimeout(500); };
const tab = (w, v) => w.page.click('[data-testid=hub-tab-' + v + ']');
const shot = async (w, name) => { await w.page.mouse.move(w.touch ? 0 : 640, w.touch ? 0 : 5); await w.page.waitForTimeout(250); await w.page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const texts = page => page.evaluate(() => Array.from(document.querySelectorAll('[data-hub] [data-slot=message-scroller-item][data-status]')).map(e => ({ t: (e.querySelector('p') || e).textContent.replace(/\s+/g, ' ').trim(), st: e.dataset.status, mine: e.dataset.mine })));
const hasText = (page, s) => page.evaluate(x => Array.from(document.querySelectorAll('[data-hub] [data-slot=message-scroller-item][data-status]')).some(e => e.textContent.includes(x)), s);
const statusOf = (page, s) => page.evaluate(x => { const e = Array.from(document.querySelectorAll('[data-hub] [data-slot=message-scroller-item][data-status]')).reverse().find(i => i.textContent.includes(x)); return e ? e.dataset.status : null; }, s);
const scrollInfo = page => page.evaluate(() => { const e = document.querySelector('[data-hub] [data-testid=hub-scroll]'); return e ? { top: Math.round(e.scrollTop), h: e.scrollHeight, c: e.clientHeight } : null; });
const sendText = async (w, s) => { const ta = w.page.locator('textarea[aria-label^="Message"]'); await ta.click(); await ta.fill(s); await ta.press('Enter'); };
const showAtt = (w, sel) => w.page.evaluate(q => { const e = Array.from(document.querySelectorAll(q)).pop(); if (e) e.scrollIntoView({ block: 'center' }); }, sel).then(() => w.page.waitForTimeout(350));
const tap = loc => loc.evaluate(el => el.click());
const pick = (w, text) => w.page.locator('[data-slot=message-scroller-item]', { hasText: text }).last().locator('p');
const countMsgs = page => page.evaluate(() => document.querySelectorAll('[data-hub] [data-slot=message-scroller-item][data-status]').length);

async function run(base, vp, h, theme) {
  cur = { vp: vp + 'x' + h, theme };
  const tag = vp + 'x' + h + '-' + theme; const phone = vp === 360; const tagKey = tag.replace(/[^a-z0-9]/g, '');
  await seedWorld();
  const S = await person(base, 'sami', vp, h, theme);
  const U = await person(base, 'umair', vp, h, theme);
  try {
    await open(S); await open(U);
    await step('both people open Hub on Today; Sami has two groups, Umair one (only the groups they are in)', async () => {
      await tab(S, 'groups'); await tab(U, 'groups');
      await until(() => S.page.evaluate(() => document.querySelectorAll('[data-group]').length === 2), 5000, 'Sami has 2 groups');
      await until(() => U.page.evaluate(() => document.querySelectorAll('[data-group]').length === 1), 5000, 'Umair has 1 group');
      const r = await S.page.evaluate(() => Array.from(document.querySelectorAll('[data-group]')).map(e => e.dataset.group));
      expect(r.join() === CSR + ',' + OPS, r.join()); await tab(S, 'today'); await tab(U, 'today');
    });
    await step('RULES ARE ENFORCED in this run (from the page, real sign-ins): unsigned and non-member reads/writes are refused (403), posting as somebody else is refused, a member cannot add people, a member\'s normal send is accepted', async () => {
      const a = Object.assign({ name: 'sami' }, await enforce.user('sami')), b = Object.assign({ name: 'umair' }, await enforce.user('umair'));
      const res = await enforce.proof(S.page, { gid: CSR, tag: tagKey, member: a, outsider: b });   // CSR has only Sami: Umair is the person who is not a member
      const bad = res.filter(r => !r.ok); expect(bad.length === 0, bad.map(r => r.name + ' -> ' + r.note).join(' | '));
      return res.length + ' checks, all as the rules say';
    });
    await step('alerts: after sign-in a quiet "Turn on alerts on this phone" line shows; nothing was asked of the browser or stored until a tap', async () => {
      const bar = await until(() => S.page.evaluate(() => { const b = document.querySelector('[data-testid=hub-alerts]'); return b && b.textContent; }), 5000, 'the alerts line');
      expect(/Turn on alerts on this phone/.test(bar), bar);
      await sleep(900);
      const asked = await S.page.evaluate(() => window.__permAsked); expect(asked === 0, 'the browser was asked ' + asked + ' times before any tap');
      expect((await listDocs(HUBDB, 'hub_devices/sami/tokens')).length === 0, 'a token was stored before the tap');
      const prop = await S.page.evaluate(() => { const b = document.querySelector('[data-testid=hub-alerts]'); const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), fits: r.right <= window.innerWidth + 1 }; }); expect(prop.fits && prop.h < 90, JSON.stringify(prop));
      await shot(S, 'alerts-' + tag + '-prompt');
    });
    await step('alerts: Sami taps "Turn on": one browser question, one token document for this device; Umair taps "Not now": nothing stored', async () => {
      await S.page.click('[data-testid=hub-alerts-on]');
      await until(() => S.page.evaluate(() => document.querySelector('[data-testid=hub-alerts]')?.dataset.state === 'on'), 4000, 'state on');
      expect(await S.page.evaluate(() => window.__permAsked) === 1, 'asked once');
      const docs = await listDocs(HUBDB, 'hub_devices/sami/tokens');
      expect(docs.length === 1 && /^fake-fcm-token-sami-/.test(docs[0].token) && docs[0].platform === 'web', JSON.stringify(docs.map(d => [d._id, d.token, d.platform])));
      await shot(S, 'alerts-' + tag + '-on');
      await U.page.click('[data-testid=hub-alerts-later]');
      await until(() => U.page.evaluate(() => !document.querySelector('[data-testid=hub-alerts]')), 2000, 'Umair\'s line is gone');
      expect(await U.page.evaluate(() => window.__permAsked) === 0 && (await listDocs(HUBDB, 'hub_devices/umair/tokens')).length === 0, 'Umair stored or asked something');
    });
    await step('the screen says it is live data: no "Sample messages" label', async () => { await tab(S, 'groups'); const t = await S.page.evaluate(() => document.querySelector('aside[aria-label=Groups]').textContent); expect(!/Sample messages/.test(t) && /Office team only/.test(t), t.slice(0, 80)); await tab(S, 'today'); });

    // Sami reads Operations (marker = newest), then types; Umair is on Today with Groups hidden
    await tab(S, 'groups');
    if (phone) await S.page.click('[data-group=' + OPS + ']'); else await S.page.click('[data-group=' + OPS + ']');
    await until(() => hasText(S.page, 'Batch three is packed (70)'), 6000, 'Sami sees the seeded messages');
    await step('Sami\'s own view: seeded messages load, the newest page only (30) with older on request', async () => {
      const n = await countMsgs(S.page); expect(n === 30, 'messages on screen ' + n);
      const o = await S.page.evaluate(() => !!document.querySelector('[data-testid=hub-older]')); expect(o, 'no older-messages hint');
    });
    await step('Sami types and presses Enter: the message appears at once as "Sending", then turns normal', async () => {
      await S.page.evaluate(() => { window.__sendLog = []; new MutationObserver(() => { const e = Array.from(document.querySelectorAll('[data-slot=message-scroller-item][data-status]')).find(i => i.textContent.includes('Order 48213 is packed')); if (e) window.__sendLog.push(e.dataset.status); }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); });
      await sendText(S, 'Order 48213 is packed');
      await until(async () => (await statusOf(S.page, 'Order 48213 is packed')) === 'sent', 4000, 'turns normal');
      const log = await S.page.evaluate(() => Array.from(new Set(window.__sendLog)).join());
      expect(/sending/.test(log) && /sent/.test(log), 'states seen: ' + log);
    });
    await step('after a message is saved the app asks the server to notify: the hook is called once for that message, with the group id', async () => {
      const n = await S.page.evaluate(() => window.__notified); expect(n.length === 1 && n[0].startsWith(OPS + '/'), JSON.stringify(n));
    });
    await step('Umair is on Today with Groups hidden: the Groups tab shows a badge "1" within a second', async () => {
      const t0 = Date.now(); await until(() => U.page.evaluate(() => { const b = document.querySelector('[data-testid=hub-tab-badge]'); return !!b && b.textContent.trim() === '1'; }), 1500, 'tab badge 1');
      expect(Date.now() - t0 < 1500);
      const v = await U.page.evaluate(() => getComputedStyle(document.querySelector('[data-testid=hub-layer-groups]')).visibility); expect(v === 'hidden', 'groups layer visibility ' + v);
      await shot(U, 'live-' + tag + '-1-umair-badge');
    });
    await step('Umair opens Groups: the "1 new message" line, the message, no badge, the marker is written', async () => {
      await tab(U, 'groups'); if (phone) await U.page.click('[data-group=' + OPS + ']');
      await until(() => hasText(U.page, 'Order 48213 is packed'), 4000, 'message in Umair\'s thread');
      const line = await until(() => U.page.evaluate(() => document.querySelector('[data-testid=hub-unread]')?.textContent), 3000, 'new messages line');
      expect(/^1 new message$/.test(line), line);
      // the read marker is written through the rules (Umair's own marker, as a member): it moves past the seeded one
      await until(async () => { const r = await fetch('http://' + FS_HOST + '/v1/projects/' + PROJECT + '/databases/' + HUBDB + '/documents/hub_groups/' + OPS + '/reads/umair', { headers: H }); const j = await r.json(); const t = j.fields && j.fields.lastRead && j.fields.lastRead.timestampValue; return t && Date.parse(t) > SEEDLAST; }, 6000, 'Umair\'s read marker did not move past the seeded one');
      const b = await U.page.evaluate(o => ({ tab: !!document.querySelector('[data-testid=hub-tab-badge]'), row: !!document.querySelector('[data-group=' + o + '] [data-testid=hub-badge]') }), OPS); expect(!b.tab && !b.row, JSON.stringify(b));
    });
    await step('Umair types; Sami sees it live within a second, without a reload', async () => {
      await sendText(U, 'Thanks, loading the courier bag now');
      const t0 = Date.now(); await until(() => hasText(S.page, 'Thanks, loading the courier bag now'), 1500, 'live message on Sami'); expect(Date.now() - t0 < 1500, 'took ' + (Date.now() - t0));
      const st = await statusOf(S.page, 'Thanks, loading'); expect(st === 'sent', st);
    });
    await step('Sami reacts with a thumbs up; Umair sees the chip within a second', async () => {
      await S.page.evaluate(() => { const items = Array.from(document.querySelectorAll('[data-slot=message-scroller-item][data-status]')); const it = items.reverse().find(i => i.textContent.includes('Thanks, loading')); it.scrollIntoView({ block: 'center' }); });
      await tap(pick(S, 'Thanks, loading the courier bag now'));
      await tap(S.page.locator('button[aria-label="React 👍"]').filter({ visible: true }).first());
      await until(() => U.page.evaluate(() => Array.from(document.querySelectorAll('[data-slot=message-scroller-item]')).some(i => i.textContent.includes('Thanks, loading') && /👍/.test(i.textContent))), 1500, 'chip on Umair');
      const mine = await S.page.evaluate(() => Array.from(document.querySelectorAll('[data-slot=message-scroller-item]')).find(i => i.textContent.includes('Thanks, loading')).querySelector('button[aria-label^="👍 from"]')?.getAttribute('aria-label'));
      expect(/Sami/.test(mine || ''), 'chip label ' + mine);
    });
    await step('a photo: Sami attaches a picture; the fake uploader runs; the tile appears for Sami and for Umair', async () => {
      await S.page.setInputFiles('[data-testid=hub-photo-input]', { name: 'floor.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
      await until(() => S.page.evaluate(() => !!document.querySelector('[data-testid=hub-picked]')), 2000, 'picked chip');
      await S.page.locator('textarea[aria-label^="Message"]').fill('Packing table from above');
      await S.page.click('button[aria-label=Send]');
      await until(() => S.page.evaluate(() => !!document.querySelector('[data-testid=hub-att-image]')), 4000, 'image tile on Sami');
      await until(() => U.page.evaluate(() => !!document.querySelector('[data-testid=hub-att-image]')), 3000, 'image tile on Umair');
      const ok = await U.page.evaluate(() => { const i = document.querySelector('[data-testid=hub-att-image]'); return i.complete && i.naturalWidth > 0; }); expect(ok, 'the picture did not load');
      await until(async () => (await statusOf(S.page, 'Packing table from above')) === 'sent', 4000, 'photo message turns normal');
      // PRIVATE: what is stored is a reference, never a web address
      const stored = (await listDocs(HUBDB, 'hub_groups/' + OPS + '/messages')).find(d => /Packing table from above/.test(d.text));
      const at = stored && stored._raw.attachments.arrayValue.values[0].mapValue.fields;
      expect(at && /^hubmedia:hub\/[0-9a-f]{64}\.png$/.test(at.url.stringValue), 'stored url ' + (at && at.url.stringValue));
      expect(await S.page.evaluate(() => window.__uploads.length === 1 && window.__uploads[0].gid) === OPS, 'the uploader was not told the group');
      await showAtt(S, '[data-testid=hub-att-image]'); await showAtt(U, '[data-testid=hub-att-image]'); await shot(S, 'photo-' + tag + '-sami'); await shot(U, 'photo-' + tag + '-umair');
    });
    await step('a photo whose link cannot be fetched shows a calm "Photo unavailable. Tap to retry." and the tap loads it', async () => {
      await U.page.evaluate(() => { window.__mediaFail = true; });
      await S.page.setInputFiles('[data-testid=hub-photo-input]', { name: 'shelf.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
      await until(() => S.page.evaluate(() => !!document.querySelector('[data-testid=hub-picked]')), 2000, 'picked chip');
      await S.page.locator('textarea[aria-label^="Message"]').fill('Shelf B after restock');
      await S.page.click('button[aria-label=Send]');
      await until(() => U.page.evaluate(() => document.querySelector('[data-testid=hub-att-unavailable]')?.textContent.trim()), 5000, 'unavailable tile on Umair');
      const txt = await U.page.evaluate(() => document.querySelector('[data-testid=hub-att-unavailable]').textContent.trim()); expect(txt === 'Photo unavailable. Tap to retry.', txt);
      const col = await U.page.evaluate(() => getComputedStyle(document.querySelector('[data-testid=hub-att-unavailable]')).color); expect(!/rgb\(2[0-9]{2}, [0-9]{1,2}, [0-9]{1,2}\)/.test(col), 'reddish text ' + col);
      await showAtt(U, '[data-testid=hub-att-unavailable]'); await shot(U, 'photo-' + tag + '-unavailable');
      await U.page.evaluate(() => { window.__mediaFail = false; });
      await tap(U.page.locator('[data-testid=hub-att-unavailable]'));
      await until(() => U.page.evaluate(() => { const i = Array.from(document.querySelectorAll('[data-testid=hub-att-image]')).pop(); return !!i && i.complete && i.naturalWidth > 0 && !document.querySelector('[data-testid=hub-att-unavailable]'); }), 4000, 'the retry loaded the picture');
    });
    await step('MUTE: Sami mutes Operations from the thread header menu: bell-off icon in the header and the list, stored with his marker, kept after a reload; turning it back on clears it', async () => {
      const iconsOf = (w) => w.page.evaluate(() => ({ head: !!document.querySelector('[data-testid=hub-muted-icon-head]'), list: !!document.querySelector('[data-group] [data-testid=hub-muted-icon]') }));
      expect(!(await iconsOf(S)).head, 'icon before muting');
      await S.page.click('[data-testid=hub-group-menu]');
      const label = await until(() => S.page.evaluate(() => document.querySelector('[data-testid=hub-mute-toggle]')?.textContent.trim()), 2000, 'the menu item');
      expect(label === 'Mute alerts for this group', label);
      await shot(S, 'mute-' + tag + '-menu');
      await tap(S.page.locator('[data-testid=hub-mute-toggle]'));
      await until(async () => (await iconsOf(S)).head, 3000, 'the bell-off icon in the header');
      if (!phone) expect((await iconsOf(S)).list, 'the bell-off icon in the group list');
      const mk = async () => { const r = await fetch('http://' + FS_HOST + '/v1/projects/' + PROJECT + '/databases/' + HUBDB + '/documents/hub_groups/' + OPS + '/reads/sami', { headers: H }); const j = await r.json(); return j.fields || {}; };
      await until(async () => (await mk()).muted?.booleanValue === true, 3000, 'muted:true stored with the marker');
      expect((await mk()).lastRead, 'the read marker was wiped by muting');
      await shot(S, 'mute-' + tag + '-on');
      await S.page.click('[data-testid=hub-group-menu]');
      const l2 = await until(() => S.page.evaluate(() => document.querySelector('[data-testid=hub-mute-toggle]')?.textContent.trim()), 2000, 'the menu item again');
      expect(l2 === 'Turn alerts back on', l2);
      await S.page.keyboard.press('Escape');
      // a reload: the mute is read back from the database
      await S.page.reload({ waitUntil: 'domcontentloaded' });
      await S.page.waitForFunction(u => typeof session !== 'undefined' && session && session.u === u && !!document.getElementById('main-content'), 'sami', { timeout: 25000 });
      await S.page.waitForTimeout(800);
      await S.page.evaluate(() => { HUB_PILOT_USERS.push('sami'); KIT_PILOT_USERS.push('sami'); });
      await S.page.evaluate(() => { window.__GV_ENV.hubDatabase = '(default)'; });
      await S.page.evaluate(FAKES); await S.page.evaluate(() => { window.__perm = 'granted'; });   // a reload keeps the phone's permission
      await open(S); await tab(S, 'groups');
      await until(() => S.page.evaluate(() => document.querySelectorAll('[data-group]').length === 2), 6000, 'groups after the reload');
      if (!phone) await until(async () => (await iconsOf(S)).list, 4000, 'the list icon after the reload');
      else { await S.page.click('[data-group=' + OPS + ']'); await until(async () => (await iconsOf(S)).head, 4000, 'the header icon after the reload'); }
      await shot(S, 'mute-' + tag + '-after-reload');
      if (!phone) await S.page.click('[data-group=' + OPS + ']');
      await S.page.click('[data-testid=hub-group-menu]');
      await tap(S.page.locator('[data-testid=hub-mute-toggle]'));
      await until(async () => !(await iconsOf(S)).head, 3000, 'icon gone after turning alerts back on');
      await until(async () => (await mk()).muted?.booleanValue === false, 3000, 'muted:false stored');
      await until(() => hasText(S.page, 'Batch three is packed (70)'), 6000, 'the chat is still there after muting and unmuting');
    });
    await step('HEIC: a HEIC the browser can decode becomes a JPEG (name .jpg, at most 2560 on the long side); one it cannot decode is uploaded as it is and shown as "Photo saved. Preview not available in this browser." with a Download action', async () => {
      const conv = await S.page.evaluate(async () => {
        const mkPng = async (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#c0c8d4'; x.fillRect(0, 0, w, h); x.fillStyle = '#334'; x.fillRect(0, 0, w / 2, h / 4); return new Promise(r => c.toBlob(r, 'image/png')); };
        const env = { createImageBitmap: createImageBitmap.bind(window), canvas: (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }, File };
        const out = {};
        let b = await mkPng(120, 80);
        const small = await hubmediaToJpeg(new File([b], 'IMG_0001.HEIC', { type: 'image/heic' }), env);
        const bm = small && await createImageBitmap(small);
        out.small = small && { name: small.name, type: small.type, size: small.size > 0, w: bm.width, h: bm.height };
        b = await mkPng(3200, 2400);
        const big = await hubmediaToJpeg(new File([b], 'big.heif', { type: '' }), env);
        const bb = big && await createImageBitmap(big);
        out.big = big && { name: big.name, type: big.type, w: bb.width, h: bb.height };
        out.bad = await hubmediaToJpeg(new File([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 104, 101, 105, 99])], 'IMG_0002.HEIC', { type: 'image/heic' }), env);
        return out;
      });
      expect(conv.small && conv.small.name === 'IMG_0001.jpg' && conv.small.type === 'image/jpeg' && conv.small.size && conv.small.w === 120 && conv.small.h === 80, JSON.stringify(conv.small));
      expect(conv.big && conv.big.name === 'big.jpg' && conv.big.w === 2560 && conv.big.h === 1920, JSON.stringify(conv.big));
      expect(conv.bad === null, 'a file this browser cannot decode must give null, got ' + JSON.stringify(conv.bad));
      await S.page.setInputFiles('[data-testid=hub-photo-input]', { name: 'IMG_0002.HEIC', mimeType: 'image/heic', buffer: Buffer.from([0, 0, 0, 24, 102, 116, 121, 112, 104, 101, 105, 99]) });
      await until(() => S.page.evaluate(() => !!document.querySelector('[data-testid=hub-picked]')), 2000, 'picked chip');
      await S.page.locator('textarea[aria-label^="Message"]').fill('Photo from an iPhone');
      await S.page.click('button[aria-label=Send]');
      const t = await until(() => U.page.evaluate(() => document.querySelector('[data-testid=hub-att-nopreview]')?.textContent), 6000, 'the calm tile on Umair');
      expect(/Photo saved\. Preview not available in this browser\./.test(t) && /Download/.test(t), t);
      expect(!(await U.page.evaluate(() => !!document.querySelector('[data-testid=hub-att-unavailable]'))), 'the broken-image state showed');
      const col = await U.page.evaluate(() => getComputedStyle(document.querySelector('[data-testid=hub-att-nopreview]')).color); expect(!/rgb\(2[0-9]{2}, [0-9]{1,2}, [0-9]{1,2}\)/.test(col), 'reddish text ' + col);
      await showAtt(U, '[data-testid=hub-att-nopreview]'); await shot(U, 'heic-' + tag + '-tile');
      const pop = U.page.context().waitForEvent('page', { timeout: 4000 }).catch(() => null);
      await tap(U.page.locator('[data-testid=hub-att-download]'));
      await until(() => U.page.evaluate(() => window.__downloads.length === 1), 3000, 'Download asked for a fresh link with download:true');
      const pg = await pop; if (pg) await pg.close().catch(() => {});
    });
    await step('edit: Sami edits his message; Umair sees "edited"', async () => {
      await tap(pick(S, 'Order 48213 is packed'));
      await tap(S.page.locator('button[aria-label="Edit message"]').filter({ visible: true }).first());
      const ta = S.page.locator('textarea[aria-label^="Message"]'); await ta.fill('Order 48213 is packed and ready'); await ta.press('Enter');
      await until(() => U.page.evaluate(() => Array.from(document.querySelectorAll('[data-slot=message-scroller-item]')).some(i => i.textContent.includes('packed and ready') && i.textContent.includes('edited'))), 2000, 'edited on Umair');
    });
    await step('delete: Sami deletes his reply within 15 minutes; it disappears for both', async () => {
      await sendText(S, 'Sent by mistake');
      await until(async () => (await statusOf(S.page, 'Sent by mistake')) === 'sent', 3000, 'sent');
      await tap(pick(S, 'Sent by mistake'));
      await tap(S.page.locator('button[aria-label="Delete message"]').filter({ visible: true }).first());
      await tap(S.page.locator('[data-testid=hub-delete-ask] button', { hasText: 'Delete' }));
      await until(async () => !(await hasText(S.page, 'Sent by mistake')) && !(await hasText(U.page, 'Sent by mistake')), 2500, 'gone for both');
    });
    await shot(S, 'live-' + tag + '-2-sami'); await shot(U, 'live-' + tag + '-2-umair');
    if (vp === 1280 && theme === 'light') {   // the proof picture: both people side by side
      await tab(U, 'groups');
      const a = fs.readFileSync(path.join(SHOTS, 'live-' + tag + '-2-sami.png')).toString('base64'); const b = fs.readFileSync(path.join(SHOTS, 'live-' + tag + '-2-umair.png')).toString('base64');
      const comp = await S.iso.context.newPage();
      await comp.setViewportSize({ width: 2570, height: 840 });
      await comp.setContent('<body style="margin:0;background:#222;display:flex;gap:10px;padding:0 5px;font:600 14px system-ui;color:#fff"><div><div style="padding:6px 4px">Sami (his browser)</div><img src="data:image/png;base64,' + a + '" width="1280"></div><div><div style="padding:6px 4px">Umair (another browser, signed in at the same time)</div><img src="data:image/png;base64,' + b + '" width="1280"></div></body>');
      await comp.screenshot({ path: path.join(SHOTS, 'two-people-1280.png') }); await comp.close();
    }

    // ---- the open chat survives a tab switch ----
    await step('tab switch: Umair scrolls up, types half a message, goes to Today and back: same group, same draft' + (phone ? ' (phone: back to the list first)' : ', same scroll position'), async () => {
      await U.page.evaluate(() => { const e = document.querySelector('[data-hub] [data-testid=hub-scroll]'); e.scrollTop = Math.max(0, e.scrollHeight - e.clientHeight - 350); });
      await sleep(400);
      const ta = U.page.locator('textarea[aria-label^="Message"]'); await ta.click(); await ta.fill('half a thought, not sent');
      const before = await scrollInfo(U.page);
      if (phone) { await U.page.evaluate(() => document.activeElement && document.activeElement.blur()); await U.page.click('button[aria-label="Back to groups"]'); }   // on a phone the switch steps aside while a thread is open
      await tab(U, 'today');
      await U.page.waitForSelector('[data-testid=hub-today]', { state: 'visible' }); await U.page.waitForTimeout(500);
      if (!phone) await shot(U, 'live-' + tag + '-3-umair-today');
      await tab(U, 'groups'); if (phone) await U.page.click('[data-group=' + OPS + ']'); await U.page.waitForTimeout(600);
      const after = await scrollInfo(U.page);
      const draft = await U.page.locator('textarea[aria-label^="Message"]').inputValue();
      const head = await U.page.evaluate(() => document.querySelector('section[aria-label$=thread] header').textContent);
      expect(/Operations/.test(head), 'thread header ' + head);
      expect(draft === 'half a thought, not sent', 'draft: ' + draft);
      if (!phone) expect(Math.abs(after.top - before.top) <= 3, 'scroll before ' + JSON.stringify(before) + ' after ' + JSON.stringify(after));
    });
    if (!phone) await step('while Umair is on Today, Sami\'s message still arrives live: the tab badge counts it, and opening Groups shows it with the line', async () => {
      await tab(U, 'today');
      await sendText(S, 'Courier is here');
      await until(() => U.page.evaluate(() => document.querySelector('[data-testid=hub-tab-badge]')?.textContent.trim() === '1'), 1500, 'badge 1 on Umair\'s Groups tab');
      await tab(U, 'groups'); await until(() => hasText(U.page, 'Courier is here'), 2000, 'message'); const line = await U.page.evaluate(() => document.querySelector('[data-testid=hub-unread]')?.textContent); expect(/^1 new message$/.test(line), line);
      const gone = await U.page.evaluate(() => !document.querySelector('[data-testid=hub-tab-badge]')); expect(gone);
    });
    await step('older messages: scrolling to the top loads the next page; the message that was at the top stays where it was', async () => {
      await U.page.evaluate(() => { const e = document.querySelector('[data-hub] [data-testid=hub-scroll]'); e.scrollTop = Math.max(e.scrollTop, 600); }); await sleep(1400);   // a person scrolls up from where they are
      await U.page.evaluate(() => { const e = document.querySelector('[data-hub] [data-testid=hub-scroll]'); e.scrollTop = 0; });
      await until(async () => (await countMsgs(U.page)) > 40, 4000, 'older page loaded');
      const n = await countMsgs(U.page); expect(n >= 60 || n > 40, 'count ' + n);
      const s2 = await scrollInfo(U.page); expect(s2.top > 100, 'scroll jumped to the top: ' + JSON.stringify(s2));
    });

    // ---- dropped connection and calm failures ----
    await step('a dropped connection: Umair offline sees "Sending" and an offline line; Sami sees nothing; back online it arrives once, in order', async () => {
      await U.page.evaluate(() => { const e = document.querySelector('[data-hub] [data-testid=hub-scroll]'); e.scrollTop = e.scrollHeight; });
      await U.iso.context.setOffline(true);
      await until(() => U.page.evaluate(() => !!document.querySelector('[data-testid=hub-offline]')), 3000, 'offline line');
      await U.page.locator('textarea[aria-label^="Message"]').fill(''); await sendText(U, 'Written while offline');
      await until(async () => (await statusOf(U.page, 'Written while offline')) === 'sending', 2000, 'sending on Umair');
      await sleep(1500);
      expect(!(await hasText(S.page, 'Written while offline')), 'Sami saw it while Umair was offline');
      expect((await statusOf(U.page, 'Written while offline')) === 'sending', 'left sending while offline');
      await shot(U, 'live-' + tag + '-4-umair-offline');
      await sendText(S, 'Sent while Umair was away');
      await until(() => hasText(S.page, 'Sent while Umair was away'), 2000, 'Sami own');
      await U.iso.context.setOffline(false);
      await until(() => hasText(S.page, 'Written while offline'), 30000, 'Sami receives the late message');
      await until(async () => (await statusOf(U.page, 'Written while offline')) === 'sent', 30000, 'Umair normal');
      const a = await texts(S.page), b = await texts(U.page);
      const ia = a.findIndex(x => /Written while offline/.test(x.t)), ib = b.findIndex(x => /Written while offline/.test(x.t));
      expect(a.filter(x => /Written while offline/.test(x.t)).length === 1 && b.filter(x => /Written while offline/.test(x.t)).length === 1, 'duplicated');
      expect(a.findIndex(x => /Sent while Umair was away/.test(x.t)) < ia && b.findIndex(x => /Sent while Umair was away/.test(x.t)) < ib, 'order differs from the server order');
      const off = await U.page.evaluate(() => !!document.querySelector('[data-testid=hub-offline]')); expect(!off, 'offline line still shown');
    });
    await step('a refused send, calm and tappable: shows "Not sent. Tap to retry." (no red), and the tap sends it', async () => {
      // a REAL refusal by the enforced rules: the next write is changed on its way out so that it names somebody else as the author (impersonation); the server's rules
      // answer permission-denied, the screen must show the calm retry line, nothing may be stored; the retry (not changed) is accepted
      await U.page.evaluate(() => { const orig = hubdbSdk.setDoc; hubdbSdk.setDoc = (ref, data, ...rest) => { hubdbSdk.setDoc = orig; window.__tampered = true; return orig(ref, Object.assign({}, data, { author: 'sami' }), ...rest); }; });
      await sendText(U, 'This one fails once');
      await until(async () => (await statusOf(U.page, 'This one fails once')) !== null, 2000, 'on screen');
      const st = await until(async () => { const s = await statusOf(U.page, 'This one fails once'); return s === 'failed' ? s : null; }, 5000, 'failed state');
      expect(st === 'failed');
      expect(await U.page.evaluate(() => window.__tampered === true), 'the tampered write was not made');
      expect((await listDocs(HUBDB, 'hub_groups/' + OPS + '/messages')).every(d => !/This one fails once/.test(d.text)), 'the refused message was stored');
      const line = await U.page.evaluate(() => { const b = document.querySelector('[data-testid=hub-retry]'); return b ? { t: b.textContent, color: getComputedStyle(b).color } : null; });
      expect(line && line.t === 'Not sent. Tap to retry.', JSON.stringify(line));
      const rgb = (line.color.match(/\d+(\.\d+)?/g) || []).map(Number); expect(!(rgb[0] > 150 && rgb[1] < 90 && rgb[2] < 90), 'the retry line is red: ' + line.color);
      await shot(U, 'live-' + tag + '-5-umair-not-sent');
      await U.page.click('[data-testid=hub-retry]');
      await until(async () => (await statusOf(U.page, 'This one fails once')) === 'sent', 20000, 'sent after the tap');
      await until(() => hasText(S.page, 'This one fails once'), 5000, 'Sami has it');
      const n = (await texts(S.page)).filter(x => /This one fails once/.test(x.t)).length; expect(n === 1, 'copies on Sami: ' + n);
    });
    await step('no console errors, no outside request, no horizontal overflow on either browser', async () => {
      for (const w of [S, U]) {
        // the Firestore web channel pings google.com/images/cleardot.gif to test the network when it was cut (setOffline above); the isolation aborts it, nothing leaves
        const live = w.iso.report.liveAttempts.filter(a => !/^https:\/\/www\.google\.com\/images\/cleardot\.gif/.test(a.url));
        expect(live.length === 0, w.user + ' live attempts: ' + JSON.stringify(live));
        const o = await w.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); expect(o <= 1, w.user + ' overflow ' + o);
        expect(w.errors.length === 0, w.user + ': ' + w.errors.slice(0, 2).join(' | '));
        expect(w.denied.length === 0, w.user + ' had refusals from the rules that no step expected: ' + w.denied.slice(0, 3).join(' | '));
      }
    });
    if (phone) {   // the phone picture: the list with its badge, then the open thread
      await step('phone: list view with unread badge, thread full screen, back to the list', async () => {
        await S.page.click('button[aria-label="Back to groups"]'); await sleep(300);
        if (!(await U.page.evaluate(() => !!document.querySelector('textarea[aria-label^="Message"]')))) await U.page.click('[data-group=' + OPS + ']');
        await sendText(U, 'Ping from Umair');
        await until(() => S.page.evaluate(o => !!document.querySelector('[data-group=' + o + '] [data-testid=hub-badge]'), OPS), 4000, 'badge in Sami\'s list');
        await shot(S, 'phone-' + tag + '-list');
        await S.page.click('[data-group=' + OPS + ']'); await S.page.waitForTimeout(700);
        const bar = await S.page.evaluate(() => getComputedStyle(document.getElementById('mob-nav')).display); expect(bar === 'none', 'bottom bar ' + bar);
        await shot(S, 'phone-' + tag + '-thread');
        if (theme === 'light') fs.copyFileSync(path.join(SHOTS, 'phone-' + tag + '-thread.png'), path.join(SHOTS, 'phone-360.png'));
        await S.page.click('button[aria-label="Back to groups"]'); await S.page.waitForTimeout(300);
        const list = await S.page.evaluate(() => document.querySelector('aside[aria-label=Groups]').offsetParent !== null); expect(list);
      });
    }
    await step('SIGN OUT: this phone\'s token document is deleted and the FCM token deleted, before the session ends', async () => {
      expect((await listDocs(HUBDB, 'hub_devices/sami/tokens')).length === 1, 'the token document should exist before sign out');
      await S.page.evaluate(() => { doLogout(); });
      await until(async () => (await listDocs(HUBDB, 'hub_devices/sami/tokens')).length === 0, 10000, 'the token document is gone');
      await S.page.waitForSelector('#l-user', { state: 'visible', timeout: 25000 });
      expect(await S.page.evaluate(() => localStorage.getItem('__fcm_deleted')) === '1', 'the FCM token was not deleted');
      expect(await S.page.evaluate(() => !localStorage.getItem('hubpush:on:sami')), 'this phone still thinks alerts are on');
    });
  } finally { await S.iso.close(); await U.iso.close(); }
}

(async () => {
  await enforce.load();   // hub rules candidate ENFORCED on the emulator's default database (see hub-enforce.js)
  const srv = await start(0); const base = 'http://localhost:' + srv.address().port;
  const configs = [[1280, 800, 'light'], [1280, 800, 'dark'], [360, 740, 'light'], [360, 740, 'dark']].filter(c => !ONLY || ONLY.split(',').includes(c[0] + 'x' + c[1] + '-' + c[2]));
  for (const [vp, h, theme] of configs) { try { await run(base, vp, h, theme); } catch (e) { cur = { vp: vp + 'x' + h, theme }; rows.push(Object.assign({}, cur, { name: 'setup', ok: false, note: String(e.message).slice(0, 300) })); console.log('FAIL ' + cur.vp + ' ' + theme + ' | setup | ' + e.message); } }
  srv.close();
  const bad = rows.filter(r => !r.ok);
  console.log('\n' + (rows.length - bad.length) + ' passed, ' + bad.length + ' failed');
  bad.forEach(r => console.log('  FAIL ' + r.vp + ' ' + r.theme + ' | ' + r.name + ' | ' + r.note));
  fs.writeFileSync(path.join(SHOTS, 'results.json'), JSON.stringify(rows, null, 1));
  process.exit(bad.length ? 1 : 0);
})();
