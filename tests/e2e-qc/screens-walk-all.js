#!/usr/bin/env node
/* tests/e2e-qc/screens-walk-all.js: the QC flow v1 screens across ALL roles, in real Chrome over tests/e2e-qc/screens-rig.js. Not a suite. Made-up data only.
     node tests/e2e-qc/screens-walk-all.js --only life|refuse [--more: skip the matrix]|press|parity [--logins a,b]      env QC_RIG_TOOLS, QC_RIG_MOCK, QC_RIG_SHOTS as in the rig
     life     one PO from Start receiving to an STN and a B-stock carton, login after login (open rules; every step read back from the database)
     refuse   which saves the repo's firestore.rules refuse, per login, with open rules as the control
     press    every login x width x theme x screen: every button, in a dry run (qcsSave is stubbed, so nothing is written)
     parity   switch off: this checkout against the logic branch, same HTML and the same reads
   A pass under open rules says nothing about the live rules. */
'use strict';
const fs = require('fs'), { start } = require('./screens-rig.js');
const arg = f => { const i = process.argv.indexOf(f); return i > -1 ? process.argv[i + 1] : ''; };
const only = arg('--only'), want = x => !only || only === x;
let good = 0, bad = 0; const fails = [];
const ok = (n, c, x) => { if (c) good++; else { bad++; fails.push(n); } console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '   -> ' + (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 800))); return !!c; };
const J = JSON.stringify;
const go = async (p, id, a) => {
  await p.evaluate(([i, x]) => { if (currentPage !== 'qc-dept') window.showPage('qc-dept'); qcsGo(i, x); }, [id, a || '']);
  await p.waitForFunction(i => qcsHere(i) && !document.querySelector('#qcs-host .qcs-skel'), id, { timeout: 20000 });
};
const text = p => p.evaluate(() => (document.getElementById('qcs-host') || document.body).innerText.replace(/\s+/g, ' '));
const box = p => p.evaluate(() => { const d = document.querySelector('.qcs-ov .qcs-dlg'); return d ? d.innerText.replace(/\s+/g, ' ') : ''; });
const sees = (p, re, ms) => p.waitForFunction(s => new RegExp(s, 'i').test(document.body.innerText.replace(/\s+/g, ' ')), re.source, { timeout: ms || 12000 }).then(() => true, () => false);
const gone = (p, re, ms) => p.waitForFunction(s => !new RegExp(s, 'i').test((document.getElementById('qcs-host') || document.body).innerText.replace(/\s+/g, ' ')), re.source, { timeout: ms || 12000 }).then(() => true, () => false);
const B = (p, name) => p.locator('#qcs-host').getByRole('button', { name }).first();
const D = (p, name) => p.locator('.qcs-dlg').last().getByRole('button', { name }).first();
const idle = p => p.waitForFunction(() => !_qcs.saving && !document.querySelector('.qcs-pin'), null, { timeout: 30000 });

