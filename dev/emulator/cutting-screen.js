#!/usr/bin/env node
'use strict';
/* dev/emulator/cutting-screen.js: the browser test of the new-look cutting screens (CuttingList, CuttingSheet, CuttingEntry), against the Firebase emulator with made-up data and every outside
   request blocked (dev/emulator/isolation.js). Build the kit first (cd ui-kit && npm run build), start the emulator (own ports: EMU_FS_PORT=8383 EMU_AUTH_PORT=9399 node dev/emulator/start.js).
     node dev/emulator/cutting-screen.js [--shots DIR] [--results FILE] [--only 1280-light] [--port 8483]
   As the fake cutting person (uzaib, Kashif: the one login that types the cut) and a fake manager (mustafa), at 1280px and 360px (touch), light and dark: flag off first (today's screens), then on:
   the list and its scan box, the PO page with its printed sheet, the entry (roll scan with the errors, pick from stock, used / left, the master, "Add today's cut", bundles with the sum check,
   a short cut and the ask, a full cut, Save, the summary and the hold to make it live), the manager's approval, the phone's read-only view. Every write goes to the EMULATOR only. */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { start } = require('./serve');
const kit = require('./kit-lib');

const arg = n => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : null; };
const SHOTS = arg('shots') || '/mnt/project-files/notes/cutting-kit';
const RESULTS = arg('results') || path.join(SHOTS, 'test-results.md');
const ONLY = arg('only');
const PORT = Number(arg('port')) || 8483;
fs.mkdirSync(SHOTS, { recursive: true });
const K = kit.create({ shots: SHOTS, results: RESULTS });
const { step, expect, put, FS } = K;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const DAY = 864e5, NOW = Date.now();

const roll = (c, w, x) => Object.assign({ rollCode: c, weight: w, unit: 'kg', status: 'in_stock', sourceFabId: 'FAB-001' }, x || {});
const po = (id, o) => Object.assign({
  id, name: 'Black Hoodie', code: 'GHD012', pattern: 'PTN-0118 Hoodie block', fabric: 'Jersey 220gsm', colour: 'Black', qty: 100, ratio: '0:10:10:0:0:0', layers: 5, sizes: { S: 50, M: 50 },
  poStatus: 'reserved', currentStage: null, flow: 2, createdBy: 'Afnan', priority: 'normal', sheetVersion: 1, editedAt: NOW - DAY, ts: NOW - 2 * DAY, jobs: [], work: {}, fake: true,
  stages: Object.fromEntries(['cutting', 'bundling', 'stitching', 'printing', 'washing', 'qc'].map(k => [k, { done: false, doneAt: null, doneBy: null, dueDate: '', notes: '' }]))
}, o || {});
async function seed() {
  await K.authUser('uzaib@groovy.op', 'Kashif'); await K.authUser('mustafa@groovy.op', 'Mustafa');
  const jobs = [];
  const live = (id, at, o) => po(id, Object.assign({ poStatus: 'in_production', currentStage: 'qc', cutAt: new Date(at).toISOString(), liveAt: at, cutQty: { S: 52, M: 49 }, cutEntry: { rev: 1, sizes: { S: 52, M: 49 }, split: { S: [26, 26], M: [25, 24] }, master: 'Hassan', rolls: [], committedAt: at, committedBy: 'uzaib' } }, o));
  [po('PO-901', { name: 'Black Hoodie', ts: NOW - 3 * DAY }), po('PO-902', { name: 'Boxy Tee', code: 'GBT004', priority: 'urgent', ts: NOW - 2 * DAY, jobs: [{ kind: 'printing', vendor: 'Ali Prints' }] }),
    po('PO-903', { name: 'Cargo Pant', code: 'GCP031', ts: NOW - 4 * DAY, poStatus: 'in_production', currentStage: 'cutting', entryStartedAt: NOW - DAY, entryStartedBy: 'uzaib', releasedAt: NOW - DAY,
      cutEntry: { rev: 1, sizes: { S: 30 }, split: { S: [15, 15] }, master: 'Alam', rolls: [{ rollCode: 'B1', invKey: 'twill__300gsm__navy', weight: 40, useWeight: 22.5, unit: 'kg' }], updatedAt: NOW - DAY, updatedBy: 'uzaib' } }),
    live('PO-890', NOW - 3 * DAY, { name: 'Zip Hoodie' }), live('PO-891', NOW - 5 * DAY, { name: 'Rib Tank', code: 'GRT002' })].forEach(p => jobs.push(put('pos', p.id, p)));
  jobs.push(put('fabric_inventory', 'jersey__220gsm__black', { key: 'jersey__220gsm__black', fabType: 'Jersey', gsm: 220, color: 'Black', unit: 'kg', totalWeight: 90, lastMovementAt: NOW, rolls: [roll('A1', 20), roll('A2', 30), roll('A3', 40)], fake: true }));
  jobs.push(put('fabric_inventory', 'twill__300gsm__navy', { key: 'twill__300gsm__navy', fabType: 'Twill', gsm: 300, color: 'Navy', unit: 'kg', totalWeight: 52, lastMovementAt: NOW, rolls: [roll('B1', 40, { status: 'reserved', reservedPO: 'PO-903' }), roll('B2', 12)], fake: true }));
  jobs.push(put('counters', 'main', { pos: 903, gatepasses: 300, bundles: 40, fake: true }));
  jobs.push(put('cutting_masters', 'CM-001', { id: 'CM-001', name: 'Hassan', fake: true }), put('cutting_masters', 'CM-002', { id: 'CM-002', name: 'Alam', fake: true }));
  await K.putAll(jobs);
  return '5 POs, 2 fabrics';
}
const getDoc = async (col, id) => { const r = await fetch(FS + '/' + col + '/' + id, { headers: { Authorization: 'Bearer owner' } }); return r.ok ? r.json() : null; };
const listDocs = async col => { const r = await fetch(FS + '/' + col + '?pageSize=300', { headers: { Authorization: 'Bearer owner' } }).then(x => x.json()); return r.documents || []; };
const field = (d, k) => { const f = d && d.fields && d.fields[k]; return f ? (f.stringValue !== undefined ? f.stringValue : f.integerValue !== undefined ? Number(f.integerValue) : f.mapValue || f.arrayValue || f.booleanValue) : undefined; };

