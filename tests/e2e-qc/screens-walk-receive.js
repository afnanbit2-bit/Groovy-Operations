#!/usr/bin/env node
/* tests/e2e-qc/screens-walk-receive.js: Receive from QC and Count the arrival on the fulfilment page, in Chrome against the emulators with made-up data. Not a suite.
     node tests/e2e-qc/screens-walk-receive.js      needs what screens-rig.js needs (QC_RIG_TOOLS, QC_RIG_MOCK, QC_RIG_SHOTS)
   umair: the switch does not know this login yet, so the page gets a rewritten js/qc-v1-write.js (here only). The save has no writer yet: the last part injects a FAKE one
   into the page to see the screens after a save. Neither proves anything about the real app. */
'use strict';
const fs = require('fs'), path = require('path'), { start } = require('./screens-rig.js');
const FAKE = `window.__n=0;window.__rec={counts:[],closes:[],voids:[]};window.qcv1RecvLoad=async()=>Object.assign({ok:true},window.__rec);
window.qcv1RecvCount=async(stn,c,r)=>{window.__n++;await new Promise(z=>setTimeout(z,300));const b=qcfrBuildCount(stn,c,r,session.u,Date.now());if(!b.ok)return{ok:false,error:b.error};window.__rec.counts.push(b.record);return{ok:true};};`;
(async () => {
  const rig = await start({ rules: 'repo' }), out = [], P = rig.pos;
  const ok = (n, yes, more) => { out.push([!!yes, n]); console.log((yes ? 'ok   ' : 'FAIL ') + n + (yes || more === undefined ? '' : '   -> ' + (typeof more === 'string' ? more : JSON.stringify(more)).slice(0, 600))); };
  const open = async (u, x) => {
    const p = await rig.pageAs(u, x);
    if (u === 'umair') {
      const src = fs.readFileSync(path.join(__dirname, '../../js/qc-v1-write.js'), 'utf8').replace('function qcv1On(u){', "function qcv1On(u){if(String(u)==='umair')return true;");
      await p.route('**/js/qc-v1-write.js*', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: src })); await p.rig.reload();
    }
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
      ok(n + ': the booked notes are listed and nothing is called waiting or received', ids.length >= 3 && /Not ready yet/.test(t) && !/Waiting|Received short/.test(t), t.slice(0, 400));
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
        ok(n + ': it says it cannot be saved, and there is no save button', /cannot be saved here yet/.test(await text(p)) && !await B(p, /^Save count/).count());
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

    /* after a save, with the FAKE writer */
    for (const width of [1280, 360]) {
      const p = await open('umair', { width }), n = 'FAKE writer ' + width; await p.evaluate(FAKE); await go(p); ok(n + ': waiting', /Waiting/.test(await text(p)) && !/Not ready yet/.test(await text(p)));
      await B(p, /^Receive STN/).click(); const k = await p.locator('[id^="qcsr-n-"]').count(); for (let i = 0; i < k; i++) await p.locator('[id^="qcsr-n-"]').nth(i).fill('1');
      await B(p, /^Save count/).click(); ok(n + ': the reason is asked for', /reason of at least 5/.test(await text(p))); await p.fill('#qcsr-why', 'rest is not here');
      await rig.setOffline(p, true); await B(p, /^Save count/).click(); ok(n + ': offline refused', /No connection/.test(await text(p)) && await p.evaluate(() => __n) === 0); await rig.setOffline(p, false); await p.waitForTimeout(800);
      await B(p, /^Save count/).dblclick(); await p.waitForFunction(() => /waiting for the QC manager/.test(document.getElementById('qcsr').innerText)); ok(n + ': a double click saves once', await p.evaluate(() => __n) === 1);
      await flat(p, n + ' saved'); await rig.shot(p, 'rc-count-FAKE-saved-' + width); await B(p, /^Back to the list/).click(); ok(n + ': the list shows it', /Received short/.test(await text(p))); await rig.shot(p, 'rc-home-FAKE-saved-' + width); clean(p, n); await p.rig.ctx.close();
    }
    for (const w of [1280, 360]) for (const t of ['light', 'dark']) for (const sc of ['rc-home', 'rc-count']) await rig.mockShot(sc, w, t);
  } catch (e) { ok('the walk ran to the end', false, e.stack); }
  console.log('slowest: ' + JSON.stringify(rig.slowest(4)));
  const bad = out.filter(x => !x[0]); console.log((out.length - bad.length) + ' of ' + out.length + ' pass; rules ' + rig.rules);
  await rig.stop(); process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
