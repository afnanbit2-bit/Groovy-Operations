#!/usr/bin/env node
'use strict';
/* dev/emulator/library-trims-screen.js: the browser test of the new-look Product Library Trims tab (kit screen 'LibraryTrims'), against the Firebase emulator with made-up
   products and every outside request blocked (dev/emulator/isolation.js). Needs the kit built (cd ui-kit && npm run build) and the emulator running.
     EMU_FS_PORT=8282 EMU_AUTH_PORT=9299 node dev/emulator/library-trims-screen.js [--shots DIR] [--results FILE] [--only 360-light]
   As the fake trims person (raees, a USER_DEFS login): today's tab is read first (flag off), then the kit tab must say the same (rows, order, count line, Trim items);
   the filters, the sheet (empty, two items, by size), a save that fails (offline) and is retried, and today's tab again with the flag off.
   The buttons call today's own functions, so this run DOES write trims: to the EMULATOR only. */
const serve = require('./serve'), startOn = serve.start;
serve.start = p => startOn(p || Number(process.env.EMU_WEB_PORT) || 8000);   // EMU_WEB_PORT: another run may hold 8000 (kit-lib asks for a free port with 0, serve.js turns that into 8000)
const kitlib = require('./kit-lib');
const T = kitlib.create({ shots: '/mnt/project-files/notes/library-trims-kit', results: '/mnt/project-files/notes/library-trims-kit/results.md' });
const { step, expect, flagOn, flagOff, shot, login, themeOf, L } = T;
const K = '[data-testid=kit-library-trims]';
const NOW = Date.now();
const iso = n => new Date(NOW - n * 60000).toISOString();

async function seed() {
  await T.authUser('raees@groovy.op', 'Raees');
  const names = ['Fake Cloud Tee', 'Fake Harbour Shirt', 'Fake Moss Hoodie', 'Fake Dune Jacket', 'Fake Ember Tee', 'Fake Orbit Polo', 'Fake Pine Shirt', 'Fake Quartz Hoodie', 'Fake River Tee', 'Fake Slate Jacket', 'Fake Tide Polo', 'Fake Umber Shirt'];
  const jobs = [], arts = {}, shop = {};
  names.forEach((n, i) => {
    const code = 'GP' + String(101 + i);
    arts[code] = { code, name: n, active: true, updatedAt: iso(500), fake: true };
    const v = z => ({ variant_id: String(i * 10 + z.length), product_id: String(1000 + i), sku: code + '-' + z, barcode: '8' + String(1000000 + i * 10 + z.length), price: 2490 });
    shop[code] = { status: 'active', size_axis: 'alpha', image_url: '', product_titles: [n], sizes_seen: ['S', 'M', 'L'], variants: { S: v('S'), M: v('M'), L: v('L') }, fake: true };
  });
  Object.keys(arts).forEach(c => { jobs.push(T.put('articles', c, arts[c])); jobs.push(T.put('shopify_articles', c, shop[c])); });
  const it = (c, n, q, p) => ({ itemCode: c, itemName: n, qtyPerPiece: q, pricePerUnit: p });
  const T0 = (id, code, name, items, extra) => jobs.push(T.put('trim_templates', id, Object.assign({ productCode: code, productName: name, items, log: [{ at: iso(900), by: 'raees', f: 'trims', from: 'empty', to: 'saved' }], updatedAt: NOW - 1000, updatedBy: 'Raees', fake: true }, extra || {})));
  T0('t1', 'GP101', names[0], [it('L1', 'Main label', 1, 5), it('B1', 'Button', 2, 3)]);
  T0('t2', 'GP102', names[1], [it('B1', 'Button', 6, 3), { itemCode: 'Z1', itemName: 'Zip', qtyPerPiece: 1, pricePerUnit: 40, bySize: { L: { qtyPerPiece: 2 } } }]);
  T0('t3', 'GP103', names[2], [it('L1', 'Main label', 1, 5)]);
  T0('t4', 'GP104', 'Another Name Entirely', [it('L1', 'Main label', 1, 5)]);   // saved for another product that uses the same code
  T0('t5', 'GP105', names[4], [it('L2', 'Care label', 1, 2)]);
  T0('t6', 'GP106', names[5], [it('B1', 'Button', 4, 3), it('L1', 'Main label', 1, 5)]);
  [['L1', 'Main label'], ['L2', 'Care label'], ['B1', 'Button'], ['Z1', 'Zip'], ['H1', 'Hang tag'], ['P1', 'Poly bag']].forEach(([c, n], i) => jobs.push(T.put('store_items', c, { code: c, name: n, unit: 'pcs', balance: 120 + i * 40, fake: true })));
  jobs.push(T.put('shopify_article_summary', 'all', { articles: names.map((n, i) => ({ code: 'GP' + String(101 + i), t: n, c: 'Fake', u28: 100 - i * 5 })), fake: true }));
  await T.putAll(jobs);
  return '12 made-up products, 6 with trims lists, 6 Store items';
}

