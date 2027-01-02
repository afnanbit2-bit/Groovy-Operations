#!/usr/bin/env node
/* tests/e2e-qc/screens-walk-checker.js: the checker's screens (js/qc-v1-checker.js) walked in real Chrome over tests/e2e-qc/screens-rig.js. Not a suite. Made-up data only.
     node tests/e2e-qc/screens-walk-checker.js [--rules repo] [--only walk|two|press|shots]      env QC_RIG_TOOLS, QC_RIG_MOCK, QC_RIG_SHOTS as in the rig
   Every save is checked in the database. In rules 'open' (the default here) a pass says nothing about firestore.rules. */
'use strict';
const { start } = require('./screens-rig.js');
const arg = f => { const i = process.argv.indexOf(f); return i > -1 ? process.argv[i + 1] : ''; };
const only = arg('--only'), want = x => !only || only === x;
let bad = 0, good = 0;
const ok = (n, c, x) => { if (c) good++; else bad++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '   -> ' + (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 700))); };

(async () => {
  const rig = await start({ rules: arg('--rules') || 'open' }), P = rig.pos;
  console.log('RULES MODE: ' + rig.rules);
  const txt = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  const go = async (p, id, a) => { await p.evaluate(([i, x]) => { if (currentPage !== 'qc-dept') window.showPage('qc-dept'); qcsGo(i, x); }, [id, a || '']); await p.waitForFunction(() => { const h = document.getElementById('qcs-host'); return h && h.innerText.trim() && !/Reading…|Reading the/.test(h.innerText); }, null, { timeout: 20000 }); };
  const btn = (p, re) => p.locator('.qcs button:visible').filter({ hasText: re }).first();
  const tap = async (p, re) => { await btn(p, re).click(); };
  // the PIN box: name first when nobody is known, then the digits on the pad
  const pin = async (p, who, digits, o) => {
    await p.waitForSelector('.qcs-pin');
    const other = p.locator('.qcs-pin .qcs-pinwho button'); if (await other.count() && !new RegExp(who, 'i').test(await p.locator('.qcs-pin').innerText())) await other.click();   // the box remembers the last person
    const n = p.locator('.qcs-pin .qcs-names button', { hasText: new RegExp(who, 'i') }); if (await n.count()) await n.click();
    for (const c of digits || rig.PIN[who]) await p.locator('.qcs-pin [data-qcs-k="' + c + '"]').click();
    await p.locator('.qcs-pin button', { hasText: 'Check PIN' }).click();
    if (!o || !o.stay) await done(p);
  };
  const done = p => p.waitForFunction(() => !_qcs.saving && !document.querySelector('.qcs-pin'), null, { timeout: 30000 });
  const alerts = p => p.evaluate(() => [...document.querySelectorAll('.qcs [role=alert]')].filter(e => e.offsetParent).map(e => e.innerText.trim()).filter(Boolean).join(' | '));
  const answers = async (p, no) => { for (const n of [2, 3, 4, 5, 6, 8]) await p.locator('[aria-label="Check ' + n + '"] button').nth((no || []).includes(n) ? 1 : 0).click(); };
  const sheet = async (p, n, no) => { await p.fill('#qcsck-n', String(n)); await answers(p, no); await p.fill('#qcsck-ms-0', '20'); await p.fill('#qcsck-ma-0', '20.5'); };
  const live = async po => Object.values(await rig.db.list('po_qc_lots')).filter(l => l.poId === po && l.status === 'live');
  const tickets = async po => Object.values(await rig.db.list('bundles')).filter(b => b.poId === po).sort((a, b) => a.bundleNumber - b.bundleNumber);
  // a wrong PIN is answered with 401 by the PIN function: this walk types one on purpose
  // race: the slower of two saves of one PO is turned back by the database as 400 (contention) or, when the rules judge the commit against the PO as it is NOW (po_qc_entries: qcEntryCount + 1), as 403; the app tries it again (js/production.js _qcAgain) and the test below still proves ONE count
  const clean = (p, n, race) => { const e = p.rig.errors.filter(x => !/401.*qc-pin/.test(x) && !(race && /40[03].*documents:commit/.test(x))); ok(n + ': no page errors', !e.length, e.slice(0, 3)); ok(n + ': no browser dialogs', !p.rig.dialogs.length, p.rig.dialogs); };
  const fits = async (p, n) => { const o = await rig.overflow(p); ok(n + ': no sideways overflow', !o.page && !o.items.length, o); };

  if (want('walk')) for (const [login, width, theme] of [['qcteam', 1280, 'light'], ['qcteam', 360, 'dark'], ['haris', 360, 'light'], ['haris', 1280, 'dark']]) {
    await rig.reseed(); const T = login + ' ' + width + ' ' + theme, p = await rig.pageAs(login, { width, theme }), W = (n, f, r) => rig.timed(p, T + ': ' + n, f, r);
    console.log('\n== ' + T);
    await W('open home', () => go(p, 'ck-home')); ok(T + ' home', /Waiting to be counted/.test(await txt(p)) && /PO-1102/.test(await txt(p)));
    await fits(p, T + ' home');
    const tk = await tickets(P.notStarted), b = tk[0];
    await go(p, 'ck-recv', P.notStarted); await tap(p, /^Start receiving/); await W('start receiving', () => pin(p, 'haris'));
    ok(T + ' started in the database', typeof (await rig.db.get('pos/' + P.notStarted)).qcStartedAt === 'number', await alerts(p));
    await btn(p, /^Open/).click(); await p.waitForSelector('#qcsck-n'); ok(T + ' the count is empty', await p.inputValue('#qcsck-n') === '');
    await sheet(p, b.units); await fits(p, T + ' count form');
    await tap(p, /^Save bundle/); await p.waitForSelector('.qcs-pin'); await p.keyboard.press('Escape'); ok(T + ' cancel: nothing saved, typing kept', (await live(P.notStarted)).length === 0 && await p.inputValue('#qcsck-n') === String(b.units));
    await rig.setOffline(p, true); await tap(p, /^Save bundle/); await p.waitForTimeout(300); ok(T + ' offline is refused in words', /No connection\. Nothing was saved/.test(await alerts(p)) && !(await p.locator('.qcs-pin').count()), await alerts(p)); await rig.setOffline(p, false);
    await btn(p, /^Save bundle/).dblclick(); await pin(p, 'haris', '0000', { stay: true }); await p.waitForFunction(() => /Wrong PIN/.test(document.querySelector('.qcs-pin').innerText)); ok(T + ' wrong PIN saves nothing', (await live(P.notStarted)).length === 0);
    await W('save a bundle (PIN and count)', () => pin(p, 'haris'));
    let l = await live(P.notStarted); ok(T + ' one lot with its checks, by the person', l.length === 1 && l[0].total === b.units && /Haris/.test(l[0].byName) && /^1{8}$/.test(l[0].bundles[0].k), [l, await alerts(p)]);
    ok(T + ' the next bundle is offered', await btn(p, /^Next bundle/).count() === 1, await txt(p));
    await p.rig.reload(); await p.waitForFunction(() => /Counted: 12 pieces/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {}); ok(T + ' a reload comes back to the count', /Counted: 12 pieces/.test(await txt(p)), (await txt(p)).slice(0, 400));
    await tap(p, /^Next bundle/); await sheet(p, tk[1].units - 1, [4]); await p.fill('#qcsck-note-stitching', 'open seam'); await p.locator('.qcs select:visible').first().selectOption('stitching');
    await tap(p, /^Save bundle/); await pin(p, 'haris'); l = (await live(P.notStarted)).find(x => x.total === 11); ok(T + ' short with a fault', !!l && l.bundles[0].f === 'stitching' && /Stopped: count wrong, 11 of 12/.test(await txt(p)), [l, await alerts(p)]);
    await tap(p, /^Void this count and recount/); await p.locator('.qcs-dlg input').fill('counted only part'); await p.locator('.qcs-dlg button', { hasText: /^Void this count/ }).click(); await pin(p, 'haris');
    ok(T + ' void, then from zero', (await live(P.notStarted)).length === 1 && await p.waitForSelector('#qcsck-n', { timeout: 5000 }).then(() => p.inputValue('#qcsck-n')) === '', await alerts(p));
    await go(p, 'ck-recv', P.notStarted); await fits(p, T + ' bundles in');
    await p.selectOption('#qcsck-sz-size', tk[2].size); await p.fill('#qcsck-sz-n', '24'); await p.fill('#qcsck-sz-nos', 'B-' + tk[2].bundleNumber + ', B-' + tk[3].bundleNumber); await tap(p, /^Save lot by size/); await pin(p, 'haris');
    ok(T + ' lot by size with two bundles', (await live(P.notStarted)).some(x => x.total === 24 && x.bundles.length === 2), await alerts(p));
    await tap(p, /^Ask the QC manager to close/); await pin(p, 'haris'); ok(T + ' asked', ((await rig.db.get('pos/' + P.notStarted)).qcAsk || {}).recv === 36 && /The QC manager is asked/.test(await txt(p)), await alerts(p));

    if (login === 'qcteam') {   // a bundle whose ticket was lost: the QC manager's PIN only
      await go(p, 'ck-recv', P.notStarted); await p.selectOption('#qcsck-sz-size', tk[2].size); await p.fill('#qcsck-sz-n', '3'); await p.fill('#qcsck-sz-nos', 'X77'); await p.locator('.qcs button', { hasText: /^Ticket lost/ }).click(); await p.fill('#qcsck-sz-why', 'torn off in washing'); await fits(p, T + ' lost ticket');
      await tap(p, /^Save lot by size/); await pin(p, 'haris'); ok(T + ' a lost ticket refuses a checker', /Only the QC manager/.test(await alerts(p)) && (await live(P.notStarted)).length === 2, await alerts(p));
      await tap(p, /^Save lot by size/); await p.waitForSelector('.qcs-pin'); await pin(p, 'shahmeer'); ok(T + ' and takes the QC manager', (await live(P.notStarted)).some(x => x.total === 3 && /Shahmeer/.test(x.byName)), await alerts(p));
      // two pieces more than the ticket, and a count taken back with the QC manager's PIN
      const at = P.notStarted + '/' + tk[4].bundleNumber, n = tk[4].units + 2, of = async () => (await live(P.notStarted)).filter(x => x.bundles[0].id === String(tk[4].bundleNumber));
      await go(p, 'ck-bundle', at); await sheet(p, n); await p.fill('#qcsck-xwhy', 'two more in the bag'); await fits(p, T + ' extra pieces'); await rig.shot(p, 'ck-extra-' + T.replace(/\W+/g, '-'));
      await tap(p, /^Save bundle/); await pin(p, 'haris'); ok(T + ' extra pieces refuse a checker', /Only the QC manager can record extra pieces/.test(await alerts(p)) && !(await of()).length, await alerts(p));
      await tap(p, /^Save bundle/); await pin(p, 'shahmeer'); ok(T + ' and take the QC manager, with the reason', (await of()).some(x => x.total === n && x.bundles[0].xs === 1 && x.bundles[0].xr === 'two more in the bag'), await alerts(p));
    }

    await go(p, 'ck-sort', P.readyToSort); const M = p.locator('.qcs-card', { hasText: 'Save sort · size M' });
    await M.locator('button', { hasText: 'Some pieces go another way' }).click(); await p.fill('#qcsck-g-M-1', '5');
    await M.locator('.qcs-seg3').nth(0).locator('button', { hasText: 'Passed' }).click(); await M.locator('.qcs-seg3').nth(1).locator('button', { hasText: 'Rework' }).click();
    await M.locator('select').nth(0).selectOption('other'); await M.locator('.qcs-ofault input').fill('loose button'); await M.locator('select').nth(1).selectOption('rafu'); await fits(p, T + ' sort');
    await M.locator('button', { hasText: /^Save sort/ }).dblclick(); await W('save a sort', () => pin(p, 'haris'));
    let dsp = (await rig.db.get('pos/' + P.readyToSort)).qcDispositions || []; ok(T + ' sorted 60 and 5 once', JSON.stringify(dsp.map(r => [r.size, r.kind, r.qty, r.faultText || ''])) === JSON.stringify([['M', 'passed', 60, ''], ['M', 'rafu', 5, 'loose button']]), [dsp, await alerts(p)]);
    ok(T + ' size M leaves the list', await p.waitForFunction(() => !/Save sort · size M/.test(document.body.innerText), null, { timeout: 6000 }).then(() => true, () => false));

    await go(p, 'ck-rework', P.readyToSort); await p.fill('#qcsck-rw-M-rafu', '3'); await tap(p, /^Fixed/); await pin(p, 'haris');
    await p.waitForFunction(() => /2 pieces · Rafu/.test(document.body.innerText), null, { timeout: 8000 }).catch(() => {});
    await p.fill('#qcsck-rw-M-rafu', '1'); await tap(p, /^Failed/); await p.locator('.qcs-dlg select').selectOption('fabric'); await p.locator('.qcs-dlg button', { hasText: /^Save 1 as failed/ }).click(); await W('save a failed piece', () => pin(p, 'haris'));
    dsp = (await rig.db.get('pos/' + P.readyToSort)).qcDispositions; ok(T + ' fixed 3, failed 1', JSON.stringify(dsp.slice(2).map(r => [r.kind, r.qty])) === JSON.stringify([['rework_to_barcode', 3], ['rework_to_bstock', 1]]), [dsp.slice(2), await alerts(p)]);
    await p.locator('button[aria-label^="Undo Size M · 1 piece"]').click({ timeout: 8000 }); await p.locator('.qcs-dlg input').fill('wrong piece'); await p.locator('.qcs-dlg button', { hasText: /^Undo this result/ }).click(); await pin(p, 'haris');
    ok(T + ' undone', (await rig.db.get('pos/' + P.readyToSort)).qcDispositions.filter(r => r.qty < 0).length === 1, await alerts(p)); await p.waitForTimeout(400); await fits(p, T + ' rework');
    clean(p, T); await p.rig.ctx.close();
  }

  if (want('two')) {
    console.log('\n== two people, one bundle'); await rig.reseed();
    const a = await rig.pageAs('qcteam', { width: 1280 }), c = await rig.pageAs('haris', { width: 360 }), b = (await tickets(P.halfCounted))[4];
    for (const p of [a, c]) { await go(p, 'ck-bundle', P.halfCounted + '/' + b.bundleNumber); await sheet(p, b.units); await tap(p, /^Save bundle/); await p.waitForSelector('.qcs-pin'); }
    await Promise.all([pin(a, 'rida'), pin(c, 'haris')]);
    ok('both pressed at once: one count', (await live(P.halfCounted)).filter(l => l.bundles.some(x => x.id === String(b.bundleNumber))).length === 1, [await alerts(a), await alerts(c)]);
    await a.waitForTimeout(1500); const t = [await txt(a), await txt(c)]; ok('both pages show the bundle as counted', t.every(x => /Counted: 12 pieces/.test(x)), t.map(x => x.slice(200, 600)));
    clean(a, 'two a', true); clean(c, 'two b', true);   // the slower of two saves is turned back by the database (400) and judged again: that is the point of it
    await a.rig.ctx.close(); await c.rig.ctx.close();
  }

  if (want('press')) for (const [login, width, theme] of [['qcteam', 360, 'light'], ['haris', 1280, 'dark'], ['claude', 1280, 'light'], ['claude', 360, 'dark']]) {
    await rig.reseed(); const T = 'press ' + login + ' ' + width, p = await rig.pageAs(login, { width, theme }), b = (await tickets(P.halfCounted))[4]; let n = 0; const before = JSON.stringify([await rig.db.list('pos'), await rig.db.list('po_qc_lots'), await rig.db.list('po_qc_entries')]);
    for (const [s, a] of [['ck-home'], ['ck-recv'], ['ck-recv', P.halfCounted], ['ck-recv', P.notStarted], ['ck-recv', P.askedShort], ['ck-recv', P.longName], ['ck-recv', P.manyBundles], ['ck-bundle'], ['ck-bundle', P.halfCounted + '/' + b.bundleNumber], ['ck-bundle', P.halfCounted + '/' + (b.bundleNumber - 1)], ['ck-bundle', P.halfCounted + '/X1'], ['ck-sort'], ['ck-sort', P.readyToSort], ['ck-sort', P.closed], ['ck-rework'], ['ck-rework', P.inRework], ['ck-rework', P.closed]]) {
      await go(p, s, a); await fits(p, T + ' ' + s + ' ' + (a || ''));
      const sel = '#qcs-host button', max = Math.min(await p.locator(sel).count(), 40);
      for (let i = 0; i < max; i++) {   // each button from a fresh draw; a PIN box or dialog it opens is closed again, so nothing is saved
        await p.evaluate(() => { _qcs.drafts = {}; }); await go(p, s, a); const q = p.locator(sel).nth(i); if (!(await q.count()) || !(await q.isVisible()) || await q.isDisabled()) continue;
        await q.click(); n++; await p.waitForTimeout(25);
        for (let k = 0; k < 2 && await p.locator('.qcs-pin, .qcs-ov').count(); k++) await p.keyboard.press('Escape');
        const t = await p.evaluate(() => document.getElementById('qcs-host').innerText.trim().length); if (t < 20) ok(T + ' ' + s + ' button ' + i + ' left a blank screen', false);
      }
    }
    ok(T + ': ' + n + ' buttons pressed, nothing saved', before === JSON.stringify([await rig.db.list('pos'), await rig.db.list('po_qc_lots'), await rig.db.list('po_qc_entries')]));
    clean(p, T); await p.rig.ctx.close();
  }

  if (want('shots')) { await rig.reseed(); const b = (await tickets(P.halfCounted))[4];
    for (const [w, th] of [[1280, 'light'], [360, 'light'], [1280, 'dark'], [360, 'dark']]) { const p = await rig.pageAs('qcteam', { width: w, theme: th });
      for (const [s, a] of [['ck-home'], ['ck-recv', P.halfCounted], ['ck-bundle', P.halfCounted + '/' + b.bundleNumber], ['ck-sort', P.readyToSort], ['ck-rework', P.inRework]]) {
        await go(p, s, a); await p.waitForTimeout(300); console.log(await rig.shot(p, 'checker/' + s + '-' + w + '-' + th)); await rig.mockShot(s, w, th, { name: 'checker/' + s + '-' + w + '-' + th + '-design' }).catch(e => console.log('no design shot: ' + e.message)); }
      clean(p, 'shots ' + w + ' ' + th); await p.rig.ctx.close(); } }

  console.log('\nwaits over 2 s: ' + (JSON.stringify(rig.waits.filter(w => w.ms > 2000)) || 'none')); console.log('slowest: ' + JSON.stringify(rig.slowest(5)));
  await rig.stop(); console.log('RULES MODE: ' + rig.rules + '   ' + good + ' ok, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
