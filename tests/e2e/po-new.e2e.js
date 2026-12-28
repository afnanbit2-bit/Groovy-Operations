#!/usr/bin/env node
/* tests/e2e/po-new.e2e.js: walks New PO in real Chromium (Playwright): the REAL index.html and scripts, with Firebase swapped for the in-memory Firestore of
   tests/smoke-board.js (STUB), seeded with made-up products, POs, sales and stock.
     node tests/e2e/po-new.e2e.js [outDir]          (outDir default /tmp/pon-shots)
   STUBBED: Firebase (no rules, no network), the clock (Sat 26 Dec 2026, 12:00 in Pakistan), the session, the pictures (one local file), and the hand-over
   of a finished PDF (kept in window.__PDF and written to outDir). It proves nothing about live data, the live rules or Shopify.
   Not part of tests/run.js (needs Playwright and Chromium). */
'use strict';
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const app = require('./po-app.js'), { NOW, DAY, D, PIC } = app;
const OUT = process.argv[2] || '/tmp/pon-shots';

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
/* ---------- the walk ---------- */
const { axe, check, open, shot, server, failed } = app(seed, OUT);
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
    check('and the focus is in the total', await $.evaluate(() => document.activeElement.id) === 'pon-total'); await $.waitForTimeout(400); await shot(p, '2-missing'); await axe(p, 'what is missing is said', '#pon');
    const use = await $.$('#pon-sug [data-do=use]'); check('a suggestion to use', !!use, await text(p, '#pon-sug'));
    if (use) { await use.click(); check('"Use these" fills sizes that add up', await $.evaluate(() => { const S = _ponS; return Number(S.total) > 0 && _ponSum(S.sizes) === Number(S.total); })); }
    await $.fill('#pon-total', '100'); for (const [z, n] of [['S', 20], ['M', 40], ['L', 25], ['XL', 15]]) await $.fill('#pon-z-' + z, String(n));
    await $.click('#pon-over [data-v=yes]'); check('overselling: Urgent and locked', await $.evaluate(() => document.querySelector('#pon-prio [data-v=urgent]').getAttribute('aria-checked') === 'true' && document.querySelector('#pon-prio [data-v=normal]').disabled));
    await $.fill('#pon-notes', 'Use the soft neck rib.\nNarrow hem.'); await $.fill('#pon-due', '2027-01-20'); await $.waitForTimeout(300); await shot(p, '3-filled'); await axe(p, 'the filled form', '#pon');
    const g = await wide(p); check('edge to edge, no sideways scroll, nothing cut off', g.over <= 0 && g.left === 0 && g.right === 0 && !g.cut.length, g);
    await p.go(); await newPO(p); check('typed work is there after a refresh', await $.inputValue('#pon-notes') === 'Use the soft neck rib.\nNarrow hem.' && await $.inputValue('#pon-z-M') === '40');
    await $.click('[data-do=look]'); await $.waitForSelector('#pon-view.is-open'); await $.waitForTimeout(500); await shot(p, '4-preview'); await axe(p, 'the preview', '#pon-view'); await $.keyboard.press('Escape'); check('Escape closes the preview', !await $.$('#pon-view.is-open'));
    if (theme === 'light' && w === 1440) { await $.evaluate(() => { window.__LOSE = 1; }); await $.click('#pon-save'); await $.waitForSelector('#pon-msg .wb-note'); check('a lost answer: the form stays and says so', /not known yet/.test(await text(p, '#pon-msg')) && await $.inputValue('#pon-total') === '100'); await shot(p, '5-lost'); }
    await $.evaluate(() => { const b = document.getElementById('pon-save'); b.click(); b.click(); }); await $.waitForSelector('#pon-done.is-open'); await $.waitForFunction(() => /told/.test(document.getElementById('pon-dn').textContent)); await $.waitForTimeout(700);
    check('one PO', (await $.evaluate(() => Object.keys(__FS.cols.pos).filter(k => __FS.cols.pos[k].tryId))).join() === 'PO-121', await $.evaluate(() => Object.keys(__FS.cols.pos)));
    check('it says who is told', /Raees is told. Mustafa is told about TU/.test(await text(p, '#pon-dn')), await text(p, '#pon-dn')); await shot(p, '6-saved'); await axe(p, 'the PO is saved', '#pon-done');
    check('bells', (await $.evaluate(() => Object.values(__FS.cols.hrm_notifications || {}).filter(n => n.type === 'po_new').map(n => n.forUser + ': ' + n.title).sort().join('; '))) === 'mustafa: Put PO-121 up early in TU; raees: Trim issue needed: PO-121');
    await $.click('[data-do=print]'); await $.waitForFunction(() => (__FS.cols.pos['PO-121'].printLog || []).length === 1, null, { timeout: 15000 }); check('Print sheet: noted on the PO', true);
    await $.click('[data-do=see]'); await $.waitForSelector('text=Change PO'); await $.waitForTimeout(400); await shot(p, '7-po');
    check('the PO page says what was ordered', /Urgent · Restock · For overselling · Colour Coal Black · Extra work Printing, Garment dye · Due 20\/01\/2027 · Sheet version 1/.test(await text(p, '#main-content'))); check('the PO page: one way to change it, and the sheet', /Print draft sheet/.test(await text(p, '#main-content')) && !/Edit PO/.test(await text(p, '#main-content')));
    await $.click('text=Change PO'); await $.waitForSelector('#pon'); await $.waitForFunction(() => /Change PO-121/.test(document.getElementById('pon-h').textContent)); check('the draft is back in the form', await $.inputValue('#pon-total') === '100' && await $.inputValue('#pon-z-L') === '25');
    await $.fill('#pon-total', '110'); await $.fill('#pon-z-S', '30'); await $.waitForTimeout(200); await shot(p, '8-change'); await $.keyboard.press('Control+Enter'); await $.waitForSelector('#pon-done.is-open'); await $.waitForFunction(() => /told/.test(document.getElementById('pon-dn').textContent)); await $.waitForTimeout(600);
    check('version 2, and it asks to print again', /version 2/.test(await text(p, '#pon-dh')) && /Print the sheet again/.test(await text(p, '#pon-dn')) && await $.evaluate(() => __FS.cols.pos['PO-121'].qty === 110 && __FS.cols.po_issue_requests['PIR-PO-121'].snapshot[0].required === 110)); await shot(p, '9-changed');
    await $.click('#pon-done [data-do=close]');
    // approve and continue
    await pick(p, 'kinder', 'GT910'); await $.waitForSelector('#pon-ok'); await $.waitForTimeout(300); await shot(p, '10-approve'); await axe(p, 'approve and continue', '#pon'); check('a size the cutting screen does not take is named', /also comes in XXS/.test(await text(p, '#pon-zn')));
    await $.click('#pon-save'); check('not approved: not saved', /not approved yet/.test(await text(p, '#pon-e-prod')));
    await $.click('#pon-ok'); await $.waitForFunction(() => !document.getElementById('pon-ok')); check('approved in the library, and the form goes on', await $.evaluate(() => !!__FS.cols.articles.GT910.approved) && await $.inputValue('#pon-fab') === 'Jersey 220');
    check('a first PO: the test run', /70\s*100\s*150/.test(await text(p, '#pon-sug'))); await $.click('#pon-sug [data-n="100"]'); check('100 shared over the sizes', await $.evaluate(() => _ponSum(_ponS.sizes)) === 100); await $.waitForTimeout(300); await shot(p, '11-first');
    // open with a prefill
    await $.evaluate(() => ponOpen({ code: 'GH902', qty: 60, sizes: { S: 10, M: 20, L: 20, XL: 10 }, priority: 'high', from: { rank: 3, date: '2026-12-26' } })); await $.waitForSelector('#pon-ask.is-open'); await $.waitForTimeout(400); await shot(p, '12-ask'); await axe(p, 'the question', '#pon-ask'); await $.click('#pon-ask [data-do=close]'); check('Go back keeps what was typed', await $.evaluate(() => _ponS.code) === 'GT910');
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
  {   // two tabs of one browser, and two people
    const p = await open(browser, 'afnan', 'light', 1440, 900), $ = p.page; console.log('\n== two tabs, two people'); const saved = q => q.page.evaluate(() => Object.keys(__FS.cols.pos).filter(k => __FS.cols.pos[k].tryId).join());
    const fill = async (q, code, t) => { const x = q.page; await pick(q, code); await x.click('#pon-over [data-v=no]'); await x.fill('#pon-total', String(t)); await x.fill('#pon-z-S', '20'); await x.fill('#pon-z-M', String(t - 20)); if (await x.evaluate(() => !_ponS.none && !Object.values(_ponS.work).some(Boolean))) await x.click('#pon-work [data-w=none]'); };
    await newPO(p); await fill(p, 'gh901', 60); await $.fill('#pon-notes', 'first tab');
    const b = await open(browser, 'afnan', 'light', 1440, 900, false, p.ctx); await newPO(b); check('a second tab starts a form of its own', await b.page.inputValue('#pon-notes') === '' && await b.page.evaluate(() => _ponS.tryId) !== await $.evaluate(() => _ponS.tryId));
    await fill(b, 'gh901', 70); await b.page.fill('#pon-notes', 'second tab'); await p.go(); await newPO(p); check('each tab gets its own form back after a refresh', await $.inputValue('#pon-notes') === 'first tab');
    await b.page.click('#pon-save'); await b.page.waitForSelector('#pon-done.is-open'); await b.page.waitForFunction(() => /told/.test(document.getElementById('pon-dn').textContent)); check('the second tab makes its own PO', await saved(b) === 'PO-121'); await p.go(); await newPO(p); check('and the form of the first is still there', await $.inputValue('#pon-notes') === 'first tab');
    check('no errors in the second tab', !b.errs.length, b.errs); await p.page.close(); await b.page.click('#pon-done [data-do=close]'); check('the other tab keeps its empty form', await b.page.inputValue('#pon-notes') === '');
    const c = await open(browser, 'afnan', 'light', 1440, 900, false, p.ctx), q = c.page; await newPO(c); check('the form of the closed tab comes back in the next one', await q.inputValue('#pon-notes') === 'first tab' && await q.inputValue('#pon-total') === '60');
    // Mustafa made one meanwhile
    await q.evaluate(() => { __FS.cols.pos['PO-120'] = { id: 'PO-120', code: 'GH901', name: 'Night Orbit Hoodie', qty: 40, sizes: { M: 40 }, flow: 2, poStatus: 'reserved', sheetVersion: 1, tryId: 'other', createdBy: 'Mustafa', stages: {}, ts: Date.now() }; __READS = {}; }); await q.click('#pon-save'); await q.waitForSelector('#pon-ask.is-open'); await q.waitForTimeout(400);
    check('somebody made one meanwhile: it asks, by name', /PO-120 was made for this product by Mustafa\. Make another\?/.test(await text(c, '#pon-ask')), await text(c, '#pon-ask')); console.log('     reads of the check: ' + JSON.stringify(await q.evaluate(() => __READS))); await shot(c, '14-another'); await axe(c, 'the other PO', '#pon-ask');
    await q.click('#pon-ask [data-do=close]'); check('Go back: nothing is saved, the form stays, and the PO is shown now', await saved(c) === 'PO-120' && await q.inputValue('#pon-total') === '60' && /PO-120 is already open/.test(await text(c, '#pon-form')));
    await q.click('#pon-save'); await q.waitForSelector('#pon-done.is-open'); await q.waitForFunction(() => /told/.test(document.getElementById('pon-dn').textContent)); check('shown now, so the next press saves', await saved(c) === 'PO-120,PO-121'); await q.click('#pon-done [data-do=see]');
    // a colleague saves the draft first
    const theirs = v => q.evaluate(n => Object.assign(__FS.cols.pos['PO-121'], { sheetVersion: n, qty: 90, sizes: { S: 50, M: 40 }, editedBy: 'Mustafa', editTry: 'x' + n }), v), change = async () => { await q.click('text=Change PO'); await q.waitForFunction(() => /Change PO-121/.test((document.getElementById('pon-h') || {}).textContent)); };
    await q.waitForSelector('text=Change PO'); await change(); await q.fill('#pon-total', '65'); await q.fill('#pon-z-S', '25'); await theirs(2); await q.click('#pon-save'); await q.waitForSelector('.pon-clash'); await q.waitForTimeout(300); await shot(c, '15-clash'); await axe(c, 'both versions', '#pon');
    check('saved by somebody else first: both versions side by side, and nothing is lost', /Mustafa saved version 2/.test(await text(c, '#pon-clash')) && /You typed\s+25\s+40\s+65/.test(await text(c, '#pon-clash')) && /Version 2\s+50\s+40\s+90/.test(await text(c, '#pon-clash')) && await q.inputValue('#pon-total') === '65', await text(c, '#pon-clash'));
    await q.evaluate(() => window.openPODetail('PO-121')); await change(); check('opened again: what was typed is still there, with the choice', await q.inputValue('#pon-total') === '65' && !!await q.$('.pon-clash'));
    await q.click('#pon-mine'); await q.click('#pon-save'); await q.waitForSelector('#pon-done.is-open'); check('Keep what I typed: saved as version 3', await q.evaluate(() => { const d = __FS.cols.pos['PO-121']; return d.qty === 65 && d.sheetVersion === 3; })); await q.waitForFunction(() => /told/.test(document.getElementById('pon-dn').textContent)); check('Kashif is told', /Kashif/.test(await text(c, '#pon-dn')) && await q.evaluate(() => Object.values(__FS.cols.hrm_notifications).some(x => x.forUser === 'uzaib' && /PO-121 changed, version 3/.test(x.title)))); await q.click('#pon-done [data-do=see]');
    await q.waitForSelector('text=Change PO'); await change(); await q.fill('#pon-notes', 'mine'); await theirs(4); await q.click('#pon-save'); await q.waitForSelector('.pon-clash'); await q.click('#pon-theirs'); check('Use version 4: the form shows it', await q.inputValue('#pon-total') === '90' && await q.inputValue('#pon-notes') !== 'mine' && !await q.$('.pon-clash'));
    await q.fill('#pon-notes', 'typed'); await q.click('#pon-form [data-do=clear]'); await q.waitForSelector('#pon-ask.is-open'); check('"Leave it as it was" asks first', /not saved/.test(await text(c, '#pon-ask'))); await q.click('#pon-ask [data-do=close]'); check('Go back keeps it', await q.inputValue('#pon-notes') === 'typed');
    await q.fill('#pon-due', '2026-12-25'); await q.click('#pon-save'); check('a due date in the past is refused', /in the past/.test(await text(c, '#pon-e-due'))); await q.waitForTimeout(200); await shot(c, '16-due');
    await q.evaluate(() => { __FS.cols.pos['PO-121'].poStatus = 'cancelled'; }); check('the sheet of a PO that was cancelled meanwhile is not printed', await q.evaluate(() => ponPrint('PO-121')) === false);
    check('no errors, no browser dialogs', !c.errs.length, c.errs); await p.ctx.close();
  }
  {
    const p = await open(browser, 'afnan', 'light', 390, 844, true); console.log('\n== phone'); await newPO(p).catch(() => {}); await p.page.waitForTimeout(300);
    check('phone: one clear line, and nothing to press', /Creating a PO needs a computer/i.test(await text(p, '#main-content')) && !await p.page.$('#pon')); await shot(p, '1-phone'); check('phone: no errors', !p.errs.length, p.errs); await p.ctx.close();
    const n = await open(browser, 'afnan', 'light', 1024, 768), $ = n.page; n.name = 'small-1024-light'; await newPO(n); await pick(n, 'orbit'); await sel(n); await $.waitForTimeout(300); await $.screenshot({ path: path.join(OUT, '2-small-1024-light.png'), fullPage: true }); const g = await wide(n); check('a small window on a computer: no sideways scroll', g.over <= 0 && !g.cut.length, g); await n.ctx.close();
    const a = await open(browser, 'arfat', 'light', 1440, 900); await a.page.evaluate(() => window.showPage('po-create')); await a.page.waitForTimeout(300); check('Arfat cannot create a PO', /Not authorized/.test(await text(a, '#main-content')) || !await a.page.$('#pon')); await a.ctx.close();
  }
  await browser.close(); server.close(); console.log('\n' + (failed() ? failed() + ' FAILED' : 'all passed') + '. Pictures: ' + OUT); process.exit(failed() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