async function life() {
  const rig = await start({ rules: arg('--rules') || 'open' }), P = rig.pos, id = P.notStarted, db = rig.db;
  console.log('\n== LIFE of ' + id + ', RULES MODE ' + rig.rules);
  const keys = async (p, s) => { for (const c of s) await p.locator('.qcs-pin [data-qcs-k="' + c + '"]').click(); };
  // review 7, C3: every save, and every refused PIN, starts at "Who is saving?": the name first, then the digits
  const pickWho = async (p, who) => { const n = p.locator('.qcs-pin .qcs-names button', { hasText: new RegExp('^' + who, 'i') }); if (await n.count()) await n.click(); };
  const pin = async (p, who, o) => {
    const x = o || {}; await p.waitForSelector('.qcs-pin');
    if (!await p.locator('.qcs-pin .qcs-names button').count() && !new RegExp(who, 'i').test(await p.locator('.qcs-pin').innerText())) await p.locator('.qcs-pin button', { hasText: 'Not you?' }).click();   // the box remembers the last person
    const n = p.locator('.qcs-pin .qcs-names button', { hasText: new RegExp('^' + who, 'i') }); if (await n.count()) await n.click();
    await keys(p, x.digits || rig.PIN[who]); await p.locator('.qcs-pin button', { hasText: 'Check PIN' }).click(); if (!x.stay) await idle(p);
  };
  const lots = async () => Object.values(await db.list('po_qc_lots')).filter(l => l.poId === id && l.status === 'live');
  const po = () => db.get('pos/' + id);
  const why = async p => (await p.evaluate(() => [...document.querySelectorAll('[role=alert]')].filter(e => e.offsetParent).map(e => e.innerText.trim()).join(' | '))) + ' / ' + (await box(p));
  const sheet = async (p, n) => { await p.fill('#qcsck-n', String(n)); for (const c of [2, 3, 4, 5, 6, 8]) await p.locator('[aria-label="Check ' + c + '"] button').first().click(); await p.fill('#qcsck-ms-0', '20'); await p.fill('#qcsck-ma-0', '19'); };
  const shot = (p, n) => rig.shot(p, 'all-roles/life-' + n);
  const tk = Object.values(await db.list('bundles')).filter(b => b.poId === id).sort((a, b) => a.bundleNumber - b.bundleNumber);
  const C = await rig.pageAs('qcteam', { width: 360 }), M = await rig.pageAs('shahmeer', { width: 1280 }), K = await rig.pageAs('packing', { width: 360, theme: 'dark' });
  const step = async (n, f) => { try { await f(); } catch (e) { ok(n + ' ran to the end', false, e.message.slice(0, 500)); await shot(C, 'stopped-c'); await shot(M, 'stopped-m'); await shot(K, 'stopped-k'); } };

  await step('count', async () => {
    await go(C, 'ck-home'); ok('checker: the PO is on the work list', (await text(C)).includes(id));
    await go(M, 'mg-short'); ok('manager: not asked for it yet', !(await text(M)).includes(id)); await go(K, 'pk-stn'); ok('packer: nothing of it yet', !(await text(K)).includes(id + ' '));
    await go(C, 'ck-recv', id); await B(C, /^Start receiving/).click(); await pin(C, 'haris', { digits: '0000', stay: true });
    ok('wrong PIN: the box stays and says so', await sees(C, /Wrong PIN/)); ok('wrong PIN: nothing started', !(await po()).qcStartedAt);
    await pickWho(C, 'haris'); await keys(C, rig.PIN.haris); await C.locator('.qcs-pin button', { hasText: 'Check PIN' }).click(); await idle(C); ok('right after wrong: started', typeof (await po()).qcStartedAt === 'number', await why(C));
    await go(C, 'ck-bundle', id + '/' + tk[0].bundleNumber); await sheet(C, 12); await B(C, /^Save bundle/).click(); await C.waitForSelector('.qcs-pin');
    await C.locator('.qcs-pin button', { hasText: 'Cancel' }).click(); await idle(C); await B(C, /^Save bundle/).click(); await C.waitForSelector('.qcs-pin'); await C.keyboard.press('Escape'); await idle(C);
    ok('Cancel and Escape: nothing saved, typing kept', !(await lots()).length && await C.inputValue('#qcsck-n') === '12');
    await rig.setOffline(C, true); await B(C, /^Save bundle/).click(); ok('offline: refused before the PIN', await sees(C, /No connection\. Nothing was saved/) && !await C.locator('.qcs-pin').count()); await rig.setOffline(C, false); await C.waitForTimeout(2500);
    const bb = await B(C, /^Save bundle/).boundingBox(); await C.touchscreen.tap(bb.x + 40, bb.y + 20); await C.touchscreen.tap(bb.x + 40, bb.y + 20); await C.waitForSelector('.qcs-pin');
    ok('double tap: one box, no digit typed by it', await C.locator('.qcs-pin').count() === 1 && await C.locator('.qcs-pin .qcs-dots i').count() === 0); await pin(C, 'haris');
    let l = await lots(); ok('double tap: one lot of 12 by Haris (a measure exactly 1 inch under passes)', l.length === 1 && l[0].total === 12 && /^Haris/.test(l[0].byName) && l[0].bundles[0].k === '11111111', [l, await why(C)]);
    await C.rig.reload(); ok('reload: same screen, counted', await sees(C, /Counted: 12 pieces/));
    // Not you? beside Save, then somebody else
    await go(C, 'ck-bundle', id + '/' + tk[1].bundleNumber); await sheet(C, 12); ok('beside Save: the name of the last person', /Saving as Haris/.test(await text(C))); await B(C, /^Not you\?/).click();
    ok('Not you?: the name is gone, the typing is not', !/Saving as Haris/.test(await text(C)) && await C.inputValue('#qcsck-n') === '12'); await B(C, /^Save bundle/).click(); await pin(C, 'rida');
    ok('Not you?: the lot carries the new name', (await lots()).some(x => x.bundles[0].id === String(tk[1].bundleNumber) && /^Rida/.test(x.byName)), await why(C));
    // one short, and "Not you?" inside the box
    await go(C, 'ck-bundle', id + '/' + tk[2].bundleNumber); await sheet(C, 11); const f = C.locator('#qcs-host select'); if (await f.count()) await f.first().selectOption('count');
    await B(C, /^Save bundle/).click(); await C.waitForSelector('.qcs-pin'); await pickWho(C, 'rida'); await C.locator('.qcs-pin button', { hasText: 'Not you?' }).click(); await pin(C, 'haris');
    ok('short: saved as counted, by the name chosen in the box', (await lots()).some(x => x.total === 11 && /^Haris/.test(x.byName)), await why(C)); ok('short: said on the screen', await sees(C, /Stopped: count wrong, 11 of 12/)); await shot(C, '1-short');
  });
  await step('lock', async () => {
    await go(C, 'ck-bundle', id + '/' + tk[3].bundleNumber); await sheet(C, 12); await B(C, /^Save bundle/).click(); await C.waitForSelector('.qcs-pin');
    for (let i = 0; i < 6; i++) { await pickWho(C, 'haris'); await keys(C, '0000'); await C.locator('.qcs-pin button', { hasText: 'Check PIN' }).click(); await C.waitForFunction(() => !/Checking/.test(document.querySelector('.qcs-pin').innerText)); }
    ok('six wrong tries: locked, in words, until when', /locked for 15 minutes[^]*opens by itself at \d\d:\d\d/i.test(await C.locator('.qcs-pin').innerText()), await C.locator('.qcs-pin').innerText());
    await pickWho(C, 'haris'); await keys(C, rig.PIN.haris); await C.locator('.qcs-pin button', { hasText: 'Check PIN' }).click(); await C.waitForFunction(() => !/Checking/.test(document.querySelector('.qcs-pin').innerText)); ok('locked: even the right PIN saves nothing', (await lots()).length === 3); await shot(C, '2-locked');
    await C.keyboard.press('Escape'); await idle(C);
    await go(M, 'mg-pins'); await sees(M, /Haris/); await M.evaluate(() => qcsmaPins(true)); ok('manager: sees Haris locked', await sees(M, /Haris \(Checker\) Locked/), await text(M));
    await B(M, 'Reset PIN of Haris').click(); await D(M, 'Reset PIN').click(); await sees(M, /New PIN: Haris/); const q = M.locator('.qcs-dlg input'); await q.nth(0).fill('6802'); await q.nth(1).fill('6802'); await D(M, 'Save new PIN').click(); await idle(M); await sees(M, /New PIN saved/); rig.PIN.haris = '6802';
    ok('the typed count waited', await C.inputValue('#qcsck-n') === '12'); await B(C, /^Save bundle/).click(); await pin(C, 'haris', { digits: '4821', stay: true }); ok('the old PIN is dead', await sees(C, /Wrong PIN/)); await pickWho(C, 'haris'); await keys(C, '6802'); await C.locator('.qcs-pin button', { hasText: 'Check PIN' }).click(); await idle(C);
    ok('the new PIN saves', (await lots()).length === 4, await why(C));
  });
  await step('lot by size and ask', async () => {
    await go(C, 'ck-recv', id); const bySize = async (z, list) => { await C.selectOption('#qcsck-sz-size', z); await C.fill('#qcsck-sz-n', String(12 * list.length)); await C.fill('#qcsck-sz-nos', list.map(b => 'B-' + b.bundleNumber).join(', ')); await B(C, /^Save lot by size/).click(); };
    await C.selectOption('#qcsck-sz-size', 'M'); await C.fill('#qcsck-sz-n', '12'); await B(C, /^Save lot by size/).click(); await C.waitForTimeout(300); ok('lot by size without a bundle number: refused', (await lots()).length === 4 && /bundle number/i.test(await why(C)) && !await C.locator('.qcs-pin').count(), await why(C));
    await bySize('M', [tk[4]]); await pin(C, 'haris'); await go(C, 'ck-recv', id); await bySize('L', [tk[5], tk[6]]); await pin(C, 'haris');
    const l = await lots(); ok('lots by size: 83 of 96 in', l.reduce((n, x) => n + x.total, 0) === 83 && l.some(x => x.total === 24 && x.bundles.length === 2), [l.map(x => x.total), await why(C)]);
    await go(C, 'ck-recv', id); ok('the checker has no close button', !await B(C, /^Close/).count()); await B(C, /^Ask the QC manager to close/).click(); await pin(C, 'haris'); ok('asked', ((await po()).qcAsk || {}).recv === 83, await why(C)); await shot(C, '3-asked');
  });
  await step('manager', async () => {
    await go(M, 'mg-home'); await shot(M, '4-needs-you'); await go(M, 'mg-bundles'); ok('manager: the bundle that never came is listed', await sees(M, new RegExp(id + ' · Bundle ' + tk[7].bundleNumber)), await text(M));
    const card = M.locator('.qcs-card', { hasText: 'Bundle ' + tk[7].bundleNumber }); await card.locator('input').first().fill('Never cut, the ticket was printed twice'); await card.getByRole('button', { name: 'Close without it' }).click(); await card.getByRole('button', { name: /^Save decision/ }).click(); await idle(M); await M.waitForTimeout(1200);
    const h = Object.values(await db.list('pos/' + id + '/history')); ok('decision kept once', h.filter(x => x.type === 'qc_bundle_decision').length === 1, await why(M));
    await go(M, 'mg-short'); ok('manager: the short count is listed, with who asked', new RegExp(id).test(await text(M)) && /Haris/.test(await text(M)), await text(M)); await B(M, 'Close short ' + id).click(); await M.locator('.qcs-dlg textarea').fill('One lost, one bundle never cut'); await M.locator('.qcs-dlg select').selectOption('cutting_miscount'); await D(M, 'Confirm close').dblclick(); await idle(M); await M.waitForTimeout(1200);
    const r = await db.get('po_qc_recon/' + id), b = Object.keys(await db.list('hrm_notifications')).filter(k => k.includes('qcclose-' + id)); ok('closed short once, reason and cause kept', r.status === 'closed' && r.overrides.length === 1 && r.overrides[0].cause === 'cutting_miscount', [r, await why(M)]); ok('three bells', b.length === 3, b);
    ok('manager: it left the list', await gone(M, new RegExp(id))); await go(C, 'ck-home'); ok('checker: no more counting, sorting instead', await gone(C, new RegExp(id + '[^P]*not counted yet')) && await C.getByRole('button', { name: 'Sort ' + id }).count() === 1, (await text(C)).slice(0, 900));
    await go(C, 'ck-bundle', id + '/' + tk[7].bundleNumber); ok('checker: a closed PO offers no count', !await C.locator('#qcsck-n').count(), await text(C)); await shot(C, '5-closed-count');
  });
  await step('sort', async () => {
    await go(C, 'ck-sort', id); const S = z => C.locator('.qcs-card', { hasText: 'Save sort · size ' + z }), seg = (z, i, t) => S(z).locator('.qcs-seg3').nth(i).locator('button', { hasText: t }).click(), save = async z => { await S(z).locator('button', { hasText: /^Save sort/ }).click(); await pin(C, 'rida'); await C.waitForTimeout(700); };
    await S('S').locator('button', { hasText: 'Some pieces go another way' }).click(); await C.fill('#qcsck-g-S-1', '4'); await seg('S', 0, 'Passed'); await seg('S', 1, 'Rework'); await S('S').locator('select').nth(0).selectOption('other'); await S('S').locator('select').nth(1).selectOption('rafu');
    await S('S').locator('button', { hasText: /^Save sort/ }).click(); await C.waitForTimeout(300); ok('Other without words: refused before the PIN', !await C.locator('.qcs-pin').count() && !((await po()).qcDispositions || []).length, await why(C));
    await S('S').locator('.qcs-ofault input').fill('ab'); await S('S').locator('button', { hasText: /^Save sort/ }).click(); await C.waitForTimeout(300); ok('Other with 2 characters: refused', !await C.locator('.qcs-pin').count()); await S('S').locator('.qcs-ofault input').fill('pocket sewn shut'); await save('S');
    await S('M').locator('button', { hasText: 'Some pieces go another way' }).click(); await C.fill('#qcsck-g-M-1', '5'); await seg('M', 0, 'Passed'); await seg('M', 1, 'B-stock'); await S('M').locator('select').nth(0).selectOption('fabric'); await save('M'); await seg('L', 0, 'Passed'); await save('L');
    const d = ((await po()).qcDispositions || []).map(r => [r.size, r.kind, r.qty, r.fault || '', r.faultText || '']); ok('sorted: 20+4, 30+5, 24, with the faults', J(d) === J([['S', 'passed', 20, '', ''], ['S', 'rafu', 4, 'other', 'pocket sewn shut'], ['M', 'passed', 30, '', ''], ['M', 'bstock', 5, 'fabric', ''], ['L', 'passed', 24, '', '']]), [d, await why(C)]);
    await go(C, 'ck-home'); ok('checker: sort is gone, rework is there', await C.getByRole('button', { name: 'Sort ' + id }).count() === 0 && await C.getByRole('button', { name: 'Rework ' + id }).count() === 1, (await text(C)).slice(0, 900));
  });
  await step('rework', async () => {
    await go(C, 'ck-rework', id); const fill = async (n, left) => { await sees(C, new RegExp(left + ' pieces? · Rafu')); await C.fill('#qcsck-rw-S-rafu', String(n)); };
    const failed = async n => { await B(C, /^Failed/).click(); await C.locator('.qcs-dlg select').selectOption('stitching'); await D(C, new RegExp('^Save ' + n + ' as failed')).click(); await pin(C, 'rida'); await C.waitForTimeout(700); };
    await fill(3, 4); await B(C, /^Fixed/).click(); await pin(C, 'rida'); await C.waitForTimeout(700); await fill(1, 1); await failed(1); await go(C, 'ck-rework', id);
    await C.locator('button[aria-label^="Undo Size S · 1 piece"]').first().click(); await D(C, /^Undo this result/).click(); await C.waitForTimeout(300); ok('undo without a reason: refused', !await C.locator('.qcs-pin').count(), await why(C)); await C.locator('.qcs-dlg input').fill('It was fixed after all'); await D(C, /^Undo this result/).click(); await pin(C, 'rida'); await C.waitForTimeout(700);
    await go(C, 'ck-rework', id); await fill(1, 1); await failed(1); const en = Object.values(await db.list('po_qc_entries')).filter(e => e.poId === id).map(e => e.type); ok('rework: fixed, failed, undone, failed', en.filter(t => t === 'rework').length === 3 && en.filter(t => t === 'rework_undo').length === 1, [en, await why(C)]);
    await shot(C, '6-rework'); await go(C, 'ck-home'); ok('checker: the PO left the work list', await gone(C, new RegExp(id)), (await text(C)).slice(0, 900));
  });
  await step('pack', async () => {
    await go(K, 'pk-home'); await go(K, 'pk-stn'); ok('packer: the PO is ready to book', (await text(K)).includes(id), await text(K)); await go(K, 'pk-stn', id); for (const [z, n] of [['S', 23], ['M', 30], ['L', 24]]) await K.getByLabel('Size ' + z + ' in this note').fill(String(n));
    await B(K, /^Book stock transfer/).click(); const dl = K.waitForEvent('download', { timeout: 15000 }).then(d => d.suggestedFilename(), () => ''); await pin(K, 'basit'); ok('STN: the sheet downloads', /^stock-transfer/.test(await dl)); ok('STN: booked, said so', await sees(K, /is booked/), await why(K));
    const s = Object.values(await db.list('stock_transfers')).filter(x => x.poId === id); ok('STN: one note of 77', s.length === 1 && s[0].items.reduce((n, i) => n + i.qty, 0) === 77 && /Basit/.test(J(s[0])), s); await shot(K, '7-stn'); await go(K, 'pk-stn'); ok('packer: nothing left to book of it', await K.getByRole('button', { name: new RegExp('^(Open|Book).*' + id) }).count() === 0, await text(K));
    await go(K, 'pk-bstock'); const bx = async (z, n, c) => { await B(K, 'Box ' + id + ' size ' + z).click(); await K.locator('.qcs-dlg').getByLabel('Pieces into the carton').last().fill(String(n)); const sel = K.locator('.qcs-dlg select'); if (c) await sel.selectOption({ label: c }); else await sel.selectOption('__new__'); await D(K, /^Box$/).click(); await pin(K, 'basit'); await K.waitForTimeout(900); };
    await bx('M', 5); let it = Object.values(await db.list('bstock_items')).filter(x => x.poId === id); ok('B-stock: 5 M in a new carton', it.length === 1 && it[0].qty === 5, [it, await why(K)]); const cid = it[0].cartonId, no = (await db.list('bstock_cartons'))[cid].id; await bx('S', 1, no);
    it = Object.values(await db.list('bstock_items')).filter(x => x.poId === id); ok('B-stock: the failed piece in the same carton', it.length === 2 && it.every(x => x.cartonId === cid), it); ok('packer: no B-stock of it is waiting', !await B(K, new RegExp('^Box ' + id)).count());
    const pd = K.waitForEvent('download', { timeout: 15000 }).then(d => d.suggestedFilename(), () => ''); await B(K, 'Print the sheet of ' + no).click(); ok('carton sheet downloads', /^carton-/.test(await pd)); await B(K, 'Transfer ' + no + ' out').click(); await D(K, /^Transfer out/).click(); await pin(K, 'basit'); await K.waitForTimeout(700); ok('carton is out', (await db.list('bstock_cartons'))[cid].status === 'transferred', await why(K)); await shot(K, '8-bstock');
    await go(M, 'po', id); ok('PO in QC: every piece has an end (77 sent, 6 B-stock, 83 counted)', /83/.test(await text(M)), (await text(M)).slice(0, 700)); await shot(M, '9-po');
  });
  for (const [p, n] of [[C, 'checker'], [M, 'manager'], [K, 'packer']]) { const e = p.rig.errors.filter(x => !/(401|423).*qc-pin|qc-pin.*(401|423)/.test(x)); ok('life, ' + n + ': no page errors, no browser dialogs', !e.length && !p.rig.dialogs.length, [[...new Set(e)].slice(0, 4), p.rig.dialogs]); const o = await rig.overflow(p); ok('life, ' + n + ': nothing sticks out', !o.page && !o.items.length, o); }
  await rig.stop();
}

