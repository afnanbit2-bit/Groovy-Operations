#!/usr/bin/env node
/* tests/e2e-qc/screens-rig.js: drive the QC screens by hand or by script, on this machine only, with made-up data. Not a suite (tests/run.js does not run it).
     node tests/e2e-qc/screens-rig.js [--rules open]           smoke: every login signs in on the emulators, lands on a page, and is screenshotted
     node tests/e2e-qc/screens-rig.js --serve [--rules open]   keeps it running and prints the addresses and the password (Ctrl-C stops it)
     node tests/e2e-qc/screens-rig.js --matrix                 which v1 saves the repo's firestore.rules refuse
   In a script:
     const { start } = require('<repo>/tests/e2e-qc/screens-rig.js');
     const rig = await start({ rules: 'repo' | 'open' });      // free ports are picked, so several rigs can run side by side
     const page = await rig.pageAs('qcteam', { width: 360 | 1280, touch, theme: 'light' | 'dark', switchOn: true, whr: false, source: 'work' | 'base' });
     page.rig = { errors: [], noise: [], dialogs: [], ctx, login }        errors = page errors, console errors and failed requests that matter; noise = known emulator noise
     rig.pos (named PO ids), rig.PIN (first name -> PIN), rig.people, rig.db.get/list/put, rig.reseed(), rig.setRules(mode), rig.setOffline(page, on),
     rig.shot(page, name), rig.mockShot(screen, width, theme), rig.overflow(page), rig.timed(page, fn, ready), rig.stop()
   RULES: 'repo' = the repo's firestore.rules. 'open' = a throwaway file that allows every signed-in save. A pass in 'open' says nothing about the live rules: every
   result carries rig.rules, print it. SWITCH: turned on in the SERVED copy only; the files on disk stay off.
   SAFETY: tests/e2e-qc/guard.js applies (demo- project, 127.0.0.1 only, any other request aborted, a Firebase / Google host is a violation: stop() throws).
   TOOLS: env QC_RIG_TOOLS = a folder with node/node_modules (playwright-core, firebase-tools, firebase-admin) and optionally a JRE under jre/. Uses the installed Google
   Chrome with a throwaway profile. Design file for mockShot: env QC_RIG_MOCK (kept outside the repo). Screenshots: env QC_RIG_SHOTS. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), net = require('net'), cp = require('child_process'), crypto = require('crypto');
const G = require('./guard.js');
const { buildSeed, POS, PEOPLE } = require('./screens-seed.js');
const ROOT = path.join(__dirname, '..', '..'), PROJECT = 'demo-groovy-ops';
const TOOLS = process.env.QC_RIG_TOOLS || path.join(os.tmpdir(), 'qc-rig-tools');
const MOCK = process.env.QC_RIG_MOCK || '';
const SHOTS = process.env.QC_RIG_SHOTS || path.join(os.tmpdir(), 'qc-rig-shots');
const BASE_REF = process.env.QC_RIG_BASE_REF || 'origin/claude/project-thread-ivken1';   // source 'base' = the newest version of it that this checkout has merged
const LOGINS = ['qcteam', 'packing', 'haris', 'faizan', 'shahmeer', 'mustafa', 'afnan', 'ammar', 'claude', 'umair'];
const MOCK_ROLE = { ck: 'checker', station: 'checker', mg: 'manager', pk: 'packing', rc: 'receiver', po: 'checker', older: 'checker' };
const OPEN_RULES = "rules_version = '2';\nservice cloud.firestore {\n  match /databases/{database}/documents {\n    match /{document=**} { allow read, write: if request.auth != null; }\n  }\n}\n";
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon' };

// Always a port the system picks. All are held open together, so one rig never gets a port twice, and closed only when the emulators are about to take them.
// Another program can still take one in that moment: start() then tries again with new ports.
const holdPort = () => new Promise((res, rej) => { const s = net.createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => res({ port: s.address().port, free: () => new Promise(r => s.close(r)) })); });
const PORT_TAKEN = /port taken|EADDRINUSE|address already in use|is not open on|could not start .*port|Port \d+ .*(taken|in use)/i;
// what this process started and has not stopped yet: ended when the process ends, in whatever way it ends
const LIVE = new Set();
const endAll = () => { LIVE.forEach(f => { try { f(); } catch (e) { /* gone */ } }); LIVE.clear(); };
const descendants = pid => {
  const rows = cp.execFileSync('ps', ['-axo', 'pid=,ppid=']).toString().trim().split('\n').map(l => l.trim().split(/\s+/).map(Number)), out = [pid];
  for (let i = 0; i < out.length; i++) rows.forEach(r => { if (r[1] === out[i]) out.push(r[0]); });
  return out.slice(1);
};
let hooked = false;
function hookEnds() {
  if (hooked) return; hooked = true;
  process.on('exit', endAll);   // also the way out of an exception nobody caught
  for (const [sig, n] of [['SIGINT', 2], ['SIGTERM', 15], ['SIGHUP', 1]]) process.on(sig, () => { endAll(); process.exit(128 + n); });
}
const toFs = v => v === null || v === undefined ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : Array.isArray(v) ? { arrayValue: { values: v.map(toFs) } } : { mapValue: { fields: fieldsOf(v) } };
const fieldsOf = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, toFs(v)]));
const fromFs = f => 'stringValue' in f ? f.stringValue : 'integerValue' in f ? Number(f.integerValue) : 'doubleValue' in f ? f.doubleValue : 'booleanValue' in f ? f.booleanValue : 'nullValue' in f ? null : 'timestampValue' in f ? f.timestampValue
  : 'arrayValue' in f ? (f.arrayValue.values || []).map(fromFs) : 'mapValue' in f ? docOf(f.mapValue.fields) : undefined;
