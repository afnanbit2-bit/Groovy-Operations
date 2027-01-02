#!/usr/bin/env node
/* tests/e2e-qc/screens-walk-packing.js: the Packing Team screens and Older POs, driven in Chrome against the emulators with made-up data. Not a suite.
     node tests/e2e-qc/screens-walk-packing.js [--rules open]      needs what screens-rig.js needs (QC_RIG_TOOLS, QC_RIG_MOCK, QC_RIG_SHOTS)
   Every save is checked in the database, not by its toast. */
'use strict';
const fs = require('fs'), { start } = require('./screens-rig.js');
(async () => {
  const rules = process.argv.includes('open') ? 'open' : 'repo', rig = await start({ rules }), P = rig.pos, out = [], pages = [];
  const ok = (name, yes, more) => { out.push([!!yes, name]); console.log((yes ? 'ok   ' : 'FAIL ') + name + (yes || more === undefined ? '' : '   -> ' + (typeof more === 'string' ? more : JSON.stringify(more)).slice(0, 700))); };
  const open = async (u, x) => { const t = Date.now(), p = await rig.pageAs(u, x); rig.waits.push({ name: 'sign in ' + u, ms: Date.now() - t }); p.dl = []; p.on('download', d => p.dl.push(d)); pages.push(p); p.setDefaultTimeout(15000); return p; };
  const go = async (p, id, arg) => { await p.evaluate(([i, a]) => { if (currentPage !== 'qc-dept') showPage('qc-dept'); qcsGo(i, a); }, [id, arg]); await p.waitForFunction(i => qcsHere(i) && !/Reading/.test(document.querySelector('.qcs').innerText), id); };
  const text = p => p.evaluate(() => document.querySelector('.qcs').innerText);
  const B = (p, name) => p.getByRole('button', { name }).last();
  const typePin = async (p, who, pin) => {
    await p.waitForSelector('.qcs-pin'); const n = who[0].toUpperCase() + who.slice(1), pad = p.locator('.qcs-pin');
    const pick = pad.getByRole('button', { name: n, exact: true }); if (await pick.count()) await pick.click();
    await p.keyboard.type(pin); await pad.getByRole('button', { name: /Check PIN/ }).click();
  };
  const settled = async p => { await p.waitForFunction(() => !_qcs.saving); await p.waitForTimeout(400); };
  const po = id => rig.db.get('pos/' + id);
  const notes = async id => [...new Set(((await po(id)).stockTransfers || []).map(e => e.transferId))];
  const pdfs = async (p, n, re) => { const t = Date.now(); while (p.dl.length < n && Date.now() - t < 15000) await p.waitForTimeout(100); const d = p.dl[n - 1]; if (!d) return false; const f = await d.path(); return re.test(d.suggestedFilename()) && fs.readFileSync(f).slice(0, 4).toString() === '%PDF'; };
  // the PIN function answers a wrong, missing or locked PIN with these codes, and the walk provokes them on purpose
  const errs = p => p.rig.errors.filter(e => !(/qc-pin$/.test(e) && /\b(401|409|423)\b/.test(e)));
  const clean = (p, name) => ok(name + ': no page error, no browser dialog', !errs(p).length && !p.rig.dialogs.length, [errs(p), p.rig.dialogs]);
  try {
    console.log('rules: ' + rig.rules);
    /* ── STN ── */
    const A = await open('packing', { width: 1280 }), id = P.readyForStn;
    await go(A, 'pk-home'); await B(A, /Open STN draft/).click(); await go(A, 'pk-stn', id);
    const before = await notes(id), fill = (p, z, n) => p.getByLabel('Size ' + z + ' in this note').fill(String(n)), book = p => B(p, /Book stock transfer/).click();
    await fill(A, 'M', 61); await book(A); ok('STN: more than ready is refused on the spot', /60 ready, you typed 61/.test(await text(A)) && !await A.locator('.qcs-pin').count());
    await fill(A, 'M', 10); await book(A); await A.waitForSelector('.qcs-pin'); await A.locator('.qcs-pin').getByRole('button', { name: /^Cancel/ }).click(); await settled(A);
    await book(A); await typePin(A, 'basit', '0001'); await A.waitForFunction(() => /wrong|not right|does not match|try/i.test(document.querySelector('.qcs-pin').innerText));
    await rig.shot(A, 'pk-pin-wrong-1280', { full: false });
    ok('STN: cancel and a wrong PIN write nothing', (await notes(id)).length === before.length);
    await A.locator('.qcs-pin').getByRole('button', { name: 'Basit', exact: true }).click().catch(() => {});   // a wrong PIN goes back to "Who is saving?" (review 7, C3)
    await A.keyboard.type(rig.PIN.basit); await A.locator('.qcs-pin').getByRole('button', { name: /Check PIN/ }).dblclick(); await settled(A); await A.waitForFunction(() => /is booked/.test(document.querySelector('.qcs').innerText));
    const d1 = await po(id), n1 = (await notes(id)).filter(x => !before.includes(x)), e1 = d1.stockTransfers.filter(e => n1.includes(e.transferId));
    ok('STN: one note of M 10 with the packer\'s name', n1.length === 1 && e1.length === 1 && e1[0].size === 'M' && e1[0].qty === 10 && /basit/i.test(JSON.stringify(e1)), e1);
    ok('STN: the PDF is a PDF', await pdfs(A, 1, /^stock-transfer-STN-/)); await B(A, new RegExp('Print ' + n1[0] + ' again')).click(); ok('STN: print again', await pdfs(A, 2, /^stock-transfer-STN-/));
    await rig.shot(A, 'pk-stn-booked-1280'); await A.rig.reload(); await go(A, 'pk-stn', id); ok('STN: still there after a reload', (await text(A)).includes(n1[0]) && /\b50\b/.test(await text(A)));
    const M = await open('packing', { width: 360 }); await go(M, 'pk-stn', id); await fill(A, 'M', 40); await fill(M, 'M', 40);
    await book(A); await A.waitForSelector('.qcs-pin'); await book(M); await M.waitForSelector('.qcs-pin');
    await Promise.all([typePin(A, 'basit', rig.PIN.basit), typePin(M, 'basit', rig.PIN.basit)]); await Promise.all([settled(A), settled(M)]);
    const sent = (await po(id)).stockTransfers.filter(e => e.size === 'M').reduce((a, e) => a + e.qty, 0), says = (await text(A)) + (await text(M));
    ok('two PCs, 50 left, 40 each: one books, the other is told why', sent === 50 && /Not saved|Nothing was booked/.test(says) && /is booked/.test(says), { sent, says: says.slice(0, 600) });
    await rig.shot(M, 'pk-stn-twopc-360');
    await go(M, 'pk-stn', P.readyForStn); await fill(M, 'M', ''); await M.getByLabel('Size L in this note').fill('3'); await rig.setOffline(M, true); await book(M); ok('offline: said, kept, no PIN asked', /No connection/.test(await text(M)) && await M.getByLabel('Size L in this note').inputValue() === '3' && !await M.locator('.qcs-pin').count());
    await rig.setOffline(M, false); await M.waitForTimeout(1500); M.rig.errors = M.rig.errors.filter(e => !/INTERNET_DISCONNECTED/.test(e));
    await book(M); await M.waitForSelector('.qcs-pin');
    ok('the packing list does not offer a checker', !/Usman/.test(await M.locator('.qcs-pin').innerText())); await M.locator('.qcs-pin').getByRole('button', { name: /^Cancel/ }).click().catch(() => {});
    /* ── B-stock ── */
    await go(A, 'pk-bstock'); await B(A, new RegExp('Box ' + P.bstock + ' size L')).click(); const sh = A.locator('.qcs-dlg'), i0 = Object.keys(await rig.db.list('bstock_items')).length;
    await rig.shot(A, 'pk-bstock-box-1280', { full: false });
    await sh.getByLabel('Pieces into the carton').last().fill('99'); await sh.getByRole('button', { name: 'Box', exact: true }).click(); ok('B-stock: more than waiting is refused', /Only 6 waiting/.test(await sh.innerText()));
    const wait0 = await sh.locator('select option').allInnerTexts(); ok('B-stock: open cartons and a new one are offered', wait0.length >= 2 && /New carton/.test(wait0.join()), wait0);
    await sh.getByLabel('Pieces into the carton').last().fill('4'); await sh.locator('select').selectOption('__new__'); await sh.getByRole('button', { name: 'Box', exact: true }).click(); await typePin(A, 'basit', rig.PIN.basit); await settled(A);
    let its = Object.values(await rig.db.list('bstock_items')); const mine = its.filter(x => x.poId === P.bstock && x.size === 'L' && x.qty === 4);
    ok('B-stock: one item of 4 in a new carton', its.length === i0 + 1 && mine.length === 1, mine); console.log('     recorded by: ' + mine.map(x => x.assignedBy || x.by).join());
    const cid = mine[0] && mine[0].cartonId, car = async () => (await rig.db.list('bstock_cartons'))[cid], no = (await car()).id;
    let n = A.dl.length; await B(A, new RegExp('Print the sheet of ' + no)).click(); ok('B-stock: the carton PDF', await pdfs(A, n + 1, /^carton-/));
    await B(A, new RegExp('Transfer ' + no + ' out')).click(); await rig.shot(A, 'pk-bstock-out-1280', { full: false }); await A.locator('.qcs-dlg').getByRole('button', { name: /^Transfer out/ }).click(); await A.waitForSelector('.qcs-pin'); await A.locator('.qcs-pin').getByRole('button', { name: /^Cancel/ }).click(); await settled(A);
    ok('B-stock: cancel leaves the carton open', (await car()).status !== 'transferred');
    await A.locator('.qcs-dlg').getByRole('button', { name: /^Transfer out/ }).click(); await typePin(A, 'basit', rig.PIN.basit); await settled(A); ok('B-stock: the carton is out', (await car()).status === 'transferred', await car());
    ok('B-stock: no second question was left open', !await A.locator('#po-dlg').count() && !await A.locator('.qcs-dlg').count());
    /* ── faizan: no PIN, then a PIN ── */
    const F = await open('faizan', { width: 360, theme: 'dark' }); await go(F, 'pk-stn', id); await fill(F, 'L', 2); await book(F);
    await typePin(F, 'faizan', '1111'); await F.waitForTimeout(1200); const nopin = await F.evaluate(() => { const q = document.querySelector('.qcs-pin'); return (q ? q.innerText : '') + document.querySelector('.qcs').innerText; });
    ok('no PIN set: says so, writes nothing', /PIN/.test(nopin) && /no PIN|not set|ask the QC manager/i.test(nopin), nopin); await rig.shot(F, 'pk-nopin-360-dark', { full: false });
    await F.locator('.qcs-pin').getByRole('button', { name: /^Cancel/ }).click().catch(() => {}); await settled(F);
    await rig.setPin('faizan', '6417'); await book(F); await typePin(F, 'faizan', '6417'); await settled(F);
    ok('own login, own PIN: booked in that name', (await po(id)).stockTransfers.some(e => e.size === 'L' && e.qty === 2 && /faizan/i.test(JSON.stringify(e))));
    await go(F, 'pk-stn', id); await fill(F, 'L', 1); const had1 = JSON.stringify((await po(id)).stockTransfers); await book(F); await typePin(F, 'faizan', '0000');
    for (let i = 0; i < 5; i++) { await F.waitForTimeout(900); await F.keyboard.type('0000'); await F.locator('.qcs-pin').getByRole('button', { name: /Check PIN/ }).click({ timeout: 2000 }).catch(() => {}); }
    await F.waitForTimeout(900); const lock = await F.evaluate(() => { const q = document.querySelector('.qcs-pin'); return (q ? q.innerText : '') + document.querySelector('.qcs').innerText; });
    ok('locked after six wrong tries: says so and until when, writes nothing', /locked for 15 minutes/i.test(lock) && /opens by itself at \d\d:\d\d/.test(lock) && JSON.stringify((await po(id)).stockTransfers) === had1, lock); await rig.shot(F, 'pk-locked-360-dark', { full: false });
    await F.locator('.qcs-pin').getByRole('button', { name: /^Cancel/ }).click({ timeout: 2000 }).catch(() => {}); await settled(F);
    /* ── older ── */
    const older = async (u, who, size, x) => {
      const p = await open(u, x); await go(p, 'older'); const f = p.getByLabel('Receive now ' + P.olderA + ' ' + size), had = ((await po(P.olderA)).packingReceipts || []).length, card = p.locator('.qcs-card', { hasText: P.olderA });
      await f.fill('999'); await card.getByRole('button', { name: /Record receipt/ }).click(); ok('older, ' + u + ': over pending is refused without a browser dialog', /pending, you typed 999/.test(await text(p)) && !p.rig.dialogs.length);
      await f.fill('3'); await card.getByRole('button', { name: /Record receipt/ }).click(); if (await p.evaluate(() => _qcsPinNeeded())) await typePin(p, who, rig.PIN[who]); else console.log('     ' + u + ': no PIN is asked (a manager\'s own login)');
      await settled(p); await p.waitForTimeout(300);
      const r = (await po(P.olderA)).packingReceipts; ok('older, ' + u + ': 3 pieces recorded once, in the person\'s name', r.length === had + 1 && r[r.length - 1].qty === 3 && new RegExp(who, 'i').test(JSON.stringify(r[r.length - 1])), r.slice(-2)); return p;
    };
    const Q = await older('qcteam', 'rida', 'M', { width: 1280 }), S = await older('shahmeer', 'shahmeer', 'M', { width: 360 });
    ok('older: the manager reads that there is no close', /no close button/.test(await text(S)));
    const C = await open('claude', { width: 1280, theme: 'dark' }); await go(C, 'pk-stn', id); ok('the test login cannot book', await B(C, /Book stock transfer/).isDisabled());
    /* ── looks: every screen, both widths, both themes ── */
    const D = await open('packing', { width: 1280, theme: 'dark' }), E = await open('packing', { width: 360, theme: 'dark' }), Qd = await open('qcteam', { width: 360, theme: 'dark' });
    for (const [p, tag, list] of [[A, '1280-light', ['pk-home', 'pk-stn', 'pk-bstock']], [M, '360-light', ['pk-home', 'pk-stn', 'pk-bstock']], [D, '1280-dark', ['pk-home', 'pk-stn', 'pk-bstock']], [E, '360-dark', ['pk-home', 'pk-stn', 'pk-bstock']], [Q, '1280-light', ['older']], [S, '360-light', ['older']], [Qd, '360-dark', ['older']], [C, '1280-dark', ['older']]])
      for (const sc of list) for (const arg of sc === 'pk-stn' ? [undefined, id] : [undefined]) {
        await go(p, sc, arg); const o = await rig.overflow(p); ok(sc + (arg ? ' (one PO) ' : ' ') + tag + ': nothing sticks out', !o.page && !o.items.length, o); await rig.shot(p, sc + (arg ? '-po' : '') + '-' + tag);
      }
    for (const sc of ['pk-home', 'pk-stn', 'pk-bstock', 'older']) for (const w of [1280, 360]) await rig.mockShot(sc, w, 'light');
    /* ── press every button that is left: nothing may throw ── */
    for (const [p, list] of [[D, [['pk-home'], ['pk-stn'], ['pk-stn', id], ['pk-stn', P.stnA], ['pk-bstock']]], [Qd, [['older']]]]) for (const [sc, arg] of list) {
      await go(p, sc, arg); await p.addStyleTag({ content: '#bug-report-fab{display:none!important}' }).catch(() => {}); /* the app-wide bug button floats over the last button of a long list; it is not part of the QC screen */ const count = await p.locator('.qcs button:visible').count();
      for (let i = 0; i < count; i++) { await go(p, sc, arg); await p.addStyleTag({ content: '#bug-report-fab{display:none!important}' }).catch(() => {}); const b = p.locator('.qcs button:visible').nth(i); if (!await b.count() || await b.isDisabled()) continue; await b.click({ timeout: 4000 }).catch(async e => { if (!await p.locator('.qcs button:visible').nth(i).count()) return; ok('press ' + sc + ' #' + i, false, e.message); }); /* a button the page repainted away while it was being pressed is not a fault */ await p.waitForTimeout(120); for (let k = 0; k < 3 && await p.locator('.qcs-pin, .qcs-dlg').count(); k++) { await p.keyboard.press('Escape'); await p.waitForTimeout(80); } }
      ok('every button of ' + sc + (arg ? ' ' + arg : '') + ' pressed (' + count + ')', count > 0 && !errs(p).length, errs(p));
    }
    const off = await open('packing', { switchOn: false }).then(() => 'signed in', () => 'refused'); ok('switch off: the station login is refused, as today', off === 'refused', off);
    const Fo = await open('faizan', { switchOn: false }); ok('switch off: the packer has today\'s app', await Fo.evaluate(() => !document.querySelector('.qcs')));
    for (const [p, nme] of [[A, 'packing 1280'], [M, 'packing 360'], [F, 'faizan'], [Q, 'qcteam'], [S, 'shahmeer'], [C, 'claude'], [D, 'packing dark'], [E, 'packing 360 dark'], [Qd, 'qcteam dark'], [Fo, 'faizan, switch off']]) clean(p, nme);
  } catch (e) { ok('the walk ran to the end', false, e.stack); for (const p of pages.slice(-1)) await rig.shot(p, 'pk-walk-stopped').catch(() => {}); }
  console.log('waits over 2 s: ' + (rig.waits.filter(w => w.ms > 2000).map(w => w.name + ' ' + w.ms + ' ms').join(', ') || 'none'));
  await rig.stop(); const bad = out.filter(x => !x[0]); console.log('rules ' + rules + ': ' + (out.length - bad.length) + ' ok, ' + bad.length + ' failed'); process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