const oldState = page => page.evaluate(() => {
  const b = document.getElementById('plib-body');
  return { ids: [...b.querySelectorAll('a.plib-who')].map(a => (/\/p\/([^/]+)\/trims/.exec(a.getAttribute('href')) || [])[1]), count: (b.querySelector('[role=status]') || {}).textContent, side: [...b.querySelectorAll('aside li')].map(l => l.querySelector('b').textContent + '|' + l.querySelector('span').textContent) };
});
const kitState = page => page.evaluate(() => {
  const r = document.querySelector('[data-testid=kit-library-trims]');
  return { ids: [...r.querySelectorAll('[data-testid=trims-row]')].map(a => a.dataset.id), count: r.querySelector('[data-testid=trims-count]').textContent, side: [...r.querySelectorAll('[data-testid=trims-items] li')].map(l => l.querySelector('b').textContent + '|' + l.lastElementChild.textContent) };
});
const openTab = async (page, hash, ready) => { await page.evaluate(h => { location.hash = h; }, hash); await page.waitForSelector(ready, { timeout: 15000 }); await page.waitForTimeout(300); };
const sheet = '[data-slot=sheet-content]';

async function run(w, vp, theme) {
  const { page } = w; const tag = vp + '-' + theme; L.cur = { screen: 'library-trims', vp, theme, w };
  await step('T1.1 sign in as the fake trims person', () => login(w, 'raees'));
  await step('T1.2 theme is ' + theme, async () => expect((await themeOf(page)) === theme, 'html data-theme is ' + await themeOf(page)));
  const old = {};
  await step('T1.3 today\'s Trims tab (flag off): read rows, count line and Trim items for each filter', async () => {
    await openTab(page, '#library/trims', '#plib-body a.plib-who');
    old.all = await oldState(page);
    for (const [k, h] of [['no', '#library/trims?show=no'], ['size', '#library/trims?show=size'], ['item', '#library/trims/L1']]) { await openTab(page, h, '#plib-body .plib-tt'); old[k] = await oldState(page); }
    expect(old.all.ids.length === 12, 'rows ' + old.all.ids.length);
    return old.all.count;
  });
  await shot(w, 'old-tab-' + tag);
  await flagOn(page, 'raees');
  await step('T1.4 kit Trims tab: same rows, order, count line and Trim items as today\'s tab', async () => {
    await openTab(page, '#library/trims', K);
    const k = await kitState(page);
    expect(JSON.stringify(k.ids) === JSON.stringify(old.all.ids.slice(0, 30)), 'ids kit ' + k.ids + ' old ' + old.all.ids);
    expect(k.count === old.all.count, 'count kit "' + k.count + '" old "' + old.all.count + '"');
    expect(JSON.stringify(k.side.map(s => s.split('|')[0])) === JSON.stringify(old.all.side.map(s => s.split('|')[0])), 'items kit ' + k.side + ' old ' + old.all.side);
    return k.count;
  });
  await shot(w, 'list-' + tag);
  await step('T1.5 each filter says what today\'s tab said', async () => {
    for (const [k, label] of [['no', 'No trims yet'], ['size', 'Trims by size']]) {
      await page.click(K + ' button:has-text("' + label + '")'); await page.waitForTimeout(400);
      const s = await kitState(page); expect(JSON.stringify(s.ids) === JSON.stringify(old[k].ids) && s.count === old[k].count, k + ' kit ' + s.ids + ' | ' + s.count + ' old ' + old[k].ids + ' | ' + old[k].count);
      await shot(w, 'filter-' + k + '-' + tag);
    }
    await page.click(K + ' button:has-text("All products")'); await page.waitForTimeout(300);
    await page.click(K + ' [data-testid=trims-items] button:has-text("Main label")'); await page.waitForTimeout(400);
    const s = await kitState(page); expect(JSON.stringify(s.ids) === JSON.stringify(old.item.ids), 'item kit ' + s.ids + ' old ' + old.item.ids);
    await shot(w, 'filter-item-' + tag);
    await page.click(K + ' [data-testid=trims-items] button:has-text("Main label")'); await page.waitForTimeout(300);
  });
  await step('T1.6 a row opens the sheet; an empty product shows "No trims yet." and Save is off', async () => {
    const id = 'GP107';
    await page.click(K + ' [data-testid=trims-row][data-id=' + id + ']');
    await page.waitForSelector(sheet, { timeout: 8000 }); await page.waitForTimeout(400);
    const t = await page.locator(sheet).innerText();
    expect(/No trims yet\./.test(t) && /Add a trim/.test(t), 'sheet text: ' + t.slice(0, 200));
    expect(await page.getByRole('button', { name: 'Save trims' }).isDisabled(), 'Save is on with nothing typed');
    await shot(w, 'sheet-empty-' + tag);
  });
  await step('T1.7 add two trims: a Store item typed, a count and a price', async () => {
    await page.getByRole('button', { name: 'Add a trim' }).click();
    await page.getByLabel('Store item, line 1').fill('L1 Main label');
    await page.getByRole('button', { name: 'Add a trim' }).click();
    await page.getByLabel('Store item, line 2').fill('B1');
    await page.getByLabel(/Button for one piece|for one piece/).nth(1).fill('2');
    await page.waitForTimeout(300);
    const v = await page.evaluate(() => [...document.querySelectorAll('[data-slot=sheet-content] input')].map(i => i.value));
    expect(v.includes('5') && v.includes('3'), 'prices came with the items: ' + v.join('|'));
    expect(!(await page.getByRole('button', { name: 'Save trims' }).isDisabled()), 'Save stays off');
    await shot(w, 'sheet-two-items-' + tag);
  });
  await step('T1.8 a trim with a wrong item is refused in today\'s words, and stays typed', async () => {
    await page.getByRole('button', { name: 'Add a trim' }).click();
    await page.getByLabel('Store item, line 3').fill('Nothing like it');
    await page.getByRole('button', { name: 'Save trims' }).click();
    await page.waitForSelector(sheet + ' [role=alert]', { timeout: 8000 });
    const t = await page.locator(sheet).innerText();
    expect(/"Nothing like it" is not an item of the Store\. Choose one from the list\./.test(t), t.slice(0, 400));
    await shot(w, 'sheet-refused-' + tag);
    await page.getByRole('button', { name: /Remove Nothing like it|Remove trim 3/ }).click();
  });
  await step('T1.9 by size: the switch shows one row per size, counts per size', async () => {
    await page.getByRole('switch', { name: /Button: trims by size|B1.*trims by size|trims by size/ }).last().click();
    await page.waitForTimeout(300);
    await page.getByLabel(/size L: for one piece/).first().fill('3');
    await shot(w, 'sheet-by-size-' + tag);
  });
  await step('T1.10 save fails with no connection (the write is made to fail): "Retry" and the reason; typed things stay', async () => {
    await page.evaluate(() => { window.__rt = window.runTransaction; window.runTransaction = async () => { throw new Error('no connection'); }; });
    await page.getByRole('button', { name: /Save trims|Retry/ }).click();
    await page.waitForFunction(() => /could not be saved|Nothing was saved/.test(document.querySelector('[data-slot=sheet-content]').innerText) && /Retry/.test(document.querySelector('[data-slot=sheet-content]').innerText), null, { timeout: 15000 });
    await shot(w, 'sheet-failed-' + tag);
    return (await page.locator(sheet + ' [aria-live=polite]').last().innerText()).slice(0, 120);
  });
  await step('T1.11 back online, Retry saves it: "Saved", the product has trims in the list', async () => {
    await page.evaluate(() => { window.runTransaction = window.__rt; });
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.waitForFunction(() => /Saved/.test(document.querySelector('[data-slot=sheet-content]').innerText), null, { timeout: 20000 });
    await shot(w, 'sheet-saved-' + tag);
    await page.keyboard.press('Escape');
    await page.waitForSelector(sheet, { state: 'detached', timeout: 5000 });
    const k = await kitState(page);
    expect(k.ids[0] !== old.all.ids[0] || /have no trims yet|has no trims yet/.test(k.count), 'list not updated: ' + k.count);
    return k.count;
  });
  await step('T1.12 a product that has trims: the sheet shows them, with the cost and the list of changes', async () => {
    await page.click(K + ' [data-testid=trims-row][data-id=GP101]'); await page.waitForSelector(sheet);
    await page.waitForTimeout(400);
    const t = await page.locator(sheet).innerText();
    expect(/Trims for one piece: Rs/.test(t) && /Changes to the trims/.test(t), t.slice(0, 300));
    await shot(w, 'sheet-has-' + tag);
    await page.keyboard.press('Escape'); await page.waitForSelector(sheet, { state: 'detached' });
  });
  await step('T1.13 trims saved for another product are named, with "They are right for this product"', async () => {
    await page.click(K + ' [data-testid=trims-row][data-id=GP104]'); await page.waitForSelector(sheet);
    await page.waitForTimeout(300);
    expect(/They are right for this product/.test(await page.locator(sheet).innerText()), 'no button');
    await shot(w, 'sheet-other-' + tag);
    await page.keyboard.press('Escape'); await page.waitForSelector(sheet, { state: 'detached' });
  });
  await step('T1.14 by-size product GP102 shows its size rows', async () => {
    await page.click(K + ' [data-testid=trims-row][data-id=GP102]'); await page.waitForSelector(sheet); await page.waitForTimeout(300);
    expect(await page.getByLabel(/size L: for one piece/).count() >= 1, 'no size rows');
    await shot(w, 'sheet-sizes-saved-' + tag);
    await page.keyboard.press('Escape'); await page.waitForSelector(sheet, { state: 'detached' });
  });
  await T.sweep(w, vp, theme, [['trims', K, 'list']], K, '#plib-trk', null, async (pg) => { await openTab(pg, '#library/trims', K); });
  await step('T1.20 flag off: today\'s tab is drawn as before', async () => {
    await flagOff(page);
    await page.evaluate(() => { _pltKitDrop(); location.hash = '#library/web'; });
    await page.waitForTimeout(300);
    await openTab(page, '#library/trims', '#plib-body a.plib-who');
    expect(await page.locator(K).count() === 0, 'kit still there');
    await shot(w, 'old-again-' + tag);
  });
  await step('T1.21 no page errors, nothing reached a live address', async () => {
    const bad = w.errors.filter(e => !/http 4(0[13]|04)|Failed to load resource/.test(e));
    expect(bad.length === 0, bad.join(' | ')); expect(w.iso.report.liveAttempts.length === 0, 'live attempts');
  });
}
T.main({ title: 'Product Library, Trims tab', seed, run, blurb: 'Fake trims person; flag per user (KIT_PILOT_USERS in the page). Part A: today\'s behaviour, new look.' });