const docOf = fields => Object.fromEntries(Object.entries(fields || {}).map(([k, x]) => [k, fromFs(x)]));

async function start(opts) {
  for (let t = 1; ; t++) { try { return await startOnce(opts); } catch (e) { if (t > 4 || !PORT_TAKEN.test(String(e && e.message))) throw e; console.log('screens-rig: a port was taken by another program, trying again'); } }
}
async function startOnce(opts) {
  const o = opts || {};
  const nm = path.join(TOOLS, 'node', 'node_modules'), need = ['playwright-core', 'firebase-tools', 'firebase-admin'].filter(x => !fs.existsSync(path.join(nm, x)));
  if (need.length) throw new Error('screens-rig: missing in ' + nm + ': ' + need.join(', ') + '. Run there: npm i playwright-core firebase-tools@13 firebase-admin@13');
  const java = (() => { const d = path.join(TOOLS, 'jre', 'x'); if (!fs.existsSync(d)) return ''; return fs.readdirSync(d).map(x => path.join(d, x, 'Contents', 'Home')).filter(x => fs.existsSync(path.join(x, 'bin', 'java')))[0] || ''; })();
  const held = {}, port = {}; for (const k of ['fs', 'auth', 'ws', 'hub', 'log', 'none']) { held[k] = await holdPort(); port[k] = held[k].port; }
  const FS = '127.0.0.1:' + port.fs, AUTH = '127.0.0.1:' + port.auth;
  const env = Object.assign({}, process.env, { FIRESTORE_EMULATOR_HOST: FS, FIREBASE_AUTH_EMULATOR_HOST: AUTH, GCLOUD_PROJECT: PROJECT, CI: '1', XDG_CONFIG_HOME: path.join(TOOLS, 'cfg'), FIREBASE_EMULATORS_PATH: path.join(TOOLS, 'emulators'),
    NODE_PATH: [nm, process.env.NODE_PATH].filter(Boolean).join(path.delimiter) }, java ? { JAVA_HOME: java, PATH: path.join(java, 'bin') + path.delimiter + process.env.PATH } : {});
  delete env.GOOGLE_APPLICATION_CREDENTIALS; delete env.FIREBASE_SERVICE_ACCOUNT; delete env.FIREBASE_TOKEN;
  const ck = G.checkStart(env, PROJECT); if (!ck.ok) throw new Error('screens-rig REFUSING TO START: ' + ck.problems.join(' | '));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-rig-'));
  fs.copyFileSync(path.join(ROOT, 'firestore.rules'), path.join(tmp, 'repo.rules'));
  fs.writeFileSync(path.join(tmp, 'firebase.json'), JSON.stringify({ emulators: { auth: { host: '127.0.0.1', port: port.auth }, firestore: { host: '127.0.0.1', port: port.fs, websocketPort: port.ws }, hub: { port: port.hub }, logging: { port: port.log }, ui: { enabled: false }, singleProjectMode: true }, firestore: { rules: 'repo.rules' } }));
  let emuLog = '', emuDone = false; hookEnds(); await Promise.all(Object.values(held).map(h => h.free()));
  const emu = cp.spawn(process.execPath, [path.join(nm, 'firebase-tools', 'lib', 'bin', 'firebase.js'), 'emulators:start', '--only', 'auth,firestore', '--project', PROJECT, '--config', path.join(tmp, 'firebase.json')], { cwd: tmp, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  emu.stdout.on('data', d => { emuLog += d; }); emu.stderr.on('data', d => { emuLog += d; }); emu.on('exit', () => { emuDone = true; });
  const servers = {}; let fn = null, browser = null, stopped = false; const guards = [];
  // stops only what this call started: our own child (and its java), our http servers, our Chrome
  async function stop(quiet) {
    if (stopped) return; stopped = true;
    if (browser) await browser.close().catch(() => {});
    if (fn) await fn.close().catch(() => {});
    Object.values(servers).forEach(s => s.server.close());
    if (!emuDone) { await new Promise(r => { emu.once('exit', r); try { process.kill(-emu.pid, 'SIGINT'); } catch (e) { r(); } setTimeout(() => { onExit(); r(); }, 12000).unref(); }); }
    fs.rmSync(tmp, { recursive: true, force: true }); LIVE.delete(onExit);
    const bad = guards.reduce((a, g) => a.concat(g.violations), []);
    if (bad.length && !quiet) throw new Error('GUARD: ' + bad.length + ' request(s) tried a Firebase / Google host (aborted): ' + bad.slice(0, 3).join(', '));
  }
  // java leaves the group of firebase-tools, so its descendants are looked up and each one is ended; the function server ends with its parent by itself too
  const onExit = () => { if (fn) fn.kill(); descendants(emu.pid).concat(-emu.pid).forEach(p => { try { process.kill(p, 'SIGKILL'); } catch (e) { /* gone */ } }); fs.rmSync(tmp, { recursive: true, force: true }); };
  LIVE.add(onExit);
  try {
    for (let t = 0; ; t++) {
      if (emuDone) throw new Error('the emulators stopped: ' + emuLog.slice(-900));
      const up = await Promise.all([FS, AUTH].map(h => fetch('http://' + h + '/').then(() => true, () => false)));
      if (up[0] && up[1]) break;
      if (t > 360) throw new Error('the emulators were not ready in 3 minutes: ' + emuLog.slice(-900));
      await new Promise(r => setTimeout(r, 500));
    }
    const fsBase = 'http://' + FS + '/v1/projects/' + PROJECT + '/databases/(default)/documents', admin = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };   // "owner" exists only on the emulator
    const jget = async (u, x) => { const r = await fetch(u, x); const t = await r.text(); if (!r.ok) throw new Error(u.slice(0, 120) + ' ' + r.status + ' ' + t.slice(0, 300)); return t ? JSON.parse(t) : {}; };
    const db = {
      async get(p) { const r = await fetch(fsBase + '/' + p, { headers: admin }); return r.ok ? docOf((await r.json()).fields) : null; },
      async list(col) { const out = {}; let tok = ''; do { const j = await jget(fsBase + '/' + col + '?pageSize=300' + (tok ? '&pageToken=' + tok : ''), { headers: admin }); (j.documents || []).forEach(d => { out[d.name.split('/').pop()] = docOf(d.fields); }); tok = j.nextPageToken || ''; } while (tok); return out; },
      async put(p, data) { await jget(fsBase + '/' + p, { method: 'PATCH', headers: admin, body: JSON.stringify({ fields: fieldsOf(data) }) }); },
      async putAll(docs) {
        const ks = Object.keys(docs);
        for (let i = 0; i < ks.length; i += 200) await jget(fsBase + ':commit', { method: 'POST', headers: admin, body: JSON.stringify({ writes: ks.slice(i, i + 200).map(k => ({ update: { name: 'projects/' + PROJECT + '/databases/(default)/documents/' + k, fields: fieldsOf(docs[k]) } })) }) });
      },
      async clear() { const r = await fetch('http://' + FS + '/emulator/v1/projects/' + PROJECT + '/databases/(default)/documents', { method: 'DELETE' }); if (!r.ok) throw new Error('clear ' + r.status); }
    };
    const PASS = 'Emu-' + crypto.randomBytes(9).toString('hex') + '!', token = {}, uid = {};
    for (const u of LOGINS) { const j = await jget('http://' + AUTH + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u + '@groovy.op', password: PASS, returnSecureToken: true }) }); token[u] = j.idToken; uid[u] = j.localId; }
    // shahmeer is a sign-up login (no USER_DEFS row): the app reads the person's own user_accounts document
    const accounts = { ['user_accounts/' + uid.shahmeer]: { username: 'shahmeer', name: 'Shahmeer', displayName: 'Shahmeer', role: 'worker', stages: ['qc'], status: 'active', employeeId: PEOPLE.shahmeer.employeeId } };

    const rig = { pos: POS, people: PEOPLE, PASS, token, db, rules: '', ports: port, project: PROJECT, shotsDir: SHOTS, stop };
    rig.setRules = async mode => {
      if (mode !== 'repo' && mode !== 'open') throw new Error("rules: 'repo' or 'open'");
      const content = mode === 'open' ? OPEN_RULES : fs.readFileSync(process.env.QC_RIG_REPO_RULES || path.join(ROOT, 'firestore.rules'), 'utf8');   // env QC_RIG_REPO_RULES: test another rules text (a candidate) as 'repo'
      const j = await jget('http://' + FS + '/emulator/v1/projects/' + PROJECT + ':securityRules', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: 'security.rules', content }] } }) });
      const bad = (j.issues || []).filter(x => x.severity === 'ERROR'); if (bad.length) throw new Error('rules not loaded: ' + JSON.stringify(bad.slice(0, 2)));
      rig.rules = mode; return mode;
    };

    // PINs through the REAL netlify/functions/qc-pin.js (fn-server.js), then kept, so a reseed puts the same records back
    const { startFnServer } = require('./fn-server.js');
    fn = await startFnServer({ env, projectId: PROJECT });
    rig.PIN = { haris: '4821', rida: '7350', shahmeer: '9164', basit: '2683', usman: '5527' };   // usman: locked; faizan: no PIN set
    rig.pinNote = 'usman is LOCKED until a manager resets the PIN; faizan has NO PIN';
    await db.clear();
    const pinCall = async (u, body, want) => { const r = await fn.post(Object.assign({ idToken: token[u] }, body)); if (r.status !== want) throw new Error('qc-pin ' + body.action + ' ' + r.status + ' ' + r.raw); };
    for (const n of Object.keys(rig.PIN)) await pinCall('mustafa', { action: 'set', employeeId: PEOPLE[n].employeeId, pin: rig.PIN[n] }, 200);
    for (let i = 0; i < 6; i++) await pinCall('qcteam', { action: 'verify', employeeId: PEOPLE.usman.employeeId, pin: '0000' }, i < 5 ? 401 : 423);
    const pins = {}; for (const c of ['qc_pins', 'qc_pin_log']) { const all = await db.list(c); Object.keys(all).forEach(k => { pins[c + '/' + k] = all[k]; if (c === 'qc_pins' && typeof all[k].lockUntil === 'number') all[k].lockUntil = null; }); }   // the lock of the day limit: a 15 minute lock would end during a walk
    rig.reseed = async () => { const s = await buildSeed(); await db.clear(); await db.putAll(Object.assign({}, s.docs, pins, accounts)); };
    rig.setPin = async (name, pin) => { await pinCall('mustafa', { action: 'set', employeeId: PEOPLE[name].employeeId, pin }, 200); rig.PIN[name] = pin; };   // until the next reseed; also unlocks
    await rig.setRules(o.rules || 'repo'); await rig.reseed();

    /* ---- the served app ---- */
    let baseDir = '';
    const sourceDir = src => {
      if (src !== 'base') return ROOT;
      if (!baseDir) { baseDir = path.join(tmp, 'base'); fs.mkdirSync(baseDir); const tar = path.join(tmp, 'base.tar'); cp.execFileSync('git', ['-C', ROOT, 'archive', '-o', tar, cp.execFileSync('git', ['-C', ROOT, 'merge-base', 'HEAD', BASE_REF]).toString().trim(), 'index.html', 'sw.js', 'manifest.json', 'min-version.txt', 'js', 'css', 'assets']); cp.execFileSync('tar', ['xf', tar, '-C', baseDir]); }
      return baseDir;
    };
    async function served(src, on, whr) {
      const key = [src, on, whr].join('|'); if (servers[key]) return servers[key].url;
      const dir = sourceDir(src), rw = { '/js/env.js': [["port:8080}", 'port:' + port.fs + '}'], ['127.0.0.1:9099', '127.0.0.1:' + port.auth], ['port:9000}', 'port:' + port.none + '}']] };
      if (on) rw['/js/qc-v1-write.js'] = [['const QCV1_ALL=false;', 'const QCV1_ALL=true;'], ["const QCV1_GOLIVE_DAY='2027-01-06';", "const QCV1_GOLIVE_DAY='';"]];   // the made-up floor is dated before the go-live day
      if (whr) rw['/js/receive-stock.js'] = [['const WHR_PILOT_USERS=[];', "const WHR_PILOT_USERS=['umair','afnan','ammar'];"]];
      const server = http.createServer((req, res) => {
        try {
          const u = decodeURIComponent(req.url.split('?')[0]), f = path.join(dir, u === '/' ? 'index.html' : u.replace(/^\/+/, ''));
          if (u === '/version.json') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end('{}'); }
          if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
          let body = fs.readFileSync(f);
          if (rw[u]) { let t = body.toString('utf8'); for (const [a, b] of rw[u]) { if (t.indexOf(a) < 0) throw new Error('rewrite anchor not found in ' + u + ': ' + a); t = t.replace(a, () => b); } body = Buffer.from(t); }
          res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(body);
        } catch (e) { console.error('screens-rig server: ' + e.message); res.writeHead(500); res.end(String(e.message)); }
      });
      await new Promise(r => server.listen(0, '127.0.0.1', r));
      servers[key] = { server, url: 'http://127.0.0.1:' + server.address().port }; return servers[key].url;
    }
    rig.urlFor = x => { const a = x || {}; return served(a.source || 'work', a.switchOn !== false, a.whr === true); };

    /* ---- pages ---- */
    const { chromium } = require(path.join(nm, 'playwright-core'));
    browser = await chromium.launch({ channel: 'chrome', headless: o.headed !== true, args: ['--no-proxy-server'] });
    const pageErr = /ERR_CONNECTION_REFUSED|ERR_BLOCKED_BY_CLIENT|ERR_INTERNET_DISCONNECTED|WebSocket connection to/;
    const LOCAL_NOISE = [/\/kit\//, /\/\.netlify\/functions\/(?!qc-pin)/, new RegExp(':' + port.none + '/')];
    async function context(x, theme) {
      const width = x.width || 1280, touch = x.touch === undefined ? width < 700 : x.touch;
      const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: x.height || (width < 700 ? 740 : 900) }, hasTouch: touch, isMobile: touch && width < 700, deviceScaleFactor: x.scale || 1, colorScheme: theme, timezoneId: 'Asia/Karachi', locale: 'en-GB' });
      guards.push(await G.guardPage(ctx)); return ctx;
    }
    rig.pageAs = async (login, x0) => {
      const x = x0 || {}, theme = x.theme || 'light';
      if (LOGINS.indexOf(login) < 0) throw new Error('unknown login ' + login);
      const ctx = await context(x, theme), url = await rig.urlFor(x);
      await ctx.addInitScript(t => { try { delete window.PublicKeyCredential; } catch (e) { /* the fingerprint offer would cover the page */ } try { localStorage.setItem('groovy-theme', t); } catch (e) { /* no storage */ } }, theme);
      const page = await ctx.newPage(), info = page.rig = { errors: [], noise: [], dialogs: [], ctx, login, url, rules: rig.rules, switchOn: x.switchOn !== false };
      const put = (t, noisy) => (noisy ? info.noise : info.errors).push(t);
      page.on('pageerror', e => put('pageerror: ' + (e && e.stack || e).toString().slice(0, 500)));
      page.on('console', m => { if (m.type() !== 'error') return; const at = (m.location() || {}).url || ''; put('console: ' + m.text().slice(0, 400) + (at ? ' @ ' + at : ''), pageErr.test(m.text()) || LOCAL_NOISE.some(r => r.test(at))); });
      page.on('response', r => { if (r.status() >= 400) put('http ' + r.status() + ' ' + r.url(), LOCAL_NOISE.some(k => k.test(r.url()))); });
      page.on('dialog', d => { info.dialogs.push(d.type() + ': ' + d.message()); (x.dialogs === 'dismiss' ? d.dismiss() : d.accept()).catch(() => {}); });
      await page.route('**/.netlify/functions/qc-pin', async route => {   // the real function, over the local function server
        const q = route.request();
        const r = await fetch(fn.url, { method: q.method(), headers: { 'Content-Type': 'application/json' }, body: q.postData() || undefined }); const body = await r.text();
        await route.fulfill({ status: r.status, contentType: 'application/json', body }).catch(() => {});
      });
      const ready = async () => { await page.waitForFunction(([u, po]) => typeof session !== 'undefined' && session && session.u === u && !!document.getElementById('main-content') && document.getElementById('main-content').innerText.trim().length > 0 && (typeof allPOs === 'undefined' || u === 'umair' || allPOs.some(p => p.fbKey === po)), [login, POS.notStarted], { timeout: 40000 }); };
      info.reload = async () => { await page.reload({ waitUntil: 'load' }); await ready(); };
      await page.goto(url + '/?env=emulator', { waitUntil: 'load' });
      await page.waitForFunction(() => typeof signInWithEmailAndPassword === 'function' && typeof auth !== 'undefined' && window.__GV_ENV.mode === 'emulator', null, { timeout: 40000 });
      await page.fill('#l-user', login); await page.fill('#l-pass', PASS); await page.click('#login-btn');
      try { await ready(); } catch (e) {
        const why = await page.evaluate(() => ({ session: typeof session !== 'undefined' && session && session.u, pos: typeof allPOs !== 'undefined' ? allPOs.length : 'none', text: document.body.innerText.slice(0, 300) })).catch(() => null);
        throw new Error('sign-in as ' + login + ' did not finish: ' + JSON.stringify(why) + ' ' + info.errors.slice(0, 3).join(' | '));
      }
      return page;
    };
    rig.setOffline = (page, on) => page.rig.ctx.setOffline(on !== false);
    rig.shot = async (page, name, x) => {
      const f = path.join(SHOTS, name.replace(/[^\w./-]+/g, '-') + '.png'); fs.mkdirSync(path.dirname(f), { recursive: true });
      const s = await page.addStyleTag({ content: '#gv-env-bar{display:none!important}' }).catch(() => null), v = page.viewportSize();
      if (!x || x.full !== false) {   // the window is made as tall as the page (a stitched full-page shot paints fixed sheets across the middle)
        const h = await page.evaluate(() => document.documentElement.scrollHeight); if (h > v.height) await page.setViewportSize({ width: v.width, height: Math.min(h, 8000) });
      }
      await page.waitForTimeout(350);   // theme and sheet transitions
      await page.screenshot({ path: f }); await page.setViewportSize(v); if (s) await s.evaluate(e => e.remove()).catch(() => {}); return f;
    };
    // what sticks out of the page sideways. -> {page: px past the right edge, items: [text]}
    rig.overflow = page => page.evaluate(() => {
      const w = document.documentElement.clientWidth, items = [];
      document.querySelectorAll('body *').forEach(e => {
        const r = e.getBoundingClientRect(); if (!r.width || !r.height || r.right <= w + 1 && r.left >= -1) return;
        for (let p = e; p && p !== document.body; p = p.parentElement) { const c = getComputedStyle(p); if (c.position === 'fixed' || c.visibility === 'hidden' || (p !== e && /auto|scroll|hidden|clip/.test(c.overflowX))) return; }
        items.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '.' + String(e.className && e.className.baseVal === undefined ? e.className : '').split(' ').join('.') + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
      });
      return { page: Math.max(0, document.documentElement.scrollWidth - w), items: items.slice(0, 15) };
    });
    // runs fn, then waits for ready (a selector or a page function). -> milliseconds; also kept in rig.waits, slowest first with rig.slowest()
    rig.waits = [];
    rig.timed = async (page, name, run, ready) => { const t = Date.now(); await run(); if (typeof ready === 'string') await page.waitForSelector(ready); else if (ready) await page.waitForFunction(ready); const ms = Date.now() - t; rig.waits.push({ name, ms }); return ms; };
    rig.slowest = n => rig.waits.slice().sort((a, b) => b.ms - a.ms).slice(0, n || 5);
    rig.mockShot = async (screen, width, theme, x) => {
      if (!MOCK) { console.log('    (mockShot skipped: QC_RIG_MOCK is not set) ' + screen); return null; }   // the design file is kept outside the repo: without it the mock screenshots are skipped, the walk goes on
      const a = x || {}, ctx = await context({ width: width || 1280 }, theme || 'light'), page = await ctx.newPage();
      await page.goto('about:blank'); await page.setContent(fs.readFileSync(MOCK, 'utf8'), { waitUntil: 'load' });
      await page.click('#roles [data-role="' + (a.role || MOCK_ROLE[screen] || MOCK_ROLE[screen.split('-')[0]] || 'checker') + '"]');
      if (await page.getAttribute('#kit', 'data-theme') !== (theme || 'light')) await page.click('#thm');
      await page.evaluate(id => { const k = document.getElementById('kit'), b = document.createElement('button'); b.setAttribute('data-go', id); b.id = 'rig-go'; k.appendChild(b); b.click(); b.remove(); }, screen);
      if (!(await page.evaluate(id => document.getElementById('s-' + id).classList.contains('on'), screen))) { await ctx.close(); throw new Error('the mock did not show ' + screen + '; pass {role}'); }
      if (!a.bar) await page.addStyleTag({ content: '.mockbar,.tagrow,.legend{display:none!important}' });   // the mock-only parts; pass {bar: true} to keep them
      const f = await rig.shot(page, a.name || 'mock/' + screen + '-' + (width || 1280) + '-' + (theme || 'light')); await ctx.close(); return f;
    };
    return rig;
  } catch (e) { await stop(true); throw e; }
}
module.exports = { start, LOGINS, POS };