async function openCutting(page) {
  await page.evaluate(() => { if (currentPage !== 'prod-ops') showPage('prod-ops'); });
  await page.waitForSelector('#ph-panel', { timeout: 15000 });
  await page.evaluate(() => { if (typeof phGoTab === 'function') phGoTab('cutting'); });
}
const listReady = page => page.waitForSelector('[data-testid=kit-cutting-list] li[data-po], #phk-lists li', { timeout: 20000 });
const sheetReady = page => page.waitForSelector('[data-testid=kit-cutting-sheet]', { timeout: 15000 });
const entryReady = page => page.waitForSelector('[data-testid=kit-cutting-entry]', { timeout: 15000 });
const text = (page, sel) => page.locator(sel).first().innerText();
async function holdConfirm(page) {
  const b = page.locator('[data-testid=kit-cutting-live] [data-slot=hold-to-confirm] button').first();
  const bb = await b.boundingBox();
  await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.mouse.down(); await sleep(1300); await page.mouse.up();
}

async function run(w, vp, theme) {
  const { page } = w, phone = vp === 360, tag = (n) => `${vp}-${theme}-${n}`;
  K.L.cur = { screen: 'Cutting', vp, theme, w };
  w.warns = []; page.on('console', m => { if (/po-sheet|print/i.test(m.text())) w.warns.push(m.text().slice(0, 300)); });
  await step('C1.1 sign in as the fake cutting person (flag OFF: today\'s screens)', async () => { await K.login(w, 'uzaib'); });
  await step('C1.2 flag off: today\'s list, sheet and entry still work', async () => {
    await openCutting(page); await page.waitForSelector('#phk-lists li', { timeout: 20000 });
    expect(!(await page.locator('[data-testid=kit-cutting-list]').count()), 'the kit list is not there');
    const n = await page.locator('#phk-lists li').count(); expect(n >= 4, 'rows ' + n);
    await page.fill('#phk-scan', '901'); await page.press('#phk-scan', 'Enter'); await page.waitForSelector('.poe-page', { timeout: 15000 });
    expect(await page.locator('#pov-paper').count(), 'the old PO page with its sheet');
    expect(!(await page.locator('[data-testid=kit-cutting-sheet]').count()), 'no kit sheet');
    if (!phone) { await page.click('.poe-start'); await page.waitForSelector('#poe-cut-S', { timeout: 10000 }); expect(!(await page.locator('[data-testid=kit-cutting-entry]').count()), 'no kit entry'); }
    await page.evaluate(() => { _poeBack(); });
    return 'old list ' + n + ' rows; old page, old entry';
  });
  await step('C1.3 flag on, list: the two lists, the same POs', async () => {
    await K.flagOn(page, 'uzaib'); await page.evaluate(() => { showPage('dashboard'); }); await sleep(300); await openCutting(page); await listReady(page);
    const ids = await page.locator('[data-testid=kit-cutting-list] li[data-po]').evaluateAll(l => l.map(x => x.getAttribute('data-po')));
    expect(['PO-901', 'PO-902', 'PO-903', 'PO-890', 'PO-891'].every(i => ids.includes(i)), 'rows ' + ids.join());
    const heads = await page.locator('[data-testid=kit-cutting-list] h2').allInnerTexts();
    expect(/To cut · 3/.test(heads[0]) && /Cut · 2/.test(heads[1]), heads.join(' / '));
    await K.shot(w, tag('list'), true); return ids.join(',');
  });
  await step('C1.4 the scan box: a wrong number says so, a right one opens the PO page', async () => {
    await page.fill('#phk-scan', 'PO-777'); await page.press('#phk-scan', 'Enter');
    await page.waitForSelector('#phk-said [role=alert], #phk-said .wb-note, #phk-said div', { timeout: 5000 }).catch(() => {});
    const said = await text(page, '#phk-said'); expect(/PO-777/.test(said), 'said: ' + said);
    await K.shot(w, tag('list-scan-miss'));
    await page.fill('#phk-scan', '901'); await page.press('#phk-scan', 'Enter'); await sheetReady(page); return said.slice(0, 60);
  });
  await step('C2.1 the PO page: the printed sheet is drawn, "Start entering the cut" is on a PC only', async () => {
    await page.waitForFunction(() => { const p = document.getElementById('pov-paper'); return p && p.querySelector('svg'); }, null, { timeout: 25000 }).catch(e => { throw new Error('the sheet was not drawn: ' + w.warns.join(' / ') + ' ' + e.message.split('\n')[0]); });
    const start = await page.locator('#poe-start').count();
    if (phone) { expect(start === 0, 'no start button on a phone'); const ro = await page.locator('[data-testid=kit-cutting-sheet]').innerText(); expect(/read-only/.test(ro), 'phone note'); } else expect(start === 1, 'start button');
    await K.shot(w, tag('po-page'), true);
  });
  if (phone) {
    await step('C2.2 a phone: the entry is read-only (no box, no button of the entry)', async () => {
      await page.evaluate(() => { _poeGo('entry'); }); await entryReady(page);
      const n = await page.locator('[data-testid=kit-cutting-entry] input:not([type=hidden]), [data-testid=kit-cutting-entry] #poe-save-btn, [data-testid=kit-cutting-entry] #poe-live-btn').count();
      expect(n === 0, 'controls on a phone: ' + n);
      const t = await text(page, '[data-testid=kit-cutting-entry]'); expect(/Data entry is done on a PC\. On a phone this PO is read-only\./.test(t), 'words');
      await K.shot(w, tag('entry-readonly'), true);
    });
    await step('C2.3 a phone: back to the list', async () => { await page.click('.poe-back, #poe-back'); await listReady(page); await K.shot(w, tag('list-after')); });
    await step('C9 halt sweep: console errors, overflow', async () => {
      const o = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
      expect(o.doc <= 1, 'overflow ' + o.doc); const errs = w.errors.filter(e => !/favicon|Cloudinary|res\.cloudinary|version\.json|status of 404/.test(e)); expect(!errs.length, errs.slice(0, 4).join(' | ')); return 'no errors';
    });
    return;
  }
  await step('C3.1 Start entering the cut: the entry, empty, with the guide of six', async () => {
    await page.click('#poe-start'); await entryReady(page);
    const guide = await page.locator('[data-guide]').count(); expect(guide === 6, 'guide ' + guide);
    const live = await page.locator('#poe-live-btn').isDisabled(); expect(live, 'make live is off');
    await K.shot(w, tag('entry-empty'), true);
  });
  await step('C3.2 roll scan: a wrong code, a roll twice, a roll in stock; used and left per roll', async () => {
    await page.fill('#poe-scan', 'ZZ9'); await page.press('#poe-scan', 'Enter');
    await page.waitForSelector('#poe-msg', { timeout: 5000 }); expect(/No roll ZZ9 in stock\./.test(await text(page, '#poe-msg')), 'wrong code');
    await page.fill('#poe-scan', 'A1'); await page.press('#poe-scan', 'Enter'); await page.waitForSelector('[data-roll=A1]', { timeout: 5000 });
    await page.fill('#poe-scan', 'A1'); await page.press('#poe-scan', 'Enter'); await page.waitForFunction(() => /already on the list/.test((document.getElementById('poe-msg') || {}).textContent || ''), null, { timeout: 5000 });
    await page.fill('#poe-use-0', '18.5'); await page.waitForFunction(() => /1\.5/.test((document.querySelector('[data-roll=A1]') || {}).textContent || ''), null, { timeout: 5000 });
    await page.fill('#poe-use-0', '99'); await page.waitForFunction(() => /only 20 kg/.test((document.querySelector('[data-roll=A1]') || {}).textContent || ''), null, { timeout: 5000 });
    await page.fill('#poe-use-0', '20'); await K.shot(w, tag('entry-roll'));
  });
  await step('C3.3 pick from stock; remove a roll; the master', async () => {
    await page.click('#poe-fabsel'); await page.getByRole('option', { name: /Jersey/ }).first().click();
    await page.getByRole('button', { name: /A2/ }).first().click(); await page.getByRole('button', { name: 'Add the ticked rolls' }).click(); await page.waitForSelector('[data-roll=A2]');
    await page.click('[data-roll=A2] button[aria-label^="Remove roll"]'); await page.waitForFunction(() => !document.querySelector('[data-roll=A2]'));
    await page.click('#poe-master'); await page.getByRole('option', { name: 'Alam' }).click();
    await page.waitForFunction(() => /Alam/.test(document.getElementById('poe-master').textContent));
  });
  await step('C3.4 pieces by size and bundles: Enter starts the next bundle, the sum check, remove last', async () => {
    await page.fill('#poe-cut-S', '50'); await page.fill('#poe-cut-M', '50');
    await page.fill('#poe-split-S', '25'); await page.press('#poe-split-S', 'Enter');
    expect((await page.inputValue('#poe-split-S')) === '25 ', 'Enter adds a space: ' + JSON.stringify(await page.inputValue('#poe-split-S')));
    await page.type('#poe-split-S', '20'); await page.waitForFunction(() => /45 of 50 in bundles, 5 left/.test(document.getElementById('poe-check-S').textContent), null, { timeout: 4000 });
    await page.type('#poe-split-S', ' 5'); await page.waitForFunction(() => /50 of 50 in bundles \(3\)/.test(document.getElementById('poe-check-S').textContent), null, { timeout: 4000 });
    await page.click('#poe-last-S'); await page.waitForFunction(() => /45 of 50/.test(document.getElementById('poe-check-S').textContent), null, { timeout: 4000 });
    await page.fill('#poe-split-S', '25 25'); await page.fill('#poe-split-M', '30 30');
    await page.waitForFunction(() => /60 in bundles, 10 more than were cut/.test(document.getElementById('poe-check-M').textContent), null, { timeout: 4000 });
    await K.shot(w, tag('entry-sumcheck-over'));
    await page.fill('#poe-split-M', '30 20'); await page.waitForFunction(() => /50 of 50 in bundles \(2\)/.test(document.getElementById('poe-check-M').textContent));
  });
  await step('C3.5 the totals, the allowed range and Save: Unsaved changes, then Saved in the PO', async () => {
    const t = await text(page, '[data-testid=kit-cutting-entry]');
    expect(/100% of the order/.test(t) || /100% of the order \(70-130 allowed\)/.test(t), 'percent line');
    expect(/Unsaved changes/.test(await text(page, '#poe-save-state')), 'unsaved shown');
    expect(await page.locator('#poe-live-btn').isDisabled(), 'make live waits for Save');
    await page.click('#poe-save-btn'); await page.waitForFunction(() => /Saved/.test((document.getElementById('poe-save-state') || {}).textContent || '') && !/Unsaved/.test(document.getElementById('poe-save-state').textContent), null, { timeout: 15000 });
    const d = await getDoc('pos', 'PO-901'); expect(field(d, 'poStatus') === 'in_production', 'the PO is in progress: ' + field(d, 'poStatus'));
    expect(!(await page.locator('#poe-live-btn').isDisabled()), 'make live is on now'); await K.shot(w, tag('entry-saved'), true);
  });
  await step('C3.6 Add today\'s cut turns the cut into days', async () => {
    await page.click('#poe-day-add'); await page.waitForSelector('#poe-day-0-S', { timeout: 5000 });
    const rows = await page.locator('[data-testid=kit-cutting-entry] input[id^=poe-day-]').count(); expect(rows >= 6 && !(await page.locator('#poe-cut-S').count()), 'day boxes ' + rows + ', and the one box per size is gone');
    await K.shot(w, tag('entry-days'));
    // today's row first got the saved totals; leave the day totals as they are
  });
  await step('C4.1 make it live: the summary, Back to editing, then the hold (1 second) makes it live', async () => {
    await page.click('#poe-save-btn'); await page.waitForFunction(() => !/Unsaved/.test(document.getElementById('poe-save-state').textContent), null, { timeout: 15000 });
    await page.click('#poe-live-btn'); await page.waitForSelector('[data-testid=kit-cutting-live]', { timeout: 5000 });
    const t = await text(page, '[data-testid=kit-cutting-live]'); expect(/Summary: check before going live/.test(t) && /Alam/.test(t) && /100 \(100%\)/.test(t), t.slice(0, 120));
    await K.shot(w, tag('summary'));
    await page.getByRole('button', { name: 'Back to editing' }).click(); await page.waitForFunction(() => !document.querySelector('[data-testid=kit-cutting-live]'));
    await page.click('#poe-live-btn'); await page.waitForSelector('[data-testid=kit-cutting-live]');
    // a short press does nothing
    const b = page.locator('[data-testid=kit-cutting-live] [data-slot=hold-to-confirm] button').first(); const bb = await b.boundingBox();
    await page.mouse.move(bb.x + 20, bb.y + 10); await page.mouse.down(); await sleep(250); await page.mouse.up(); await sleep(300);
    expect((await getDoc('pos', 'PO-901')).fields.currentStage.stringValue === 'cutting', 'a short press made nothing');
    await holdConfirm(page);
    await page.waitForFunction(() => document.querySelector('.pov-done, #poe-print-all'), null, { timeout: 25000 });
    const d = await getDoc('pos', 'PO-901'); expect(field(d, 'currentStage') === 'qc', 'stage ' + field(d, 'currentStage'));
    const gps = (await listDocs('gatepasses')).filter(x => field(x, 'poId') === 'PO-901'); expect(gps.length >= 1, 'a gate pass');
    await K.shot(w, tag('done'), true); return 'live, gate pass ' + gps.length;
  });
  await step('C5.1 a short cut: the guide says how many to go; "Ask for approval to finish short" tells the managers', async () => {
    await page.click('.poe-back, #poe-back'); await listReady(page);
    await page.fill('#phk-scan', '902'); await page.press('#phk-scan', 'Enter'); await sheetReady(page); await page.click('#poe-start'); await entryReady(page);
    await page.fill('#poe-scan', 'A3'); await page.press('#poe-scan', 'Enter'); await page.waitForSelector('[data-roll=A3]');
    await page.click('#poe-master'); await page.getByRole('option', { name: 'Hassan' }).click();
    await page.fill('#poe-cut-S', '20'); await page.fill('#poe-cut-M', '20'); await page.fill('#poe-split-S', '20'); await page.fill('#poe-split-M', '20');
    await page.click('#poe-save-btn'); await page.waitForFunction(() => !/Unsaved/.test(document.getElementById('poe-save-state').textContent), null, { timeout: 15000 });
    const t = await text(page, '#poe-rail'); expect(/40 of 100 cut, 60 to go/.test(t), t.slice(0, 200));
    expect(await page.locator('#poe-live-btn').isDisabled(), 'make live is off');
    await K.shot(w, tag('entry-short'), true);
    await page.getByRole('button', { name: 'Ask for approval to finish short' }).click();
    await page.waitForFunction(() => /The managers were told/.test((document.getElementById('poe-msg') || {}).textContent || ''), null, { timeout: 10000 });
    const n = (await listDocs('hrm_notifications')).filter(x => /^.*poe_var_PO-902_/.test(x.name)); expect(n.length === 3, 'bell rows ' + n.length);
    await K.shot(w, tag('entry-asked'));
  });
  await step('C5.2 the manager sees the PO read-only and "Approve this cut quantity" (today\'s override)', async () => {
    await page.evaluate(() => { _poeBack(); }); await sleep(300);
    await page.evaluate(() => { logout && 0; }).catch(() => {});
    const w2 = await K.world(vp, theme); w2.base = w.base; await K.login(w2, 'mustafa'); await K.flagOn(w2.page, 'mustafa');
    try {
      await openCutting(w2.page); await w2.page.waitForSelector('[data-testid=kit-cutting-list]', { timeout: 20000 });
      await w2.page.fill('#phk-scan', '902'); await w2.page.press('#phk-scan', 'Enter'); await w2.page.waitForSelector('[data-testid=kit-cutting-entry]');
      await w2.page.getByRole('button', { name: 'See the sheet' }).click(); await w2.page.waitForSelector('[data-testid=kit-cutting-sheet]');
      await w2.page.waitForSelector('#poe-start', { timeout: 5000 }); expect(/See the entry/.test(await text(w2.page, '#poe-start')), 'a manager can only look');
      await w2.page.click('#poe-start'); await w2.page.waitForSelector('[data-testid=kit-cutting-entry]');
      const t = await text(w2.page, '[data-testid=kit-cutting-entry]'); expect(/Only Kashif types the data|Managers do not type the data/.test(t), 'read-only words');
      expect(await w2.page.locator('#poe-cut-S').count() === 0, 'no box for a manager');
      await w2.page.waitForSelector('#poe-var-reason', { timeout: 8000 }); await w2.page.fill('#poe-var-reason', 'count checked');
      await K.shot({ page: w2.page }, tag('manager-entry'), true);
      await w2.page.getByRole('button', { name: 'Approve this cut quantity' }).click();
      await sleep(1500); const d = await getDoc('pos', 'PO-902'); expect(!!(d.fields.cutOverride), 'the override is on the PO');
    } catch (e) { await w2.page.screenshot({ path: path.join(SHOTS, 'failed', tag('manager') + '.png') }).catch(() => {}); throw e; } finally { w.errors.push(...w2.errors.map(e => 'manager: ' + e)); await w2.iso.close(); }
  });
  await step('C5.3 a started PO: Continue opens the saved entry; a PO that was cut shows its finished page', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'uzaib', null, { timeout: 25000 });
    await K.flagOn(page, 'uzaib'); await openCutting(page); await listReady(page);
    await page.locator('li[data-po=PO-903] button', { hasText: 'Continue' }).click(); await entryReady(page);
    expect(await page.inputValue('#poe-cut-S') === '30', 'saved numbers are back'); expect(/Alam/.test(await text(page, '#poe-master')), 'master');
    await page.click('.poe-back, #poe-back'); await listReady(page);
    await page.locator('li[data-po=PO-890] button', { hasText: 'Open' }).click(); await page.waitForSelector('.pov-done, #poe-print-all', { timeout: 15000 });
    await K.shot(w, tag('finished-po-old-page'));
    await page.evaluate(() => { _poeBack(); });
  });
  await step('C6.1 the kit fails: today\'s screens come back (flag on, kit blocked)', async () => {
    await page.evaluate(() => { localStorage.setItem('grvy_kit_off', '1'); });
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'uzaib', null, { timeout: 25000 });
    await K.flagOn(page, 'uzaib'); await openCutting(page); await page.waitForSelector('#phk-lists li', { timeout: 20000 });
    expect(!(await page.locator('[data-testid=kit-cutting-list]').count()), 'today\'s list with the device switch off');
    await page.evaluate(() => { localStorage.removeItem('grvy_kit_off'); });
  });
  await step('C9 halt sweep: console errors, overflow', async () => {
    const o = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    expect(o.doc <= 1, 'overflow ' + o.doc);
    const errs = w.errors.filter(e => !/favicon|Cloudinary|res\.cloudinary|version\.json|status of 404/.test(e)); expect(!errs.length, errs.slice(0, 4).join(' | ')); return 'no errors';
  });
}

