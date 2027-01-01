'use strict';
/* dev/emulator/roles-screens.js: browser test of the Roles page (js/roles-page.js, ui-kit/src/screens/roles/). NO Firebase emulator and no Java: the real
   index.html, css, scripts and kit are served from the repo, only the Firebase module script is swapped for a stand-in, and /.netlify/functions/role-grant is
   answered here by the REAL function on an in-memory Firestore with made-up people. Every outside request is blocked (isolation.js).
     (cd ui-kit && npm ci && npm run build)
     CHROME_BIN=<chrome> node dev/emulator/roles-screens.js [--only 1280-light] [--shots DIR] [--results FILE]
   Another screen of the Roles family reuses it: const R = require('./roles-screens'); R.start() serves, R.open(w, base, login, flags) signs in. */
const fs = require('fs');
const http = require('http');
const Module = require('module');
const os = require('os');
const path = require('path');
const kit = require('./kit-lib');
const ROOT = path.join(__dirname, '..', '..');
const ROL = require('../../js/roles-core.js');
const stub = require('../../tests/signup-stub.js');
const { QA_EMAIL, QA_UID } = require('../../netlify/lib/bridge-core.js');
const DAY = 86400000;
const { expect, arg } = kit;

/* ── the made-up company ── */
const PEOPLE = [['e1', 'Person Alfa', 'Founder', 'Management', 1], ['e2', 'Person Bravo', 'Operations', 'Management', 1], ['e3', 'Person Charlie', 'Cutting incharge', 'Cutting', 1], ['e4', 'Person Delta', 'QC head', 'Quality Check', 1],
  ['e5', 'Person Echo', 'QC Ops', 'Quality Check', 1], ['e6', 'Person Foxtrot', 'Fulfilment', 'Warehouse', 1], ['e7', 'Person Golf', 'Store manager', 'Store', 1], ['e8', 'Person Hotel', 'Packing', 'Warehouse', 1], ['e9', 'Person India', 'Helper', 'Kitchen', 0]]
  .concat(Array.from({ length: 60 }, (_, i) => ['f' + i, 'Worker Number ' + String(i + 1).padStart(2, '0'), 'Helper', 'Stitching', 0]));
const LOGINS = {
  owner: { u: 'testowner', name: 'Person Alfa', title: 'Founder', role: 'owner', r: ['own'], emp: 'e1' },
  ops: { u: 'testops', name: 'Person Bravo', title: 'Operations', role: 'manager', r: ['opm'], emp: 'e2' },
  coverer: { u: 'testcover', name: 'Person Echo', title: 'QC Ops', role: 'manager', r: ['qcc'], emp: 'e5' },
  qa: { u: 'claude', name: 'Claude (QA)', title: 'QA', role: 'owner', qa: true, r: [], emp: '' }
};
/* The company in the in-memory Firestore and Auth of tests/signup-stub.js, asked through the real netlify/functions/role-grant.js and role-expiry.js.
   S.skew moves the server's clock, S.clock() is one run of the 15-minute clock, S.off = the switch is off, S.fail = an answer that never got to the function. */