/* ---- command line ---- */
async function smoke(rig) {
  let bad = 0;
  for (const u of LOGINS) for (const width of [1280, 360]) {
    try {
      const t = Date.now(), p = await rig.pageAs(u, { width }); const ms = Date.now() - t; await p.waitForTimeout(700);
      const r = await p.evaluate(() => ({ page: typeof currentPage !== 'undefined' ? currentPage : '', len: document.getElementById('main-content').innerText.trim().length }));
      const ok = r.len > 20 && !p.rig.errors.length; if (!ok) bad++;
      console.log((ok ? 'ok   ' : 'FAIL ') + u + ' ' + width + ' page=' + r.page + ' text=' + r.len + ' signin=' + ms + 'ms noise=' + p.rig.noise.length + (p.rig.errors.length ? '\n       ' + [...new Set(p.rig.errors)].slice(0, 6).join('\n       ') : ''));
      await rig.shot(p, 'rig/landing-' + u + '-' + width, { full: false }); await p.rig.ctx.close();
    } catch (e) { bad++; console.log('FAIL ' + u + ' ' + width + ' ' + e.message.slice(0, 700)); }
  }
  return bad;
}
if (require.main === module) (async () => {
  const has = f => process.argv.indexOf(f) > -1, t0 = Date.now(), rig = await start({ rules: has('--rules') ? process.argv[process.argv.indexOf('--rules') + 1] : 'repo' });
  console.log('rig up in ' + (Date.now() - t0) + ' ms; RULES MODE: ' + rig.rules + '; emulators on ' + rig.ports.fs + ' / ' + rig.ports.auth);
  let bad = 0;
  if (has('--serve')) {
    console.log('switch on  ' + await rig.urlFor({}) + '/?env=emulator\nswitch off ' + await rig.urlFor({ switchOn: false }) + '/?env=emulator\nlogins ' + LOGINS.join(', ') + '; password ' + rig.PASS + '\nPINs ' + JSON.stringify(rig.PIN) + '; ' + rig.pinNote + '\n(the PIN function works only in pages opened by pageAs)');
    await new Promise(r => process.once('SIGINT', r));
  } else if (has('--matrix')) await require('./screens-matrix.js').matrix(rig);
  else bad = await smoke(rig);
  await rig.stop(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