/* every v1 save, called through the app's own writers as each login that has the button */
async function refuse() {
  const rig = await start({ rules: 'repo' }); if (!process.argv.includes('--more')) await require('./screens-matrix.js').matrix(rig); console.log('\nmore saves:'); const P = rig.pos;
  const stampOn = (p, who) => p.evaluate(async a => { qcv1ForgetPins(); const r = await qcv1GetPin({ employeeId: a.id, askPin: async () => ({ employeeId: a.id, pin: a.pin }) }); return r.pin; }, { id: rig.people[who].employeeId, pin: rig.PIN[who] });
  const rev = async id => (await rig.db.get('po_qc_recon/' + id) || {}).rev;
  const ent = async (id, t) => { const a = await rig.db.list('po_qc_entries'); return Object.keys(a).filter(k => a[k].poId === id && a[k].type === t)[0]; };
  const stnOf = async po => { const a = await rig.db.list('stock_transfers'); return Object.keys(a).filter(k => a[k].poId === po)[0]; };
  const counted = async () => { const s = await stnOf(P.stnB), o = await rig.pageAs('umair'), r = await o.evaluate(a => qcrwCount(a, { S: 24, M: 24, L: 10 }, 'two not here', {}), s); await o.rig.ctx.close(); if (!r.ok) throw new Error('no count to work on: ' + r.error); return [s, r.id]; };
  const CASES = [
    ['start receiving', ['qcteam:rida', 'haris:haris', 'shahmeer', 'mustafa', 'afnan'], (p, pin) => p.evaluate(a => phQcStartReceiving(a.id, { pin: a.pin }), { id: P.notStarted, pin })],
    ['count a bundle on a started PO', ['qcteam:rida', 'haris:haris'], async (p, pin) => p.evaluate(async a => { const b = (await phqcLoadBundles(a.id)).rows.sort((x, y) => y.bundleNumber - x.bundleNumber)[0], n = String(b.bundleNumber); return phQcAddLot(a.id, { sizes: { [b.size]: b.units }, bundles: [{ id: n, size: b.size, qty: b.units }] }, { expectedRev: a.rev, pin: a.pin }); }, { id: P.halfCounted, pin, rev: await rev(P.halfCounted) })],
    ['void my own lot', ['haris:haris'], async (p, pin) => { const a = await rig.db.list('po_qc_lots'), k = Object.keys(a).filter(x => a[x].poId === P.halfCounted && /^Haris/.test(a[x].byName || ''))[0]; return p.evaluate(x => phQcVoidLot(x.k, 'counted only part', { expectedRev: x.rev, pin: x.pin }), { k, pin, rev: await rev(P.halfCounted) }); }],
    ['lock the cut', ['mustafa', 'afnan'], p => p.evaluate(a => phQcLockCut(a, { expectedRev: 0 }), P.notStarted)],
    ['reopen', ['afnan'], async p => p.evaluate(a => phQcReopen(a.id, { expectedRev: a.rev, reason: 'count it again' }), { id: P.closed, rev: await rev(P.closed) })],
    ['void a receive entry', ['qcteam:rida', 'haris:haris', 'mustafa', 'afnan'], async (p, pin) => p.evaluate(a => qcwVoidEntry(a.e, 'typed on the wrong PO', { pin: a.pin }), { e: await ent(P.manyBundles, 'receive'), pin })],
    ['void a sort entry', ['mustafa', 'afnan'], async p => p.evaluate(a => qcwVoidEntry(a, 'sorted wrong'), await ent(P.readyForStn, 'disp'))],
    ['undo a rework', ['mustafa', 'afnan'], async p => p.evaluate(a => qcUndoRework(a, 'wrong piece', {}), await ent(P.inRework, 'rework'))],
    ['void a sort entry of another login, by the QC manager', ['shahmeer', 'qcteam:shahmeer'], async (p, pin) => p.evaluate(a => qcwVoidEntry(a.e, 'sorted wrong', { pin: a.pin }), { e: await ent(P.readyForStn, 'disp'), pin })],
    ['void one bundle count', ['qcteam:shahmeer', 'shahmeer', 'mustafa', 'afnan'], async (p, pin) => { const l = Object.values(await rig.db.list('po_qc_lots')).filter(x => x.poId === P.halfCounted)[0]; return p.evaluate(a => qcv1VoidBundle(a.id, a.b, 'one piece turned up', { pin: a.pin, expectedRev: a.rev }), { id: P.halfCounted, b: l.bundles[0].id, pin, rev: await rev(P.halfCounted) }); }],
    ['extra pieces above the ticket', ['qcteam:rida', 'qcteam:shahmeer', 'shahmeer', 'afnan'], async (p, pin) => p.evaluate(async a => { const b = (await phqcLoadBundles(a.id)).rows.sort((x, y) => y.bundleNumber - x.bundleNumber)[0], n = String(b.bundleNumber); return phQcAddLot(a.id, { sizes: { [b.size]: b.units + 2 }, bundles: [{ id: n, size: b.size, qty: b.units + 2, extra: true, extraReason: 'two more in the bag' }] }, { expectedRev: a.rev, pin: a.pin }); }, { id: P.halfCounted, pin, rev: await rev(P.halfCounted) })],
    ['count an arrival', ['umair', 'afnan', 'shahmeer', 'qcteam:rida'], async (p, pin) => p.evaluate(a => qcrwCount(a.s, { S: 24, M: 24, L: 10 }, 'two not here', { counter: 'Umair', pin: a.pin }), { s: await stnOf(P.stnB), pin })],
    ['close a short arrival', ['umair', 'shahmeer', 'mustafa', 'afnan'], async p => { const [s, c] = await counted(); return p.evaluate(a => qcrwClose(a.s, a.c, 'searched twice', 'lost_in_line', {}), { s, c }); }],
    ['take an arrival count back', ['umair', 'shahmeer', 'mustafa', 'afnan'], async p => { const [s, c] = await counted(); return p.evaluate(a => qcrwVoid(a.s, a.c, 'wrong carton counted', {}), { s, c }); }]
  ];
  for (const [name, who, run] of CASES) for (const w of who) { const [u, n] = w.split(':'), r = {}; for (const mode of ['repo', 'open']) { await rig.setRules(mode); await rig.reseed(); const p = await rig.pageAs(u); try { await p.evaluate(async () => { await showPage('qc-dept'); }); await p.waitForTimeout(1200); const x = await run(p, n ? await stampOn(p, n) : undefined); r[mode] = x && x.ok ? 'saved' : 'NOT saved: ' + String(x && (x.error || x.code)).slice(0, 140); } catch (e) { r[mode] = 'NOT saved: ' + e.message.split('\n')[0].slice(0, 160); } await p.rig.ctx.close(); } console.log(name + ' as ' + u + '\n    repo rules: ' + r.repo + '\n    open rules: ' + r.open); }
  await rig.stop();
}