function company() {
  const S = { calls: [] }, load = Module._load;
  let env = null, turn = Promise.resolve();
  const real = Date.now;
  // One call at a time, with the stub as firebase-admin and the moved clock. Nothing in here waits for the outside, so the rest of the test keeps its own clock.
  const inside = f => (turn = turn.catch(() => {}).then(async () => {
    const keep = [process.env.ROLES_ENABLED, process.env.FIREBASE_SERVICE_ACCOUNT, console.error, console.log], at = real() + S.skew;
    Module._load = function (r) { return r === 'firebase-admin' ? env.fake : load.apply(this, arguments); };
    process.env.ROLES_ENABLED = S.off ? '' : '1'; process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"demo-test"}'; console.error = console.log = () => {}; Date.now = () => at;
    try { return await f(); } finally {
      Module._load = load; Date.now = real; console.error = keep[2]; console.log = keep[3];
      ['ROLES_ENABLED', 'FIREBASE_SERVICE_ACCOUNT'].forEach((k, i) => { if (keep[i] === undefined) delete process.env[k]; else process.env[k] = keep[i]; });
    }
  }));
  S.now = () => real() + S.skew;
  S.clock = () => inside(() => require('../../netlify/functions/role-expiry.js').handler({}));
  S.answer = body => inside(async () => { const r = await require('../../netlify/functions/role-grant.js').handler({ httpMethod: 'POST', headers: {}, body: JSON.stringify(body) }); return { status: r.statusCode, body: JSON.parse(r.body) }; });
  // An open role, as a grant leaves it. days: how long ago it started.
  S.hold = (role, employeeId, days, o) => {
    const uid = PEOPLE.find(p => p[0] === employeeId)[4] && ROL.rolById(role).kind !== 'label' ? 'U-' + employeeId : null, id = 'r' + (++S.n), from = S.now() - days * DAY;
    env.seed('role_assignments', id, Object.assign({ role, code: ROL.rolById(role).code, uid, employeeId, from, to: null, cover: null, reason: 'Set up', givenBy: 'U-e1', givenByEmployeeId: 'e1', givenAt: from, closing: null, endedAt: null, endedBy: null, endReason: null }, o));
  };
  S.failClaims = on => { env.authFail = on ? 'claims' : null; };
  S.emptyLog = () => { env.cols.role_log = {}; };
  S.reset = () => {
    env = stub.make(); S.env = env; Object.assign(S, { skew: 0, calls: [], fail: null, off: false, delay: 0, n: 0 });
    const byUid = {}, login = (uid, email, claims) => { byUid[uid] = env.users[email] = { uid, email, disabled: false }; env.claims[uid] = claims; };
    env.auth.getUser = async uid => { if (!byUid[uid]) throw Object.assign(new Error('nf'), { code: 'auth/user-not-found' }); return Object.assign({}, byUid[uid], { customClaims: env.claims[uid] }); };
    PEOPLE.forEach(([id, name, designation, department, has]) => {
      const username = has ? (Object.values(LOGINS).find(l => l.emp === id) || { u: 'test' + id }).u : '';
      env.seed('employees', id, { name, designation, department, username, status: 'active' });
      if (has) { login('U-' + id, username + '@groovy.op', { role: 'worker', empId: id }); env.seed('user_accounts', 'U-' + id, { username, employeeId: id, role: 'worker', status: 'active' }); }
    });
    login(QA_UID, QA_EMAIL, {});
    Object.values(LOGINS).forEach(l => { env.tokens['test-token:' + l.u] = l.qa ? { uid: QA_UID, email: QA_EMAIL } : { uid: 'U-' + l.emp, email: l.u + '@groovy.op' }; });
    [['owner', 'e1', 400], ['operations_manager', 'e2', 400], ['cutting_lead', 'e3', 300], ['qc_manager', 'e4', 30], ['qc_checker', 'e5', 30], ['stock_receiver', 'e6', 3], ['store_manager', 'e7', 330], ['packing', 'e8', 30], ['stitching_lead', 'e5', -4], ['facilities_staff', 'f0', 10], ['support_agent', 'f1', 2]].forEach(a => S.hold(...a));
    const line = (i, days, action, role, employeeId, byEmployeeId, reason) => env.seed('role_log', 'l' + i, { at: S.now() - days * DAY, action, assignmentId: 'x' + i, role, code: ROL.rolById(role).code, employeeId, uid: null, to: null, cover: null, handTo: null, by: 'U-' + byEmployeeId, byEmployeeId, reason });
    for (let i = 1; i <= 70; i++) line(i, 4 + i, i % 3 ? 'grant' : 'remove', i % 2 ? 'qc_checker' : 'packing', 'f' + (i % 60), 'e1', 'Season change, part ' + i);
    line(0, 3, 'grant', 'stock_receiver', 'e6', 'e2', 'Took over receiving');
  };
  S.reset();
  return S;
}

