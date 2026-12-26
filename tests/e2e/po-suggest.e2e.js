#!/usr/bin/env node
/* tests/e2e/po-suggest.e2e.js: walks Suggested POs in real Chromium: the train, the list, a suggestion that becomes a draft in New PO, the keyboard, old numbers, a phone.
     node tests/e2e/po-suggest.e2e.js [outDir]          (outDir default /tmp/spo-shots)
   What is stubbed: tests/e2e/po-app.js. Made-up products and sales; it proves nothing about live data, the live rules or Shopify. Not part of tests/run.js. */
'use strict';
const { chromium } = require('playwright');
const app = require('./po-app.js'), { NOW, DAY, D, PIC } = app, OUT = process.argv[2] || '/tmp/spo-shots', Z = ['S', 'M', 'L', 'XL'];

/* GH151 sells a piece now and then and is nearly out: a top-up of under 30 pieces. 50 other hoodies. 1-14: some size empty or ending too soon; 15-20: soon; 21-46: later, still to make; 47-50 have enough. GH101 has an old PO on the floor, GH103 is not approved, GH104 has a draft. */
function seed(o) {
  const articles = {}, li = {}, pr = {}, sn = {}, codes = []; let id = 0;
  for (let i = 1; i <= 51; i++) {
    const c = 'GH' + (100 + i), few = o === 'few' && i > 2 && i < 47; codes.push([c, i, few]);
    articles[c] = { code: c, name: ['Night Orbit', 'Meadow', 'Comet', 'Harbour', 'Ember', 'Lantern', 'Summit', 'Drift'][i % 8] + ' Hoodie ' + i + (i === 5 ? ' with a very long name that somebody typed for a reversible winter jacket' : ''), colour: ['Coal Black', 'Olive', 'Ash', 'Navy'][i % 4], active: true,
      images: i === 7 ? [] : [PIC(c)], fabricTypes: ['French Terry 320'], work: i % 3 ? {} : { printing: { vendor: 'Print House' } }, sizes: Z, seasons: i === 46 ? ['spring'] : ['winter', 'spring'], group: 'Winter tops', kind: 'Hoodies',
      approved: i === 3 ? null : { by: 'afnan', at: '2026-12-01T00:00:00.000Z' }, tags: { design: ['Basic'] }, updatedAt: '2026-12-01T00:00:00.000Z' };
  }
  articles.GP201 = { code: 'GP201', name: 'Kinder Tee', colour: 'White', active: true, images: [PIC('GP201')], fabricTypes: ['Jersey 220'], sizes: Z, tags: {}, updatedAt: '2026-12-01T00:00:00.000Z', approved: { by: 'afnan', at: '2026-12-01T00:00:00.000Z' } };
  articles.GHW01 = { code: 'GHW01', name: 'Night Cap', active: true, group: 'Accessories', kind: 'Headwear', images: [], updatedAt: '2026-12-01T00:00:00.000Z' };
  [...codes, ['GP201', 60], ['GHW01', 61]].forEach(([c]) => Z.forEach(z => { pr[c + z] = { sku: c + '-' + z, product_title: articles[c].name, product_type: 'Hoodie', size: z, color: 'Black', price: '3000', status: 'active', published_at: '2025-10-01T10:00:00+05:00' }; }));
  for (let n = -80; n <= 0; n++) {
    const items = {}; let k = 0;
    codes.forEach(([c, i, few]) => Z.forEach((z, j) => {
      const q = 1 + (i + j) % 3;
      if (i === 51 ? n < 0 && !(n % 12) : n < 0) li['l' + (++id)] = { order_id: id, line_item_id: id, sku: c + '-' + z, quantity: i === 51 ? 1 : q, price: 3000, order_created_at: D(n) + 'T12:00:00+05:00', financial_status: 'paid', status_synced_at: 'x' };
      items[++k] = { sku: c + '-' + z, available: i === 51 ? (n ? 1 : 0) : i === 46 ? 5 : i > 46 || few ? 900 : i <= 14 ? (j === i % 4 ? (i % 2 ? (n < -1 ? 20 : 0) : q * 4) : q * 30) : i <= 20 ? q * 18 : q * 40 };
    }));
    ['GP201', 'GHW01'].forEach(c => Z.forEach(z => { items[++k] = { sku: c + '-' + z, available: 12 }; }));
    const old = o === 'old' ? n - 3 : n; sn[D(old)] = { date: D(old), snapshot_at: D(old) + 'T' + (n ? '17' : '05') + ':00:00Z', items };
  }
  for (let n = -325; n < -240; n++) li['o' + n] = { order_id: 'o' + n, line_item_id: 'o' + n, sku: 'GH146-M', quantity: 6, price: 3000, order_created_at: D(n) + 'T12:00:00+05:00', financial_status: 'paid', status_synced_at: 'x' };   // last spring
  const po = (n, x) => Object.assign({ id: 'PO-' + n, code: 'GH104', name: articles.GH104.name, qty: 90, sizes: { S: 20, M: 30, L: 20, XL: 20 }, fabric: 'French Terry 320', jobCopies: {}, embellishment: { required: false }, createdBy: 'Mustafa', createdAt: D(-2), ts: NOW - 2 * DAY, flow: 2, poStatus: 'reserved', stages: {} }, x);
  const pos = {}; [po(120), po(119, { code: 'GH101', name: articles.GH101.name, flow: undefined, poStatus: 'in_production', currentStage: 'stitching', ts: NOW - 9 * DAY, createdAt: D(-9) })].forEach(p => { pos[p.id] = p; });
  return { articles, pos, products: {}, tac_categories: {}, settings: {}, user_profiles: {}, counters: { main: { pos: 120 } }, shopify_articles: {}, inventory_article_meta: {}, shopify_products: pr, shopify_line_items: li, shopify_orders: {}, shopify_weekly_closes: {},
    shopify_inventory_snapshots: sn, shopify_article_summary: { all: { articles: [] } }, shopify_sync_meta: { articles_rollup: { last_success_at: '2026-12-26T01:00:00.000Z' } }, store_items: {}, trim_templates: {} };
}
let world = ''; const { check, open, shot, axe, server, failed } = app(() => seed(world), OUT);
const show = async p => { await p.page.evaluate(() => window.showPage('po-suggest')); await p.page.waitForSelector('#spo', { timeout: 5000 }); };
const ready = p => p.page.waitForFunction(() => document.querySelector('#spo-list .spo-flt') || document.querySelector('#spo-list [role=alert]'), null, { timeout: 30000 });
const text = (p, s) => p.page.innerText(s), n = (p, f) => text(p, '#spo-f-' + f).then(t => Number(/\d+$/.exec(t)[0]));
const pos = p => p.page.evaluate(() => Math.round(new DOMMatrix(getComputedStyle(document.querySelector('.spo-track')).transform).m41));
const moves = async p => { const a = await pos(p); await p.page.waitForTimeout(500); return await pos(p) !== a; };
const box = p => p.page.evaluate(() => { const r = document.getElementById('spo').getBoundingClientRect(), m = document.getElementById('main-content').getBoundingClientRect(); return { over: document.scrollingElement.scrollWidth - innerWidth, left: Math.round(r.left - m.left), right: Math.round(m.right - r.right),
  cut: [...document.querySelectorAll('.spo-page :is(button,h1,h2,.why b,.c)')].filter(e => e.offsetParent && !e.closest('.spo-vp') && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline').map(e => e.textContent.slice(0, 40)) }; });

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const browser = await chromium.launch();
  for (const [w, h, theme] of [[1440, 900, 'light'], [1440, 900, 'dark'], [1920, 1080, 'light'], [1920, 1080, 'dark']]) {
    const p = await open(browser, 'afnan', theme, w, h), $ = p.page; console.log('\n== ' + p.name);
    check('in the menu right before New PO', await $.evaluate(() => { const l = [...document.querySelectorAll('#sidebar .nav-item')].map(e => e.textContent.trim()); return l[l.indexOf('New PO') - 1] === 'Suggested POs'; }));
    await show(p); await shot(p, '0-loading'); await ready(p); await $.waitForTimeout(500); await $.mouse.move(5, h - 5); await shot(p, '1-list');
    check('it says that the older sales are not read, and has a button', /Only the last 90 days/.test(await text(p, '#spo-notes'))); await $.click('#spo-older'); await $.waitForFunction(() => !_ponSellR.part && _spo.G.n.none === 1, null, { timeout: 8000 }); check('then the note is gone', !/90 days/.test(await text(p, '#spo-notes')));
    await $.evaluate(() => window._siCacheFlush && window._siCacheFlush()); await p.go(); await show(p); await ready(p); await $.waitForTimeout(300); check('opened again: the older sales come from this device, no button and no read of sales', !/90 days/.test(await text(p, '#spo-notes')) && await $.evaluate(() => _spo.G.n.none === 1 && !_ponSellR.part && !window.__READS.shopify_line_items), await $.evaluate(() => window.__READS)); await $.mouse.move(5, h - 5);
    await axe(p, 'the list', '#spo');
    const G = await $.evaluate(() => ({ n: _spo.G.n, train: _spo.G.train.length, order: _spo.G.rows.map(r => powSmall(r) ? 'small' : r.late.level).join(), plan: _ponSellR.plan.make.now.length + _ponSellR.plan.make.next.length + _ponSellR.plan.make.small.length })); console.log('     ' + JSON.stringify(G.n) + ' of ' + G.plan);
    check('late, then soon, then enough, then next season, then small top-ups', /^(late,)+(soon,)+(ok,)+(next,)*(small,?)+$/.test(G.order), G.order); check('nothing is lost: the list and the drafts are the whole plan', G.n.all + G.n.draft === G.plan, G);
    check('a small top-up is empty now, but it is not Late, not Soon and not in the count of late ones', await $.evaluate(() => { const r = _spo.G.rows.find(powSmall); return r.code === 'GH151' && r.late.level === 'late' && r.it.make < 30 && ['late', 'soon', 'ok'].every(k => !powShow(_spo.G, k).includes(r)); }) && (await text(p, '#spo-sum')).includes(G.n.late + ' already late'), G.n);
    check('the draft is not on the list, its own group has it', !(await $.evaluate(() => _spo.G.rows.some(r => r.code === 'GH104'))) && await n(p, 'draft') === 1);
    check('no season: said, with a way to the library', /1 product has no season yet/.test(await text(p, '#spo-notes')) && !!await $.$('#spo-notes a[href^="#library"]')); check('the date and time of the stock', /Stock numbers of 26 Dec 10:00 PKT/.test(await text(p, '#spo-fresh')), await text(p, '#spo-fresh'));
    const g = await box(p); check('edge to edge, no sideways scroll, nothing cut off', g.over <= 0 && !g.left && !g.right && !g.cut.length, g);
    check('the train: 12 at most, only the first set for a reader and for Tab', G.train <= 12 && G.train > 3 && await $.evaluate(k => document.querySelectorAll('.spo-card:not([tabindex="-1"])').length === k && [...document.querySelectorAll('.spo-card[tabindex="-1"]')].every(e => e.closest('[aria-hidden=true]')), G.train), G.train);
    check('it moves', await moves(p)); await $.hover('#spo-vp'); check('the cursor stops it', !await moves(p)); await shot(p, '2-hover'); await $.mouse.move(5, h - 5); check('and it goes on', await moves(p));
    await $.click('#spo-pause'); await $.mouse.move(5, h - 5); check('Pause stops it and says Play', !await moves(p) && await text(p, '#spo-pause') === 'Play'); const x0 = await pos(p); await $.click('[data-t="1"]'); await $.waitForTimeout(400); check('› goes one card on', await pos(p) !== x0);
    await $.click('#spo-pause'); await $.mouse.move(5, h - 5); check('Play starts it again', await moves(p));
    await $.focus('#spo-pause'); await $.keyboard.press('Tab'); await $.keyboard.press('Tab'); check('the keyboard is on the first card, and the train waits', await $.evaluate(() => document.activeElement.id === 'spo-c-' + _spo.G.train[0].code) && !await moves(p));
    for (let i = 0; i < 5; i++) await $.keyboard.press('Tab'); await $.waitForTimeout(100); check('Tab brings each card into sight', await $.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return document.activeElement.classList.contains('spo-card') && r.left >= document.getElementById('spo-vp').getBoundingClientRect().left && r.right <= innerWidth; }));
    await $.evaluate(() => document.activeElement.blur()); check('and it goes on after', await moves(p));
    const z = await $.$('.spo-row .mk button'); await z.focus(); await $.keyboard.press('Enter'); check('Make by size opens by keyboard, and keeps the focus', await $.evaluate(() => { const b = document.activeElement; return b.dataset.z && b.getAttribute('aria-expanded') === 'true' && getComputedStyle(b.nextElementSibling).display === 'flex'; })); await shot(p, '3-sizes'); await $.keyboard.press('Escape');
    check('30 rows, then 30 more', await $.$$eval('.spo-row', l => l.length) === 30); await $.click('#spo-more'); check('more are there', await $.$$eval('.spo-row', l => l.length) === G.n.all); check('and they stand under their own heading', await $.$$eval('.spo-grp', l => l.length === 1 && /Small top-ups/.test(l[0].textContent) && /GH151/.test(l[0].nextElementSibling.textContent))); await $.evaluate(() => document.querySelector('.spo-grp').scrollIntoView({ block: 'center' })); await shot(p, '3-small');
    for (const f of ['late', 'soon', 'ok', 'small', 'draft', 'none']) { await $.click('#spo-f-' + f); check('filter ' + f + ': the number is the rows', await $.$$eval('.spo-row', l => l.length) === Math.min(30, await n(p, f))); if (['draft', 'none'].includes(f)) await shot(p, '4-' + f); }
    await $.click('#spo-f-late');
    /* a suggestion becomes a draft */
    const c = await $.evaluate(() => { const r = _spo.G.rows[0]; return { code: r.code, qty: r.it.make, name: r.F.name }; }); await $.focus('#spo-r-' + c.code); await $.keyboard.press('Enter'); await $.waitForSelector('#pon');
    await $.waitForFunction(k => _ponS.code === k, c.code); const f = await $.evaluate(() => ({ t: _ponS.total, s: _ponSum(_ponS.sizes), p: _ponS.prio, from: _ponS.from, sub: document.getElementById('pon-sub').textContent }));
    check('Enter on a row opens New PO, filled in and Urgent', f.t === String(c.qty) && f.s === c.qty && f.p === 'urgent' && f.from.rank === 1 && f.sub === 'From suggestion #1', f); check('the selling panel says the same', (await text(p, '#pon-sell')).includes(await $.evaluate(k => powLate(_ponSellR.plan.by.get(k)).head, c.code)));
    check('the panel has the time of the stock and Refresh', /Stock numbers of 26 Dec/.test(await text(p, '#pon-sell')) && !!await $.$('#pon-sell #pon-fresh')); await $.fill('#pon-notes', 'typed'); await $.waitForTimeout(200); await shot(p, '5-newpo');
    await $.click('#pon-fresh'); await $.waitForFunction(() => /Updated|Checked/.test(document.getElementById('pon-sell').textContent), null, { timeout: 15000 }); check('Refresh in New PO keeps what is typed', await $.inputValue('#pon-notes') === 'typed' && await $.inputValue('#pon-total') === String(c.qty));
    await $.click('#pon-over [data-v=no]'); if (await $.evaluate(() => _ponS.none === false && !Object.keys(_ponS.work).length)) await $.click('#pon-work [data-w=none]');
    await $.evaluate(() => { if (Number(_ponS.total) > 150 && _ponS.reason === 'new_drop') document.querySelector('#pon-reason [data-v=restock]').click(); });
    const first = await $.evaluate(() => _ponF().first && Number(_ponS.total) > 150); if (first) { await $.click('#pon-sug [data-n="150"]'); }
    await $.click('#pon-save'); await $.waitForSelector('#pon-done.is-open', { timeout: 10000 }).catch(async () => check('the draft is made', false, await text(p, '#pon-form')));
    const made = await $.evaluate(() => _ponDone && _ponDone.id); check('the PO knows its suggestion', await $.evaluate(k => { const d = __FS.cols.pos[k]; return d.suggestedFrom && d.suggestedFrom.rank === 1; }, made)); await $.click('#pon-done [data-do=close]');
    await show(p); await ready(p); await $.click('#spo-f-draft'); check('back: it moved to "Draft already made"', (await text(p, '#spo-list')).includes(made) && !(await $.evaluate(k => _spo.G.rows.some(r => r.code === k), c.code)));
    const before = await $.evaluate(() => _spo.G.n.draft); await $.evaluate(() => { const r = _spo.G.rows[0]; allPOs.unshift({ id: 'PO-900', fbKey: 'PO-900', code: r.code, name: r.F.name, qty: 50, flow: 2, poStatus: 'reserved', stages: {}, ts: Date.now() }); });
    await $.waitForFunction(k => _spo.G.n.draft === k + 1, before, { timeout: 6000 }).then(() => check('a draft made while the page is open moves its product by itself', true), () => check('a draft made while the page is open moves its product by itself', false));
    await $.evaluate(() => { window.__READS = {}; }); await $.click('#pon-fresh'); await $.waitForFunction(() => /Updated|Checked/.test(document.getElementById('spo-fresh').textContent), null, { timeout: 15000 }); console.log('     Refresh reads: ' + JSON.stringify(await $.evaluate(() => __READS)));
    await $.click('#spo-r-GH104'); await $.waitForFunction(() => currentPage === 'po-detail'); await $.waitForTimeout(200); check('a draft row opens its PO', await $.evaluate(() => viewingPO) === 'PO-120'); check('nothing runs after the page is left', await $.evaluate(() => !_spo.timer && !_spo.off && !_spo.anim && !_spo.eye));
    check('no errors, no browser dialogs', !p.errs.length, p.errs); await p.ctx.close();
  }
  console.log('\n== old numbers, few, reduced motion, phone, nobody else');
  { world = 'old'; const p = await open(browser, 'afnan', 'light', 1440, 900); p.name = '1440-old'; await show(p); await ready(p); await p.page.waitForTimeout(300); check('old numbers: a clear warning and a still row', /more than 24 hours old/.test(await text(p, '#spo-fresh')) && await p.page.evaluate(() => !_spo.anim && !document.querySelector('.spo-card[tabindex="-1"]') && !document.getElementById('spo-train').hidden), await text(p, '#spo-fresh')); await shot(p, '6'); await p.ctx.close(); }
  { world = 'few'; const p = await open(browser, 'mustafa', 'light', 1440, 900); p.name = '1440-few'; await show(p); await ready(p); await p.page.waitForTimeout(300); check('one or two late: no movement, no copies, no buttons', await p.page.evaluate(() => _spo.G.train.length > 0 && _spo.G.train.length < 4 && !_spo.anim && document.querySelectorAll('.spo-card').length === _spo.G.train.length && document.getElementById('spo-tb').hidden)); await shot(p, '6'); await p.ctx.close(); }
  world = '';
  { const p = await open(browser, 'ammar', 'light', 1440, 900); p.name = '1440-calm'; await p.page.emulateMedia({ reducedMotion: 'reduce' }); await show(p); await ready(p); await p.page.waitForTimeout(200); const a = await p.page.evaluate(() => { const v = document.getElementById('spo-vp'); return { still: !_spo.anim, copies: document.querySelectorAll('.spo-card[tabindex="-1"]').length, room: v.scrollWidth > v.clientWidth }; }); await p.page.click('[data-t="1"]'); check('reduced motion: a still row that scrolls', a.still && !a.copies && a.room && await p.page.evaluate(() => document.getElementById('spo-vp').scrollLeft > 0), a); await shot(p, '6'); await p.ctx.close(); }
  for (const theme of ['light', 'dark']) { const p = await open(browser, 'afnan', theme, 390, 844, true), $ = p.page; await show(p); await ready(p); await $.waitForTimeout(300); await shot(p, '7-phone'); const g = await box(p); check('phone ' + theme + ': no sideways scroll, nothing cut off', g.over <= 0 && !g.cut.length, g); check('phone: it says to make it on a PC, and opens nothing', /Make it on a PC/.test(await text(p, '#spo-list')) && !await $.$('#spo-list [data-go]') && !await $.$('.spo-vp [data-go]'));
    check('phone: a touch stops the train', await moves(p)); await $.touchscreen.tap(200, await $.evaluate(() => { const r = document.getElementById('spo-vp').getBoundingClientRect(); return r.top + 30; })); check('phone: stopped, with Play', !await moves(p) && await text(p, '#spo-pause') === 'Play');
    { const h = await $.evaluate(() => { const b = document.getElementById('spo-older'); return b ? b.closest('.wb-note').offsetHeight : 0; }); check('phone: the note about the older sales is short', h > 0 && h < 100, h); }
    await $.evaluate(() => document.getElementById('spo-list').scrollIntoView()); await $.waitForTimeout(200); await shot(p, '8-phone-list'); await $.click('.mk button'); await shot(p, '9-phone-sizes'); await axe(p, 'phone ' + theme, '#spo'); check('phone: no errors', !p.errs.length, p.errs); await p.ctx.close(); }
  { const p = await open(browser, 'arfat', 'light', 1440, 900); await p.page.evaluate(() => window.showPage('po-suggest')); await p.page.waitForTimeout(300); check('Arfat has no way in', /Only Afnan, Ammar and Mustafa/.test(await text(p, '#main-content')) && !(await p.page.innerText('#sidebar')).includes('Suggested POs')); await p.ctx.close(); }
  { const p = await open(browser, 'afnan', 'light', 1440, 900), $ = p.page; await show(p); await $.evaluate(() => window.showPage('po-create')); await $.waitForSelector('#pon'); await $.waitForFunction(() => _ponSellR.st === 'ok', null, { timeout: 20000 }).then(() => check('leaving while the numbers load: New PO still gets them', true), async () => check('leaving while the numbers load: New PO still gets them', false, await $.evaluate(() => _ponSellR))); await p.ctx.close(); }
  await browser.close(); server.close(); console.log('\n' + (failed() ? failed() + ' FAILED' : 'all passed') + '. Pictures: ' + OUT); process.exit(failed() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
