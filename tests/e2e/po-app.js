/* tests/e2e/po-app.js: what the walk of New PO stands on (po-new.e2e.js): the REAL index.html and scripts on a small local server, with Firebase swapped for the in-memory
   Firestore of tests/smoke-board.js, the clock (Sat 26 Dec 2026, 12:00 in Pakistan) and the session set, and the pictures replaced by one local file. */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..');
const sb = require(path.join(ROOT, 'tests', 'smoke-board.js'));
const NOW = Date.UTC(2026, 11, 26, 7, 0, 0), DAY = 864e5, D = n => new Date(Date.UTC(2026, 11, 26) + n * DAY).toISOString().slice(0, 10);
const PNG = fs.readFileSync(path.join(ROOT, 'assets', 'auth-tile-192.png')), PIC = n => 'https://res.cloudinary.com/demo/image/upload/v1/' + n + '.png';

module.exports = function (seed, OUT) {
fs.mkdirSync(OUT, { recursive: true });
/* ---------- page and server ---------- */
function CLOCKX(base) {
  var Real = Date, off = base - Real.now();
  function X() { if (!(this instanceof X)) return new Real(Real.now() + off).toString(); var a = [].slice.call(arguments); return a.length ? new (Function.prototype.bind.apply(Real, [null].concat(a)))() : new Real(Real.now() + off); }
  X.prototype = Real.prototype; X.now = function () { return Real.now() + off; }; X.UTC = Real.UTC; X.parse = Real.parse; window.Date = X;
}
function PATCH() {   // order and limit, reads by collection, writes that can fail or lose their answer
  try { Object.defineProperty(navigator, 'pdfViewerEnabled', { value: true, configurable: true }); } catch (e) {}   // a normal desktop browser; headless Chromium has no viewer, so the preview frame stays white here
  window.__READS = {}; window.__BAD = ''; window.__LOSE = 0;
  var g = window.getDocs, d = window.getDoc, t = window.runTransaction, s = window.setDoc;
  window.getDocs = function (q) { return g(q).then(function (r) {
    var lim = null, ob = null; (q.cons || []).forEach(function (c) { if (c.k === 'limit') lim = c.x; if (c.k === 'orderBy') ob = c; });
    var docs = r.docs; if (ob) docs = docs.slice().sort(function (a, b) { var x = a.data()[ob.f], y = b.data()[ob.f]; return (x < y ? -1 : x > y ? 1 : 0) * (ob.d === 'desc' ? -1 : 1); }); if (lim != null) docs = docs.slice(0, lim);
    window.__READS[q.path] = (window.__READS[q.path] || 0) + Math.max(1, docs.length);
    return { docs: docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false }, forEach: function (f) { docs.forEach(f); }, docChanges: function () { return docs.map(function (x) { return { type: 'added', doc: x }; }); } };
  }); };
  window.getDoc = function (r) { window.__READS[r.col] = (window.__READS[r.col] || 0) + 1; return d(r); };
  window.setDoc = function (r, x, o) { return window.__BAD && r.path.indexOf(window.__BAD) === 0 ? Promise.reject(new Error('refused')) : s(r, x, o); };
  var no = function (f) { return function (r) { if (window.__BAD && r.path.indexOf(window.__BAD) === 0) throw new Error('refused'); return f.apply(null, arguments); }; };
  window.runTransaction = function (db, fn) { return t(db, function (x) { return fn(Object.assign({}, x, { set: no(x.set), update: no(x.update) })); }).then(function (r) { if (window.__LOSE) { window.__LOSE--; var e = new Error('the client is offline'); e.code = 'unavailable'; throw e; } return r; }); };
  var real = window.fetch.bind(window);
  window.fetch = function (u, o) { if (/^\/kit\//.test(u)) return real(u, o); var c = String(u).indexOf(':runQuery') > -1; return Promise.resolve({ ok: !c, status: c ? 501 : 200, headers: { get: function () { return null; } }, json: function () { return Promise.resolve({ documents: [] }); }, text: function () { return Promise.resolve('{}'); } }); };
}
function userDef(u) {
  const m = new RegExp("\\{u:'" + u + "',\\s*email:'([^']+)',\\s*name:'([^']+)',\\s*role:'([^']+)'[^}]*\\}").exec(fs.readFileSync(path.join(ROOT, 'js', 'auth.js'), 'utf8'));
  return { u, email: m[1], name: m[2], role: m[3], uid: 'u-' + u, canPO: /canPO:true/.test(m[0]), canFabric: true, stages: [] };
}
function appPage(u, theme) {
  const def = userDef(u);
  return fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/<script type="module">[\s\S]*?<\/script>/, '').replace('<head>', '<head><script>window.__SEED=' + JSON.stringify(seed()) + ';window.__UID=' + JSON.stringify(def.uid) + ';window.__EMAIL=' + JSON.stringify(def.email) + ';window.__SESSION=' + JSON.stringify(def)
    + ';try{localStorage.setItem("groovy-theme",' + JSON.stringify(theme) + ')}catch(e){}(' + CLOCKX + ')(' + NOW + ');(' + sb.STUB + ')();(' + PATCH + ')();</script>');
}
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__app') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(appPage(u.searchParams.get('u'), u.searchParams.get('theme'))); }
  const file = path.join(ROOT, decodeURIComponent(u.pathname).replace(/^\/+/, ''));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': sb.TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(fs.readFileSync(file));
});

let bad = 0; const check = (n, ok, d) => { if (!ok) bad++; console.log((ok ? 'ok   ' : 'FAIL ') + n + (!ok && d !== undefined ? '   -> ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); };
const boot = page => page.evaluate(() => { if (typeof window.__bootApp === 'function') window.__bootApp(); session = window.__SESSION; window.startApp(); });
async function open(browser, u, theme, w, h, touch, same) {   // same: another tab of that browser
  const ctx = same || await browser.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch, isMobile: !!touch, colorScheme: theme }), page = await ctx.newPage(), errs = [];
  await page.route('https://res.cloudinary.com/**', r => /broken/.test(r.request().url()) ? r.abort() : r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG }));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_|net::/.test(m.text())) errs.push(m.text()); }); page.on('pageerror', e => errs.push('pageerror: ' + e.message)); page.on('dialog', x => { errs.push('dialog: ' + x.message()); x.dismiss(); });
  const url = 'http://127.0.0.1:' + server.address().port + '/__app?u=' + u + '&theme=' + theme;
  const go = async () => { await page.goto(url); await boot(page); await page.waitForTimeout(700); };
  await go();
  return { ctx, page, errs, go, name: w + '-' + theme };
}
const shot = (p, n) => p.page.screenshot({ path: path.join(OUT, n + '-' + p.name + '.png') });
const AXE = path.join(ROOT, 'tests', 'vendor', 'axe-core-4.13.0.min.js');
async function axe(p, n, sel) {   // axe-core on what is on the page now, colours too
  if (!await p.page.evaluate(() => !!window.axe)) await p.page.addScriptTag({ path: AXE });
  const l = await p.page.evaluate(s => window.axe.run(document.querySelector(s), { resultTypes: ['violations'] }).then(r => r.violations.map(v => v.id + ' x' + v.nodes.length + ': ' + v.nodes.slice(0, 2).map(e => e.html.slice(0, 160) + ' ' + (e.any[0] && e.any[0].message || '').slice(0, 160)).join(' // '))), sel);
  check('axe: ' + n, !l.length, l);
}
return { check, failed: () => bad, boot, open, shot, axe, server };
};
Object.assign(module.exports, { ROOT, NOW, DAY, D, PIC });