/* ── the server: the repo as files, the stand-in for Firebase, and role-grant ── */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
// The names index.html puts on window, answering from window.__seed (made-up documents by collection). Nothing is ever saved.
const STAND_IN = `<script>(function(){
  var snap=function(l){return{docs:l.map(function(x,i){return{id:x._id||x.id||String(i),exists:function(){return true;},data:function(){return x;}};}),size:l.length,empty:!l.length,forEach:function(f){this.docs.forEach(f);}};};
  var rows=function(c){return(window.__seed&&window.__seed[c&&c.col])||[];},ref=function(){return{col:arguments[1]};},pass=function(c){return c;},ok=function(){return Promise.resolve();};
  Object.assign(window,{db:{},rtdb:{},hrmdb:null,auth:{currentUser:{uid:'t',getIdToken:function(){return Promise.resolve('test-token:'+(session?session.u:''));},getIdTokenResult:function(){return Promise.resolve({claims:{r:session?session.r:[]}});}}},
    collection:ref,doc:ref,query:pass,orderBy:pass,where:pass,limit:pass,serverTimestamp:function(){return null;},getDoc:function(){return Promise.resolve({exists:function(){return false;},data:function(){return undefined;}});},
    getDocs:function(c){return Promise.resolve(snap(rows(c)));},setDoc:ok,updateDoc:ok,deleteDoc:ok,addDoc:function(){return Promise.resolve({id:'x'});},runTransaction:ok,writeBatch:function(){return{set:function(){},update:function(){},delete:function(){},commit:ok};},
    onSnapshot:function(){return function(){};},signInWithEmailAndPassword:function(){return Promise.reject(new Error('no sign-in here'));},signOut:ok,onAuthStateChanged:function(){return function(){};},updatePassword:ok,reauthenticateWithCredential:ok,EmailAuthProvider:{credential:function(){return{};}},
    setPersistence:ok,rtdbRef:pass,rtdbGet:function(){return Promise.resolve({val:function(){return null;},exists:function(){return false;}});},rtdbChild:pass,rtdbOnValue:function(){},rtdbOff:function(){}});
  window.fsList=function(c){return Promise.resolve((window.__seed&&window.__seed[c])||[]);};
  if(typeof window.__bootApp==='function')window.__bootApp();
})();</script>`;
function start() {
  const S = company();
  const srv = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    if (url === '/version.json') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"build":"test"}'); }
    if (url === '/.netlify/functions/role-grant') {
      let t = ''; req.on('data', d => { t += d; }); req.on('end', async () => {
        const body = JSON.parse(t || '{}'), f = S.fail;
        S.calls.push(Object.assign({}, body, { idToken: undefined }));
        const r = f ? { status: f.status, body: { ok: false, error: f.error } } : await S.answer(body);
        setTimeout(() => { res.writeHead(r.status, { 'content-type': 'application/json' }); res.end(JSON.stringify(r.body)); }, S.delay);
      });
      return;
    }
    const f = path.normalize(path.join(ROOT, url === '/' ? 'index.html' : url));
    if (!f.startsWith(ROOT + path.sep) || /[\\/]\.git([\\/]|$)/.test(f) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    if (path.basename(f) === 'index.html') return res.end(fs.readFileSync(f, 'utf8').replace(/<script type="module">[\s\S]*?<\/script>/, () => STAND_IN));
    fs.createReadStream(f).pipe(res);
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => ok({ base: 'http://localhost:' + srv.address().port, S, close: () => srv.close() })));
}
// Signs one made-up login in, in a freshly loaded page, with the flags given as {key: true}.
async function open(w, base, login, flags, seed) {
  const { page } = w;
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.evaluate(([l, keys, sd]) => {
    window.__seed = sd || {};
    keys.forEach(k => { (KIT_PILOT_SCREENS[k] = KIT_PILOT_SCREENS[k] || []).push(l.u); });
    session = Object.assign({ uid: 't', email: l.u + '@groovy.op', canPO: false, canFabric: false, stages: [] }, l);
    window.startApp();
  }, [LOGINS[login], Object.keys(flags || {}), seed]);
  await page.waitForFunction(() => document.getElementById('sidebar').innerHTML.length > 0 && currentPage, null, { timeout: 20000 });
  await page.waitForTimeout(300);
}
module.exports = { start, open, company, LOGINS, PEOPLE, DAY };

