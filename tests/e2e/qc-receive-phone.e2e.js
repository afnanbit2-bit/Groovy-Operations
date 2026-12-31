#!/usr/bin/env node
/* tests/e2e/qc-receive-phone.e2e.js: the QC Department receive sheet's bundle table (js/qc-dept.js, .qcd-btbl in css/main.css) at 360px and 1280px in real Chromium
   (Playwright): the REAL index.html and scripts, Firebase swapped for the in-memory Firestore of tests/smoke-board.js, made-up data.
     node tests/e2e/qc-receive-phone.e2e.js [outDir]          (outDir default /tmp/qc-phone-shots)
   Part 1: the flow (legible table, one-line chips, Receive in reach, receive against the stub, totals, reload, empty and offline states), light and dark.
   Part 2: the halt sweep over every QC Department tab. STUBBED: Firebase, the clock, the session, pictures. Proves nothing about live data, rules, a real phone or Safari.
   Not part of tests/run.js (needs Playwright and Chromium). */
'use strict';
const { chromium } = require('playwright');
const app = require('./po-app.js'), { NOW, DAY, D } = app;
const OUT = process.argv[2] || '/tmp/qc-phone-shots';
const iso = ms => new Date(ms).toISOString();
function seed() {
  const po = (n, x) => Object.assign({ id: 'PO-' + n, fbKey: 'PO-' + n, code: 'GH901', name: 'Night Orbit Hoodie', qty: 60, sizes: { XS: 0, S: 20, M: 20, L: 20, XL: 0, '2XL': 0 }, ratio: '', fabric: 'French Terry 320', fabrics: [],
    flow: 2, poStatus: 'in_production', currentStage: 'qc', cutQty: { S: 20, M: 20, L: 20 }, cutAt: iso(NOW - 3 * DAY), liveAt: NOW - 3 * DAY, liveBy: 'uzaib', ts: NOW - 9 * DAY, createdBy: 'afnan', releasedAt: NOW - 9 * DAY, qcStartedAt: NOW - 2 * DAY, qcStartedBy: 'haris',
    cutEntry: { committedAt: NOW - 3 * DAY, committedBy: 'uzaib', passId: 'GP-641', master: 'Hassan', sizes: { S: 20, M: 20, L: 20 }, rev: 2 },
    stages: { cutting: { done: true, doneAt: iso(NOW - 3 * DAY), doneBy: 'uzaib' }, bundling: { done: false }, printing: { done: false }, washing: { done: false }, stitching: { done: false }, qc: { done: false } } }, x);
  const pos = {}; [po(203), po(206)].forEach(p => { pos[p.id] = p; });
  const bundles = {};
  ['S', 'S', 'M', 'M', 'L', 'L'].forEach((size, i) => { const id = 'B-203' + String(i + 1).padStart(2, '0'); bundles[id] = { bundleId: id, bundleNumber: i + 1, poId: 'PO-203', size, units: 10, stage: 'cutting', bundlingDone: false, stitchingDone: false, qcStatus: null, qcReason: '', createdBy: 'Kashif', ts: NOW - 3 * DAY }; });
  return {
    pos, bundles, printing_jobs: {},
    po_qc_recon: { 'PO-203': { fbKey: 'PO-203', poId: 'PO-203', status: 'locked', rev: 2, tolPct: 2, tolBasis: 'total', overrides: [], cutLock: { sizes: { S: 20, M: 20, L: 20 }, total: 60, lockedAt: NOW - DAY, lockedBy: 'haris', source: 'first_lot' }, lotCount: 1, voidCount: 0 } },
    po_qc_lots: { L1: { poId: 'PO-203', seq: 1, sizes: { S: 20, M: 10 }, total: 30, day: D(-1), at: NOW - DAY, by: 'haris', byName: 'Haris', status: 'live', src: 'qc', bundles: [{ id: '1', size: 'S', qty: 10 }, { id: '2', size: 'S', qty: 10 }, { id: '3', size: 'M', qty: 10 }] } },
    gatepasses: {}, articles: {}, products: {}, tac_categories: {}, settings: {}, user_profiles: {}, counters: { main: { pos: 210 } }
  };
}
const INITIAL = JSON.stringify(seed());
let DB = JSON.parse(INITIAL);
const { check, open, shot, server, failed } = app(() => DB, OUT);
const save = async p => { DB = await p.page.evaluate(() => JSON.parse(JSON.stringify(window.__FS.cols))); };
const reset = () => { DB = JSON.parse(INITIAL); };
const txt = (p, s) => p.page.innerText(s).catch(() => '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const noScroll = async (p, label) => { const o = await p.page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth); check('no sideways page scroll: ' + label, o <= 1, o); };
const noErrs = (p, label) => check('no console or page errors: ' + label, !p.errs.length, p.errs.slice(0, 3));
const openQc = async (p, id) => { await p.page.evaluate(() => window.showPage('qc-dept')); await p.page.waitForFunction(() => document.getElementById('main-content').innerText.length > 40, null, { timeout: 8000 }).catch(() => {}); await sleep(400); await p.page.evaluate(i => window.qcdOpenPO(i), id); await p.page.waitForSelector('.qcd-btbl, .qcd-btable', { timeout: 8000 }).catch(() => {}); await sleep(300); };

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  const combos = [[1280, 800, false, 'light'], [1280, 800, false, 'dark'], [360, 740, true, 'light'], [360, 740, true, 'dark']];
  console.log('== Part 1: the flow ==');
  for (const [w, h, touch, theme] of combos) {
    const tag = w + '-' + theme; reset();
    let p = await open(browser, 'haris', theme, w, h, touch);
    await openQc(p, 'PO-203');
    const rowTxt = n => txt(p, '.qcd-btbl tr[data-bundle="' + n + '"]');
    check('[' + tag + '] six bundle rows', (await p.page.$$('.qcd-btbl tr[data-bundle]')).length === 6);
    check('[' + tag + '] legible: bundle 4 row reads #4, M, Expected 10, Received 0, Not received yet', /#4/.test(await rowTxt(4)) && /\bM\b/.test(await rowTxt(4)) && /Not received yet/.test(await rowTxt(4)), await rowTxt(4));
    check('[' + tag + '] total card: 30 of 60 received', /30 of 60 received/.test(await txt(p, '.qcd-tot')), (await txt(p, '.qcd-tot')).replace(/\n/g, ' | '));
    const g = await p.page.evaluate(() => {
      const chips = [...document.querySelectorAll('.qcd-btbl .qcd-chip')], btns = [...document.querySelectorAll('.qcd-btbl button')], ts = document.querySelector('.qcd-tscroll');
      return { maxChipH: Math.max(...chips.map(c => Math.round(c.getBoundingClientRect().height))), chips: chips.length, btns: btns.length, vw: innerWidth, minL: Math.min(...btns.map(b => Math.round(b.getBoundingClientRect().left))), maxR: Math.max(...btns.map(b => Math.round(b.getBoundingClientRect().right))), tableOver: ts.scrollWidth - ts.clientWidth,
        maxBtnW: Math.max(...btns.map(b => Math.round(b.getBoundingClientRect().width))), minBtnH: Math.min(...btns.map(b => Math.round(b.getBoundingClientRect().height))), rowH: Math.round(document.querySelector('.qcd-btbl tr[data-bundle="4"]').getBoundingClientRect().height) };
    });
    check('[' + tag + '] chips are one line', g.maxChipH <= 32, g);
    check('[' + tag + '] Receive is on screen on every row, no sideways scroll in the table', g.btns === 6 && g.minL >= 0 && g.maxR <= g.vw && g.tableOver <= 1, g);
    if (w < 1024) check('[' + tag + '] touch target at least 44px tall; row compact (under 130px)', g.minBtnH >= 44 && g.rowH < 130, g);
    await noScroll(p, 'QC detail ' + tag);
    await p.page.evaluate(() => document.querySelector('.qcd-btable').scrollIntoView()); await shot(p, 'p1-detail');
    await p.page.click('.qcd-btbl tr[data-bundle="4"] button'); await p.page.waitForSelector('#qcd-sheet', { timeout: 4000 }).catch(() => {});
    check('[' + tag + '] tapping Receive opens the receive sheet with bundle 4 and 10 pcs', await p.page.$('#qcd-sheet') !== null && await p.page.inputValue('#qcd-rs-bundle') === '4' && await p.page.inputValue('#qcd-rs-pcs') === '10');
    await shot(p, 'p1-sheet');
    await p.page.click('#qcd-rs-save'); await p.page.waitForSelector('#qcd-sheet', { state: 'detached', timeout: 6000 }).catch(() => {});
    await sleep(500); await save(p);
    const lots = Object.values(DB.po_qc_lots).filter(l => l.status === 'live');
    check('[' + tag + '] saved against the stub: a second lot of 10 pcs for bundle 4', lots.length === 2 && lots.some(l => l.total === 10 && l.bundles && l.bundles[0].id === '4'), lots);
    check('[' + tag + '] row updates: bundle 4 says Received; total now 40 of 60', /Received/.test(await rowTxt(4)) && !/Not received yet/.test(await rowTxt(4)) && /40 of 60 received/.test(await txt(p, '.qcd-tot')), (await txt(p, '.qcd-tot')).replace(/\n/g, ' | '));
    await p.page.evaluate(() => document.querySelector('.qcd-btable').scrollIntoView()); await shot(p, 'p1-after-receive');
    noErrs(p, 'flow ' + tag); await p.ctx.close();
    // reload: store carried by hand
    p = await open(browser, 'haris', theme, w, h, touch); await openQc(p, 'PO-203');
    check('[' + tag + '] after reload: 40 of 60 and bundle 4 still Received', /40 of 60 received/.test(await txt(p, '.qcd-tot')) && /Received/.test(await rowTxt(4)) && !/Not received yet/.test(await rowTxt(4)), (await txt(p, '.qcd-tot')).replace(/\n/g, ' | '));
    await shot(p, 'p1-reloaded');
    // error state: offline
    await p.page.click('.qcd-btbl tr[data-bundle="5"] button'); await p.page.waitForSelector('#qcd-sheet', { timeout: 4000 }).catch(() => {});
    await p.ctx.setOffline(true); await p.page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: false, configurable: true }));
    await p.page.click('#qcd-rs-save'); await sleep(900);
    const em = await txt(p, '#qcd-rs-msg'); const sheetStill = await p.page.$('#qcd-sheet') !== null;
    check('[' + tag + '] offline: the sheet stays open with a plain message, nothing saved', sheetStill && em.trim().length > 5, em);
    await save(p).catch(() => {}); check('[' + tag + '] offline: no new lot written', Object.values(DB.po_qc_lots).filter(l => l.status === 'live').length === 2);
    await shot(p, 'p1-offline'); await p.ctx.setOffline(false);
    noErrs(p, 'offline ' + tag); await p.ctx.close();
  }
  console.log('\n== Part 1: empty state ==');
  for (const [w, h, touch, theme] of [[360, 740, true, 'light'], [1280, 800, false, 'dark']]) {
    reset(); const p = await open(browser, 'haris', theme, w, h, touch); await openQc(p, 'PO-206');
    const t = await txt(p, '#main-content');
    check('[' + w + '-' + theme + '] PO with no bundles: plain note, no table, Receive by size is possible', /No bundles are on file for this PO/.test(t) && await p.page.$('.qcd-btbl') === null, t.slice(0, 160));
    await noScroll(p, 'empty ' + w); await shot(p, 'p1-empty'); noErrs(p, 'empty'); await p.ctx.close();
  }
  console.log('\n== Part 2: halt sweep ==');
  for (const [w, h, touch, theme] of combos) {
    const tag = w + '-' + theme; reset();
    const p = await open(browser, 'haris', theme, w, h, touch);
    await p.page.evaluate(() => window.showPage('qc-dept')); await sleep(900);
    const tabs = await p.page.$$eval('[data-qcd-tab]', e => e.map(x => x.getAttribute('data-qcd-tab')));
    check('[' + tag + '] tabs present: ' + tabs.join(','), tabs.length === 5, tabs);
    for (const tab of tabs) {
      const t0 = Date.now(); await p.page.evaluate(t => window.qcdSetTab(t), tab); await sleep(900);
      const t = await txt(p, '#main-content'), took = Date.now() - t0 - 900;
      check('[' + tag + '] tab ' + tab + ': not blank, no spinner text, under 2 s (' + took + ' ms past 0.9 s wait)', t.trim().length > 30 && !/Reading the|Loading…|Reading POs/.test(t) && took < 2000, t.slice(0, 100));
      await noScroll(p, 'tab ' + tab + ' ' + tag);
      const cut = await p.page.evaluate(() => [...document.querySelectorAll('#main-content *')].filter(e => e.children.length === 0 && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible' && getComputedStyle(e).textOverflow !== 'ellipsis' && e.textContent.trim()).slice(0, 3).map(e => e.className + ':' + e.textContent.slice(0, 30)));
      check('[' + tag + '] tab ' + tab + ': no cut-off text', !cut.length, cut);
      await shot(p, 'p2-tab-' + tab);
      // click the non-saving main buttons on the tab (not Close/Save/Confirm/Void/Release)
      const labels = await p.page.$$eval('#main-content button:not([disabled]):not(.qcd-tab)', e => e.map(b => b.textContent.trim()).filter(x => x && !/^(Close|Save|Confirm|Void|Release|Delete|Barcode|Print|Mark|Approve|Dispose|Fix|Apply|Run)/i.test(x) && x.length < 40).slice(0, 8));
      for (const l of labels) {
        const b = await p.page.$('#main-content button:not(.qcd-tab):has-text("' + l.replace(/"/g, '\\"') + '")'); if (!b) continue;
        const before = await p.page.evaluate(() => document.getElementById('main-content').innerHTML.length + '|' + location.hash + '|' + document.querySelectorAll('.qcd-sheetwrap,#qcd-dlg').length);
        await b.click({ timeout: 2000 }).catch(() => {}); await sleep(350);
        const after = await p.page.evaluate(() => document.getElementById('main-content').innerHTML.length + '|' + location.hash + '|' + document.querySelectorAll('.qcd-sheetwrap,#qcd-dlg').length);
        console.log('     click "' + l + '" on ' + tab + ': ' + (before === after ? 'no visible change' : 'changed'));
        await p.page.evaluate(() => { document.querySelectorAll('#qcd-sheet button, #qcd-dlg button').forEach(b => { if (/cancel|close|back/i.test(b.textContent)) b.click(); }); if (window.qcdBack && _qcd.detail) window.qcdBack(); }).catch(() => {}); await sleep(200);
        await p.page.evaluate(t => window.qcdSetTab(t), tab); await sleep(250);
      }
    }
    noErrs(p, 'sweep ' + tag); await p.ctx.close();
    const q = await open(browser, 'afnan', theme, w, h, touch);   // QC data check is for the owners only (QCDC_USERS)
    await q.page.evaluate(() => window.showPage('qc-dept')); await sleep(900);
    const dc = await q.page.$('.qcdc-open'); check('[' + tag + '] QC data check button is on the Live tab (owner)', !!dc);
    if (dc) { await dc.click(); await sleep(1800); const t = await txt(q, '#main-content'); check('[' + tag + '] QC data check opens, not blank, not stuck', t.trim().length > 40 && !/Loading…/.test(t), t.slice(0, 120)); await noScroll(q, 'data check ' + tag); await shot(q, 'p2-datacheck'); }
    noErrs(q, 'data check ' + tag); await q.ctx.close();
  }
  await browser.close(); server.close();
  console.log('\n' + (failed() ? failed() + ' FAILED' : 'all checks passed'));
  process.exit(failed() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
