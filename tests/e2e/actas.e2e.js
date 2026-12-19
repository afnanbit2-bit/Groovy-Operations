#!/usr/bin/env node
/* ─────────────────────────────────────────────────────────────────────────
   tests/e2e/actas.e2e.js — Owner act-as, two-part browser test (Ammar's rule).

   The REAL index.html and the real scripts, served locally. Firebase is swapped for an in-memory Firestore
   (tests/smoke-board.js STUB) and a FAKE Auth (below); the act-as Netlify function is a stub endpoint
   (page.route). Nothing here reaches Firebase, Netlify or any production data.

     Part 1  flow test: key sheet -> confirm -> picker -> confirm -> acting -> blocked actions -> exit / expiry.
     Part 2  halt sweep: every page id, as a stub employee and as a stub manager, main buttons clicked.

   Run:  node tests/e2e/actas.e2e.js [--out DIR] [--only flow|sweep]
   Needs the preinstalled Playwright (require('playwright'), chromium). Writes DIR/results.json and screenshots.
   It proves the app code runs; it proves nothing about the live Firebase Auth, claims, rules or the real function.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..', '..');
const sb = require(path.join(ROOT, 'tests', 'smoke-board.js'));
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const argv = k => { const i = args.indexOf(k); return i > -1 ? args[i + 1] : null; };
const OUT = argv('--out') || '/tmp/actas-shots';
const ONLY = argv('--only');
fs.mkdirSync(OUT, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

// ── the fake Firebase Auth, in the page ────────────────────────────────────
// State lives in sessionStorage so a reload keeps the signed-in user (like session persistence).
// A custom token is 'ct:' + base64(JSON{uid,email,claims}); the right password for every account is "right".
function FAKEAUTH() {
  var KEY = '__fa', L = [], cur = null;
  function mk(j) {
    return { uid: j.uid, email: j.email, displayName: '', _j: j,
      getIdToken: function () { return Promise.resolve('idtok:' + j.uid + ':' + (j.claims && j.claims.actAs ? 'act' : 'own')); },
      getIdTokenResult: function () { return Promise.resolve({ claims: j.claims || {}, token: 't' }); } };
  }
  try { var s = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (s) cur = mk(s); } catch (e) {}
  function set(j) {
    cur = j ? mk(j) : null;
    try { if (j) sessionStorage.setItem(KEY, JSON.stringify(j)); else sessionStorage.removeItem(KEY); } catch (e) {}
    setTimeout(function () { L.forEach(function (f) { f(cur); }); }, 0);
  }
  var a = { get currentUser() { return cur; } };
  window.auth = a;
  window.onAuthStateChanged = function (au, f) { L.push(f); setTimeout(function () { f(cur); }, 20); return function () {}; };
  window.signInWithEmailAndPassword = function (au, email, pw) {
    if (pw !== 'right') return Promise.reject(Object.assign(new Error('bad'), { code: 'auth/invalid-credential' }));
    var u = String(email).split('@')[0];
    set({ uid: 'U-' + u, email: email, claims: {} });
    return Promise.resolve({ user: cur });
  };
  window.signInWithCustomToken = function (au, t) {
    var j = JSON.parse(atob(String(t).replace(/^ct:/, '')));
    set(j);
    return Promise.resolve({ user: cur });
  };
  window.signOut = function () { set(null); return Promise.resolve(); };
  // firebase's onSnapshot(q, next, err) AND onSnapshot(q, options, next, err); the shared stub only knows the first
  var os = window.onSnapshot;
  window.onSnapshot = function (q, a1, a2, a3) { return typeof a1 === 'function' ? os(q, a1, a2) : os(q, a2, a3); };
  window.setPersistence = function () { return Promise.resolve(); };
  window.browserSessionPersistence = { t: 'session' }; window.browserLocalPersistence = { t: 'local' };
}

function pageHtml(extra) {
  const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const noModule = idx.replace(/<script type="module">[\s\S]*?<\/script>/, '');
  const cols = sb.seedCols();
  const now0 = Date.now();
  ['waqas', 'mustafa'].forEach(u => { cols.mood_boards = cols.mood_boards || {}; cols.mood_boards['b-' + u] = { title: 'Probe board', ownerUid: 'U-' + u, ownerName: u, visibility: 'personal', sharedWith: [], zoom: 1, panX: 0, panY: 0, createdAt: now0, updatedAt: now0, connectors: [], unsorted: [], cards: [{ id: 'n1', type: 'text', text: 'Probe', name: 'Probe', x: 120, y: 120, w: 220, h: 120 }] }; });
  const pre = '<script>window.__SEED=' + JSON.stringify(cols) + ';window.__UID="U-x";window.__EMAIL="x@groovy.op";'
    + '</script><script>(' + sb.STUB.toString() + ')();(' + FAKEAUTH.toString() + ')();' + (extra || '') + '</script>';
  return noModule.replace('<head>', '<head>' + pre).replace('</body>', '<script>if(window.__bootApp)window.__bootApp();</script></body>');
}

function startServer() {
  return new Promise(res => {
    const server = http.createServer((req, r) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      if (url === '/' || url === '/index.html') { r.writeHead(200, { 'Content-Type': MIME['.html'] }); return r.end(pageHtml()); }
      const f = path.join(ROOT, path.normalize(url));
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('nf'); }
      r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(f).pipe(r);
    }).listen(0, '127.0.0.1', () => res({ server, base: 'http://127.0.0.1:' + server.address().port }));
  });
}

// ── the stub act-as endpoint ───────────────────────────────────────────────
const EMP = [
  { employeeId: 'E-WA', name: 'Waqas Ahmed', username: 'waqas', designation: 'Stitching Incharge', department: 'Stitching', hasLogin: true, isOwner: false, grade: 'G3' },
  { employeeId: 'E-MU', name: 'Mustafa Khan', username: 'mustafa', designation: 'Operations Manager', department: 'Operations', hasLogin: true, isOwner: false, grade: 'M2' },
  { employeeId: 'E-AM', name: 'Ammar Shah', username: 'ammar', designation: 'Co-founder', department: 'Management', hasLogin: true, isOwner: true },
  { employeeId: 'E-SA', name: 'Sana Iqbal', username: '', designation: 'Tailor', department: 'Stitching', hasLogin: false, isOwner: false },
  { employeeId: 'E-HA', name: 'Haris Ali', username: 'haris', designation: 'QC Manager', department: 'Quality', hasLogin: true, isOwner: false },
];
function actAsHandler(state) {
  return async route => {
    let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) {}
    state.calls.push(b.action);
    const json = (code, o) => route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(o) });
    if (!/^idtok:U-(afnan|ammar):own$/.test(String(b.idToken || ''))) return json(403, { ok: false, error: 'not allowed' });
    if (b.action === 'list') return json(200, { ok: true, employees: EMP });
    if (b.action === 'end') return json(200, { ok: true });
    if (b.action === 'start') {
      const e = EMP.find(x => x.employeeId === b.employeeId);
      if (!e || !e.hasLogin || e.isOwner) return json(403, { ok: false, error: 'no' });
      const email = e.username + '@groovy.op';
      const exp = Date.now() + state.ttlMs;
      const tok = 'ct:' + Buffer.from(JSON.stringify({ uid: 'U-' + e.username, email, claims: { actAs: 'U-afnan', actAsExp: exp, actId: 'L1' } })).toString('base64');
      return json(200, { ok: true, token: tok, email, expiresAt: exp });
    }
    return json(400, { ok: false, error: 'bad action' });
  };
}

// ── helpers ────────────────────────────────────────────────────────────────
const VPS = [{ n: '1280', w: 1280, h: 800, mobile: false }, { n: '360', w: 360, h: 740, mobile: true }];
const THEMES = ['light', 'dark'];
const results = [];
function rec(part, vp, theme, id, name, ok, note) { results.push({ part, vp, theme, id, name, ok: !!ok, note: note || '' }); }

async function newPage(browser, base, vp, theme, state, opts) {
  const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.mobile, isMobile: vp.mobile, deviceScaleFactor: vp.mobile ? 2 : 1, reducedMotion: 'reduce' });
  await ctx.addInitScript(t => { try { if (!localStorage.getItem('__seeded')) { localStorage.setItem('groovy-theme', t.theme); localStorage.setItem('__seeded', '1'); } } catch (e) {} }, { theme });
  if (opts && opts.saved) {
    await ctx.addInitScript(s => { try { if (!localStorage.getItem('groovy-accounts')) { localStorage.setItem('groovy-accounts', JSON.stringify(s.acc)); localStorage.setItem('groovy_remembered_user', s.first); } } catch (e) {} },
      { acc: opts.saved, first: Object.keys(opts.saved)[0] });
  }
  await ctx.route(/^https:\/\/(firestore|identitytoolkit|securetoken)\.googleapis\.com/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await ctx.route(/^(?!http:\/\/127\.0\.0\.1|https:\/\/(firestore|identitytoolkit|securetoken)\.googleapis\.com)/, r => r.abort());
  await ctx.route('**/.netlify/functions/act-as', actAsHandler(state));
  const page = await ctx.newPage();
  const errs = { console: [], page: [] };
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(m.text())) errs.console.push(m.text().slice(0, 200)); });
  page.on('pageerror', e => errs.page.push(String(e.message || e).slice(0, 200)));
  page.on('dialog', d => d.accept().catch(() => {}));
  page.errs = errs;
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  return page;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + '.png') }).catch(() => {});
const vis = async (page, sel) => page.locator(sel).first().isVisible().catch(() => false);
const txt = async (page, sel) => (await page.locator(sel).first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const acc = (...us) => { const o = {}; us.forEach((u, i) => { o[u] = { name: u[0].toUpperCase() + u.slice(1), at: Date.now() - i }; }); return o; };

async function openKeySheet(page) {
  await page.waitForSelector('#pass-fill-btn:not([hidden])', { timeout: 8000 });
  await page.click('#pass-fill-btn');
  await page.waitForSelector('#login-accounts:not([hidden])', { timeout: 4000 });
  await sleep(350);
}
async function toPicker(page) {
  await openKeySheet(page);
  await page.click('.aa-entry');
  await page.waitForSelector('#aa-confirm:not([hidden])');
  await sleep(350);
  await page.fill('#aa-pass', 'right');
  await page.click('#aa-confirm-btn');
  await page.waitForSelector('#aa-pick:not([hidden])', { timeout: 5000 });
  await sleep(350);
}
async function actAs(page, who) {
  await toPicker(page);
  await page.click('#aa-list .aa-row:not([disabled]) >> text=' + who);
  await page.waitForSelector('#aa-sure:not([hidden])');
  await sleep(300);
  await page.click('#aa-sure-go');
  await page.waitForSelector('#aa-banner', { timeout: 8000 });
  await sleep(500);
}

// ── Part 1 ─────────────────────────────────────────────────────────────────
async function part1(browser, base, vp, theme) {
  const P = 1, tag = vp.n + '-' + theme, R = (id, name, ok, note) => rec(P, vp.n, theme, id, name, ok, note);
  const state = { ttlMs: 30 * 60 * 1000, calls: [] };

  // (a) owner device vs non-owner device
  let page = await newPage(browser, base, vp, theme, state, { saved: acc('afnan', 'mustafa', 'waqas') });
  try {
    await openKeySheet(page);
    const names = (await page.locator('#login-acct-list .login-acct .login-acct-n').allInnerTexts()).map(r => r.trim());
    R('1a', 'owner device: key sheet shows the act-as row', await vis(page, '.aa-entry'), names.join(' | '));
    R('1a2', 'owner device: only the owner account + the row (no other accounts)', names.length === 2 && names[0] === 'Afnan' && /Sign in as an employee/.test(names[1]), names.join(' | '));
    await shot(page, 'T1-01-key-sheet-owner-' + tag);
  } catch (e) { R('1a', 'owner device key sheet', false, e.message.split('\n')[0]); }
  await page.context().close();
  // Cold device (a deploy preview, a new phone): nothing saved. The key button is shown (the browser can list saved passwords) and a real
  // tap must never be silent. "I clicked on the key icon, nothing happens" (Ammar, PR 146 preview). No stub shortcut: a real click.
  page = await newPage(browser, base, vp, theme, state, {});
  try {
    await page.waitForSelector('#pass-fill-btn:not([hidden])', { timeout: 8000 });
    await page.evaluate(() => { navigator.credentials.get = () => Promise.resolve(null); });   // the browser had nothing to offer, answered at once
    await page.click('#pass-fill-btn');
    await page.waitForSelector('#toast.show', { timeout: 3000 });
    const t = await txt(page, '#toast');
    R('1a0', 'cold device (nothing saved): tapping the key says why, never silent', /No saved accounts/.test(t), t);
    await shot(page, 'T1-00-key-cold-' + tag);
  } catch (e) { R('1a0', 'cold device key tap gives feedback', false, e.message.split('\n')[0]); }
  await page.context().close();
  page = await newPage(browser, base, vp, theme, state, { saved: acc('mustafa', 'waqas') });
  try {
    await openKeySheet(page);
    const names = (await page.locator('#login-acct-list .login-acct .login-acct-n').allInnerTexts()).map(r => r.trim());
    R('1a3', 'non-owner device: no act-as row, all saved accounts listed', !(await vis(page, '.aa-entry')) && names.length === 2, names.join(' | '));
    await shot(page, 'T1-02-key-sheet-non-owner-' + tag);
  } catch (e) { R('1a3', 'non-owner device key sheet', false, e.message.split('\n')[0]); }
  await page.context().close();

  // (b) wrong password, right password
  page = await newPage(browser, base, vp, theme, state, { saved: acc('afnan', 'mustafa') });
  try {
    await openKeySheet(page);
    await page.click('.aa-entry');
    await page.waitForSelector('#aa-confirm:not([hidden])'); await sleep(350);
    await shot(page, 'T1-03-confirm-' + tag);
    await page.fill('#aa-pass', 'wrong');
    await page.click('#aa-confirm-btn');
    await page.waitForSelector('#aa-err:not([hidden])', { timeout: 4000 });
    const err = await txt(page, '#aa-err');
    R('1b', 'wrong password shows the error and stays on the sheet', /not right/.test(err) && await vis(page, '#aa-confirm'), err);
    R('1b2', 'password field is cleared after use', (await page.inputValue('#aa-pass')) === '');
    await shot(page, 'T1-03b-confirm-error-' + tag);
    await page.fill('#aa-pass', 'right');
    await page.click('#aa-confirm-btn');
    await page.waitForSelector('#aa-pick:not([hidden])', { timeout: 5000 }); await sleep(350);
    R('1b3', 'right password opens the picker', true);
    // (c) picker
    const rowsAll = await page.locator('#aa-list .aa-row').count();
    const disabled = await page.locator('#aa-list .aa-row[disabled]').count();
    R('1c1', 'picker lists every employee; owners and no-login rows disabled', rowsAll === EMP.length && disabled === 2, rowsAll + ' rows, ' + disabled + ' disabled');
    const whys = await page.locator('.aa-why').allInnerTexts();
    R('1c2', 'disabled rows say why', whys.some(w => /Owners can/.test(w)) && whys.some(w => /No login yet/.test(w)), whys.join(' | '));
    await shot(page, 'T1-04-picker-' + tag);
    await page.fill('#aa-q', 'qual');
    await sleep(150);
    const f1 = await page.locator('#aa-list .aa-row').count();
    await page.fill('#aa-q', 'zzzz'); await sleep(150);
    const empty = await txt(page, '#aa-list');
    await page.fill('#aa-q', ''); await sleep(150);
    R('1c3', 'search filters by name/department/designation and shows an empty state', f1 === 1 && /Nobody matches/.test(empty), 'qual -> ' + f1 + ' row; zzzz -> "' + empty + '"');
    await page.locator('#aa-list .aa-row[disabled]').first().click({ force: true, timeout: 1500 }).catch(() => {});
    await sleep(250);
    R('1c4', 'tapping a disabled row does nothing', !(await vis(page, '#aa-sure')));
    await page.click('#aa-list .aa-row:not([disabled]) >> text=Waqas');
    await page.waitForSelector('#aa-sure:not([hidden])'); await sleep(350);
    const sure = await txt(page, '#aa-sure-t');
    R('1c5', 'tapping a person goes to the confirm sheet', /Sign in as Waqas\?/.test(sure), sure);
    await shot(page, 'T1-05-confirm-' + tag);
    await page.click('#aa-sure .btn-login-alt');
    await page.waitForSelector('#aa-pick:not([hidden])', { timeout: 3000 }); await sleep(300);
    R('1c6', 'Cancel returns to the picker (still signed in as owner for the check)', await vis(page, '#aa-pick') && !(await vis(page, '#aa-sure')));
    // (d) start
    await page.click('#aa-list .aa-row:not([disabled]) >> text=Waqas');
    await page.waitForSelector('#aa-sure:not([hidden])'); await sleep(300);
    await page.click('#aa-sure-go');
    await page.waitForSelector('#aa-banner', { timeout: 8000 }); await sleep(900);
    const bt = await txt(page, '#aa-banner .aa-t'), left = await txt(page, '#aa-banner .aa-left');
    R('1d1', 'acting: banner names the person and department', /Acting as Waqas/.test(bt) && /Stitching/.test(bt), bt);
    R('1d2', 'acting: 30-minute countdown shown', /^(30:00|29:\d\d)$/.test(left), left);
    R('1d3', 'acting: Exit button visible', await vis(page, '#aa-banner .aa-exit'));
    const title = await page.title();
    R('1d4', 'acting: tab title prefixed', /^\[Acting as Waqas\]/.test(title), title);
    R('1d5', 'acting: app shell visible below the banner (not covered)', await page.evaluate(() => { const t = document.querySelector('.topbar'); const b = document.getElementById('aa-banner').getBoundingClientRect(); return !!t && t.getBoundingClientRect().top >= b.bottom - 1; }));
    const bh = await page.evaluate(() => document.getElementById('aa-banner').getBoundingClientRect().height);
    R('1d6', 'banner is slim (<= 32px)', bh <= 32, bh + 'px');
    await shot(page, 'T1-06-acting-banner-' + tag);
    // (e) reload
    const before = left;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#aa-banner', { timeout: 10000 }); await sleep(900);
    const left2 = await txt(page, '#aa-banner .aa-left'), bt2 = await txt(page, '#aa-banner .aa-t');
    const toS = s => { const m = /(\d+):(\d+)/.exec(s); return m ? (+m[1]) * 60 + (+m[2]) : -1; };
    R('1e', 'reload while acting keeps banner, name and a running countdown (not reset)', /Acting as Waqas/.test(bt2) && toS(left2) > 0 && toS(left2) <= toS(before), before + ' -> ' + left2);
    // (f) blocked actions
    const blocked = {};
    for (const fn of ['openChangePasswordModal()', 'submitChangePassword()', "openOwnerResetModal('mustafa')", "submitOwnerReset('mustafa')", 'lockEnable()', 'lockDisable()']) {
      await page.evaluate(() => { const t = document.getElementById('toast'); t.className = 'toast'; t.textContent = ''; });
      await page.evaluate('window.' + fn).catch(() => {});
      await sleep(150);
      blocked[fn] = await txt(page, '#toast');
    }
    const okF = Object.values(blocked).every(t => /Not available while acting as someone else/.test(t));
    R('1f', 'change password / reset / lock enable+disable are refused with the toast', okF, okF ? '6 of 6' : JSON.stringify(blocked));
    const modalOpen = await page.evaluate(() => !!document.querySelector('[id*="change-pass"],[id*="chpw"]') && !!document.querySelector('.hrm-modal-back,.modal.show'));
    R('1f2', 'no change-password dialog opened', !modalOpen);
    await shot(page, 'T1-07-blocked-' + tag);
    // (g) exit
    await page.click('#aa-banner .aa-exit');
    await page.waitForSelector('.aa-endnote', { timeout: 10000 }); await sleep(500);
    const note = await txt(page, '.aa-endnote');
    R('1g1', 'Exit signs out and the sign-in screen shows the ended note', /Your acting session ended\. Sign in again as yourself\./.test(note) && !(await page.locator('#aa-banner').count()), note);
    R('1g1b', 'the end of the session was logged (act-as end called)', state.calls.includes('end'), state.calls.join(','));
    await shot(page, 'T1-08-session-ended-' + tag);
    const noteGone = await (async () => { await page.reload({ waitUntil: 'domcontentloaded' }); await sleep(600); return (await page.locator('.aa-endnote').count()) === 0; })();
    R('1g1c', 'the note is shown once', noteGone);
  } catch (e) { R('1x', 'flow aborted', false, e.message.split('\n')[0]); await shot(page, 'T1-FAIL-' + tag); }
  R('1z', 'no page errors / console errors in the flow', page.errs.page.length === 0 && page.errs.console.length === 0, page.errs.page.concat(page.errs.console).slice(0, 3).join(' || '));
  await page.context().close();

  // (g2) the 30-minute expiry: the page clock is fast-forwarded 30 minutes
  const st2 = { ttlMs: 30 * 60 * 1000, calls: [] };
  page = await newPage(browser, base, vp, theme, st2, { saved: acc('afnan') });
  try {
    await page.clock.install();
    await actAs(page, 'Waqas');
    await page.clock.fastForward(30 * 60 * 1000 + 2000);
    await page.waitForSelector('.aa-endnote', { timeout: 15000 });
    R('1g2', '30-minute expiry signs out and shows the ended note', /Your acting session ended/.test(await txt(page, '.aa-endnote')) && st2.calls.includes('end'));
  } catch (e) {
    // fall back: a 5-second session from the stub endpoint
    await page.context().close();
    const st3 = { ttlMs: 5000, calls: [] };
    page = await newPage(browser, base, vp, theme, st3, { saved: acc('afnan') });
    try { await actAs(page, 'Waqas'); await page.waitForSelector('.aa-endnote', { timeout: 20000 }); R('1g2', 'expiry (5s stub session; clock fast-forward failed: ' + e.message.split('\n')[0] + ')', true); }
    catch (e2) { R('1g2', 'expiry signs out and shows the ended note', false, e2.message.split('\n')[0]); }
  }
  await page.context().close();
}

// ── Part 2 ─────────────────────────────────────────────────────────────────
function pageIds() {
  const set = new Set();
  const files = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => path.join(ROOT, 'js', f)).concat([path.join(ROOT, 'index.html')]);
  files.forEach(f => { const s = fs.readFileSync(f, 'utf8'); let m; const re = /showPage\(\\?['"]([a-z0-9-]+)\\?['"]/g; while ((m = re.exec(s))) set.add(m[1]); });
  return [...set].sort();
}

const SWEEP_JS = () => {
  // runs in the page: what is visibly wrong right now?
  const vw = innerWidth;
  const main = document.getElementById('main-content');
  const bannerH = (document.getElementById('aa-banner') || { getBoundingClientRect: () => ({ bottom: 0 }) }).getBoundingClientRect().bottom;
  const text = main ? main.innerText.replace(/\s+/g, ' ').trim() : '';
  const vis = e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const spinners = [...document.querySelectorAll('.spinner,.loading,.loader,[class*="spin"],[class*="skeleton"]')].filter(e => vis(e) && !e.closest('#scr-login,#gv-overlay,#gv-progress,[hidden]')).length;
  const covered = [];
  document.querySelectorAll('body *').forEach(e => {
    if (e.id === 'aa-banner' || e.closest('#aa-banner')) return;
    const cs = getComputedStyle(e);
    if (cs.position !== 'fixed' && cs.position !== 'sticky') return;
    if (!vis(e)) return;
    const r = e.getBoundingClientRect();
    if (r.width < 60 || r.height < 20) return;
    if (/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(cs.backgroundColor) && !e.querySelector('button,a,input')) return;
    if (cs.pointerEvents === 'none') return;
    if (r.top < bannerH - 1 && r.bottom > 2 && r.height < innerHeight * 0.95) covered.push((e.id ? '#' + e.id : '') + '.' + String(e.className).split(' ').slice(0, 2).join('.') + ' top=' + Math.round(r.top));
  });
  const overflowX = document.documentElement.scrollWidth - vw;
  return { len: text.length, text: text.slice(0, 80), spinners, covered: covered.slice(0, 4), overflowX, scr: document.getElementById('scr-app') ? getComputedStyle(document.getElementById('scr-app')).display : '' };
};

async function part2(browser, base, vp, theme, who, ids) {
  const P = 2, tag = vp.n + '-' + theme + '-' + who.u, R = (id, name, ok, note) => rec(P, vp.n, theme, id + ':' + who.u, name, ok, note);
  const state = { ttlMs: 30 * 60 * 1000, calls: [] };
  const page = await newPage(browser, base, vp, theme, state, { saved: acc('afnan') });
  const issues = [], reached = [], takeovers = [];
  let clicks = 0;
  const note = (pg, kind, d) => issues.push({ pg, kind, d });
  try {
    await actAs(page, who.pick);
    await shot(page, 'T2-00-landing-' + tag);
    await page.addInitScript(() => {}).catch(() => {});
    const seenErr = { c: 0, p: 0 };
    for (const id of ids) {
      if (page.isClosed()) break;
      const e0c = page.errs.console.length, e0p = page.errs.page.length;
      const t0 = Date.now();
      const r = await Promise.race([
        page.evaluate(async id => { try { await window.showPage(id); return 'ok'; } catch (e) { return 'threw ' + e.message; } }, id),
        sleep(8000).then(() => 'timeout')]).catch(e => 'ctx ' + String(e.message).slice(0, 60));
      const dt = Date.now() - t0;
      if (r !== 'ok') note(id, 'showPage', r);
      if (dt > 2000) note(id, 'slow', 'showPage ' + dt + 'ms');
      await sleep(450);
      let s = await page.evaluate(SWEEP_JS).catch(() => null);
      if (!s) { note(id, 'eval', 'page not evaluable'); continue; }
      if (s.spinners) { await sleep(2500); s = await page.evaluate(SWEEP_JS).catch(() => s); if (s.spinners) note(id, 'spinner', s.spinners + ' still visible after 3s'); }
      const cur = await page.evaluate(() => { try { return currentPage; } catch (e) { return '?'; } }).catch(() => '?');
      reached.push(id + '>' + cur);
      if (s.len < 15 && !/only|access|permission/i.test(s.text)) note(id, 'blank', 'main-content text "' + s.text + '"');
      if (/permission|insufficient|not allowed|denied/i.test(s.text)) note(id, 'permission', s.text);
      if (s.overflowX > 1) note(id, 'overflowX', s.overflowX + 'px');
      if (s.covered.length) note(id, 'covered', s.covered.join('; '));
      if (!(await page.locator('#aa-banner').count())) { note(id, 'banner-lost', 'banner gone'); break; }
      // the full-screen takeover pages pin their own bar at the top: shoot them BEFORE any click, and assert the bar sits below the banner
      const tk = await page.evaluate(() => {
        const bars = [...document.querySelectorAll('.si-tk-bar,.ph-tk-bar,.pdv2-bar,.board-canvas-wrap')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
        const b = document.getElementById('aa-banner').getBoundingClientRect().bottom;
        return { n: bars.length, tops: bars.map(e => Math.round(e.getBoundingClientRect().top)), bannerBottom: Math.round(b) };
      }).catch(() => null);
      if (tk && tk.n) {
        takeovers.push(id + ' bars=' + tk.n + ' tops=' + tk.tops.join(','));
        if (tk.tops.some(t => t < tk.bannerBottom - 1)) note(id, 'covered', 'takeover bar top ' + tk.tops.join(',') + ' < banner bottom ' + tk.bannerBottom);
        await shot(page, 'T2-takeover-' + id + '-' + tag);
      }
      // click the main buttons
      const btns = await page.evaluate(() => {
        const out = []; const vp = innerWidth;
        document.querySelectorAll('#main-content button:not([disabled]), #main-content .btn, #main-content [role="button"], #main-content .tab, #main-content .gp-tab').forEach((e, i) => {
          const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
          if (r.width < 8 || r.height < 8 || cs.visibility === 'hidden' || cs.display === 'none' || r.top > innerHeight) return;
          if (/delete|remove|logout|sign out|exit/i.test(e.innerText || e.getAttribute('aria-label') || '')) return;
          e.setAttribute('data-sw', String(out.length)); out.push((e.innerText || e.getAttribute('aria-label') || e.className || '').replace(/\s+/g, ' ').trim().slice(0, 30));
        });
        return out.slice(0, 5);
      }).catch(() => []);
      for (let i = 0; i < btns.length; i++) {
        const t1 = Date.now(); clicks++;
        const res = await page.evaluate(async i => {
          const e = document.querySelector('[data-sw="' + i + '"]'); if (!e) return 'gone';
          let muts = 0; const mo = new MutationObserver(l => { muts += l.length; }); mo.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
          const href = location.href;
          e.click();
          await new Promise(r => setTimeout(r, 350));
          mo.disconnect();
          return { muts, moved: href !== location.href };
        }, i).catch(() => 'err');
        const d = Date.now() - t1;
        if (res && res.muts === 0 && !res.moved) note(id, 'dead?', '"' + btns[i] + '" no visible reaction');
        if (d > 2000 + 350) note(id, 'slow', 'click "' + btns[i] + '" ' + d + 'ms');
        if (!(await page.locator('#aa-banner').count())) { note(id, 'banner-lost', 'after clicking "' + btns[i] + '"'); break; }
        await page.keyboard.press('Escape').catch(() => {});
      }
      if (page.errs.console.length > e0c) note(id, 'console', page.errs.console.slice(e0c, e0c + 2).join(' || '));
      if (page.errs.page.length > e0p) note(id, 'pageerror', page.errs.page.slice(e0p, e0p + 2).join(' || '));
      await page.evaluate(() => { document.querySelectorAll('.hrm-modal-back,.po-dlg,.modal-back,[class*="modal-back"],[class*="dlg-back"]').forEach(e => { try { e.remove(); } catch (_) {} }); }).catch(() => {});
      if (['dashboard', 'profile', 'qc-dept'].includes(id)) await shot(page, 'T2-' + id + '-' + tag);
    }
    // the board canvas is a full-screen takeover with its own top bar (z-index 120): open a real board and check it clears the banner
    await page.evaluate(id => { window.boardsOpen(id); }, 'b-' + who.u).catch(() => {});
    await sleep(900);
    const bc = await page.evaluate(() => { const w = document.querySelector('.board-canvas-wrap'); if (!w) return null; const r = w.getBoundingClientRect(); const bar = w.querySelector('.board-topbar,.board-bar,header,[class*="topbar"]'); const br = bar ? bar.getBoundingClientRect() : r; return { top: Math.round(r.top), bottom: Math.round(r.bottom), barTop: Math.round(br.top), vh: innerHeight, banner: Math.round(document.getElementById('aa-banner').getBoundingClientRect().bottom) }; }).catch(() => null);
    if (!bc) note('board-canvas', 'blank', 'no .board-canvas-wrap after boardsOpen'); else {
      takeovers.push('board-canvas top=' + bc.top + ' barTop=' + bc.barTop + ' bottom=' + bc.bottom + ' vh=' + bc.vh);
      if (bc.top < bc.banner - 1 || bc.barTop < bc.banner - 1) note('board-canvas', 'covered', JSON.stringify(bc));
      if (bc.bottom > bc.vh + 1) note('board-canvas', 'overflowY', 'bottom ' + bc.bottom + ' > viewport ' + bc.vh);
      await shot(page, 'T2-takeover-board-canvas-' + tag);
    }
  } catch (e) { note('-', 'aborted', e.message.split('\n')[0]); await shot(page, 'T2-FAIL-' + tag); }
  const hard = issues.filter(i => !['dead?'].includes(i.kind));
  R('2', 'halt sweep over ' + ids.length + ' pages: no blank/spinner/permission/error/overflow/covered/slow', hard.length === 0, hard.length ? hard.slice(0, 40).map(i => i.pg + ':' + i.kind + ' ' + i.d).join(' ;; ') : '');
  R('2d', 'dead-button candidates (' + clicks + ' buttons clicked; clicked with no DOM reaction in 350ms; may be legitimate on empty data)', true, issues.filter(i => i.kind === 'dead?').length + ' candidates: ' + issues.filter(i => i.kind === 'dead?').slice(0, 25).map(i => i.pg + '/' + i.d).join(' ;; '));
  fs.writeFileSync(path.join(OUT, 'sweep-pages-' + tag + '.txt'), reached.join('\n') + '\n--takeovers\n' + takeovers.join('\n') + '\n--clicks ' + clicks);
  fs.writeFileSync(path.join(OUT, 'sweep-issues-' + tag + '.json'), JSON.stringify(issues, null, 1));
  await page.context().close();
}

(async () => {
  const { server, base } = await startServer();
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const jobs = [];
  if (ONLY !== 'sweep') for (const vp of VPS) for (const th of THEMES) jobs.push(() => part1(browser, base, vp, th));
  const ids = pageIds();
  if (ONLY !== 'flow') for (const vp of VPS) for (const th of THEMES) {
    jobs.push(() => part2(browser, base, vp, th, { u: 'waqas', pick: 'Waqas' }, ids));
    jobs.push(() => part2(browser, base, vp, th, { u: 'mustafa', pick: 'Mustafa' }, ids));
  }
  // a few at a time
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (i < jobs.length) { const j = jobs[i++]; try { await j(); } catch (e) { rec(0, '-', '-', 'x', 'job crashed', false, e.message.split('\n')[0]); } } }));
  await browser.close(); server.close();
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  const bad = results.filter(r => !r.ok);
  console.log('checks: ' + results.length + ', passed: ' + (results.length - bad.length) + ', failed: ' + bad.length);
  bad.forEach(b => console.log('FAIL part' + b.part + ' ' + b.vp + ' ' + b.theme + ' ' + b.id + ' ' + b.name + ' -> ' + b.note.slice(0, 600)));
  process.exit(bad.length ? 1 : 0);
})();
