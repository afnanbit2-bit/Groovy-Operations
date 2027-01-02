'use strict';
/* QC flow v1: the manager screens (mg-home, mg-short, mg-bundles, mg-pins) and PO in QC, pressed in a real Chrome against the emulators (screens-rig.js).
   node tests/e2e-qc/screens-walk-manager.js [--rules repo|open]   (the rig's own environment variables apply)
   A pass under 'open' says nothing about the live rules. What the repo rules refuse is checked as a refusal, in words, with nothing written. */
const { start } = require('./screens-rig.js');
const mode = process.argv.indexOf('--rules') > -1 ? process.argv[process.argv.indexOf('--rules') + 1] : 'repo';
(async () => {
  const rig = await start({ rules: mode }); let n = 0, bad = 0; const errs = [];
  const ok = (name, v, more) => { n++; if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + name + (v || more === undefined ? '' : ' :: ' + JSON.stringify(more).slice(0, 500))); return v; };
  const txt = p => p.evaluate(() => document.getElementById('qcs-host').innerText), dlgT = p => p.evaluate(() => { const d = document.querySelector('.qcs-ov .qcs-dlg'); return d ? d.innerText : ''; });
  const go = async (p, id, arg, want) => { await p.evaluate(([i, a]) => qcsGo(i, a), [id, arg || '']); await rig.timed(p, id + ' ' + (arg || ''), async () => {}, () => !document.querySelector('#qcs-host .qcs-skel')); if (want) await p.waitForFunction(w => document.getElementById('qcs-host').innerText.includes(w), want, { timeout: 15000 }); };
  const say = (p, t, ms) => p.waitForFunction(w => document.body.innerText.toLowerCase().includes(w.toLowerCase()), t, { timeout: ms || 15000 }).then(() => true, () => false);
  const btn = (p, name, exact) => p.getByRole('button', { name, exact: exact !== false }).first();
  const inDlg = (p, name) => p.locator('.qcs-dlg').getByRole('button', { name, exact: true });
  const closed = p => p.waitForFunction(() => !document.querySelector('.qcs-ov'), null, { timeout: 15000 }).then(() => true, () => false);
  const bells = async id => { const b = await rig.db.list('hrm_notifications'); return Object.keys(b).filter(k => k.includes('qcclose-' + id + '-')).map(k => b[k].forUser).sort(); };
  const hist = async (id, type) => { const h = await rig.db.list('pos/' + id + '/history'); return Object.values(h).filter(x => x.type === type); };
  const recon = id => rig.db.get('po_qc_recon/' + id);
  const finish = async (p, name) => { const o = await rig.overflow(p); ok(name + ': nothing sticks out sideways', !o.page && !o.items.length, o); const own = p.rig.errors.filter(e => !/40[03].*documents:commit/.test(e));   // a commit the rules refused, or the loser of two at once: the browser logs it, the screen says it
    if (own.length < p.rig.errors.length) console.log('     ' + name + ': commits refused or beaten by another: ' + p.rig.errors.filter(e => /^http 40[03]/.test(e)).length);
    ok(name + ': no page errors', !own.length, own); errs.push(...own); await p.rig.ctx.close(); };
  const V = { shahmeer: { width: 360, theme: 'light' }, mustafa: { width: 1280, theme: 'dark' }, afnan: { width: 1280, theme: 'light' }, haris: { width: 360, theme: 'dark' } };
  const shot = (p, s) => rig.shot(p, 'manager/' + mode + '-' + s, { full: !/dialog/.test(s) });
  const safe = async (name, f) => { try { await f(); } catch (e) { ok(name + ' ran to the end', false, String(e && e.message || e)); } };
  console.log('RULES MODE: ' + rig.rules);
  // SAVES: the QC manager's saves go through: open rules, or the FINAL rules candidate (env QC_RIG_REPO_RULES: a close short / over, a bundle decision and the arrival read are allowed to the QC manager there).
  // Without it, --rules repo runs against the firestore.rules file of this checkout and the refusals below are expected.
  const SAVES = mode === 'open' || !!process.env.QC_RIG_REPO_RULES;

  await safe('QC manager', async () => {
    const p = await rig.pageAs('shahmeer', V.shahmeer);
    await go(p, 'mg-home', '', 'PIN reset or locked'); await p.waitForFunction(() => !/…/.test(document.getElementById('qcs-host').innerText));
    const tiles = await p.locator('.qcs-btnlike').allInnerTexts(); ok('home: the tiles with real figures, the arrivals too', tiles.length === 4 && /5$/.test(tiles[0]) && /3$/.test(tiles[1]) && (SAVES ? /0$/ : /Not read$/).test(tiles[2]) && /2$/.test(tiles[3]), tiles);
    let calls = 0; p.on('request', r => { if (/qc-pin/.test(r.url())) calls++; });
    await p.evaluate(() => { for (let i = 0; i < 5; i++) qcsRepaint(true); }); await p.waitForTimeout(400); ok('home: a repaint does not ask the PIN server', calls === 0, calls);
    await p.locator('.qcs-btnlike').nth(0).click(); ok('tile opens the counts', await say(p, 'Short: goes to the QC manager'));
    { const bt = await txt(p); ok('bell column tells the truth: the QC manager is among those it rings (the ask bell rings Shahmeer), so no "rings no bell on your login" note', /QC manager/.test(bt) && /Operations Manager and owners/.test(bt) && !/rings no bell on your login/.test(bt), bt.slice(0, 400)); }
    await btn(p, 'Close short PO-1105').click(); await shot(p, 'short-dialog-360');
    await inDlg(p, 'Confirm close').click(); ok('short: a reason first', /Write a reason of 5/.test(await dlgT(p)));
    await p.locator('.qcs-dlg textarea').fill('Lost at stitching, looked twice'); await inDlg(p, 'Confirm close').click(); ok('short: then a cause', /Choose a cause/.test(await dlgT(p).then(t => t.replace(/Choose a cause\nCutting/, ''))));
    await p.keyboard.press('Escape'); ok('Escape closes and writes nothing', await closed(p) && (await recon('PO-1105')).status !== 'closed');
    await btn(p, 'Close short PO-1105').click(); ok('what was typed is kept', await p.locator('.qcs-dlg textarea').inputValue() === 'Lost at stitching, looked twice');
    await p.locator('.qcs-dlg select').selectOption('lost_in_line');
    await rig.setOffline(p, true); await inDlg(p, 'Confirm close').click(); ok('offline: refused, kept', await say(p, 'No connection. Nothing was saved')); await rig.setOffline(p, false); await p.waitForTimeout(2500);
    const rev = (await recon('PO-1105')).rev; await inDlg(p, 'Confirm close').dblclick();
    if (SAVES) {
      ok('short: saved', await closed(p)); const r = await recon('PO-1105'); ok('short: closed once, by this login, reason and cause kept', r.status === 'closed' && r.rev === rev + 1 && r.closedBy === 'shahmeer' && r.overrides.length === 1 && r.overrides[0].cause === 'lost_in_line', r);
      ok('short: bells to the others only, once each', JSON.stringify(await bells('PO-1105')) === JSON.stringify(['afnan', 'ammar', 'mustafa']), await bells('PO-1105'));
    } else { ok('short: the repo rules refuse it, in words', await say(p, 'Not saved. Refused by the database rules')); ok('and nothing was written', (await recon('PO-1105')).rev === rev && !(await bells('PO-1105')).length); await shot(p, 'short-dialog-refused'); await p.keyboard.press('Escape'); await closed(p); }
    await go(p, 'mg-short', '', 'PO-1106'); await btn(p, 'Close as Ready PO-1106').click(); ok('exact: no reason asked', await p.locator('.qcs-dlg textarea').count() === 0); await inDlg(p, 'Confirm close').click(); ok('exact: saved', await closed(p));
    ok('exact: closed as Ready, with bells', (await recon('PO-1106')).status === 'closed' && (await bells('PO-1106')).length === 3 && (await hist('PO-1106', 'qc_closed')).length === 1, await bells('PO-1106'));
    await p.rig.reload(); await go(p, 'mg-short', '', 'PO-1103'); ok('after a reload it is gone from the list', !/PO-1106/.test(await txt(p)));
    // bundles: PO-1113 opened on purpose, every bundle nobody counted can be decided
    await go(p, 'mg-bundles', '', 'Bundle 516'); ok('bundles: a short one is voided and counted again, or closed short', !/Not ready yet/.test(await txt(p)) && await btn(p, 'Void bundle 516 of PO-1102 and count it again').count() === 1);
    await btn(p, 'Void bundle 516 of PO-1102 and count it again').click(); ok('void: the other bundles of the lot are named', /Count them again too: B-513, B-514, B-515/.test(await dlgT(p)), await dlgT(p)); await shot(p, 'void-bundle-360'); await p.keyboard.press('Escape'); await closed(p);
    await go(p, 'mg-bundles', 'PO-1113', 'Waiting for your decision'); const ticket = (/Bundle (\d+) · Size (\w+)/.exec(await txt(p)) || [])[1];
    await btn(p, 'Save decision', false).click(); ok('bundle: choose first', /Choose Found, Remake/.test(await txt(p)));
    await btn(p, 'Remake').click(); await btn(p, 'Save decision', false).click(); ok('bundle: then a reason', /Write a reason of 5/.test(await txt(p)));
    await p.locator('#qcs-host input').first().fill('Not in cutting, make it again'); await btn(p, 'Save decision', false).dblclick();
    if (SAVES) { ok('remake: saved and shown', await say(p, 'Remake, waits for the new bundle')); const h = await hist('PO-1113', 'qc_bundle_decision'); ok('remake: one row, one bundle, expected later', h.length === 1 && h[0].data.decision === 'remake' && h[0].data.expected === 'later' && JSON.stringify(h[0].data.bundles) === JSON.stringify([ticket]), h); }
    else { ok('bundle: refused by the repo rules, in words, nothing written', await say(p, 'Refused by the database rules') && !(await hist('PO-1113', 'qc_bundle_decision')).length); await shot(p, 'bundles-refused'); }
    // pins
    await go(p, 'mg-pins', '', 'Usman'); ok('pins: own PIN has no button and says who can', /Shahmeer \(QC manager\)[\s\S]*Operations Manager or an owner resets/.test(await txt(p)) && await btn(p, 'Reset PIN of Shahmeer').count() === 0); ok('pins: nobody else than the roster', !/fawad/i.test(await txt(p)));
    await btn(p, 'Reset PIN of Usman').click(); await p.keyboard.press('Escape'); await closed(p); await btn(p, 'Reset PIN of Usman').click(); await inDlg(p, 'Reset PIN').click(); ok('reset, then straight to the new PIN', await say(p, 'New PIN: Usman'));
    const box = p.locator('.qcs-dlg input'); await box.nth(0).fill('12'); await inDlg(p, 'Save new PIN').click(); ok('pin: length', /4 to 6 digits\./.test(await dlgT(p)));
    await box.nth(0).fill('7391'); await box.nth(1).fill('7392'); await inDlg(p, 'Save new PIN').click(); ok('pin: must match', /not the same/.test(await dlgT(p))); await shot(p, 'pin-dialog-360');
    ok('pin boxes are password boxes, and the PIN is nowhere in the page text', await box.nth(0).getAttribute('type') === 'password' && !(await p.evaluate(() => document.documentElement.innerHTML)).includes('7391'));
    await box.nth(1).fill('7391'); await inDlg(p, 'Save new PIN').click(); ok('pin: saved', await closed(p)); await p.waitForFunction(() => /Usman \(Checker\)\s+Works/.test(document.getElementById('qcs-host').innerText), null, { timeout: 10000 }).catch(() => {}); ok('pin: the list reads Works', /Usman \(Checker\)\s+(PIN\s+)?Works/.test(await txt(p)), await txt(p));
    await btn(p, 'Set a new PIN for Faizan').click(); await p.locator('.qcs-dlg').getByRole('button', { name: 'Cancel' }).click(); ok('pin: cancel saves nothing', await closed(p) && /No PIN yet/.test(await txt(p)));
    // po
    await go(p, 'po', 'PO-1102', 'Lot 1'); ok('po: Void on another login\'s lot too', await btn(p, 'Void Lot 1').count() === 1); ok('po: no lock, reopen or data check', !/Manager and owner only/.test(await txt(p)));
    await btn(p, 'Close the count').click(); ok('po: Close goes to the count, asked or not', await say(p, 'Nobody asked yet') && await btn(p, 'Close short PO-1102').count() === 1);
    await finish(p, 'QC manager');
  });

  await safe('two managers', async () => {
    const a = await rig.pageAs('mustafa', V.mustafa), b = await rig.pageAs('afnan', V.afnan);
    for (const p of [a, b]) { await go(p, 'mg-short', '', 'PO-1107'); await btn(p, 'Close over PO-1107').click(); await p.locator('.qcs-dlg textarea').fill('Two extra found in the trolley'); await p.locator('.qcs-dlg select').selectOption('cutting_miscount'); }
    await shot(a, 'over-dialog-1280'); await Promise.all([inDlg(a, 'Confirm close').click(), inDlg(b, 'Confirm close').click()]); await a.waitForTimeout(4000);
    const r = await recon('PO-1107'); ok('two at once: closed once', r.status === 'closed' && r.overrides.length === 1, r); const d = [await dlgT(a), await dlgT(b)]; ok('two at once: one saved, the other is told', d.filter(Boolean).length === 1 && /closed|changed by someone/i.test(d.filter(Boolean)[0]), d); ok('two at once: one set of bells', (await bells('PO-1107')).length === 3, await bells('PO-1107')); console.log('     the second manager reads: ' + d.filter(Boolean)[0].split('\n').pop());
    for (const p of [a, b]) { await p.keyboard.press('Escape'); await closed(p); }
    // afnan: reopen, lock cut, void, entries
    await go(b, 'po', 'PO-1107', 'Closed on'); await btn(b, 'Reopen').click(); await inDlg(b, 'Reopen PO').click(); ok('reopen: a reason first', /Write a reason of 5/.test(await dlgT(b))); await b.locator('.qcs-dlg textarea').fill('Count it again please'); await inDlg(b, 'Reopen PO').click(); ok('reopen: saved', await closed(b) && (await recon('PO-1107')).status === 'reopened', await dlgT(b));
    await go(b, 'po', 'PO-1101', 'Lock cut'); await btn(b, 'Lock cut').click(); await b.waitForSelector('#phaf-dlg-go'); await shot(b, 'lock-dialog-1280'); await b.keyboard.press('Escape'); await b.waitForFunction(() => !document.querySelector('.phaf-dlg')); ok('lock: Escape writes nothing', !(await recon('PO-1101')));
    await btn(b, 'Lock cut').click(); await b.locator('#phaf-dlg-go').dblclick(); await b.waitForFunction(() => !document.querySelector('.phaf-dlg'), null, { timeout: 15000 }); ok('lock: saved once', ((await recon('PO-1101')) || {}).status === 'locked' && (await hist('PO-1101', 'qc_cut_locked')).length === 1, await recon('PO-1101')); ok('lock: the button is gone', await btn(b, 'Lock cut').count() === 0);
    await go(b, 'po', 'PO-1102', 'Lot 1'); await btn(b, 'Void Lot 1').click(); await b.locator('.qcs-dlg textarea').fill('Wrong PO'); await b.evaluate(() => 0); await inDlg(b, 'Void lot').dblclick(); ok('void lot: saved', await closed(b), await dlgT(b)); const lots = Object.values(await rig.db.list('po_qc_lots')).filter(l => l.poId === 'PO-1102'); ok('void lot: on file, with who and why', lots.length === 1 && lots[0].status === 'void' && lots[0].voidedBy === 'afnan' && lots[0].voidReason === 'Wrong PO', lots); ok('void lot: struck through on the page', await say(b, 'Void: Wrong PO'));
    await go(b, 'po', 'PO-1104'); await b.getByRole('tab', { name: 'Entries' }).click(); await say(b, 'Rework fixed'); const t = await txt(b); ok('entries: rework is named as rework', /Rework fixed: 1 piece of S/.test(t) && /Rework failed, to B-stock: 1 piece of M/.test(t), t); ok('entries: rework offers Undo, not Void', await b.getByRole('button', { name: /^Void: Rework/ }).count() === 0 && await b.getByRole('button', { name: /^Undo: Rework/ }).count() === 2); await shot(b, 'po-entries-1280');
    await b.getByRole('button', { name: /^Void: Sorted 24/ }).first().click(); await b.locator('.qcs-dlg textarea').fill('Sorted wrong'); await inDlg(b, 'Void entry').click(); await b.waitForTimeout(2500); ok('void of a sort that was reworked: refused in words', /nothing was|refused|rework/i.test(await dlgT(b)), await dlgT(b)); console.log('     ' + (await dlgT(b)).split('\n').slice(-2).join(' ')); await b.keyboard.press('Escape'); await closed(b);
    await b.getByRole('button', { name: /^Undo: Rework fixed/ }).click(); await b.locator('.qcs-dlg textarea').fill('It was not fixed'); await inDlg(b, 'Undo rework').click(); const un = await closed(b); console.log('     undo of a rework: ' + (un ? 'saved' : 'refused: ' + (await dlgT(b)).split('\n').slice(-1))); if (mode === 'open') ok('undo: saved and shown', un && await say(b, 'Taken back: It was not fixed')); else if (!un) { await b.keyboard.press('Escape'); await closed(b); }
    await b.getByRole('tab', { name: 'Bundles' }).click(); await say(b, 'Expected'); await b.getByRole('tab', { name: 'History' }).click(); ok('history is read', await say(b, 'Lot received')); await shot(b, 'po-history-1280');
    await btn(b, 'QC data check').click(); ok('data check opens in its own box', await say(b, 'Read-only. This screen compares')); await b.waitForTimeout(2500); await shot(b, 'data-check-dialog'); await b.locator('.qcdc-head button').click(); ok('data check closes', await closed(b));
    // search
    await go(b, 'po', '', 'Find a PO'); await b.fill('#qcspo-q', '513'); ok('search by bundle number', await say(b, 'bundle 513')); await b.fill('#qcspo-q', '1108'); ok('a closed PO is found by its number', await say(b, 'EX Linen Shirt Sky')); await b.fill('#qcspo-q', 'zzz'); ok('nothing found says so', await say(b, 'No PO found'));
    // mustafa decides on a bundle
    if ((await recon('PO-1105')).status !== 'closed') { await go(a, 'mg-bundles', '', 'Waiting for your decision'); await a.locator('#qcs-host input').first().fill('Look in the cutting trolleys'); await btn(a, 'Ask production to look').dblclick(); ok('ask production: saved and shown', await say(a, 'Production is asked to look')); let h = await hist('PO-1105', 'qc_bundle_decision'); ok('ask production: one row', h.length === 1 && h[0].data.decision === 'ask_production' && JSON.stringify(h[0].data.bundles) === '["577"]', h);
      await a.locator('#qcs-host input').first().fill('Found in cutting'); await btn(a, 'Found').click(); await btn(a, 'Save decision', false).click(); ok('found: moves to Decided', await say(a, 'Found, waits for its count')); h = (await hist('PO-1105', 'qc_bundle_decision')).filter(x => x.data.decision === 'found'); ok('found: bundle and size kept', h.length === 1 && JSON.stringify(h[0].data.found) === '[{"id":"577","size":"XL"}]', h); await shot(a, 'bundles-decided-1280');
      await a.rig.reload(); await go(a, 'mg-bundles', '', 'Found, waits for its count'); ok('after a reload it does not ask again', !/Waiting for your decision/.test(await txt(a))); }
    await finish(a, 'Operations Manager'); await finish(b, 'owner');
  });

  await safe('checker', async () => {
    const p = await rig.pageAs('haris', V.haris);
    await go(p, 'mg-short', '', 'not part of your work'); await go(p, 'po', 'PO-1103', 'Lot 1'); ok('checker: no close, lock or reopen', await btn(p, 'Close the count').count() === 0 && !/Manager and owner only/.test(await txt(p))); ok('checker: next step is Sort', await btn(p, 'Sort', false).count() > 0); await shot(p, 'po-checker-360'); await finish(p, 'checker');
  });
  await safe('test login', async () => {
    const p = await rig.pageAs('claude', { width: 360, theme: 'dark' });
    const all = JSON.stringify([await rig.db.list('po_qc_recon'), await rig.db.list('hrm_notifications'), await rig.db.list('pos/PO-1103/history')]);
    await go(p, 'mg-short', '', 'PO-1103'); await btn(p, 'Close as Ready PO-1103').click(); await inDlg(p, 'Confirm close').click(); ok('test login: the save is refused', await say(p, 'This login looks only')); await p.keyboard.press('Escape');
    await go(p, 'mg-pins', '', 'Only a manager sees the PIN list'); await go(p, 'mg-home', '', 'Not read'); ok('test login: an unread figure is not 0', true);
    ok('test login: wrote nothing', all === JSON.stringify([await rig.db.list('po_qc_recon'), await rig.db.list('hrm_notifications'), await rig.db.list('pos/PO-1103/history')])); await finish(p, 'test login');
  });
  // every button of every screen, each on a fresh look: nothing may throw, and no dialog may stay stuck
  await safe('every button', async () => {
    await rig.reseed();
    for (const [u, w, th] of [['afnan', 360, 'dark'], ['shahmeer', 1280, 'light']]) {
      const p = await rig.pageAs(u, { width: w, theme: th }); let pressed = 0;
      for (const [s, a] of [['mg-home', ''], ['mg-short', ''], ['mg-bundles', ''], ['mg-bundles', 'PO-1113'], ['mg-pins', ''], ['po', ''], ['po', 'PO-1101'], ['po', 'PO-1102'], ['po', 'PO-1104'], ['po', 'PO-1108']]) {
        await go(p, s, a); await p.waitForTimeout(500); const count = await p.locator('#qcs-host button').count();
        for (let i = 0; i < count && i < 40; i++) {
          await go(p, s, a); const b = p.locator('#qcs-host button').nth(i); if (!(await b.count()) || !(await b.isEnabled())) continue; await b.click({ timeout: 8000 }); pressed++; await p.waitForTimeout(60);
          const o = await rig.overflow(p); if (o.page) ok('overflow after ' + s + ' ' + a + ' button ' + i, false, o);
          for (let k = 0; k < 3 && await p.evaluate(() => !!document.querySelector('.qcs-ov,.phaf-dlg')); k++) await p.keyboard.press('Escape');
          if (await p.evaluate(() => !!document.querySelector('.qcs-ov,.phaf-dlg'))) ok('a dialog stuck after ' + s + ' ' + a + ' button ' + i, false);
        }
      }
      ok(u + ' ' + w + ': ' + pressed + ' buttons pressed', pressed > 40); await finish(p, 'every button as ' + u);
    }
  });
  console.log('waits over 2 s: ' + JSON.stringify(rig.waits.filter(x => x.ms > 2000)));
  console.log((bad ? 'FAILED ' + bad + ' of ' : 'PASSED ') + n + ', rules ' + rig.rules + ', page errors ' + errs.length);
  await rig.stop(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
