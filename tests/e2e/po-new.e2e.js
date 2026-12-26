#!/usr/bin/env node
/* tests/e2e/po-new.e2e.js: walks New PO in real Chromium (Playwright): the REAL index.html and scripts, with Firebase swapped for the in-memory Firestore of
   tests/smoke-board.js (STUB), seeded with made-up products, POs, sales and stock.
     node tests/e2e/po-new.e2e.js [outDir]          (outDir default /tmp/pon-shots)
   STUBBED: Firebase (no rules, no network), the clock (Sat 26 Dec 2026, 12:00 in Pakistan), the session, the pictures (one local file), and the hand-over
   of a finished PDF (kept in window.__PDF and written to outDir). It proves nothing about live data, the live rules or Shopify.
   Not part of tests/run.js (needs Playwright and Chromium). */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', '..');
const sb = require(path.join(ROOT, 'tests', 'smoke-board.js'));
const OUT = process.argv[2] || '/tmp/pon-shots';
fs.mkdirSync(OUT, { recursive: true });
const NOW = Date.UTC(2026, 11, 26, 7, 0, 0), DAY = 864e5, TODAY = '2026-12-26';
const D = n => new Date(Date.UTC(2026, 11, 26) + n * DAY).toISOString().slice(0, 10);
const PNG = fs.readFileSync(path.join(ROOT, 'assets', 'auth-tile-192.png')), PIC = n => 'https://res.cloudinary.com/demo/image/upload/v1/' + n + '.png';