async function press() {
  const rig = await start({ rules: 'open' }), P = rig.pos, tk = Object.values(await rig.db.list('bundles')), nOf = (id, i) => tk.filter(b => b.poId === id).sort((a, b) => a.bundleNumber - b.bundleNumber)[i].bundleNumber, h = P.halfCounted;
  const V = { 'ck-home': [''], station: [''], 'ck-recv': ['', h, P.notStarted, P.askedShort, P.manyBundles, P.longName], 'ck-bundle': ['', h + '/' + nOf(h, 0), h + '/' + nOf(h, 3), h + '/' + nOf(h, 4)], 'ck-sort': ['', P.readyToSort], 'ck-rework': ['', P.inRework],
    'mg-home': [''], 'mg-short': [''], 'mg-bundles': ['', P.manyBundles], 'mg-pins': [''], 'pk-home': [''], 'pk-stn': ['', P.readyForStn, P.stnA], 'pk-bstock': [''], older: [''], po: ['', P.notStarted, h, P.inRework, P.closed, P.longName] };
  const snap = async () => J([await rig.db.list('pos'), await rig.db.list('po_qc_lots'), await rig.db.list('po_qc_entries'), await rig.db.list('po_qc_recon'), await rig.db.list('bstock_items'), await rig.db.list('bstock_cartons'), await rig.db.list('stock_transfers'), await rig.db.list('qc_pins')]);
  const before = await snap(), cells = {}, issues = {}; let total = 0;
  const note = (u, s, at, what) => { const k = s + ' | ' + what; (issues[k] = issues[k] || new Set()).add(u + ' ' + at); (cells[u][s].bad = cells[u][s].bad || []).push(what); };
  // text that does not fit its own box, and a control cut by its container
  const cut = p => p.evaluate(() => { const out = []; document.querySelectorAll('.qcs *').forEach(e => { if (!e.offsetParent || !(e.innerText || '').trim()) return; const c = getComputedStyle(e), r = e.getBoundingClientRect(); if ((/hidden|clip/.test(c.overflowX) && e.scrollWidth > e.clientWidth + 2) || (e.tagName === 'BUTTON' && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 3))) out.push(e.tagName + ' "' + e.innerText.trim().slice(0, 40) + '"'); if (e.tagName === 'BUTTON' && r.height < 34) out.push('small ' + Math.round(r.height) + 'px "' + e.innerText.trim().slice(0, 30) + '"'); }); return [...new Set(out)].slice(0, 5); });
  const sig = p => p.evaluate(() => { const q = document.querySelector('#main-content'); let v = ''; document.querySelectorAll('.qcs input,.qcs select,.qcs-dlg input').forEach(e => { v += e.value + '|'; }); return (q ? q.innerHTML : '') + location.hash + v + document.querySelectorAll('.qcs-ov,.phaf-dlg,.qcdc-head').length + (window.__fx || 0) + (document.activeElement && document.activeElement.id || '') + [...document.querySelectorAll('.qcs-dlg')].map(d => d.innerHTML).join(''); });
  const shut = async p => { for (let k = 0; k < 4 && await p.evaluate(() => !!document.querySelector('.qcs-ov,.phaf-dlg,.qcdc-head')); k++) { await p.keyboard.press('Escape'); await p.waitForTimeout(30); } return !(await p.evaluate(() => !!document.querySelector('.qcs-ov,.phaf-dlg,.qcdc-head'))); };
  const one = async (u, width, theme) => {
    const at = width + ' ' + theme, p = await rig.pageAs(u, { width, theme }); cells[u] = cells[u] || {}; p.setDefaultTimeout(8000); p.on('download', () => p.evaluate(() => { window.__fx = (window.__fx || 0) + 1; }).catch(() => {}));
    await p.evaluate(() => { window.__fx = 0; qcsSave = async o => { window.__fx++; return { ok: false, code: 'dry', error: 'dry run' }; }; const t = showToast; showToast = function () { window.__fx++; return t.apply(this, arguments); }; });
    await go(p, await p.evaluate(() => QCS_HOME[qcsRole()])); const ids = await p.evaluate(() => { const r = qcsRole(); return QCS_SCREENS.filter(s => (r === 'viewer' || s.roles.includes(r)) && (s.id !== 'station' || _qcsPinNeeded())).map(s => s.id); });
    // a screen of another role: a clear sentence and a way home
    const other = ['mg-short', 'pk-stn', 'ck-sort'].filter(s => !ids.includes(s))[0]; if (other) { await p.evaluate(s => qcsGo(s, ''), other); await p.waitForTimeout(250); const t = await text(p); cells[u]['(not theirs)'] = cells[u]['(not theirs)'] || { n: 0 }; if (!/not part of your work|not for/i.test(t) || !await p.locator('#qcs-host button').count()) note(u, '(not theirs)', at, other + ' opened: ' + t.slice(0, 80)); }
    for (const s of ids) { const c = cells[u][s] = cells[u][s] || { n: 0 };
      for (const a of V[s]) for (const tab of s === 'po' && a ? ['Lots', 'Bundles', 'Entries', 'History'] : ['']) {
        const open = async () => { await p.evaluate(() => { _qcs.drafts = {}; _qcs.errs = {}; }); await go(p, s, a); if (tab) { await p.getByRole('tab', { name: tab }).click(); await p.waitForFunction(() => !document.querySelector('#qcs-host .qcs-skel')); } };
        try {
          const t0 = Date.now(); await open(); const ms = Date.now() - t0; if (ms > 2000) note(u, s, at, 'took ' + ms + ' ms to draw'); await p.waitForTimeout(120);
          if ((await text(p)).trim().length < 25) note(u, s, at, 'blank ' + a + tab); const o = await rig.overflow(p); if (o.page || o.items.length) note(u, s, at, 'sticks out: ' + J(o).slice(0, 160)); const ct = await cut(p); if (ct.length) note(u, s, at, 'cut: ' + ct.join('; '));
          const names = await p.locator('#qcs-host button').evaluateAll(l => l.map(b => (b.getAttribute('aria-label') || b.innerText).trim().replace(/\d+/g, '#').replace(/size \w+|Size \w+/g, 'size #'))), seen = {};
          for (let i = 0; i < names.length; i++) { seen[names[i]] = (seen[names[i]] || 0) + 1; if (seen[names[i]] > 2) continue;   // two of each kind: a list of 30 bundles has 30 Open buttons
            await open(); const b = p.locator('#qcs-host button').nth(i); if (!await b.count() || !await b.isVisible() || await b.isDisabled()) continue;
            const on = await b.evaluate(e => e.getAttribute('aria-pressed') === 'true' || e.getAttribute('aria-selected') === 'true'), s0 = await sig(p), e0 = p.rig.errors.length; await b.click(); c.n++; total++; let moved = false; const t1 = Date.now(); while (!moved && Date.now() - t1 < 2000) { moved = (await sig(p)) !== s0; if (!moved) await p.waitForTimeout(40); }
            if (!moved && !on) note(u, s, at, 'dead button "' + names[i] + '" ' + a); if ((await text(p)).trim().length < 25) note(u, s, at, 'blank after "' + names[i] + '"'); if (p.rig.errors.length > e0) note(u, s, at, 'error after "' + names[i] + '": ' + p.rig.errors[e0].slice(0, 160));
            const dn = await p.locator('.qcs-dlg button').count(); if (dn) { const w = await p.evaluate(() => { const d = document.querySelector('.qcs-dlg').getBoundingClientRect(); return d.left < -1 || d.right > innerWidth + 1 || d.top < -1; }); if (w) note(u, s, at, 'dialog outside the window after "' + names[i] + '"'); const x = await cut(p); if (x.length) note(u, s, at, 'cut in dialog of "' + names[i] + '": ' + x.join('; '));
              for (let k = 0; k < dn && seen[names[i]] === 1; k++) { if (k) { await shut(p); await open(); await p.locator('#qcs-host button').nth(i).click(); await p.waitForTimeout(40); } const q = p.locator('.qcs-dlg button').nth(k); if (!await q.count() || await q.isDisabled()) continue; const nm = (await q.innerText()).trim() || 'x';
                 if (/^(Clear|Back)$/.test(nm) && await p.locator('.qcs-dlg [data-qcs-k="1"]').count()) await p.locator('.qcs-dlg [data-qcs-k="1"]').first().click();   // they need a digit to take away
                const d0 = await sig(p); await q.click(); total++; c.n++; await p.waitForTimeout(80); if ((await sig(p)) === d0) { await p.waitForTimeout(600); if ((await sig(p)) === d0) note(u, s, at, 'dead button "' + nm + '" in the dialog of "' + names[i] + '"'); } } }
            if (!await shut(p)) { note(u, s, at, 'a box stays after Escape: "' + names[i] + '"'); await p.rig.reload(); } }
        } catch (e) { note(u, s, at, 'stopped ' + a + ' ' + tab + ': ' + e.message.split('\n').slice(0, 3).join(' ').slice(0, 220) + ' | the page: ' + (await text(p).catch(() => '?')).slice(0, 260)); await shut(p).catch(() => {}); }
      } }
    const e = [...new Set(p.rig.errors)]; if (e.length) { cells[u].errors = cells[u].errors || { n: 0 }; note(u, 'errors', at, e.slice(0, 3).join(' || ').slice(0, 400)); } if (p.rig.dialogs.length) { cells[u].errors = cells[u].errors || { n: 0 }; note(u, 'errors', at, 'browser dialog ' + p.rig.dialogs[0]); } await p.rig.ctx.close(); console.log('done ' + u + ' ' + at + ', buttons so far ' + total);
  };
  const jobs = []; for (const u of (arg('--logins') || 'qcteam,haris,packing,faizan,shahmeer,mustafa,afnan,ammar,claude').split(',')) for (const w of [360, 1280]) for (const t of ['light', 'dark']) jobs.push([u, w, t]);
  await Promise.all([0, 1, 2, 3].map(async () => { while (jobs.length) { const j = jobs.shift(); try { await one(...j); } catch (e) { ok('press ' + j.join(' '), false, e.message.slice(0, 400)); } } }));
  ok('dry run: the database is unchanged', before === await snap()); console.log('\nlogin x screen (buttons pressed over 4 looks; * = something found)'); for (const u of Object.keys(cells)) console.log(u + ': ' + Object.keys(cells[u]).map(s => s + ' ' + cells[u][s].n + (cells[u][s].bad ? '*' : '')).join(', '));
  console.log('\nfound:'); Object.keys(issues).forEach(k => console.log('- ' + k + '\n      ' + [...issues[k]].join(', '))); ok('press: ' + total + ' presses, nothing found', !Object.keys(issues).length, Object.keys(issues).length + ' kinds'); await rig.stop();
}

