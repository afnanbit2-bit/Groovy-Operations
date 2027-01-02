#!/usr/bin/env node
/* tests/e2e-qc/screens-walk-receive.js: Receive from QC and Count the arrival on the fulfilment page, in Chrome against the emulators with made-up data. Not a suite.
     node tests/e2e-qc/screens-walk-receive.js      needs what screens-rig.js needs (QC_RIG_TOOLS, QC_RIG_MOCK, QC_RIG_SHOTS)
   Part 1: the looks (umair, afnan, the test login) without a save. Part 2: counting, closing and counting again through the real writer, under the repo's rules and under the
   rig's open rules, as umair, afnan, shahmeer and mustafa. Under the repo's rules the two managers cannot read the counts: the page must say so. */
'use strict';
const { start } = require('./screens-rig.js');
(async () => {
  const rig = await start({ rules: 'repo' }), out = [], P = rig.pos;
  const ok = (n, yes, more) => { out.push([!!yes, n]); console.log((yes ? 'ok   ' : 'FAIL ') + n + (yes || more === undefined ? '' : '   -> ' + (typeof more === 'string' ? more : JSON.stringify(more)).slice(0, 600))); };
  const open = async (u, x) => {
    const p = await rig.pageAs(u, x);
    p.setDefaultTimeout(15000); return p;
  };
  const go = async p => { await p.evaluate(() => window.showFulfillTab('receive')); await p.waitForFunction(() => document.getElementById('qcsr-tabs') && (!document.getElementById('qcsr') || _qcsr.rows || _qcsr.err)); await p.waitForTimeout(150); };
  const text = p => p.evaluate(() => (document.getElementById('qcsr') || document.getElementById('fulfill-body')).innerText);
  const B = (p, n) => p.locator('#fulfill-body').getByRole('button', { name: n }).first();
  const flat = async (p, n) => { const o = await rig.overflow(p); ok(n + ': nothing sticks out sideways', !o.page && !o.items.length, o); };
  const clean = (p, n) => ok(n + ': no page error, no browser dialog', !p.rig.errors.length && !p.rig.dialogs.length, [p.rig.errors, p.rig.dialogs]);
  try {
    console.log('rules: ' + rig.rules);
    const before = JSON.stringify(await rig.db.list('stock_transfers')), recs0 = Object.keys(await rig.db.list('warehouse_receipts')).length;
    for (const u of ['umair', 'afnan', 'claude']) for (const width of [1280, 360]) for (const theme of ['light', 'dark']) {
      const n = u + ' ' + width + ' ' + theme, p = await open(u, { width, theme });
      await rig.timed(p, 'open the list, ' + n, () => go(p));
      const t = await text(p), ids = [...new Set(t.match(/STN-\d+/g) || [])];
      ok(n + ': the booked notes are listed, all waiting', ids.length >= 3 && /Waiting/.test(t) && !/Not ready yet|Received short/.test(t), t.slice(0, 400));
      await flat(p, n + ' list'); await rig.shot(p, 'rc-home-' + u + '-' + width + '-' + theme);
      if (u === 'claude') { await p.evaluate(() => _qcsrView('qc')); }
      await p.fill('#qcsr-find', 'zzz'); ok(n + ': a search with no hit says so', /No note matches/.test(await text(p)));
      await p.fill('#qcsr-find', P.stnB); ok(n + ': search by PO', (await text(p)).includes(P.stnB) && !(await text(p)).includes(P.stnA)); await p.fill('#qcsr-find', '');
      await B(p, /^Receive STN/).click(); await p.waitForSelector('[id^="qcsr-n-"]');
      const boxes = await p.locator('[id^="qcsr-n-"]').count(); ok(n + ': the boxes are empty', (await p.locator('[id^="qcsr-n-"]').evaluateAll(a => a.every(i => i.value === ''))) && boxes > 0);
      if (u !== 'claude') {
        const box = i => p.locator('[id^="qcsr-n-"]').nth(i), sizes = await p.evaluate(() => qcfrCount(_qcsrStn(_qcsr.stn), {}).lines);
        for (let i = 0; i < boxes; i++) await box(i).fill(String(sizes[i].booked)); ok(n + ': a full count matches', /match the note/.test(await text(p)) && !(await p.isVisible('#qcsr-why')));
        await box(0).fill('2.5'); ok(n + ': half a piece is refused', /Whole number only/.test(await text(p)));
        await box(0).fill(String(sizes[0].booked - 2)); await p.fill('#qcsr-why', '2 not in the carton'); ok(n + ': the difference shows as it is typed', /2 short/.test(await text(p)));
        await p.locator('.qcs-select').selectOption('3XL'); await p.fill('#qcsr-n-3XL', '1'); ok(n + ': a size not on the note', /Not on the note/.test(await text(p)) && /1 over/.test(await text(p)));
        ok(n + ': there is a save button, and an owner says who counted', await B(p, /^Save count/).count() === 1 && await B(p, /^Fawad/).count() === (u === 'afnan' ? 1 : 0));
        await flat(p, n + ' count'); await rig.shot(p, 'rc-count-' + u + '-' + width + '-' + theme);
        if (theme === 'light') {
          await p.rig.reload(); await go(p); await B(p, /^Receive STN/).click(); ok(n + ': a reload keeps what was typed', (await p.inputValue('#qcsr-n-3XL')) === '1' && (await p.inputValue('#qcsr-why')) === '2 not in the carton');
        }
        await B(p, /^Count again/).click(); await B(p, /^Keep what I typed/).click(); ok(n + ': keep', (await p.inputValue('#qcsr-n-3XL')) === '1');
        await B(p, /^Count again/).click(); await B(p, /^Clear and count from zero/).click(); ok(n + ': count again starts from nothing', await p.locator('[id^="qcsr-n-"]').evaluateAll(a => a.every(i => i.value === '')) && !await p.locator('#qcsr-n-3XL').count());
      } else { ok(n + ': look only', await p.locator('[id^="qcsr-n-"]').first().isDisabled()); await rig.shot(p, 'rc-count-' + u + '-' + width + '-' + theme); }
      await B(p, /^Back to the list/).click(); ok(n + ': back to the list', /Receive from QC/.test(await text(p)));
      await rig.setOffline(p, true); await B(p, /^Read again/).click(); await p.waitForFunction(() => !_qcsr.busy, null, { timeout: 30000 }); ok(n + ': offline says so and keeps the list', /could not be read/.test(await text(p)) && /STN-/.test(await text(p)), (await text(p)).slice(0, 300));
      await rig.setOffline(p, false); await p.waitForTimeout(1500); await B(p, /^Try again/).click(); await p.waitForFunction(() => !_qcsr.busy, null, { timeout: 30000 }); ok(n + ': and comes back', !/could not be read/.test(await text(p)));
      if (u === 'claude') { await p.getByRole('tab', { name: 'Receive stock' }).click(); await p.waitForSelector('#whr-scan'); await p.getByRole('tab', { name: 'Receive from QC' }).click(); await p.waitForSelector('#qcsr h1'); ok(n + ': both views open', true); }
      clean(p, n); await p.rig.ctx.close();
    }
    ok('nothing was written', JSON.stringify(await rig.db.list('stock_transfers')) === before && Object.keys(await rig.db.list('warehouse_receipts')).length === recs0);

    /* today's page */
    const shape = p => p.evaluate(() => document.getElementById('fulfill-body').innerHTML);
    for (const source of ['work', 'base']) { const p = await rig.pageAs('umair', { switchOn: false, whr: true, source }); await p.evaluate(() => window.showFulfillTab('receive')); await p.waitForSelector('#whr-scan'); await p.waitForTimeout(1200); p.shape = await shape(p); out[source] = p.shape; clean(p, 'switch off, named login, ' + source); await p.rig.ctx.close(); }
    ok('switch off: a named login has the same Receive stock page as the logic branch', out.work === out.base && out.work.length > 500, [out.work.length, out.base.length]);
    { const p = await rig.pageAs('afnan', { switchOn: false }); await p.evaluate(() => window.showFulfillTab('receive')); await p.waitForTimeout(400); ok('switch off: an owner has no such section', !await p.locator('#qcsr-tabs').count() && !/Receive stock/.test(await p.innerText('#main-content'))); clean(p, 'switch off, owner'); await p.rig.ctx.close(); }
    { const p = await open('afnan', { whr: true }); await go(p); ok('both on: a named login lands on Receive stock', await p.locator('#whr-scan').count() === 1); await p.getByRole('tab', { name: 'Receive from QC' }).click(); await p.waitForSelector('#qcsr-find'); await B(p, /^Open Receive stock/).click(); await p.waitForSelector('#whr-scan'); ok('both on: and back', true); clean(p, 'both on'); await p.rig.ctx.close(); }

    /* the real writer: count, close, count again */
    const Q = (p, n) => p.locator('#qcs-host').getByRole('button', { name: n }).first(), D = (p, n) => p.locator('.qcs-dlg').last().getByRole('button', { name: n }).first();
    const qtext = p => p.evaluate(() => (document.getElementById('qcs-host') || document.body).innerText), still = p => p.waitForFunction(() => !_qcs.saving && !_qcsr.busy, null, { timeout: 30000 });
    const recs = async stn => Object.values(await rig.db.list('warehouse_receipts')).filter(x => x.poRef === stn), note = id => rig.db.get('stock_transfers/' + id), vals = o => Object.values(o || {});
    const short = async (p, scr) => { await p.evaluate(async s => { await showPage('qc-dept'); qcsGo(s, ''); }, scr || 'mg-short'); await p.waitForFunction(() => /^(ok|denied|error)$/.test(qcsmaArrivals().state), null, { timeout: 20000 }); await p.evaluate(() => qcsRepaint(true)); await p.waitForTimeout(250); };
    const again = async p => { await p.evaluate(() => { qcsmaArrivals(true); }); await p.waitForFunction(() => !qcsmaArrivals().busy, null, { timeout: 20000 }); await p.evaluate(() => qcsRepaint(true)); await p.waitForTimeout(200); };
    const fill = async (p, stn, d) => { await B(p, new RegExp('^Receive ' + stn)).click(); await p.waitForSelector('[id^="qcsr-n-"]'); const l = await p.evaluate(() => qcfrCount(_qcsrStn(_qcsr.stn), {}).lines.map(x => x.booked)); for (let i = 0; i < l.length; i++) await p.locator('[id^="qcsr-n-"]').nth(i).fill(String(l[i] + (i ? 0 : d))); };
    for (const mode of ['repo', 'open']) {
      await rig.setRules(mode); await rig.reseed();
      const all = await rig.db.list('stock_transfers'), by = po => Object.keys(all).filter(k => all[k].poId === po)[0], A = by(P.stnA), X = by(P.stnB), N = mode + ' rules';
      // REFUSES: the repo's own firestore.rules file is under test, and it does not let the two managers read the counts. With env QC_RIG_REPO_RULES (the FINAL candidate) they read, close and void, so the open-rules expectations hold.
      const REFUSES = mode === 'repo' && !process.env.QC_RIG_REPO_RULES;
      const U = await open('umair', { width: 360 }); await go(U); await fill(U, A, -2);
      await B(U, /^Save count/).click(); ok(N + ', umair: the reason is asked for', /reason of at least 5/.test(await text(U))); await U.fill('#qcsr-why', '2 not in the carton');
      await rig.setOffline(U, true); await B(U, /^Save count/).click(); ok(N + ', umair: offline refused', /No connection/.test(await text(U)) && !(await recs(A)).length); await rig.setOffline(U, false); await U.waitForTimeout(2500);
      await B(U, /^Save count/).dblclick(); await U.waitForFunction(() => /waiting for the QC manager/.test(document.getElementById('qcsr').innerText), null, { timeout: 20000 }).catch(() => {}); let r = await recs(A);
      ok(N + ', umair: a double click saves one count, counted by Umair, and no PIN box', r.length === 1 && r[0].countedBy === 'Umair' && r[0].note === '2 not in the carton' && !await U.locator('.qcs-pin').count(), [r, await text(U)]);
      ok(N + ', umair: no close button', !await B(U, /^Close/).count()); await flat(U, N + ' saved'); await rig.shot(U, 'rc-count-saved-360-' + mode); await U.rig.reload(); await go(U); ok(N + ', umair: after a reload the list shows it', /Received short/.test(await text(U))); await rig.shot(U, 'rc-home-saved-360-' + mode);
      const O = await open('afnan', { width: 1280 }); await go(O); await fill(O, X, 1); await O.fill('#qcsr-why', 'one more in the bag'); await B(O, /^Save count/).click(); ok(N + ', afnan: who counted is asked', /Say who counted/.test(await text(O)) && !(await recs(X)).length);
      await B(O, /^Fawad/).click(); await B(O, /^Save count/).click(); await still(O); await O.waitForTimeout(300); r = await recs(X); ok(N + ', afnan: saved, counted by Fawad', r.length === 1 && r[0].countedBy === 'Fawad', [r, await text(O)]); await rig.shot(O, 'rc-count-saved-1280-' + mode);
      const S = await open('shahmeer', { width: 360, theme: 'dark' }), M = await open('mustafa', { width: 1280 }); let t;
      for (const [p, w] of [[S, 'shahmeer'], [M, 'mustafa']]) {
        await short(p, 'mg-home'); t = (await qtext(p)).replace(/\s+/g, ' '); ok(N + ', ' + w + ': Needs you', REFUSES ? /Arrivals to close Not read/.test(t) && /may not read what Fulfilment counted/.test(t) : /Arrivals to close 2/.test(t), t.slice(0, 700)); await flat(p, N + ' ' + w + ' home'); await rig.shot(p, 'mg-home-arrivals-' + w + '-' + mode);
        await short(p); t = await qtext(p); ok(N + ', ' + w + ': Arrivals to close', REFUSES ? /may not read what Fulfilment counted/.test(t) && !/No arrival to close/.test(t) : t.includes(A) && t.includes(X), t.slice(-900)); await flat(p, N + ' ' + w + ' short'); await rig.shot(p, 'mg-arrivals-' + w + '-' + mode);
      }
      const close = async (p, w, id, why) => { await Q(p, new RegExp('^Close ' + w + ' ' + id)).click(); await D(p, /^Confirm close/).click(); ok(N + ': a reason first', /Write a reason of 5/.test(await p.locator('.qcs-dlg').innerText())); await p.locator('.qcs-dlg textarea').fill(why); await p.locator('.qcs-dlg select').selectOption('lost_in_line'); await flat(p, N + ' close dialog'); await rig.shot(p, 'mg-arrival-dialog-' + mode, { full: false }); await D(p, /^Confirm close/).dblclick(); await still(p); await p.waitForTimeout(900); };
      const C = REFUSES ? O : S; if (REFUSES) await short(C); await close(C, 'short', A, 'searched twice, not here'); let c = vals((await note(A)).recvClose);
      ok(N + ', ' + (REFUSES ? 'afnan' : 'shahmeer') + ': the short arrival is closed once, with reason and cause', c.length === 1 && c[0].by === (REFUSES ? 'afnan' : 'shahmeer') && c[0].cause === 'lost_in_line', [c, await qtext(C)]);
      const V = REFUSES ? O : M; await again(V); ok(N + ': it left the list', !(await qtext(V)).includes(A)); await Q(V, new RegExp('^Count ' + X + ' again')).click(); await V.locator('.qcs-dlg textarea').fill('wrong carton counted'); await D(V, /^Take the count back/).click(); await still(V); await V.waitForTimeout(900); c = vals((await note(X)).recvVoid);
      ok(N + ', ' + (REFUSES ? 'afnan' : 'mustafa') + ': the other count is taken back', c.length === 1 && c[0].reason === 'wrong carton counted', [c, await qtext(V)]);
      await go(U); await U.evaluate(() => _qcsrLoad()); await still(U); await U.waitForTimeout(200); t = await text(U); ok(N + ', umair: closed, and count again', /2 short\. Closed/.test(t) && /Taken back: count again/.test(t), t.slice(0, 900));
      await fill(U, X, 0); ok(N + ', umair: who took it back and why', /wrong carton counted/.test(await text(U))); await B(U, /^Save count/).click(); await still(U); await U.waitForTimeout(300); ok(N + ', umair: counted again, exact, received', /Received: the counts matched/.test(await text(U)) && (await recs(X)).length === 2, await text(U));
      await B(U, /^Back to the list/).click(); await B(U, new RegExp('^Look at ' + A)).click(); ok(N + ', umair: a closed one shows who closed it, nothing to press', /Closed, 2 short/.test(await text(U)) && !await B(U, /^(Count again|Save count|Close)/).count(), await text(U)); await rig.shot(U, 'rc-count-closed-360-' + mode);
      for (const [p, w] of [[U, 'umair'], [O, 'afnan'], [S, 'shahmeer'], [M, 'mustafa']]) { clean(p, N + ', ' + w); await p.rig.ctx.close(); }
    }
    for (const w of [1280, 360]) for (const t of ['light', 'dark']) for (const sc of ['rc-home', 'rc-count']) await rig.mockShot(sc, w, t);
  } catch (e) { ok('the walk ran to the end', false, e.stack); }
  console.log('slowest: ' + JSON.stringify(rig.slowest(4)));
  const bad = out.filter(x => !x[0]); console.log((out.length - bad.length) + ' of ' + out.length + ' pass; rules ' + rig.rules);
  await rig.stop(); process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
