#!/usr/bin/env node
/* tests/e2e-qc/screens-walk-lost.js: the answer of a save gets lost, in real Chrome over tests/e2e-qc/screens-rig.js. Not a suite. Made-up data only.
     node tests/e2e-qc/screens-walk-lost.js [--rules repo]      env QC_RIG_TOOLS as in the rig
   The commit is let through to the database, then the network is cut before its reply arrives. Expected every time: "It is not known if this was saved", a locked save,
   and after the network is back "Check again" finds the one record. In rules 'open' (the default here) a pass says nothing about firestore.rules. */
'use strict';
const { start } = require('./screens-rig.js');
let bad = 0, good = 0;
const ok = (n, c, x) => { if (c) good++; else bad++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '   -> ' + (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 900))); };
(async () => {
  const rig = await start({ rules: process.argv.includes('repo') ? 'repo' : 'open' }), P = rig.pos;
  console.log('RULES MODE: ' + rig.rules);
  const txt = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  const go = async (p, id, a) => { await p.evaluate(([i, x]) => { if (currentPage !== 'qc-dept') window.showPage('qc-dept'); qcsGo(i, x); }, [id, a || '']); await p.waitForFunction(i => qcsHere(i) && !/Reading/.test(document.getElementById('qcs-host').innerText), id, { timeout: 20000 }); };
  const B = (p, re) => p.locator('.qcs button:visible').filter({ hasText: re }).first();
  const pin = async (p, who) => {
    await p.waitForSelector('.qcs-pin'); const n = p.locator('.qcs-pin .qcs-names button', { hasText: new RegExp(who, 'i') }); if (await n.count()) await n.click();
    await p.keyboard.type(rig.PIN[who]); await p.locator('.qcs-pin button', { hasText: 'Check PIN' }).click();
  };
  const po = id => rig.db.get('pos/' + id), rows = async (id, k) => ((await po(id))[k] || []);
  const count = async c => Object.keys(await rig.db.list(c)).length;
  // cut: the next commit (a transaction's commit, or a write on the open stream) reaches the database; its reply does not reach the page
  const cut = async p => {
    const st = { n: 0 };
    await p.route(u => /documents:commit|\/Write\/channel/.test(u.href), async r => {
      const q = r.request(), write = /documents:commit/.test(q.url()) || (q.method() === 'POST' && /writes/.test(decodeURIComponent(q.postData() || '')) && /update|transform|delete/.test(decodeURIComponent(q.postData() || '')));
      if (!write || st.n) { await r.continue().catch(() => {}); return; }
      st.n++; await p.evaluate(() => { window.__cut = true; }).catch(() => {});
      const res = await fetch(q.url(), { method: 'POST', headers: Object.fromEntries(Object.entries(q.headers()).filter(([k]) => !/^(host|content-length|connection)$/i.test(k))), body: q.postData() }); st.status = res.status;
      await rig.setOffline(p, true); await r.abort().catch(() => {});
    });
    return st;
  };
  // one save: press(p) ends with the PIN typed; same() counts its records in the database
  const lost = async (name, login, x, press, same) => {
    await rig.reseed(); const p = await rig.pageAs(login, x); p.setDefaultTimeout(20000);
    try {
      const before = await same(), st = await (async () => { const s = { v: null }; await press(p, async () => { s.v = await cut(p); }); return s.v; })();
      await p.waitForFunction(() => /It is not known if this was saved/.test(document.body.innerText), null, { timeout: 60000 }).catch(() => {});
      const t = await txt(p); ok(name + ': not known, in words', /It is not known if this was saved/.test(t) && !/Not saved/.test(t), t.slice(-900)); ok(name + ': the database has it once', st.n === 1 && await same() === before + 1, [st, before, await same()]);
      await p.waitForFunction(() => !_qcs.saving, null, { timeout: 60000 }); ok(name + ': the page is not frozen, Check again is there', await B(p, /^Check again/).count() === 1);
      await p.unroute(() => true).catch(() => {}); await p.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
      await rig.setOffline(p, false); await p.waitForTimeout(1500);
      if (/It is not known/.test(await txt(p))) await B(p, /^Check again/).click().catch(() => {});
      await p.waitForFunction(() => !_qcs.saving && !/It is not known if this was saved/.test(document.body.innerText), null, { timeout: 40000 }).catch(() => {});
      const e = await txt(p); ok(name + ': found, no second save', !/It is not known|Not saved/.test(e) && await same() === before + 1, [await same(), e.slice(-700)]);
    } catch (e) { ok(name + ': ran to the end', false, e.stack); }
    ok(name + ': no script error, no browser dialog', !p.rig.errors.filter(e => /pageerror/.test(e)).length && !p.rig.dialogs.length, [p.rig.errors.slice(0, 3), p.rig.dialogs]);
    await p.rig.ctx.close();
  };
  const phone = { width: 360 }, desk = { width: 1280 }, who = { haris: 'haris', qcteam: 'rida' };
  await lost('lot', 'haris', phone, async (p, arm) => {
    const b = Object.values(await rig.db.list('bundles')).filter(x => x.poId === P.halfCounted).sort((a, c) => a.bundleNumber - c.bundleNumber)[4];
    await go(p, 'ck-bundle', P.halfCounted + '/' + b.bundleNumber); await p.fill('#qcsck-n', String(b.units)); for (const n of [2, 3, 4, 5, 6, 8]) await p.locator('[aria-label="Check ' + n + '"] button').nth(0).click();
    await p.fill('#qcsck-ms-0', '20'); await p.fill('#qcsck-ma-0', '20'); await B(p, /^Save bundle/).click(); await arm(); await pin(p, 'haris');
  }, () => count('po_qc_lots'));
  await lost('sort', 'qcteam', desk, async (p, arm) => {
    await go(p, 'ck-sort', P.readyToSort); const M = p.locator('.qcs-card', { hasText: 'Save sort · size M' });
    await M.locator('.qcs-seg3').nth(0).locator('button', { hasText: 'Passed' }).click(); await M.locator('button', { hasText: /^Save sort/ }).click(); await arm(); await pin(p, who.qcteam);
  }, async () => (await rows(P.readyToSort, 'qcDispositions')).length);
  await lost('rework', 'haris', phone, async (p, arm) => {
    await go(p, 'ck-rework', P.inRework); await p.locator('input[id^="qcsck-rw-"]').first().fill('1'); await B(p, /^Fixed/).click(); await arm(); await pin(p, 'haris');
  }, async () => (await rows(P.inRework, 'qcDispositions')).length);
  await lost('STN', 'packing', desk, async (p, arm) => {
    await go(p, 'pk-stn', P.readyForStn); await p.getByLabel('Size M in this note').fill('10'); await B(p, /Book stock transfer/).click(); await arm(); await pin(p, 'basit');
  }, async () => new Set((await rows(P.readyForStn, 'stockTransfers')).map(e => e.transferId)).size);
  await lost('box', 'packing', desk, async (p, arm) => {
    await go(p, 'pk-bstock'); await p.getByRole('button', { name: new RegExp('Box ' + P.bstock + ' size L') }).last().click(); const d = p.locator('.qcs-dlg');
    await d.getByLabel('Pieces into the carton').last().fill('4'); await d.locator('select').selectOption('__new__'); await d.getByRole('button', { name: 'Box', exact: true }).click(); await arm(); await pin(p, 'basit');
  }, () => count('bstock_items'));
  await lost('older receipt', 'qcteam', desk, async (p, arm) => {
    await go(p, 'older'); await p.getByLabel('Receive now ' + P.olderA + ' M').fill('3'); await p.locator('.qcs-card', { hasText: P.olderA }).getByRole('button', { name: /Record receipt/ }).click(); await arm(); await pin(p, 'rida');
  }, async () => (await rows(P.olderA, 'packingReceipts')).length);
  await rig.stop(); console.log('RULES MODE: ' + rig.rules + '   ' + good + ' ok, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