async function parity() {
  const rig = await start({ rules: 'repo' }), P = rig.pos;
  await new Promise(r => setTimeout(r, 20000));   // a seeded PO closed exactly 7 days ago leaves "Closed last 7 days" in the first seconds
  const look = async (u, source) => {
    let p; try { p = await rig.pageAs(u, { switchOn: false, source }); } catch (e) { return { refused: true }; }
    await p.evaluate(() => { window.__r = []; const path = r => { try { const q = r && (r._query || r); return q.path ? q.path.toString() : r.path || '?'; } catch (e) { return '?'; } }; for (const f of ['getDocs', 'getDoc', 'onSnapshot', 'getDocsFromServer', 'getDocFromServer']) { const o = window[f]; if (typeof o !== 'function') continue; window[f] = function (r) { window.__r.push(f + ' ' + path(r)); return o.apply(this, arguments); }; } });
    const norm = h => h.replace(/\?v=[\w.-]+/g, '').replace(/\b(just now|\d+ ?(s|sec|m|min)\w* ago)\b/g, 'T').replace(/\d{1,2}:\d{2}(:\d{2})?( ?[AP]M)?/gi, 'T'); const out = {};
    const html = () => p.evaluate(() => document.getElementById('main-content').innerHTML), take = async n => { let a = ''; for (let i = 0; i < 12; i++) { await p.waitForTimeout(1500); const b = await html(); if (b === a) break; a = b; } out[n] = norm(a); };   // drawn in steps: wait until it stands still
    await p.evaluate(() => showPage('qc-dept')); await take('live'); for (const t of ['barcode', 'bstock', 'disposition', 'older']) { await p.evaluate(x => qcdSetTab(x), t); await take(t); } for (const id of [P.notStarted, P.halfCounted, P.askedShort, P.closed]) { await p.evaluate(x => qcdOpenPO(x), id); await take(id); }
    out.nav = norm(await p.evaluate(() => [...document.querySelectorAll('nav,aside,#sidebar,#bottom-nav')].map(e => e.innerHTML).join(''))); const r = { out, reads: (await p.evaluate(() => window.__r)).sort(), qcs: await p.evaluate(() => document.querySelectorAll('.qcs').length), errs: p.rig.errors }; await p.rig.ctx.close(); return r;
  };
  for (const u of (arg('--logins') || 'haris,shahmeer,afnan,packing,qcteam,faizan').split(',')) { const a = await look(u, 'work'), b = await look(u, 'base'); if (a.refused || b.refused) { ok('switch off, ' + u + ': refused at sign-in on both', a.refused && b.refused); continue; }
    const diff = Object.keys(b.out).filter(k => a.out[k] !== b.out[k]); ok('switch off, ' + u + ': same HTML on ' + Object.keys(b.out).length + ' views', !diff.length && !a.qcs, diff.map(k => { let i = 0; while (a.out[k][i] === b.out[k][i]) i++; return [k, a.out[k].slice(Math.max(0, i - 60), i + 120), b.out[k].slice(Math.max(0, i - 60), i + 120)]; }));
    ok('switch off, ' + u + ': same ' + b.reads.length + ' reads', b.reads.length > 0 && J(a.reads) === J(b.reads), [a.reads.length, a.reads.filter(x => !b.reads.includes(x)), b.reads.filter(x => !a.reads.includes(x))]); ok('switch off, ' + u + ': no page errors', !a.errs.length, a.errs.slice(0, 2)); }
  await rig.stop();
}

(async () => {
  if (want('life')) await life(); if (want('refuse')) await refuse(); if (want('press')) await press(); if (want('parity')) await parity();
  console.log('\n' + good + ' ok, ' + bad + ' failed' + (bad ? ': ' + fails.join(' ; ') : '')); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