/* ── the test ── */
const ALL = { 'Roles:people': true, 'Roles:cover': true, 'Roles:log': true };
const SEED = {
  pos: [1, 2].map(i => ({ id: 'PO-90' + i, _id: 'PO-90' + i, flow: 2, code: 'T' + i, name: 'Test shirt', poStatus: 'in_production', currentStage: 'cutting', ts: '2026-12-20T05:00:00Z', entryStartedAt: Date.now() - 3600000, qty: 100 })),
  po_issue_requests: [{ id: 'PIR-1', status: 'pending', snapshot: [{ issued: 0, required: 5 }] }], printing_jobs: []
};
async function run() {
  const out = path.join(os.tmpdir(), 'roles-screens');
  const T = kit.create({ shots: out, results: path.join(out, 'results.md') }), { step, L } = T, server = await start(), S = server.S;
  const only = arg('only'), combos = [[1280, 'light'], [1280, 'dark'], [360, 'light'], [360, 'dark']].filter(c => !only || only === c[0] + '-' + c[1]), outside = [], t0 = Date.now();
  for (const [vp, theme] of combos) {
    const w = await T.world(vp, theme), page = w.page;
    page.setDefaultTimeout(8000);
    await page.clock.install();
    L.cur = { screen: 'roles', vp, theme, w };
    const k = '[data-testid=kit-roles]', $ = id => page.locator('[data-testid="' + id + '"]'), shot = async n => {   // the whole page in one picture: a window as tall as the page, because the header sticks
      const size = page.viewportSize(), tall = await page.evaluate(() => { scrollTo(0, 0); return document.querySelector('[data-testid$=-dialog]') ? 0 : Math.min(document.documentElement.scrollHeight, 1600); });
      if (tall > size.height) await page.setViewportSize({ width: size.width, height: tall });
      await page.waitForTimeout(250); await T.shot(w, n + '-' + vp + '-' + theme); if (tall > size.height) await page.setViewportSize(size);
    }, words = () => page.locator(k).innerText();
    const go = async tab => { if (await $('tab-' + tab).count()) await $('tab-' + tab).click(); await page.waitForSelector(k + '[data-tab=' + tab + ']'); };
    const show = async tab => { await page.evaluate(() => showPage('roles')); await page.waitForSelector(k + '[data-state=ready]'); if (tab) await go(tab); };
    const pick = async (id, text) => { await $(id).click(); await page.getByPlaceholder('Type a name').fill(text); await page.locator('[data-slot=command-item]').filter({ hasText: text }).first().click(); await page.waitForSelector('[data-slot=command-item]', { state: 'detached' }); };
    const select = async (id, text) => { await $(id).click(); await page.locator('[data-slot=select-item]').filter({ hasText: text }).first().click(); };
    const cancel = async () => { await page.getByRole('button', { name: 'Cancel' }).click(); await page.waitForSelector('[data-testid$=-dialog]', { state: 'detached' }); };
    const closed = id => page.waitForSelector('[data-testid=' + id + ']', { state: 'detached' });
    const reads = text => page.waitForFunction(t => document.getElementById('rpg-host').innerText.includes(t), text);
    const remove = () => page.locator('button[aria-label^="Remove "]:visible').first().click();
    const errorsOf = what => { const e = w.errors.filter(x => !/ERR_BLOCKED_BY_CLIENT|ERR_NAME_NOT_RESOLVED|ERR_FAILED/.test(x)); w.errors.length = 0; expect(!e.length, what + ': ' + e.join(' | ')); };
    const sent = a => S.calls.filter(c => c.action === a);
    const fits = async () => { const o = await page.evaluate(() => { const d = document.documentElement, h = document.getElementById('rpg-host'); return [d.scrollWidth - d.clientWidth, h ? h.scrollWidth - h.clientWidth : 0]; }); expect(o[0] <= 0 && o[1] <= 0, 'overflow ' + o); };
    const dialogFits = async id => { await page.waitForTimeout(150); const b = await $(id).boundingBox(), vh = page.viewportSize().height; expect(b && b.x >= 0 && b.x + b.width <= vp && b.y >= 0 && b.y + b.height <= vh, 'dialog ' + JSON.stringify(b)); const o = await $(id).evaluate(e => e.scrollWidth - e.clientWidth); expect(o <= 0, 'dialog scrolls sideways by ' + o); };
    const fresh = async (login, flags, page1) => { S.reset(); await open(w, server.base, login, flags, SEED); w.errors.length = 0; if (page1) await show(page1); };

    /* Flags off */
    await step('F1 flags off: no menu entry, no page, no role-grant call, no banner', async () => {
      await fresh('owner', {});
      const nav = await page.evaluate(() => { const more = [], o = window.openMobSheet; window.openMobSheet = (t, i) => more.push(...i.map(x => x.pageId)); window.openMoreSheet(); window.openMobSheet = o; return [!!document.getElementById('nav-roles'), more.includes('roles')]; });
      expect(nav.join() === 'false,false', 'menu ' + nav);
      await page.evaluate(() => showPage('store-inventory')); await page.evaluate(() => showPage('roles')); await page.waitForTimeout(500);
      expect(/not open for this login/.test(await page.locator('#main-content').innerText()), 'the page drew something'); expect(!S.calls.length, S.calls.length + ' calls'); expect(!(await page.locator('#rpg-cover-banner').count()), 'banner');
    });
    await step('F2 one flag on: only that tab, and a menu entry', async () => { await fresh('owner', { 'Roles:log': true }); await show(); expect(await page.locator(k).getAttribute('data-tab') === 'log' && !(await $('tab-people').count()), 'tabs'); expect(await page.evaluate(() => !!document.getElementById('nav-roles')), 'menu entry'); errorsOf('one tab'); });

    /* Part 1: every screen */
    await step('P1 the page opens from the menu', async () => {
      await fresh('owner', ALL);
      if (vp > 640) await page.locator('#nav-roles').click(); else { await page.evaluate(() => window.openMoreSheet()); await page.locator('#mob-sheet-items').getByText('Roles', { exact: true }).click(); }
      await page.waitForSelector(k + '[data-state=ready]');
    });
    await step('P1 Give or remove', async () => { await pick('rpg-person', 'Person Charlie'); await reads('Cutting Lead'); await fits(); await shot('people'); });
    await step('P1 a scheduled role, a person with no role and no login', async () => { await pick('rpg-person', 'Person Echo'); await reads('Starts '); await shot('people-scheduled'); await pick('rpg-person', 'Worker Number 03'); await $('no-roles').waitFor(); await reads('No login yet'); await fits(); });
    await step('P1 the person picker', async () => { await $('rpg-person').click(); await page.waitForTimeout(200); await fits(); await shot('person-picker'); await page.keyboard.press('Escape'); });
    await step('P1 the Add role dialog', async () => {
      await pick('rpg-person', 'Person Echo'); await $('add').click(); await select('role', 'Stock Receiver'); await $('check-ok').waitFor(); await dialogFits('add-dialog'); await shot('add-role');
      await select('role', 'Cutting Lead'); expect(/Held by Person Charlie/.test(await $('check-no').innerText()), 'held'); await dialogFits('add-dialog'); await shot('add-role-held');
      await $('role').click(); await page.waitForTimeout(200); await shot('role-list'); await page.keyboard.press('Escape'); await cancel();
    });
    await step('P1 the Remove dialog with open work', async () => { await pick('rpg-person', 'Person Charlie'); await remove(); await $('work').waitFor(); await dialogFits('remove-dialog'); await shot('remove-role'); await cancel(); });
    await step('P1 Cover', async () => { await go('cover'); await fits(); expect(/Choose who covers/.test(await $('cover-missing').innerText()), 'the reason Start cover is off'); await shot('cover'); await page.locator('#rpg-days').fill('20'); await $('over').waitFor(); await fits(); await shot('cover-over'); });
    await step('P1 Log', async () => { await go('log'); await $('log-more').waitFor(); await fits(); const pad = await page.locator(k).evaluate(e => parseFloat(getComputedStyle(e).paddingBottom)); expect(pad >= 96, 'room under the last row for the Report Bug button and bottom bar: ' + pad + 'px'); await shot('log'); });
    await step('P1 no console error on any screen', async () => { errorsOf('screens'); });
    await T.sweep(w, vp, theme, [['people', k, 'people'], ['cover', k, 'cover'], ['log', '[data-testid=log-more]', 'log']], k, '#rpg-host', null, async (pg, id, ready) => { await show(id); await pg.waitForSelector(ready); });

    /* States */
    await step('S1 loading, then the list', async () => { await fresh('owner', ALL); S.delay = 1200; await page.evaluate(() => showPage('roles')); await $('loading').waitFor(); await shot('state-loading'); S.delay = 0; await page.waitForSelector(k + '[data-state=ready]'); });
    await step('S2 not switched on yet (503)', async () => { await fresh('owner', ALL); S.off = true; await page.evaluate(() => showPage('roles')); await $('off').waitFor(); await fits(); await shot('state-off'); });
    await step('S3 an error, then Try again', async () => { await fresh('owner', ALL); S.fail = { status: 500, error: 'Something went wrong. Try again.' }; await page.evaluate(() => showPage('roles')); await $('failed').waitFor(); await fits(); await shot('state-error'); S.fail = null; await $('retry').click(); await page.waitForSelector(k + '[data-state=ready]'); });
    await step('S4 offline: the save says so, nothing is sent', async () => {
      await fresh('owner', ALL, 'people'); await pick('rpg-person', 'Worker Number 02'); await $('add').click(); await select('role', 'Packing Team'); await page.locator('#rpg-why').fill('Season help');
      await w.iso.context.setOffline(true); let t; try { await $('give').click(); await $('refused').waitFor(); t = await $('refused').innerText(); await shot('state-offline'); } finally { await w.iso.context.setOffline(false); }
      expect(/offline/i.test(t) && !sent('grant').length, t); await cancel();
    });
    await step('S5 an empty log', async () => { S.emptyLog(); await go('log'); await $('refresh').click(); await $('log-empty').waitFor(); });

    /* Part 2: every flow */
    await step('G1 give a role: the table and the log show it', async () => {
      await fresh('owner', ALL, 'people'); await pick('rpg-person', 'Worker Number 05'); await $('add').click(); expect(await $('give').isDisabled(), 'Give before a role'); await select('role', 'Bundling Worker'); expect(/opens no page/.test(await $('check-ok').innerText()), 'label words'); expect(await $('give').isDisabled(), 'Give without a reason');
      await page.locator('#rpg-why').fill('Joined the bundling table'); await $('give').click(); await closed('add-dialog'); await reads('Bundling Worker'); await go('log'); await reads('Joined the bundling table'); errorsOf('give');
    });
    await step('G2 a role with a start and an end day', async () => {
      const iso = n => page.evaluate(d => rpgIso(rpgNow() + d * 86400000), n);
      await go('people'); await pick('rpg-person', 'Person Hotel'); await $('add').click(); await select('role', 'Fulfilment Operator');
      await page.locator('#rpg-to').fill(await iso(-1)); await $('check-dates').waitFor(); await page.locator('#rpg-from').fill(await iso(2)); await page.locator('#rpg-to').fill(await iso(6)); await page.locator('#rpg-why').fill('Sale week'); await $('give').click(); await closed('add-dialog');
      const g = sent('grant').slice(-1)[0]; expect(g.to - g.from === 5 * DAY - 1, 'not five whole days: ' + (g.to - g.from) / DAY); await reads('Starts ');
    });
    await step('G3 no login yet: the role waits', async () => { await pick('rpg-person', 'Person India'); await $('add').click(); await select('role', 'Packing Team'); expect(/waits as pending/.test(await $('check-ok').innerText()), 'words'); await page.locator('#rpg-why').fill('New joiner'); await $('give').click(); await closed('add-dialog'); await reads('Waits for the first sign-in'); await shot('people-pending'); });
    await step('G4 a double click gives once', async () => { const n = sent('grant').length; await pick('rpg-person', 'Worker Number 06'); await $('add').click(); await select('role', 'QC Checker'); await page.locator('#rpg-why').fill('Extra hands'); S.delay = 400; await $('give').dblclick(); await closed('add-dialog'); S.delay = 0; expect(sent('grant').length === n + 1, sent('grant').length - n + ' sent'); });
    await step('G5 written down, the token could not be changed (502): it is shown as saved, once', async () => {
      const n = sent('grant').length; S.failClaims(true); await pick('rpg-person', 'Person Golf'); await $('add').click(); await select('role', 'QC Checker'); await page.locator('#rpg-why').fill('Second pair of eyes'); await $('give').click(); await closed('add-dialog'); S.failClaims(false);
      expect(/^Saved\. The role is recorded/.test(await page.locator('#toast').innerText()), await page.locator('#toast').innerText()); await reads('QC Checker'); expect(sent('grant').length === n + 1, 'sent again'); w.errors.length = 0;
    });
    await step('R1 refusals: held already, the payroll pair', async () => {
      await pick('rpg-person', 'Worker Number 06'); await $('add').click(); await select('role', 'QC Checker'); expect(/Already holds this role/.test(await $('check-has').innerText()), 'has');
      await select('role', 'Payroll Preparer'); await page.locator('#rpg-why').fill('Pay run'); await $('give').click(); await closed('add-dialog');
      await $('add').click(); await select('role', 'Payroll Checker'); expect(/cannot be both/.test(await $('check-no').innerText()) && await $('give').isDisabled(), 'pair'); await cancel(); errorsOf('refusals');
    });
    await step('R2 somebody else was first (409): the words are shown, the list is read again', async () => {
      await pick('rpg-person', 'Worker Number 07'); await $('add').click(); await select('role', 'Packing Team'); await page.locator('#rpg-why').fill('Second table');
      S.hold('packing', 'f6', 0); const n = sent('board').length;
      await $('give').click(); await $('refused').waitFor(); expect(/Already holds this role/.test(await $('refused').innerText()), 'words'); expect(sent('board').length > n, 'the list was not read again'); await dialogFits('add-dialog'); await shot('stale'); await cancel(); await reads('Packing Team'); w.errors.length = 0;
    });
    await step('O1 one-holder block, Use Cover, Start cover', async () => {
      await pick('rpg-person', 'Person Echo'); await $('add').click(); await select('role', 'Cutting Lead'); expect(await $('give').isDisabled(), 'Give is open'); await $('use-cover').click(); await page.waitForSelector(k + '[data-tab=cover]');
      expect(/Person Charlie/.test(await $('holder').innerText()), 'holder'); await pick('rpg-cover', 'Person Echo'); await page.locator('#rpg-days').fill('5'); const ends = await $('ends').innerText(); await $('start-cover').click(); await $('running').waitFor();
      await reads('Person Echo is covering until ' + ends); await reads('Covering for Person Charlie until ' + ends); await fits(); await shot('cover-running'); errorsOf('cover'); await go('people'); expect(/Person Echo covering until/.test(await $('seats').innerText()), 'seat row'); await shot('people-cover');
    });
    await step('O2 the cover ends by itself when its last day is over', async () => {
      const n = sent('board').length; S.skew = 6 * DAY; await S.clock(); await page.clock.fastForward(6 * DAY); await page.waitForFunction(() => !/covering until/.test(document.getElementById('rpg-host').innerText)); expect(sent('board').length > n, 'the list was not read again');
      expect(/Person Charlie/.test(await $('seats').innerText()), 'the holder is gone'); await go('log'); await $('refresh').click(); await reads('Cover ended'); await reads('Automatic'); await shot('log-cover-ended');
    });
    await step('O3 a longer cover needs an owner and a reason', async () => { await go('cover'); await pick('rpg-cover', 'Person Golf'); await page.locator('#rpg-days').fill('20'); expect(await $('start-cover').isDisabled(), 'open without a reason'); await page.locator('#rpg-ext').fill('Long leave'); await $('start-cover').click(); await $('running').waitFor(); expect(sent('grant').slice(-1)[0].extendReason === 'Long leave', 'extendReason'); });
    await step('O4 End cover now, with a reason', async () => { await $('end-cover').click(); await dialogFits('remove-dialog'); await shot('end-cover'); expect(await $('remove-go').isDisabled(), 'no reason'); await page.locator('#rpg-why').fill('Back early'); await $('remove-go').click(); await $('start-cover').waitFor(); });
    await step('X1 remove with open work: hand over, the seat is vacant, the log says it', async () => {
      await go('people'); await pick('rpg-person', 'Person Charlie'); await remove(); await $('work').waitFor(); expect(/2 cutting entries in progress/.test(await $('work').innerText()), await $('work').innerText());
      await page.locator('#rpg-why').fill('Moved to sampling'); expect(await $('remove-go').isDisabled(), 'no hand-over'); await pick('rpg-hand', 'Person Echo'); await dialogFits('remove-dialog'); await shot('remove-handover'); await $('remove-go').click(); await closed('remove-dialog');
      expect(sent('remove').slice(-1)[0].handTo === 'e5', 'handTo'); expect(/Vacant/.test(await $('seats').innerText()), 'vacant'); await shot('people-vacant'); await go('log'); await reads('Open work to Person Echo'); errorsOf('remove');
    });
    await step('X2 open work nobody can count: "not known", and nothing is forced', async () => { await go('people'); await pick('rpg-person', 'Person Hotel'); await remove(); await $('work-unknown').waitFor(); await page.locator('#rpg-why').fill('Left the table'); expect(!(await $('remove-go').isDisabled()), 'blocked'); await dialogFits('remove-dialog'); await shot('remove-unknown'); await $('remove-go').click(); await closed('remove-dialog'); });
    await step('X3 a vacant seat cannot be covered', async () => { await go('cover'); await select('seat', 'Cutting Lead'); await pick('rpg-cover', 'Person Echo'); expect(/Nobody holds this seat/.test(await $('cover-no').innerText()) && await $('start-cover').isDisabled(), 'open'); await shot('cover-vacant'); });
    await step('L1 the log loads more, nothing twice', async () => {
      await go('log'); await $('log-more').click(); await reads('part 70'); const all = (await words()).match(/part \d+/g) || []; expect(new Set(all).size === all.length && all.length === 70, all.length + ' rows, ' + new Set(all).size + ' different');
    });

    /* Who */
    await step('W1 the Operations Manager: no owner roles, not to oneself, 14 days', async () => {
      await fresh('ops', ALL, 'people'); await reads('Giving as Operations Manager'); await pick('rpg-person', 'Person Alfa'); await reads('Only an owner can');
      await $('add').click(); await select('role', 'Accountant'); expect(/Only an owner/.test(await $('check-no').innerText()), 'owner role'); await cancel(); await pick('rpg-person', 'Person Bravo'); await $('add').click(); await select('role', 'Packing Team'); expect(/yourself/.test(await $('check-no').innerText()), 'self'); await cancel();
      await go('cover'); await pick('rpg-cover', 'Person Echo'); await page.locator('#rpg-days').fill('15'); expect(/Only an owner can extend/.test(await $('over').innerText()) && await $('start-cover').isDisabled(), 'extension'); errorsOf('ops');
    });
    await step('W2 the covering person sees the banner, on the pages of that seat only', async () => {
      await fresh('coverer', { 'Roles:cover': true }); S.hold('store_manager', 'e5', 1, { to: S.now() + 3 * DAY, cover: { forEmployeeId: 'e7' } });
      await open(w, server.base, 'coverer', { 'Roles:cover': true }, SEED); await page.evaluate(() => showPage('store-inventory')); const b = page.locator('#rpg-cover-banner'); await b.waitFor({ state: 'visible' }); expect(/^Covering for Person Golf until \d/.test(await b.innerText()), await b.innerText()); await fits(); await T.shot(w, 'banner-' + vp + '-' + theme);
      await page.evaluate(() => showPage('profile')); expect(!(await b.isVisible()), 'on the profile page'); expect(!(await page.evaluate(() => !!document.getElementById('nav-roles'))), 'a menu entry for somebody who gives nothing'); expect(!sent('board').length, 'the board was read');
      S.skew = 4 * DAY; await page.clock.fastForward(4 * DAY); await page.evaluate(() => showPage('store-inventory')); await page.waitForTimeout(200); expect(!(await b.isVisible()), 'after its end');
    });
    await step('W3 the test login looks at every tab and can save nothing', async () => {
      await fresh('qa', {}, 'people'); await $('look').waitFor(); expect(await $('add').isDisabled(), 'Add'); expect(await page.evaluate(() => { const l = [...document.querySelectorAll('button[aria-label^="Remove "]')]; return l.length > 0 && l.every(b => b.disabled); }), 'Remove'); await shot('look-only');
      await go('cover'); await pick('rpg-cover', 'Person Echo'); expect(await $('start-cover').isDisabled(), 'Start cover'); await go('log'); await $('log-more').waitFor();
      const r = await page.evaluate(async () => { const a = await rpgActions.give('f3', 'packing', rpgIso(rpgNow()), '', 'Try it'), b = await fetch('/.netlify/functions/role-grant', { method: 'POST', body: JSON.stringify({ action: 'grant', idToken: 'test-token:claude' }) }); return [a.ok, b.status]; });
      expect(r.join() === 'false,403' && !sent('grant').length, r + ' ' + sent('grant').length); expect((await S.answer({ action: 'grant', idToken: 'test-token:claude', role: 'packing', employeeId: 'f3', reason: 'Try it' })).status === 403, 'server');
    });
    await step('K1 keyboard: the dialog keeps the focus, closes with Escape and gives it back; every control has a name', async () => {
      await fresh('owner', ALL, 'people'); await $('add').focus(); await page.keyboard.press('Enter'); await $('add-dialog').waitFor();
      for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !document.activeElement.closest('[data-testid=add],[data-testid=refresh],nav,#sidebar')), 'the focus left the dialog'); }
      await page.keyboard.press('Escape'); await closed('add-dialog'); await page.waitForTimeout(200); expect(await page.evaluate(() => document.activeElement.dataset.testid) === 'add', 'the focus went elsewhere');
      const bare = await page.evaluate(() => [...document.querySelectorAll('#rpg-host button,#rpg-host input')].filter(e => e.offsetParent && !(e.innerText || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || (e.id && document.querySelector('label[for="' + e.id + '"]')))).length); expect(!bare, bare + ' controls without a name');
    });
    outside.push(...w.iso.report.attempts); await w.iso.close();
  }
  server.close();
  const rows = T.rows, fail = rows.filter(r => !r.ok), slow = rows.filter(r => r.slow), file = arg('results') || path.join(out, 'results.md');
  fs.writeFileSync(file, ['# Roles page: browser test', '', 'Real Chrome, the real index.html, css, scripts and kit. Firebase is a stand-in with made-up people; role-grant and role-expiry are the real functions on an in-memory Firestore.',
    'Run ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC, ' + Math.round((Date.now() - t0) / 1000) + ' s. Outside addresses asked for and blocked: ' + outside.length + '.', '',
    '**' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, ' + slow.length + ' steps over 2 seconds.** A step is a whole flow with its page loads and clicks, not one screen.', '', '| Result | Width | Theme | Step | ms | Note |', '|---|---|---|---|---|---|']
    .concat(rows.map(r => '| ' + (r.ok ? 'PASS' : 'FAIL') + ' | ' + r.vp + ' | ' + r.theme + ' | ' + r.name.replace(/\|/g, '/') + ' | ' + r.ms + ' | ' + String(r.note || '').replace(/\|/g, '/') + ' |')).join('\n') + '\n');
  console.log('\n' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed; ' + file);
  process.exit(fail.length ? 1 : 0);
}
if (require.main === module) run().catch(e => { console.error(e); process.exit(1); });
