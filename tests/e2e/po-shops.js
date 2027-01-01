/* tests/e2e/po-shops.js: the made-up shops of the two walks of New PO (po-new.e2e.js, po-new-kit.e2e.js). */
'use strict';
const { NOW, DAY, D, PIC } = require('./po-app.js');

/* ---------- made-up data: a small shop to fill in the form, a big one for the list ---------- */
function formShop() {
  const art = (code, name, colour, x) => Object.assign({ code, name, colour, active: true, images: [PIC(code + 'f'), PIC(code + 'b')], fabricTypes: ['French Terry 320'], work: {}, sizes: ['S', 'M', 'L', 'XL'], seasons: ['winter'], group: 'Hoodies',
    sizeChart: { rows: [['Chest', 21, 1], ['Length', 26, 1], ['Shoulder', 20, 1], ['Sleeve', 23, 1]].map(([m, a, s]) => ({ m, v: { S: String(a), M: String(a + s), L: String(a + 2 * s), XL: String(a + 3 * s) } })) },
    approved: { by: 'afnan', at: '2026-12-01T00:00:00.000Z' }, tags: { design: ['Printed'] }, updatedAt: '2026-12-01T00:00:00.000Z' }, x);
  const articles = {}; [
    art('GH901', 'Night Orbit Hoodie', 'Coal Black', { work: { printing: { vendor: 'Print House' }, dye: { vendor: 'Dye House' } } }), art('GH902', 'Meadow Zip Hoodie', 'Olive'), art('GH903', 'Comet Hoodie', 'Ash'), art('GH904', 'Harbour Hoodie', 'Navy'), art('GH905', 'Ember Hoodie', 'Maroon'),
    art('GT910', 'Kinder Tee', 'White', { approved: null, sizeChart: null, sizes: ['XXS', 'S', 'M', 'L'], fabricTypes: ['Jersey 220'], group: 'T-Shirts', seasons: ['summer'] }),
    art('GO911', 'An extremely long product name that somebody typed for a patchwork reversible winter jacket', 'Stone and forest green', { sizeChart: { img: PIC('chart'), rows: [] }, sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'] }),
    art('GX912', 'Gone Hoodie', 'Red', { active: false }), art('GB920', 'Bare Hoodie', '', { images: [], fabricTypes: [], sizes: [], work: null, sizeChart: null, seasons: [], approved: null, tags: {} }), art('GHW01', 'Night Cap', 'Black', { style: 'Caps', kind: 'Headwear', group: 'Caps' })
  ].forEach(a => { articles[a.code] = a; });
  const li = {}, pr = {}, sn = {}; let id = 0;
  const line = (sku, q, n) => { li['l' + (++id)] = { order_id: id, line_item_id: id, sku, quantity: q, price: 3000, order_created_at: D(n) + 'T12:00:00+05:00', financial_status: 'paid', status_synced_at: 'x' }; };
  ['GH901', 'GH902', 'GH903', 'GH904', 'GH905'].forEach(c => ['S', 'M', 'L', 'XL'].forEach(z => { pr[c + z] = { sku: c + '-' + z, product_title: articles[c].name, product_type: 'Hoodie', size: z, color: articles[c].colour, price: '3000', status: 'active', published_at: '2025-10-01T10:00:00+05:00' }; }));
  for (let n = -80; n <= 0; n++) {
    const items = {}; let k = 0;
    ['GH901', 'GH902', 'GH903', 'GH904', 'GH905'].forEach((c, i) => ['S', 'M', 'L', 'XL'].forEach((z, j) => { if (n < 0) line(c + '-' + z, i ? 2 : 1 + (j === 1 ? 2 : 0), n); items[++k] = { sku: c + '-' + z, available: i ? 40 : [6, 18, 60, 45][j] + (n < 0 ? 5 : 0) }; }));
    sn[D(n)] = { date: D(n), snapshot_at: D(n) + 'T' + (n ? '17' : '05') + ':00:00Z', items };
  }
  const st = (o) => Object.fromEntries(['cutting', 'bundling', 'printing', 'washing', 'stitching', 'qc'].map(k => [k, o[k] ? { done: true, doneAt: o[k], doneBy: 'x', dueDate: '', notes: '' } : { done: false, doneAt: null, doneBy: null, dueDate: '', notes: '' }]));
  const po = (n, x) => Object.assign({ id: 'PO-' + n, code: 'GH901', name: 'Night Orbit Hoodie', qty: 120, sizes: { XS: 0, S: 20, M: 50, L: 30, XL: 20, '2XL': 0 }, ratio: '', fabric: 'French Terry 320', fabrics: [], jobCopies: { printing: true, embroidery: false, washing: true }, embellishment: { required: false }, notes: '', createdBy: 'Mustafa', createdAt: D(-40), ts: NOW - 40 * DAY, flow: 2, imgFront: PIC('GH901f'), imgBack: '', stages: st({}) }, x);
  const pos = {}; [po(118, { poStatus: 'complete', currentStage: 'completed', releasedAt: NOW - 38 * DAY, stages: st({ cutting: NOW - 36 * DAY, bundling: NOW - 35 * DAY, printing: NOW - 30 * DAY, washing: NOW - 27 * DAY, stitching: NOW - 20 * DAY, qc: NOW - 18 * DAY }) }),
    po(119, { code: 'GH902', name: 'Meadow Zip Hoodie', flow: undefined, poStatus: 'in_production', currentStage: 'stitching', ts: NOW - 9 * DAY, stages: st({ cutting: NOW - 8 * DAY }) })].forEach(p => { pos[p.id] = p; });
  return {
    articles, pos, products: {}, tac_categories: {}, settings: {}, user_profiles: {}, counters: { main: { pos: 120 } },
    shopify_articles: {}, inventory_article_meta: {}, shopify_products: pr, shopify_line_items: li, shopify_orders: {}, shopify_weekly_closes: {}, shopify_inventory_snapshots: sn, shopify_article_summary: { all: { articles: [] } },
    shopify_sync_meta: { articles_rollup: { last_success_at: '2026-12-26T01:00:00.000Z', unkeyed_products: [{ product_id: 77, title: 'Nameless Hoodie', status: 'active', image_url: PIC('GN'), product_type: 'Hoodie', variant_ids: [] }] } },
    store_items: { L1: { code: 'L1', name: 'Main label', unit: 'pcs', balance: 100 } }, trim_templates: { T1: { productCode: 'GH901', productName: 'Night Orbit Hoodie', items: [{ itemCode: 'L1', itemName: 'Main label', qtyPerPiece: 1, pricePerUnit: 5 }] } }
  };
}
/* GH151 sells a piece now and then and is nearly out: a top-up of under 30 pieces. 50 other hoodies. 1-14: some size empty or ending too soon; 15-20: soon; 21-46: later, still to make; 47-50 have enough. GH101 has an old PO on the floor, GH103 is not approved, GH104 has a draft. */
function listShop(o) {
  const Z = ['S', 'M', 'L', 'XL'];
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
  if (o === 'none') Object.keys(sn).forEach(k => delete sn[k]);
  return { articles, pos, products: {}, tac_categories: {}, settings: {}, user_profiles: {}, counters: { main: { pos: 120 } }, shopify_articles: {}, inventory_article_meta: {}, shopify_products: pr, shopify_line_items: li, shopify_orders: {}, shopify_weekly_closes: {},
    shopify_inventory_snapshots: sn, shopify_article_summary: { all: { articles: [] } }, shopify_sync_meta: { articles_rollup: { last_success_at: '2026-12-26T01:00:00.000Z' } }, store_items: {}, trim_templates: {} };
}
module.exports = { formShop, listShop };
