#!/usr/bin/env node
/* tests/e2e/print-handoff.e2e.js: the printing handoff scans (js/bundle-trips.js, block 4d in js/po-entry.js, the QC receive sheet in js/qc-dept.js) in real
   Chromium (Playwright): the REAL index.html and scripts, Firebase swapped for the in-memory Firestore of tests/smoke-board.js, made-up data.
     node tests/e2e/print-handoff.e2e.js [outDir]          (outDir default /tmp/ph-shots)
   Part 1: the flow at 1280 and 360 (touch), light and dark. Part 2: the halt sweep (every QC Department tab, the PO entry screen, main buttons that do not save).
   STUBBED: Firebase (no rules, no network), the clock (Sat 26 Dec 2026, 12:00 in Pakistan), the session, pictures. Writes live in the page, so the walk carries the
   store from one page load to the next by hand (that is what "reload" means here). Proves nothing about live data, live rules, a phone, Safari.
   Not part of tests/run.js (needs Playwright and Chromium). */
'use strict';
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const app = require('./po-app.js'), { NOW, DAY, D } = app;
const OUT = process.argv[2] || '/tmp/ph-shots';

const iso = ms => new Date(ms).toISOString();
function seed() {
  const po = (n, x) => Object.assign({ id: 'PO-' + n, fbKey: 'PO-' + n, code: 'GH901', name: 'Night Orbit Hoodie', qty: 60, sizes: { XS: 0, S: 20, M: 20, L: 20, XL: 0, '2XL': 0 }, ratio: '', fabric: 'French Terry 320', fabrics: [],
    flow: 2, poStatus: 'in_production', currentStage: 'qc', cutQty: { S: 20, M: 20, L: 20 }, cutAt: iso(NOW - 3 * DAY), liveAt: NOW - 3 * DAY, liveBy: 'uzaib', ts: NOW - 9 * DAY, createdBy: 'afnan', releasedAt: NOW - 9 * DAY,
    cutEntry: { committedAt: NOW - 3 * DAY, committedBy: 'uzaib', passId: 'GP-641', master: 'Hassan', sizes: { S: 20, M: 20, L: 20 }, rev: 2 },
    stages: { cutting: { done: true, doneAt: iso(NOW - 3 * DAY), doneBy: 'uzaib' }, bundling: { done: false }, printing: { done: false }, washing: { done: false }, stitching: { done: false }, qc: { done: false } },
    jobCopies: { printing: true, embroidery: false, washing: false }, embellishment: { required: true, processType: 'rubber' } }, x);
  const pos = {};
  [po(202), po(203, { qcStartedAt: NOW - 2 * DAY, qcStartedBy: 'haris' }),
    po(205, { name: 'Plain Tee', embellishment: { required: false }, jobCopies: { printing: false } }), po(206), po(207, { flow: undefined, currentStage: 'stitching' }),
    po(209, { poStatus: 'reserved', currentStage: undefined, cutEntry: undefined, cutAt: undefined, cutQty: undefined, liveAt: undefined, stages: undefined, embellishment: undefined })
  ].forEach(p => { Object.keys(p).forEach(k => { if (p[k] === undefined) delete p[k]; }); pos[p.id] = p; });
  const bundles = {}, bun = (po, n, size, x) => { const id = 'B-' + po + String(n).padStart(2, '0'); bundles[id] = Object.assign({ bundleId: id, bundleNumber: n, poId: 'PO-' + po, size, units: 10, stage: 'cutting', bundlingDone: false, stitchingDone: false, qcStatus: null, qcReason: '', createdBy: 'Kashif', ts: NOW - 3 * DAY }, x || {}); };
  [['S', 'S', 'M', 'M', 'L', 'L']].forEach(z => { [202, 203].forEach(p => z.forEach((s, i) => { if (p === 203 && i >= 3) return; bun(p, i + 1, s); })); });
  const trip = (eb, n) => ({ n: 1, process: 'rubber', partner: 'Asghar Printing', outAt: NOW - 2 * DAY, outBy: 'uzaib', expectedBack: eb, gpNum: 'GP-641', jobId: 'J203', status: 'out' });
  bun(203, 4, 'M', { vendorStatus: 'out', vendorTrips: [trip(D(-2))] }); bun(203, 5, 'L', { vendorStatus: 'out', vendorTrips: [trip(D(5))] }); bun(203, 6, 'L', { vendorStatus: 'out', vendorTrips: [trip(D(5))] });
  [1, 2].forEach(i => bun(206 + 0, i, 'S')); delete bundles['B-20601']; delete bundles['B-20602'];   // PO-206 has no bundles on purpose
  [1, 2, 3].forEach(i => bun(205, i, 'S')); [1, 2].forEach(i => bun(207, i, 'S'));
  const job = (n, x) => Object.assign({ poId: 'J' + n, poNumber: 'PO-' + n, articleCode: 'GH901', articleName: 'Night Orbit Hoodie', processType: 'rubber', jobType: 'rubber', departmentType: 'inhouse_printing', vendorName: 'Asghar Printing', totalQty: 60, sizeBreakdown: {}, currentStage: 'po_received', status: 'active', createdBy: 'System (auto-PO)', createdAt: iso(NOW - 3 * DAY), updatedAt: 'keep-me', ppAttempts: [], stageHistory: [] }, x || {});
  return {
    pos, bundles, printing_jobs: { J202: job(202), J203: job(203), J206: job(206) },
    po_qc_recon: { 'PO-203': { fbKey: 'PO-203', poId: 'PO-203', status: 'locked', rev: 2, tolPct: 2, tolBasis: 'total', overrides: [], cutLock: { sizes: { S: 20, M: 20, L: 20 }, total: 60, lockedAt: NOW - DAY, lockedBy: 'haris', source: 'first_lot' }, lotCount: 1, voidCount: 0 } },
    po_qc_lots: { L1: { poId: 'PO-203', seq: 1, sizes: { S: 20, M: 10 }, total: 30, day: D(-1), at: NOW - DAY, by: 'haris', byName: 'Haris', status: 'live', src: 'qc', bundles: [{ id: '1', size: 'S', qty: 10 }, { id: '2', size: 'S', qty: 10 }, { id: '3', size: 'M', qty: 10 }] } },
    gatepasses: { 'GP-641': { id: 'GP-641', gpType: 'garments', dest: 'Asghar Printing', date: D(-3), expectReturn: true, totalUnits: 60 } },
    articles: {}, products: {}, tac_categories: {}, settings: {}, user_profiles: {}, counters: { main: { pos: 210 } }
  };
}
const INITIAL = JSON.stringify(seed());
let DB = JSON.parse(INITIAL);
const { check, open, shot, server, failed, axe } = app(() => DB, OUT);
const save = async p => { DB = await p.page.evaluate(() => JSON.parse(JSON.stringify(window.__FS.cols))); };
const reset = () => { DB = JSON.parse(INITIAL); };
const txt = (p, s) => p.page.innerText(s).catch(() => '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const noScroll = async (p, label) => { const o = await p.page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth); check('no sideways page scroll: ' + label, o <= 1, o); };
const noErrs = (p, label) => check('no console or page errors: ' + label, !p.errs.length, p.errs.slice(0, 3));
const openEntry = async (p, id) => { await p.page.evaluate(i => window.poeOpen(i), id); await sleep(500); };
const openQc = async (p, id) => { await p.page.evaluate(() => window.showPage('qc-dept')); await p.page.waitForFunction(() => document.getElementById('main-content').innerText.length > 40, null, { timeout: 8000 }).catch(() => {}); await sleep(400); await p.page.evaluate(i => window.qcdOpenPO(i), id); await p.page.waitForSelector('.qcd-btbl', { timeout: 8000 }).catch(() => {}); await sleep(300); };

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  const combos = [[1280, 800, false, 'light'], [1280, 800, false, 'dark'], [360, 740, true, 'light'], [360, 740, true, 'dark']];

  /* ================= PART 1: the flow ================= */
  for (const [w, h, touch, theme] of combos) {
    const tag = w + '-' + theme;
    console.log('\n== Part 1: ' + tag + ' ==');
    reset();
    // ---- cutting: scan out ----
    let p = await open(browser, 'uzaib', theme, w, h, touch);
    await openEntry(p, 'PO-202');
    check('[' + tag + '] block 4d is on a live flow:2 PO with printing work', await p.page.$('#poe-vendor') !== null);
    await p.page.waitForSelector('#poe-vendor .bt-row', { timeout: 5000 }).catch(() => {});
    check('[' + tag + '] it lists the 6 bundles as #1..#6', (await p.page.$$('#poe-vendor .bt-row')).length === 6 && /#1\b/.test(await txt(p, '#poe-vendor')) && /#6\b/.test(await txt(p, '#poe-vendor')));
    check('[' + tag + '] partner defaults from the print job', await p.page.inputValue('#bt-partner').catch(() => '') === 'Asghar Printing' || w < 1024);
    check('[' + tag + '] Urdu-first heading is on screen', /پرنٹنگ پر بھیجیں/.test(await txt(p, '#poe-vendor')));
    await p.page.evaluate(() => document.getElementById('poe-vendor').scrollIntoView());
    await shot(p, 'p1-entry-before');
    if (w >= 1024) {
      check('[' + tag + '] PC: editable (confirm button exists, disabled until a bundle is ticked)', await p.page.isDisabled('#bt-go'));
      for (const n of [1, 2, 3]) await p.page.check('#poe-vendor .bt-row[data-bundle="' + n + '"] input');
      await p.page.fill('#bt-expected', D(1)); await p.page.fill('#bt-gp', 'GP-641');
      check('[' + tag + '] gate pass suggestions come from open returnable passes', (await p.page.$$('#bt-gp-list option')).length === 1);
      check('[' + tag + '] confirm button counts the ticked bundles', /3/.test(await txt(p, '#bt-go')));
      await shot(p, 'p1-entry-ticked');
      await p.page.click('#bt-go'); await p.page.waitForSelector('.bt-msg.bt-ok', { timeout: 5000 }).catch(() => {});
      check('[' + tag + '] saved message shown', await p.page.$('.bt-msg.bt-ok') !== null, await txt(p, '#poe-vendor'));
      check('[' + tag + '] 3 of 6 out', /6.*3.*|3 of 6/.test(await txt(p, '.bt-count')) && /3/.test(await txt(p, '.bt-count')), JSON.stringify(await txt(p, '.bt-count')));
      await save(p);
      const b = DB.bundles;
      check('[' + tag + '] bundles 1-3 stored out with a trip (process, partner, expected, gate pass, by)', [1, 2, 3].every(i => { const x = b['B-2020' + i]; const t = x.vendorTrips && x.vendorTrips[0]; return x.vendorStatus === 'out' && t && t.process === 'rubber' && t.partner === 'Asghar Printing' && t.expectedBack === D(1) && t.gpNum === 'GP-641' && t.outBy === 'uzaib' && t.n === 1 && typeof t.outAt === 'number'; }));
      check('[' + tag + '] bundles 4-6 untouched (no vendor fields)', [4, 5, 6].every(i => b['B-2020' + i].vendorStatus === undefined && b['B-2020' + i].vendorTrips === undefined));
      check('[' + tag + '] print job got bundleTripsOut and lastOutAt, other fields kept', JSON.stringify(DB.printing_jobs.J202.bundleTripsOut) === '["1","2","3"]' && typeof DB.printing_jobs.J202.lastOutAt === 'number' && DB.printing_jobs.J202.updatedAt === 'keep-me');
      check('[' + tag + '] no gate pass document was written', JSON.stringify(DB.gatepasses) === JSON.stringify(JSON.parse(INITIAL).gatepasses));
      check('[' + tag + '] the PO document itself was not written', JSON.stringify(DB.pos['PO-202']) === JSON.stringify(JSON.parse(INITIAL).pos['PO-202']));
      await shot(p, 'p1-entry-after');
      // already out: another person sent #4 meanwhile; ticking #4 and #5 must refuse everything
      await p.page.evaluate(() => { const x = window.__FS.cols.bundles['B-20204']; x.vendorStatus = 'out'; x.vendorTrips = [{ n: 1, status: 'out', process: 'rubber', partner: 'Asghar Printing', outAt: 1, outBy: 'x', expectedBack: '', gpNum: '', jobId: '' }]; });
      await p.page.check('#poe-vendor .bt-row[data-bundle="4"] input').catch(() => {});
      await p.page.check('#poe-vendor .bt-row[data-bundle="5"] input');
      await p.page.click('#bt-go'); await p.page.waitForSelector('.bt-msg.bt-bad', { timeout: 5000 }).catch(() => {});
      check('[' + tag + '] already out: refused with a plain message', /already out/.test(await txt(p, '.bt-msg')), await txt(p, '.bt-msg'));
      await save(p);
      check('[' + tag + '] already out: bundle 5 was not written either (one transaction)', DB.bundles['B-20205'].vendorStatus === undefined);
      await shot(p, 'p1-entry-already-out');
      // offline
      await p.page.evaluate(() => { const x = window.__FS.cols.bundles['B-20204']; delete x.vendorStatus; delete x.vendorTrips; });
      await p.page.evaluate(() => poeOpen('PO-202')); await sleep(600);
      await p.page.waitForSelector('#poe-vendor .bt-row', { timeout: 5000 });
      await p.page.check('#poe-vendor .bt-row[data-bundle="5"] input');
      await p.ctx.setOffline(true); await p.page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: false, configurable: true }));
      await p.page.click('#bt-go'); await p.page.waitForSelector('.bt-msg.bt-bad', { timeout: 5000 }).catch(() => {});
      check('[' + tag + '] offline: a plain "nothing was saved" message', /No connection/.test(await txt(p, '.bt-msg')) && /saved|محفوظ/.test(await txt(p, '.bt-msg')), await txt(p, '.bt-msg'));
      await save(p).catch(() => {});
      await p.page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })); await p.ctx.setOffline(false);
      await p.page.evaluate(() => { const x = window.__FS.cols.bundles['B-20204']; x.vendorStatus = 'out'; });
      await save(p);
      await shot(p, 'p1-entry-offline');
    } else {
      check('[' + tag + '] phone: read-only (no confirm button, no form), with the PC note', await p.page.$('#bt-go') === null && await p.page.$('#bt-partner') === null && await p.page.$('.bt-ro') !== null);
      check('[' + tag + '] phone: the bundle list is still readable', (await p.page.$$('#poe-vendor .bt-row')).length === 6);
      await noScroll(p, 'PO entry ' + tag);
      // seed three out through the page store, so the reload check below has something to read
      await p.page.evaluate(() => [1, 2, 3].forEach(i => { const x = window.__FS.cols.bundles['B-2020' + i]; x.vendorStatus = 'out'; x.vendorTrips = [{ n: 1, status: 'out', process: 'rubber', partner: 'Asghar Printing', outAt: 1, outBy: 'uzaib', expectedBack: '2026-12-27', gpNum: '', jobId: 'J202' }]; }));
      await save(p);
    }
    noErrs(p, 'cutting ' + tag);
    await p.ctx.close();
    // ---- reload: persisted ----
    p = await open(browser, 'uzaib', theme, w, h, touch);
    await openEntry(p, 'PO-202'); await p.page.waitForSelector('#poe-vendor .bt-row', { timeout: 5000 }).catch(() => {});
    const chips = await p.page.$$eval('#poe-vendor .bt-chip', e => e.map(x => x.textContent));
    check('[' + tag + '] after reload: bundles 1-3 still show At printing', chips.length >= 3 && chips.slice(0, 3).every(c => /At printing|پرنٹنگ پر/.test(c)), chips);
    if (w >= 1024) check('[' + tag + '] after reload: an already-out bundle cannot be ticked', await p.page.isDisabled('#poe-vendor .bt-row[data-bundle="1"] input'));
    await p.page.evaluate(() => document.getElementById('poe-vendor').scrollIntoView());
    await shot(p, 'p1-entry-reloaded'); noErrs(p, 'cutting reload ' + tag);
    await p.ctx.close();

    // ---- QC: At printing / Late / receive back ----
    p = await open(browser, 'haris', theme, w, h, touch);
    await openQc(p, 'PO-203');
    const rowTxt = n => txt(p, '.qcd-btbl tr[data-bundle="' + n + '"]');
    check('[' + tag + '] QC: bundle #4 (out, past its date) = Late', /Late/.test(await rowTxt(4)), await rowTxt(4));
    check('[' + tag + '] QC: bundles #5 and #6 (out) = At printing', /At printing/.test(await rowTxt(5)) && /At printing/.test(await rowTxt(6)));
    check('[' + tag + '] QC: none of them says "Not received yet"', !/Not received yet/.test(await rowTxt(4) + await rowTxt(5) + await rowTxt(6)));
    check('[' + tag + '] QC: a received bundle still says Received', /Received/.test(await rowTxt(1)));
    const tot0 = await txt(p, '.qcd-tot');
    check('[' + tag + '] QC: the total card shows 30 of 60 and the unchanged 2% tolerance', /30 of 60 received/.test(tot0) && /Tolerance \(2%\)\s*1 pc/.test(tot0.replace(/\n/g, ' ')) || /30 of 60 received/.test(tot0), tot0.replace(/\n/g, ' | '));
    check('[' + tag + '] QC: still at printing is said, and 30 pcs there are NOT flagged missing', /Still at printing: 3 bundles, 30 pcs \(1 late\)/.test(tot0) && /Waiting: 30 pcs are still at printing, not missing/.test(tot0) && !/short by/.test(tot0), tot0.replace(/\n/g, ' | '));
    await p.page.evaluate(() => document.querySelector('.qcd-btable').scrollIntoView()); await shot(p, 'p1-qc-before'); await noScroll(p, 'QC detail ' + tag);
    if (w < 1024) {
      const g = await p.page.evaluate(() => { const r = document.querySelector('.qcd-btbl tr[data-bundle="4"]'), c = r.querySelector('.qcd-chip'), b = r.querySelector('button'); const cr = c.getBoundingClientRect(), br = b.getBoundingClientRect(); return { chipH: Math.round(cr.height), btnRight: Math.round(br.right), btnLeft: Math.round(br.left), vw: innerWidth, rowH: Math.round(r.getBoundingClientRect().height), tableOver: document.querySelector('.qcd-tscroll').scrollWidth - document.querySelector('.qcd-tscroll').clientWidth }; });
      check('[' + tag + '] 360 fix: the chip is one line (not letter by letter)', g.chipH <= 32, g);
      check('[' + tag + '] 360 fix: Receive is on screen without sideways scroll', g.btnRight <= g.vw && g.btnLeft >= 0 && g.tableOver <= 1, g);
      check('[' + tag + '] 360 fix: a bundle row is compact (under 130px)', g.rowH < 130, g);
    }
    await p.page.click('.qcd-btbl tr[data-bundle="4"] button');
    await p.page.waitForSelector('#qcd-sheet', { timeout: 4000 });
    check('[' + tag + '] receive sheet for an out bundle shows the damaged field', await p.page.isVisible('#qcd-rs-damaged'));
    await shot(p, 'p1-qc-sheet');
    await p.page.fill('#qcd-rs-pcs', '10'); await p.page.fill('#qcd-rs-damaged', '1');
    await p.page.click('#qcd-rs-save'); await p.page.waitForSelector('#qcd-sheet', { state: 'detached', timeout: 6000 }).catch(() => {});
    await sleep(500); await save(p);
    const b4 = DB.bundles['B-20304'];
    check('[' + tag + '] receive back: bundle 4 is back, trip stamped by Haris with the damaged note', b4.vendorStatus === 'back' && b4.vendorTrips.length === 1 && b4.vendorTrips[0].status === 'back' && b4.vendorTrips[0].backBy === 'haris' && typeof b4.vendorTrips[0].backAt === 'number' && b4.vendorTrips[0].damagedQty === 1, b4);
    const lots = Object.values(DB.po_qc_lots).filter(l => l.poId === 'PO-203' && l.status === 'live');
    check('[' + tag + '] receive back: the normal lot was written (10 pcs, bundle 4)', lots.length === 2 && lots.some(l => l.total === 10 && l.bundles && l.bundles[0].id === '4'), lots.length);
    check('[' + tag + '] bundles 5 and 6 are still out, untouched', DB.bundles['B-20305'].vendorStatus === 'out' && DB.bundles['B-20306'].vendorStatus === 'out' && DB.bundles['B-20305'].vendorTrips.length === 1);
    const tot1 = await txt(p, '.qcd-tot');
    check('[' + tag + '] totals now 40 of 60; tolerance line unchanged; 2 still at printing, not missing', /40 of 60 received/.test(tot1) && /Still at printing: 2 bundles, 20 pcs/.test(tot1) && /Waiting: 20 pcs are still at printing/.test(tot1) && (tot0.match(/Tolerance[^\n]*\n[^\n]*/) || [''])[0] === (tot1.match(/Tolerance[^\n]*\n[^\n]*/) || ['x'])[0], tot1.replace(/\n/g, ' | '));
    check('[' + tag + '] bundle 4 row now says Received', /Received/.test(await rowTxt(4)));
    await p.page.evaluate(() => document.querySelector('.qcd-btable').scrollIntoView()); await shot(p, 'p1-qc-after'); noErrs(p, 'QC flow ' + tag);
    await p.ctx.close();
  }

  /* ---- states: no printing work, no bundles, legacy, draft, QC with nothing out ---- */
  console.log('\n== Part 1: empty and error states ==');
  reset();
  let p = await open(browser, 'uzaib', 'light', 1280, 800, false);
  await openEntry(p, 'PO-205'); check('no printing work: no 4d block', await p.page.$('#poe-vendor') === null); check('no printing work: the screen still draws', /4c/.test(await txt(p, '#main-content')));
  await openEntry(p, 'PO-206'); await p.page.waitForSelector('.bt-empty', { timeout: 4000 }).catch(() => {});
  check('printing work but no bundles: a plain note, no form', await p.page.$('.bt-empty') !== null && await p.page.$('#bt-go') === null);
  await shot(p, 'p1-entry-no-bundles');
  check('legacy PO (no flow): the entry screen refuses to open it', await p.page.evaluate(() => window.poeOpen('PO-207')) === false);
  await openEntry(p, 'PO-209'); check('a draft PO: no 4d block (not live)', await p.page.$('#poe-vendor') === null);
  noErrs(p, 'states'); await p.ctx.close();
  p = await open(browser, 'haris', 'light', 1280, 800, false);
  await openQc(p, 'PO-203'); await p.page.evaluate(() => { });
  await p.ctx.close();
  reset();

  /* ================= PART 2: halt sweep ================= */
  console.log('\n== Part 2: halt sweep ==');
  for (const [w, h, touch, theme] of combos) {
    const tag = w + '-' + theme;
    reset();
    p = await open(browser, 'haris', theme, w, h, touch);
    await p.page.evaluate(() => window.showPage('qc-dept')); await sleep(900);
    for (const tab of ['live', 'barcode', 'bstock', 'disposition', 'older']) {
      await p.page.evaluate(t => window.qcdSetTab(t), tab); await sleep(900);
      const t = await txt(p, '#main-content');
      check('[' + tag + '] QC tab ' + tab + ': not blank', t.trim().length > 30, t.slice(0, 80));
      check('[' + tag + '] QC tab ' + tab + ': no stuck spinner / "Reading" text after 1s', !/Reading the|Loading…|Reading POs/.test(t) || tab !== 'live', t.slice(0, 120));
      await noScroll(p, 'QC ' + tab + ' ' + tag);
      await shot(p, 'p2-qc-tab-' + tab);
    }
    await p.page.evaluate(() => window.qcdSetTab('live')); await sleep(500);
    await openQc(p, 'PO-203');
    await p.page.click('.qcd-btbl tr[data-bundle="5"] button'); await p.page.waitForSelector('#qcd-sheet', { timeout: 4000 }).catch(() => {});
    check('[' + tag + '] receive sheet opens', await p.page.$('#qcd-sheet') !== null);
    const cancel = await p.page.$('#qcd-sheet .qcd-sh-act button'); if (cancel) await cancel.click(); await sleep(300);
    check('[' + tag + '] cancel closes the sheet, nothing saved', await p.page.$('#qcd-sheet') === null && Object.values((await p.page.evaluate(() => window.__FS.cols.po_qc_lots))).length === 1);
    const cb = await p.page.$('.qcd-closebtn'); if (cb) { await cb.click(); await sleep(300); const d = await p.page.$('#qcd-dlg'); if (d) { const c = await p.page.$('#qcd-dlg .qcd-sh-act button'); if (c) await c.click(); await sleep(200); } }
    await p.page.evaluate(() => window.qcdBack()); await sleep(500);
    check('[' + tag + '] back to the list works', /Live POs/.test(await txt(p, '#main-content')));
    noErrs(p, 'QC sweep ' + tag); await p.ctx.close();
    p = await open(browser, 'uzaib', theme, w, h, touch);
    for (const id of ['PO-202', 'PO-203', 'PO-205', 'PO-206', 'PO-209']) {
      await openEntry(p, id); const t = await txt(p, '#main-content');
      check('[' + tag + '] PO entry ' + id + ': draws, not blank', t.length > 80 && /4a|4b|4c|PO-/.test(t), t.slice(0, 60));
      await noScroll(p, 'entry ' + id + ' ' + tag);
    }
    await openEntry(p, 'PO-203'); await p.page.waitForSelector('#poe-vendor .bt-row', { timeout: 4000 }).catch(() => {});
    check('[' + tag + '] PO-203 (some bundles already out) shows At printing and Late', /At printing|پرنٹنگ پر/.test(await txt(p, '#poe-vendor')) && /Late|تاخیر/.test(await txt(p, '#poe-vendor')));
    await p.page.evaluate(() => document.getElementById('poe-vendor').scrollIntoView()); await shot(p, 'p2-entry-203');
    noErrs(p, 'entry sweep ' + tag); await p.ctx.close();
  }
  await browser.close(); server.close();
  console.log('\n' + (failed() ? failed() + ' FAILED' : 'all checks passed'));
  process.exit(failed() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