(async () => {
  const srv = await start(PORT);
  const base = 'http://localhost:' + srv.address().port;
  const combos = [[1280, 'light'], [1280, 'dark'], [360, 'light'], [360, 'dark']].filter(c => !ONLY || ONLY === c[0] + '-' + c[1]);
  const liveAll = []; const t0 = Date.now();
  for (const [vp, theme] of combos) {
    await fetch('http://127.0.0.1:' + (process.env.EMU_FS_PORT || 8080) + '/emulator/v1/projects/demo-groovy-ops/databases/(default)/documents', { method: 'DELETE' }).catch(() => {});
    cp.spawnSync('node', [path.join(__dirname, 'seed.js'), '--small'], { stdio: 'ignore', env: process.env });
    await seed();
    const w = await K.world(vp, theme); w.base = base;
    try { await run(w, vp, theme); } catch (e) { K.rows.push(Object.assign({}, K.L.cur, { w: undefined, name: 'RUN ABORTED', ok: false, ms: 0, note: String(e.message).slice(0, 200) })); console.log('FAIL run aborted: ' + e.message); }
    liveAll.push(...w.iso.report.liveAttempts); await w.iso.close();
  }
  srv.close();
  const rows = K.rows, fail = rows.filter(r => !r.ok);
  liveAll.forEach(a => console.log('LIVE ATTEMPT ' + a.host + ' [' + a.how + '] ' + a.url));
  const md = ['# Cutting screens (kit): browser test results', '', 'Run: ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC, ' + ((Date.now() - t0) / 1000).toFixed(0) + 's, emulator project demo-groovy-ops, fake data only.',
    'Isolation: outside requests that reached any live address: **' + liveAll.length + '**.', '', '**' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed.**', '',
    '| Result | Viewport | Theme | Step | ms | Note |', '|---|---|---|---|---|---|'].concat(rows.map(r => '| ' + (r.ok ? 'PASS' : 'FAIL') + ' | ' + r.vp + ' | ' + r.theme + ' | ' + r.name.replace(/\|/g, '/') + ' | ' + r.ms + ' | ' + String(r.note || '').replace(/\|/g, '/') + ' |'));
  fs.writeFileSync(RESULTS, md.join('\n') + '\n');
  console.log('\n' + (rows.length - fail.length) + ' passed, ' + fail.length + ' failed, live attempts ' + liveAll.length + '; results: ' + RESULTS);
  process.exit(fail.length || liveAll.length ? 1 : 0);
})();