/* ---------- made-up data ---------- */
function seed() {
  const art = (code, name, colour, x) => Object.assign({ code, name, colour, active: true, images: [PIC(code + 'f'), PIC(code + 'b')], fabricTypes: ['French Terry 320'], work: {}, sizes: ['S', 'M', 'L', 'XL'], seasons: ['winter'], group: 'Hoodies',
    sizeChart: { rows: [['Chest', 21, 1], ['Length', 26, 1], ['Shoulder', 20, 1], ['Sleeve', 23, 1]].map(([m, a, s]) => ({ m, v: { S: String(a), M: String(a + s), L: String(a + 2 * s), XL: String(a + 3 * s) } })) },
    approved: { by: 'afnan', at: '2026-12-01T00:00:00.000Z' }, tags: { design: ['Printed'] }, updatedAt: '2026-12-01T00:00:00.000Z' }, x);
  const articles = {}; [
    art('GH901', 'Night Orbit Hoodie', 'Coal Black', { work: { printing: { vendor: 'Print House' }, dye: { vendor: 'Dye House' } } }), art('GH902', 'Meadow Zip Hoodie', 'Olive'), art('GH903', 'Comet Hoodie', 'Ash'), art('GH904', 'Harbour Hoodie', 'Navy'), art('GH905', 'Ember Hoodie', 'Maroon'),
    art('GT910', 'Kinder Tee', 'White', { approved: null, sizeChart: null, sizes: ['XXS', 'S', 'M', 'L'], fabricTypes: ['Jersey 220'], group: 'T-Shirts', seasons: ['summer'] }),
    art('GO911', 'An extremely long product name that somebody typed for a patchwork reversible winter jacket', 'Stone and forest green', { sizeChart: { img: PIC('chart') }, sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'] }),
    art('GX912', 'Gone Hoodie', 'Red', { active: false }), art('GHW01', 'Night Cap', 'Black', { style: 'Caps', kind: 'Headwear', group: 'Caps' })
  ].forEach(a => { articles[a.code] = a; });
  const li = {}, pr = {}, sn = {}; let id = 0;
  const line = (sku, q, n) => { li['l' + (++id)] = { order_id: id, line_item_id: id, sku, quantity: q, price: 3000, order_created_at: D(n) + 'T12:00:00+05:00', financial_status: 'paid', status_synced_at: 'x' }; };
  ['GH901', 'GH902', 'GH903', 'GH904', 'GH905'].forEach(c => ['S', 'M', 'L', 'XL'].forEach(z => { pr[c + z] = { sku: c + '-' + z, product_title: articles[c].name, product_type: 'Hoodie', size: z, color: articles[c].colour, price: '3000', status: 'active', published_at: '2025-10-01T10:00:00+05:00' }; }));
  for (let n = -80; n <= 0; n++) {
    const items = {}; let k = 0;
    ['GH901', 'GH902', 'GH903', 'GH904', 'GH905'].forEach((c, i) => ['S', 'M', 'L', 'XL'].forEach((z, j) => { if (n < 0) line(c + '-' + z, i ? 2 : 1 + (j === 1 ? 2 : 0), n); items[++k] = { sku: c + '-' + z, available: i ? 40 : [6, 18, 60, 45][j] + (n < 0 ? 5 : 0) }; }));
    sn[D(n)] = { date: D(n), snapshot_at: D(n) + 'T' + (n ? '17' : '05') + ':00:00Z', items };
  }
  const st = (o) => Object.fromEntries(['cutting', 'bundling', 'printing', 'washing', 'stitching', 'qc'].map(k => [k, o[k] ? { done: true, doneAt: o[k], doneBy: 'x', dueDate: '', notes: '' } : { done: false, doneAt: null, doneBy: null, dueDate: '', notes: '' }]));
  const po = (n, x) => Object.assign({ id: 'PO-' + n, code: 'GH901', name: 'Night Orbit Hoodie', qty: 120, sizes: { XS: 0, S: 20, M: 50, L: 30, XL: 20, '2XL': 0 }, ratio: '', fabric: 'French Terry 320', fabrics: [], jobCopies: { printing: true, embroidery: false, washing: true }, embellishment: { required: false }, notes: '', createdBy: 'Mustafa', createdAt: D(-40), ts: NOW - 40 * DAY, flow: 2, imgFront: PIC('GH901f'), imgBack: '', stages: st({}) }, x);
  const pos = {}; [po(118, { poStatus: 'complete', currentStage: 'completed', releasedAt: NOW - 38 * DAY, stages: st({ cutting: NOW - 36 * DAY, bundling: NOW - 35 * DAY, printing: NOW - 30 * DAY, washing: NOW - 27 * DAY, stitching: NOW - 20 * DAY, qc: NOW - 18 * DAY }) }),
    po(119, { code: 'GH902', name: 'Meadow Zip Hoodie', flow: undefined, poStatus: 'in_production', currentStage: 'stitching', ts: NOW - 9 * DAY, stages: st({ cutting: NOW - 8 * DAY }) })].forEach(p => { pos[p.id] = p; });
  return {
    articles, pos, products: {}, tac_categories: {}, settings: {}, user_profiles: {}, counters: { main: { pos: 120 } },
    shopify_articles: {}, inventory_article_meta: {}, shopify_products: pr, shopify_line_items: li, shopify_orders: {}, shopify_weekly_closes: {}, shopify_inventory_snapshots: sn, shopify_article_summary: { all: { articles: [] } },
    shopify_sync_meta: { articles_rollup: { last_success_at: '2026-12-26T01:00:00.000Z' } },
    store_items: { L1: { code: 'L1', name: 'Main label', unit: 'pcs', balance: 100 } }, trim_templates: { T1: { productCode: 'GH901', productName: 'Night Orbit Hoodie', items: [{ itemCode: 'L1', itemName: 'Main label', qtyPerPiece: 1, pricePerUnit: 5 }] } }
  };
}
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
  window.runTransaction = function (db, fn) { return t(db, fn).then(function (r) { if (window.__LOSE) { window.__LOSE--; var e = new Error('the client is offline'); e.code = 'unavailable'; throw e; } return r; }); };
  window.fetch = function (u) { var c = String(u).indexOf(':runQuery') > -1; return Promise.resolve({ ok: !c, status: c ? 501 : 200, headers: { get: function () { return null; } }, json: function () { return Promise.resolve({ documents: [] }); }, text: function () { return Promise.resolve('{}'); } }); };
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

/* ---------- the walk ---------- */
let bad = 0; const check = (n, ok, d) => { if (!ok) bad++; console.log((ok ? 'ok   ' : 'FAIL ') + n + (!ok && d !== undefined ? '   -> ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); };
const boot = page => page.evaluate(() => { if (typeof window.__bootApp === 'function') window.__bootApp(); session = window.__SESSION; window.startApp(); });
async function open(browser, u, theme, w, h, touch) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch, isMobile: !!touch, colorScheme: theme }), page = await ctx.newPage(), errs = [];
  await page.route('https://res.cloudinary.com/**', r => /broken/.test(r.request().url()) ? r.abort() : r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG }));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_|net::/.test(m.text())) errs.push(m.text()); }); page.on('pageerror', e => errs.push('pageerror: ' + e.message)); page.on('dialog', x => { errs.push('dialog: ' + x.message()); x.dismiss(); });
  const url = 'http://127.0.0.1:' + server.address().port + '/__app?u=' + u + '&theme=' + theme;
  const go = async () => { await page.goto(url); await boot(page); await page.waitForTimeout(700); };
  await go();
  return { ctx, page, errs, go, name: w + '-' + theme };
}
const shot = (p, n) => p.page.screenshot({ path: path.join(OUT, n + '-' + p.name + '.png') });
const newPO = async p => { await p.page.evaluate(() => window.showPage('po-create')); await p.page.waitForSelector('#pon', { timeout: 5000 }); };
const sel = p => p.page.waitForFunction(() => /Suggested|No selling/.test(document.getElementById('pon-sell').textContent), null, { timeout: 15000 });
const pick = async (p, q, code) => { await p.page.click('#pon-prod'); await p.page.fill('#pon-prod', q); await p.page.waitForSelector('#pon-menu.is-open li[data-i]'); if (code) check('the list finds ' + code, (await p.page.innerText('#pon-menu')).includes(code)); await p.page.keyboard.press('Enter'); };
const text = (p, s) => p.page.innerText(s);
const wide = p => p.page.evaluate(() => { const r = document.getElementById('pon').getBoundingClientRect(), m = document.getElementById('main-content').getBoundingClientRect(); return { over: document.scrollingElement.scrollWidth - innerWidth, left: Math.round(r.left - m.left), right: Math.round(m.right - r.right), cut: [...document.querySelectorAll('.pon-page button,.pon-page input,.pon-page select,.pon-page h2,.pon-page dd')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).textOverflow !== 'ellipsis' && getComputedStyle(e).display !== 'inline').map(e => (e.id || e.textContent).slice(0, 30)) }; });
const pdf = async (p, name, run) => {   // the finished PDF, as a file and a picture
  const b64 = await p.page.evaluate(run); if (!b64) { check('a PDF was made: ' + name, false); return; }
  const f = path.join(OUT, name + '.pdf'); fs.writeFileSync(f, Buffer.from(b64, 'base64')); const n = (fs.readFileSync(f, 'latin1').match(/\/Type\s*\/Page[^s]/g) || []).length; check('one page: ' + name, n === 1, n);
  try { require('child_process').execFileSync('pdftoppm', ['-r', '80', '-png', '-singlefile', f, path.join(OUT, name)]); } catch (e) { console.log('     (no picture of the PDF: pdftoppm is not here)'); }
};
const B64 = 'async b=>{const u=new Uint8Array(await b.arrayBuffer());let s="";for(const x of u)s+=String.fromCharCode(x);return btoa(s);}';

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  for (const [w, h, theme] of [[1440, 900, 'light'], [1440, 900, 'dark'], [1920, 1080, 'light'], [1920, 1080, 'dark']]) {
    const p = await open(browser, 'afnan', theme, w, h), $ = p.page; console.log('\n== ' + p.name);
    await newPO(p); check('the form can be used before the numbers are there', await $.isEnabled('#pon-prod')); await shot(p, '1-empty');
    await pick(p, 'orbit', 'GH901'); await sel(p);
    check('picked by keyboard: fabric, colour and extra work are filled', await $.evaluate(() => [document.getElementById('pon-fab').value, document.getElementById('pon-col').value, [...document.querySelectorAll('#pon-work [aria-pressed=true]')].map(x => x.textContent).join()].join('|') === 'French Terry 320|Coal Black|Printing,Garment dye'));
    check('selling numbers', /a day/.test(await text(p, '#pon-sell')) && /Making time/.test(await text(p, '#pon-sell')), await text(p, '#pon-sell'));
    check('recipe book', /PO-118, 120 pieces/.test(await text(p, '#pon-rec')) && /Slowest/.test(await text(p, '#pon-rec')), await text(p, '#pon-rec'));
    await $.click('#pon-save'); check('it stops at what is missing', /Choose Yes or No/.test(await text(p, '#pon-e-over')) && /Enter the total/.test(await text(p, '#pon-e-qty')));
    check('and the focus is in the total', await $.evaluate(() => document.activeElement.id) === 'pon-total'); await $.waitForTimeout(400); await shot(p, '2-missing');
    const use = await $.$('#pon-sug [data-do=use]'); check('a suggestion to use', !!use, await text(p, '#pon-sug'));
    if (use) { await use.click(); check('"Use these" fills sizes that add up', await $.evaluate(() => { const S = _ponS; return Number(S.total) > 0 && _ponSum(S.sizes) === Number(S.total); })); }
    await $.fill('#pon-total', '100'); for (const [z, n] of [['S', 20], ['M', 40], ['L', 25], ['XL', 15]]) await $.fill('#pon-z-' + z, String(n));
    await $.click('#pon-over [data-v=yes]'); check('overselling: Urgent and locked', await $.evaluate(() => document.querySelector('#pon-prio [data-v=urgent]').getAttribute('aria-checked') === 'true' && document.querySelector('#pon-prio [data-v=normal]').disabled));
    await $.fill('#pon-notes', 'Use the soft neck rib.\nNarrow hem.'); await $.fill('#pon-due', '2027-01-20'); await $.waitForTimeout(300); await shot(p, '3-filled');
    const g = await wide(p); check('edge to edge, no sideways scroll, nothing cut off', g.over <= 0 && g.left === 0 && g.right === 0 && !g.cut.length, g);
    await p.go(); await newPO(p); check('typed work is there after a refresh', await $.inputValue('#pon-notes') === 'Use the soft neck rib.\nNarrow hem.' && await $.inputValue('#pon-z-M') === '40');
    await $.click('[data-do=look]'); await $.waitForSelector('#pon-view.is-open'); await $.waitForTimeout(500); await shot(p, '4-preview'); await $.keyboard.press('Escape'); check('Escape closes the preview', !await $.$('#pon-view.is-open'));
    if (theme === 'light' && w === 1440) { await $.evaluate(() => { window.__LOSE = 1; }); await $.click('#pon-save'); await $.waitForSelector('#pon-msg .wb-note'); check('a lost answer: the form stays and says so', /not known yet/.test(await text(p, '#pon-msg')) && await $.inputValue('#pon-total') === '100'); await shot(p, '5-lost'); }
    await $.evaluate(() => { const b = document.getElementById('pon-save'); b.click(); b.click(); }); await $.waitForSelector('#pon-done.is-open'); await $.waitForFunction(() => /told/.test(document.getElementById('pon-dn').textContent)); await $.waitForTimeout(700);
    check('one PO', (await $.evaluate(() => Object.keys(__FS.cols.pos).filter(k => __FS.cols.pos[k].tryId))).join() === 'PO-121', await $.evaluate(() => Object.keys(__FS.cols.pos)));
    check('it says who is told', /Raees is told. Mustafa is told about TU/.test(await text(p, '#pon-dn')), await text(p, '#pon-dn')); await shot(p, '6-saved');
    check('bells', (await $.evaluate(() => Object.values(__FS.cols.hrm_notifications || {}).filter(n => n.type === 'po_new').map(n => n.forUser + ': ' + n.title).sort().join('; '))) === 'mustafa: Put PO-121 up early in TU; raees: Trim issue needed: PO-121');
    await $.click('[data-do=print]'); await $.waitForFunction(() => (__FS.cols.pos['PO-121'].printLog || []).length === 1, null, { timeout: 15000 }); check('Print sheet: noted on the PO', true);
    await $.click('[data-do=see]'); await $.waitForSelector('text=Change PO'); await $.waitForTimeout(400); await shot(p, '7-po');
    check('the PO page says what was ordered', /Urgent · Restock · For overselling · Colour Coal Black · Extra work Printing, Garment dye · Due 20\/01\/2027 · Sheet version 1/.test(await text(p, '#main-content'))); check('the PO page: one way to change it, and the sheet', /Print draft sheet/.test(await text(p, '#main-content')) && !/Edit PO/.test(await text(p, '#main-content')));
    await $.click('text=Change PO'); await $.waitForSelector('#pon'); await $.waitForFunction(() => /Change PO-121/.test(document.getElementById('pon-h').textContent)); check('the draft is back in the form', await $.inputValue('#pon-total') === '100' && await $.inputValue('#pon-z-L') === '25');
    await $.fill('#pon-total', '110'); await $.fill('#pon-z-S', '30'); await $.waitForTimeout(200); await shot(p, '8-change'); await $.keyboard.press('Control+Enter'); await $.waitForSelector('#pon-done.is-open'); await $.waitForFunction(() => /told/.test(document.getElementById('pon-dn').textContent)); await $.waitForTimeout(600);
    check('version 2, and it asks to print again', /version 2/.test(await text(p, '#pon-dh')) && /Print the sheet again/.test(await text(p, '#pon-dn')) && await $.evaluate(() => __FS.cols.pos['PO-121'].qty === 110 && __FS.cols.po_issue_requests['PIR-PO-121'].snapshot[0].required === 110)); await shot(p, '9-changed');
    await $.click('#pon-done [data-do=close]');
    // approve and continue
    await pick(p, 'kinder', 'GT910'); await $.waitForSelector('#pon-ok'); await $.waitForTimeout(300); await shot(p, '10-approve'); check('a size the cutting screen does not take is named', /also comes in XXS/.test(await text(p, '#pon-zn')));
    await $.click('#pon-save'); check('not approved: not saved', /not approved yet/.test(await text(p, '#pon-e-prod')));
    await $.click('#pon-ok'); await $.waitForFunction(() => !document.getElementById('pon-ok')); check('approved in the library, and the form goes on', await $.evaluate(() => !!__FS.cols.articles.GT910.approved) && await $.inputValue('#pon-fab') === 'Jersey 220');
    check('a first PO: the test run', /70\s*100\s*150/.test(await text(p, '#pon-sug'))); await $.click('#pon-sug [data-n="100"]'); check('100 shared over the sizes', await $.evaluate(() => _ponSum(_ponS.sizes)) === 100); await $.waitForTimeout(300); await shot(p, '11-first');
    // open with a prefill
    await $.evaluate(() => ponOpen({ code: 'GH902', qty: 60, sizes: { S: 10, M: 20, L: 20, XL: 10 }, priority: 'high', from: { rank: 3, date: '2026-12-26' } })); await $.waitForSelector('#pon-ask.is-open'); await $.waitForTimeout(400); await shot(p, '12-ask'); await $.click('#pon-ask [data-do=close]'); check('Go back keeps what was typed', await $.evaluate(() => _ponS.code) === 'GT910');
    await $.evaluate(() => ponOpen({ code: 'GH902', qty: 60, sizes: { S: 10, M: 20, L: 20, XL: 10 }, priority: 'high', from: { rank: 3, date: '2026-12-26' } })); await $.click('#pon-ay'); check('Replace it opens the suggestion', await $.evaluate(() => [_ponS.code, _ponS.total, _ponS.prio].join()) === 'GH902,60,high' && /suggestion #3/.test(await text(p, '#pon-sub'))); check('an old style PO is only a small note', /Old style PO still moving: PO-119/.test(await text(p, '#pon-warn')), await text(p, '#pon-warn'));
    // a sample, and a notice that fails
    await $.click('#pon-type [data-v=sample]'); await $.fill('#pon-roll', 'FB-2201'); await $.evaluate(() => { window.__BAD = 'hrm_notifications'; }); await $.waitForTimeout(250); await shot(p, '13-sample'); await $.click('#pon-save'); await $.waitForSelector('#pon-dn .bad'); check('a notice that fails: the PO is saved, with Try again', /PO-122 saved as draft/.test(await text(p, '#pon-dh')) && /could not be told/.test(await text(p, '#pon-dn'))); await $.waitForTimeout(500); await shot(p, '14-notice');
    await $.evaluate(() => { window.__BAD = ''; }); await $.click('[data-do=tell]'); await $.waitForFunction(() => /Raees is told/.test(document.getElementById('pon-dn').textContent)); await $.click('#pon-done [data-do=close]');
    if (w === 1440 && theme === 'light') {
      const sheet = (over, bars) => `(async()=>{const po=Object.assign({},__FS.cols.pos['PO-121'],${JSON.stringify(over)});const r=await window.printDocument({type:'po-draft',data:ponSheet(po,{now:Date.now(),by:'Afnan',bars:${bars ? '_bscBars(po.id)' : 'null'},state:'DRAFT'}),deliver:'blob'});return(${B64})(r.blob);})()`;
      await pdf(p, 'sheet', sheet({}, true)); await pdf(p, 'sheet-sample', sheet({ poType: 'sample', oversell: false, sampleRoll: 'FB-2201', priority: 'high', dueDate: '' }, true));
      await pdf(p, 'sheet-hard', sheet({ name: 'An extremely long product name that somebody typed for a patchwork reversible winter jacket with a detachable hood', colour: 'Stone and forest green with a contrast lining in cream', imgFront: PIC('broken'), sizeChart: null, priority: 'normal', notes: 'اردو نوٹ\n' + 'A long note for the cutting table that goes on and on. '.repeat(60), sizes: { XS: 10, S: 20, M: 1200, L: 25, XL: 15, '2XL': 5 } }, true));
      await pdf(p, 'sheet-chart', sheet({ sizeChart: { img: PIC('chart'), rows: [] }, priority: 'normal' }, true));
    }
    const rd = await $.evaluate(() => __READS); console.log('     reads since the last page load:', JSON.stringify(rd));
    check('no errors, no browser dialogs', !p.errs.length, p.errs); await p.ctx.close();
  }
  {
    const p = await open(browser, 'afnan', 'light', 390, 844, true); console.log('\n== phone'); await newPO(p).catch(() => {}); await p.page.waitForTimeout(300);
    check('phone: one clear line, and nothing to press', /Creating a PO needs a computer/i.test(await text(p, '#main-content')) && !await p.page.$('#pon')); await shot(p, '1-phone'); check('phone: no errors', !p.errs.length, p.errs); await p.ctx.close();
    const n = await open(browser, 'afnan', 'light', 1024, 768), $ = n.page; n.name = 'small-1024-light'; await newPO(n); await pick(n, 'orbit'); await sel(n); await $.waitForTimeout(300); await $.screenshot({ path: path.join(OUT, '2-small-1024-light.png'), fullPage: true }); const g = await wide(n); check('a small window on a computer: no sideways scroll', g.over <= 0 && !g.cut.length, g); await n.ctx.close();
    const a = await open(browser, 'arfat', 'light', 1440, 900); await a.page.evaluate(() => window.showPage('po-create')); await a.page.waitForTimeout(300); check('Arfat cannot create a PO', /Not authorized/.test(await text(a, '#main-content')) || !await a.page.$('#pon')); await a.ctx.close();
  }
  await browser.close(); server.close(); console.log('\n' + (bad ? bad + ' FAILED' : 'all passed') + '. Pictures: ' + OUT); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
