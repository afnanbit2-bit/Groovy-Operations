/* Store Room screens of the new kit (js/store.js "New look" block, ui-kit/src/logic/store.js, ui-kit/src/screens/StoreRoom.tsx): plain node.
   Proves: the plain filter / sort / group / part / page logic; the counts and rows the kit shows EQUAL what today's Dashboard, Inventory and Log print
   on the same data (every sort, category, search, direction and PO filter); the same low list; flag off = today's three pages, byte for byte
   against the committed file before this change; flag on = the kit is handed plain data and read-only actions (nothing is read or written by
   rendering); a kit failure gives today's page back; a refused read is an error state, never an empty one; the Store danger zone is not in the kit.
   Not proved here: how it looks (the emulator browser run, notes/store-test-results.md). */
'use strict';
const path = require('path');
const fs = require('fs');
const cp = require('child_process');
const { pathToFileURL } = require('url');
const { loadApp, suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const J = JSON.stringify;
const BASE_COMMIT = '782aed1e';   // js/store.js before the kit screens

const LS = { getItem: () => null, setItem() {}, removeItem() {} };
const BASE = {
  localStorage: LS, allItems: [], allTransactions: [], allTemplates: [], allRequests: [], allActivePOs: [], allStoreCategories: [], allPoIssueRequests: [],
  allPoEditRequests: [], allPoShortfalls: [], auth: { currentUser: { getIdToken: async () => 'tok' } }, currentPage: 'store-dashboard',
  _ilPage: 1, _ilQ: '', _ilPO: '', _ilDir: '', IL_PER: 15, IL_MAX_PAGES: 1000, _invFilterCat: 'all', _invSearchQ: '', _invSort: 'category',
  showToast() {},
};
const ME = { u: 'raees', name: 'Raees', role: 'store' };

// ── a made-up store: 3 builtin categories, a custom one, an orphan, sized items, thresholds incl. 0, red / amber / green ──
function items() {
  const out = [];
  const mk = (code, name, category, balance, extra) => out.push(Object.assign({ code, name, category, unit: 'pcs', balance, lowStockThreshold: 500, _id: code, createdAt: 1000 + out.length }, extra || {}));
  for (let i = 1; i <= 24; i++) mk('NL' + i, 'Neck label ' + String.fromCharCode(65 + (i % 7)) + i, 'neck_labels', [0, 120, 499, 500, 9000, 12, 700, 5][i % 8]);
  for (let i = 1; i <= 16; i++) mk('PKG' + i, 'Poly bag ' + i, 'packaging', i % 3 ? 800 + i : 40, { unit: 'pcs' });
  mk('ZP1', 'Zip 5in black', 'zips', 0, { unit: 'pcs', lowStockThreshold: 0 });            // explicit threshold 0 = never low, but 0 balance is red
  mk('ZP2', 'Zip 7in', 'zips', 3, { lowStockThreshold: 0 });                                // threshold 0: green at 3
  mk('NL90', 'Sized label', 'neck_labels', 0, { sizeSpecific: true, sizes: { S: 100, M: 0, L: 50 } });
  mk('NL91', 'Sized label empty', 'neck_labels', 0, { sizeSpecific: true, sizes: { S: 0, M: 0 } });
  mk('ZZ1', 'Custom-category thing', 'custom_one', 30, { imageUrl: 'https://res.cloudinary.example/a.jpg' });
  mk('ZZ2', 'Orphan with no category', 'gone_cat', 2);
  mk('ZZ3', 'Negative balance', 'packaging', -4);
  return out;
}
const PIRS = [
  { id: 'r1', poId: 'PO-100', poName: 'Hoodie', poQty: 120, snapshot: [{ issued: 0, required: 10 }, { issued: 5, required: 5 }] },
  { id: 'r2', poId: 'PO-101', poName: 'Tee', poQty: 80, snapshot: [{ issued: 4, required: 4 }] },                       // fully issued: not open
  ...Array.from({ length: 6 }, (_, k) => ({ id: 'p' + k, poId: 'PO-2' + k, poName: 'Cap ' + k, poQty: 10 + k, snapshot: [{ issued: 0, required: 3 }, { issued: 1, required: 9 }] })),
  { id: 'r9', poId: 'PO-CAN', poName: 'Cancelled one', poQty: 1, snapshot: [{ issued: 0, required: 3 }] },
];
const POS = [{ id: 'PO-CAN', poStatus: 'cancelled' }];
function txs() {
  const out = [];
  for (let i = 0; i < 52; i++) {
    const t = i % 5 === 0 ? 'received' : 'issued';
    out.push({ _id: 't' + i, type: t, qty: i % 11 === 3 && t === 'received' ? -(i + 1) : i + 1, unit: i % 4 ? 'pcs' : 'm', itemCode: 'NL' + (1 + (i % 9)), itemName: 'Neck label ' + (i % 9) + (i % 7 === 0 ? ' <b>x</b>' : ''),
      size: i % 6 === 0 ? 'M' : '', poRef: i % 3 === 0 ? 'PO-' + (100 + i % 4) : '', poId: i % 3 === 1 ? 'PO ' + (200 + i % 2) : '', supplier: t === 'received' ? 'Sup ' + (i % 3) : '', issuedTo: t === 'issued' ? ['Kashif', 'Umair', 'Imran'][i % 3] : '',
      purpose: i % 8 === 0 ? 'cutting' : '', notes: i % 10 === 0 ? 'note ' + i : '', date: '2026-12-' + String(26 - (i % 20)).padStart(2, '0'), by: ['Raees', 'Umair'][i % 2] });
  }
  return out;
}

function boot(o) {
  o = o || {};
  const calls = [], fetches = [], called = [];
  const globals = Object.assign({}, BASE, { allItems: items(), allTransactions: txs(), allPoIssueRequests: PIRS, allActivePOs: POS, allStoreCategories: [{ key: 'custom_one', label: 'Custom One', prefix: 'C1' }],
    currentPage: o.page || 'store-dashboard', session: o.session || ME, fetch: async (...a) => { fetches.push(a[0]); throw new Error('no network in this test'); },
    showPage: id => called.push(['showPage', id]) },
    o.globals || {});
  if (o.kit) { globals.kitEnabled = () => true; globals.kitMount = (host, n, p, fb) => { calls.push({ host, n, p, fb }); return Promise.resolve(true); }; globals.kitUnmount = h => calls.push({ unmount: h }); }
  const app = loadApp({ files: o.files || ['js/store.js'], currentPage: o.page || 'store-dashboard', globals });
  app.run('window.showAddItemForm=function(){__called.push("add");};window.editStoreItem=function(c){__called.push(["edit",c]);};window.openPoIssueDetail=function(i){__called.push(["issue",i]);};window.showPage=function(p){__called.push(["showPage",p]);};window._invImgPreview=function(u,c){__called.push(["preview",u,c]);};'.replace(/__called/g, 'globalThis.__called'));
  app.run('globalThis.__called=[]');
  return { app, calls, fetches };
}
const tick = () => new Promise(r => setTimeout(r, 20));

const rx = (re, s) => [...s.matchAll(re)].map(m => m[1]);

module.exports = async function () {
  const s = suite('kit-store');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/store.js')).href);

  s.section('1 plain logic');
  const it = (code, name, category, balance, level, createdAt) => ({ code, name, category, unit: 'pcs', balance, level, sizes: '', imageUrl: '', createdAt: createdAt || 0 });
  const mini = [it('B', 'beta', 'x', 5, 'amber', 3), it('A', 'Alpha', 'y', 0, 'red', 1), it('C', 'gamma', 'x', 900, 'green', 2), it('D', 'delta', 'zz', 1, 'amber', 4)];
  const cats = [{ key: 'x', label: 'X' }, { key: 'y', label: 'Y' }, { key: 'empty', label: 'Empty' }];
  s.eq('low list = every item that is not green, in the given order', L.lowOf(mini).map(i => i.code).join(), 'B,A,D');
  s.eq('chips: All first, only categories with items, with counts', J(L.catChips(mini, cats)), J([{ key: 'all', label: 'All', count: 4 }, { key: 'x', label: 'X', count: 2 }, { key: 'y', label: 'Y', count: 1 }]));
  s.eq('"low or out only" keeps the amber and red ones', L.inventoryList(mini, { lowOnly: true, sort: 'az' }).map(i => i.code).join(), 'A,B,D');
  s.eq('filter by category', L.inventoryList(mini, { cat: 'x' }).map(i => i.code).join(), 'B,C');
  s.eq('search code or name, any case', L.inventoryList(mini, { q: 'AL' }).map(i => i.code).join(), 'A');
  s.eq('sort A to Z', L.inventoryList(mini, { sort: 'az' }).map(i => i.code).join(), 'A,B,D,C');
  s.eq('sort Z to A', L.inventoryList(mini, { sort: 'za' }).map(i => i.code).join(), 'C,D,B,A');
  s.eq('sort stock low to high', L.inventoryList(mini, { sort: 'low' }).map(i => i.code).join(), 'A,D,B,C');
  s.eq('sort recently added (newest first)', L.inventoryList(mini, { sort: 'recent' }).map(i => i.code).join(), 'D,B,C,A');
  s.eq('sections by category, then Uncategorised', J(L.inventorySections(mini, cats, 'category').map(x => [x.label, x.items.map(i => i.code).join('')])), J([['X', 'BC'], ['Y', 'A'], ['Uncategorised', 'D']]));
  s.eq('any other sort is one flat section', L.inventorySections(mini, cats, 'az').length, 1);
  s.eq('a part cuts across sections and keeps their headings', J(L.cutSections(L.inventorySections(mini, cats, 'category'), 3).map(x => x.items.map(i => i.code).join(''))), J(['BC', 'A']));
  s.eq('a part of 0 draws nothing; a part past the end draws all', L.cutSections(L.inventorySections(mini, cats, 'category'), 0).length + ',' + L.cutSections(L.inventorySections(mini, cats, 'category'), 99).reduce((n, x) => n + x.items.length, 0), '0,4');
  s.eq('"show more" grows by one part and stops at the total', L.nextShown(30, 70, 30) + ',' + L.nextShown(60, 70, 30), '60,70');
  s.eq('PO text: spaces and dashes ignored, any case', L.normPO('PO - 1 00'), 'po100');
  s.eq('a negative received row is a correction that reads as going out', J(L.txKind({ type: 'received', qty: -7 })), J({ corr: true, isIn: false, word: 'Correction', sign: '\u2212', qtyText: '7' }));
  s.eq('received is inbound, issued is outbound', L.txKind({ type: 'received', qty: 3 }).word + ',' + L.txKind({ type: 'issued', qty: 3 }).word, 'Inbound,Outbound');
  s.eq('pages: 0 rows is one page; 31 rows at 15 is three', L.pageCount(0) + ',' + L.pageCount(31), '1,3');

  s.section('2 Inventory: the kit\'s numbers and rows equal today\'s page, on the same data');
  { const w = boot({});
    const model = () => JSON.parse(w.app.run('JSON.stringify(_storeKitModel("inventory"))'));
    const m = model();
    const old = (cat, q, sort) => { w.app.run('_invFilterCat=' + J(cat) + ';_invSearchQ=' + J(q) + ';_invSort=' + J(sort)); return w.app.run('_storeInventoryOldHtml()'); };
    let o = old('all', '', 'category');
    s.eq('subtitle: items and categories', /(\d+) items across (\d+) categories/.exec(o).slice(1).join(','), m.items.length + ',' + m.cats.length);
    s.eq('Low / Out of Stock count', +/Low \/ Out of Stock \((\d+) items\)/.exec(o)[1], L.lowOf(m.items).length);
    const oldLow = rx(/<div class="info-row"><span><strong>([^<]*)<\/strong>/g, o);
    s.eq('the same low list in the same order', L.lowOf(m.items).map(i => i.code).join(), oldLow.join());
    s.ok('the low list has red, amber and no green', L.lowOf(m.items).every(i => i.level !== 'green') && L.lowOf(m.items).some(i => i.level === 'red') && L.lowOf(m.items).some(i => i.level === 'amber'));
    const lvOld = {}; rx(/<div class="item-card status-(\w+)">\s*<div[^>]*>[\s\S]*?<div class="item-code">([^<]*)<\/div>/g, o).length;
    for (const x of o.matchAll(/<div class="item-card status-(\w+)">[\s\S]*?<div class="item-code">([^<]*)<\/div>/g)) lvOld[x[2]] = x[1];
    s.ok('every item has the same stock level colour as today', m.items.every(i => lvOld[i.code] === i.level), m.items.filter(i => lvOld[i.code] !== i.level).map(i => i.code).join());
    s.ok('a sized item\'s balance is the sum of its sizes; explicit threshold 0 never makes an item amber', m.items.find(i => i.code === 'NL90').balance === 150 && m.items.find(i => i.code === 'ZP2').level === 'green' && m.items.find(i => i.code === 'ZP1').level === 'red');
    const chipsOld = [...o.matchAll(/window\.invSetCat\('([^']*)'\)"[^>]*>([^<]*)<span style="opacity:\.7;font-weight:400">(\d+)<\/span>/g)].map(x => x[1] + ':' + x[3]);
    s.eq('category chips and counts', L.catChips(m.items, m.cats).map(c => c.key + ':' + c.count).join(), chipsOld.join());
    for (const sort of ['category', 'az', 'za', 'low', 'recent']) for (const [cat, q] of [['all', ''], ['neck_labels', ''], ['all', 'label'], ['packaging', 'poly 1'], ['all', 'zzzz'], ['custom_one', '']]) {
      o = old(cat, q, sort);
      const oldCodes = rx(/<div class="item-code">([^<]*)<\/div>/g, o);
      const kit = L.inventoryList(m.items, { cat, q, sort });
      const sec = L.inventorySections(kit, m.cats, sort);
      const kitCodes = sec.reduce((a, x) => a.concat(x.items.map(i => i.code)), []);
      const oldHeads = rx(/<div class="section-title">([^<]*)<\/div>/g, o);
      s.ok('sort ' + sort + ', category ' + cat + ', search "' + q + '": ' + oldCodes.length + ' items, same codes, same order, same section headings', oldCodes.join() === kitCodes.join() && (sort !== 'category' || oldHeads.join() === sec.map(x => x.label).join()) && (kit.length > 0 || /No items match this filter/.test(o)));
    }
    w.app.run('_invFilterCat="all";_invSearchQ="";_invSort="category"');
    s.ok('the category with no chip (gone_cat) is listed as Uncategorised', /Uncategorised/.test(old('all', '', 'category')) && L.inventorySections(m.items, m.cats, 'category').some(x => x.label === 'Uncategorised' && x.items.some(i => i.code === 'ZZ2')));
    s.ok('every item carries its minimum (threshold) from the same function the stock level uses: 500 by default, an explicit 0 stays 0', m.items.find(i => i.code === 'NL1').min === 500 && m.items.find(i => i.code === 'ZP2').min === 0);
    s.eq('a custom category uses its own label', m.cats.find(c => c.key === 'custom_one').label, 'Custom One');
    s.eq('the sized item shows its sizes text like today', m.items.find(i => i.code === 'NL90').sizes, 'S: 100 · M: 0 · L: 50'); }

  s.section('3 Dashboard: tiles, low list, requests and recent rows equal today\'s page');
  { const w = boot({});
    const m = JSON.parse(w.app.run('JSON.stringify(_storeKitModel("dashboard"))'));
    const o = w.app.run('_storeDashboardOldHtml()');
    const low = L.lowOf(m.items);
    s.eq('low count', +/Low \/ Out of Stock \((\d+)\)/.exec(o)[1], low.length);
    s.eq('low list: the first 10, same codes, same order', low.slice(0, 10).map(i => i.code).join(), rx(/<div class="info-row">\s*<span><strong>([^<]*)<\/strong>/g, o).join());
    s.eq('"+N more" equals the old line', +/\+(\d+) more items below threshold/.exec(o)[1], low.length - 10);
    s.eq('pending PO issue requests: count (cancelled PO and fully issued ones are not open)', +/Trims for POs \((\d+)\)/.exec(o)[1], m.pirs.length);
    s.eq('...same first 5 in the same order, same remaining counts', m.pirs.slice(0, 5).map(r => r.poId + ':' + r.remaining).join(), [...o.matchAll(/font-size:14px">([^<]*)<\/div>\s*<div style="font-size:12px;color:var\(--muted\)">[^<]*<\/div><\/div>\s*<button[\s\S]*?<div style="font-size:12px;color:var\(--muted\)">(\d+) item\(s\) remaining/g)].map(x => x[1] + ':' + x[2]).join());
    s.ok('"View all N requests" appears on the old page exactly when the kit has more than 5', /View all (\d+) requests/.test(o) && m.pirs.length > 5);
    s.eq('recent activity: last 10, same item codes in the same order', m.txs.map(t => t.itemCode).join(), rx(/<span style="font-size:12px;font-weight:700">([^<]*)<\/span>\s*<\/div>\s*<div style="font-size:14px;margin-top:1px">/g, o).join());
    s.eq('recent activity shows the model\'s 10 only', m.txs.length, 10);
    s.eq('recent: corrections and inbound/outbound read the same', m.txs.map(t => L.txKind(t).corr ? 'C' : L.txKind(t).isIn ? 'I' : 'O').join(''), rx(/font-size:11px;font-weight:700;color:var\(--(?:green|red)\)">([^<]*)<\/span>/g, o).map(x => /CORR/.test(x) ? 'C' : /IN/.test(x) ? 'I' : 'O').join(''));
    s.eq('welcome line uses the session name', m.userName, 'Raees');
    s.ok('a store user does not get the Admin danger zone on the old page nor in the kit', !/Danger Zone/.test(o) && m.isSuper === false);
    const wa = boot({ session: { u: 'afnan', name: 'Afnan', role: 'owner' } });
    const ma = JSON.parse(wa.app.run('JSON.stringify(_storeKitModel("dashboard"))'));
    s.ok('Afnan (owner): the old page has the Danger Zone; the model only says "isSuper" so the kit can point to today\'s page; no overwrite action exists on the kit side', /Danger Zone/.test(wa.app.run('_storeDashboardOldHtml()')) && ma.isSuper === true && !/syncStoreItems|reconstructStockPreview/.test(read('ui-kit/src/screens/StoreRoom.tsx')));
    const wn = boot({ globals: { allItems: [{ code: 'A', name: 'a', category: 'zips', unit: 'pcs', balance: 900, lowStockThreshold: 500 }], allPoIssueRequests: [], allTransactions: [] } });
    const on = wn.app.run('_storeDashboardOldHtml()'), mn = JSON.parse(wn.app.run('JSON.stringify(_storeKitModel("dashboard"))'));
    s.ok('nothing low, nothing pending, nothing moved: the old page says so and the kit lists nothing', /All items are in stock/.test(on) && /No pending requests/.test(on) && /No transactions yet/.test(on) && L.lowOf(mn.items).length === 0 && mn.pirs.length === 0 && mn.txs.length === 0); }

  s.section('4 Log: counts, pages and rows equal today\'s page for every filter');
  { const w = boot({ page: 'store-log' });
    const m = JSON.parse(w.app.run('JSON.stringify(_storeKitModel("log"))'));
    const oldLog = (dir, q, po, page) => { w.app.run('_ilDir=' + J(dir) + ';_ilQ=' + J(q) + ';_ilPO=' + J(po) + ';_ilPage=' + page + ';document.getElementById("il-body").innerHTML="";document.getElementById("il-pager").innerHTML=""'); w.app.run('refreshIssueLog()'); return { body: w.app.run('document.getElementById("il-body").innerHTML'), pager: w.app.run('document.getElementById("il-pager").innerHTML') }; };
    s.eq('movements count in the old header equals the model', /(\d+) movements/.exec(w.app.run('_storeLogOldHtml()'))[1], String(m.txs.length));
    for (const [dir, q, po] of [['', '', ''], ['received', '', ''], ['issued', '', ''], ['', 'neck label 3', ''], ['', 'kashif', ''], ['', 'sup 1', ''], ['', '', 'po100'], ['', '', 'PO 20'], ['issued', 'umair', '2'], ['', 'no such thing', '']]) {
      const list = L.filterTx(m.txs, { dir, q, po });
      const pages = L.pageCount(list.length);
      let ok = true, why = '';
      for (let p = 1; p <= pages; p++) {
        const o = oldLog(dir, q, po, p);
        const codes = rx(/<span style="font-size:12px;font-weight:700">([^<]*)<\/span>/g, o.body);
        const kit = L.pageSlice(list, p).map(t => t.itemCode || '\u2014');
        const words = rx(/<span style="font-size:11px;font-weight:700;color:var\(--(?:green|red)\)">([^<]*)<\/span>/g, o.body).map(x => x.replace(/[▲▼] /, '').toLowerCase());
        const kwords = L.pageSlice(list, p).map(t => L.txKind(t).word.toLowerCase());
        const oldPager = /Page (\d+) of (\d+)/.exec(o.pager);
        if (codes.join() !== kit.join() || words.join() !== kwords.join() || (pages > 1 && (!oldPager || +oldPager[1] !== p || +oldPager[2] !== pages)) || (!list.length && !/No records found/.test(o.body))) { ok = false; why = 'page ' + p; break; }
      }
      s.ok('direction "' + (dir || 'all') + '", search "' + q + '", PO "' + po + '": ' + list.length + ' movements, ' + pages + ' page(s), same rows, order, direction words and pager', ok, why);
    }
    const o1 = oldLog('', '', '', 1).body;
    s.eq('the PO shown is the PO ref, else the PO id (same as the model\'s poRef)', rx(/background:var\(--soft\);color:var\(--text\);padding:2px 7px;border-radius:8px">([^<]*)<\/span>/g, o1).join(), m.txs.slice(0, 15).filter(t => t.poRef).map(t => t.poRef).join());
    s.eq('the model carries the 3000 (full) history, the dashboard only 10', JSON.parse(w.app.run('JSON.stringify(_storeKitModel("dashboard"))')).txs.length + ',' + m.txs.length, '10,52');
    s.ok('item names with markup stay plain text in the model (React escapes them; nothing is turned into HTML here)', m.txs.some(t => /<b>x<\/b>/.test(t.itemName)) && !/innerHTML|dangerouslySetInnerHTML/.test(read('ui-kit/src/screens/StoreRoom.tsx'))); }

  s.section('5 a refused read is an error state, never an empty list');
  { const w = boot({ page: 'store-log', globals: { allTransactions: [] } });
    w.app.run("_storeLoadErrors['store_transactions']=Object.assign(new Error('Missing or insufficient permissions.'),{code:'PERMISSION_DENIED'})");
    const m = JSON.parse(w.app.run('JSON.stringify(_storeKitModel("log"))'));
    s.ok('log: txError names the refused read and carries the message', m.txError && /refused/.test(m.txError.why) && /insufficient/.test(m.txError.message));
    s.ok('the old log says the same thing (could not load the movement log)', /Could not load the movement log/.test((w.app.run('refreshIssueLog()'), w.app.run('document.getElementById("il-body").innerHTML'))));
    w.app.run("_storeLoadErrors['store_transactions']=Object.assign(new Error('quota'),{quota:true})");
    s.ok('quota exhausted has its own words', /quota/i.test(JSON.parse(w.app.run('JSON.stringify(_storeKitModel("log"))')).txError.why));
    w.app.run("delete _storeLoadErrors['store_transactions'];_storeLoadErrors['store_items']=new Error('x');_storeLoadErrors['store_categories']=new Error('cats down')");
    const m2 = JSON.parse(w.app.run('JSON.stringify(_storeKitModel("inventory"))'));
    s.ok('items refused: itemsError is set; categories refused: catError is set (the old card says the same)', !!m2.itemsError && m2.catError === 'cats down' && /Custom categories could not be loaded/.test(w.app.run('_storeInventoryOldHtml()')));
    w.app.run("_storeLoadErrors={}");
    s.eq('no errors: all three are empty', J(JSON.parse(w.app.run('JSON.stringify(_storeKitModel("log"))')).txError) + J(JSON.parse(w.app.run('JSON.stringify(_storeKitModel("inventory"))')).itemsError), 'nullnull'); }

  s.section('6 flag off: today\'s three pages, byte for byte against the committed file');
  { let base = null;
    try { base = cp.execSync('git show ' + BASE_COMMIT + ':js/store.js', { cwd: ROOT, maxBuffer: 20e6 }).toString(); } catch (e) { base = null; }
    if (!base) s.ok('(skipped: the base commit is not in this checkout)', true);
    else {
      const render = (src) => {
        const w = boot({ page: 'store-log', files: [] });
        w.app.run(read('js/gvd-core.js'));   // js/gvd-core.js loads before js/store.js on the page
        w.app.run(src);
        const out = {};
        out.dash = w.app.run('renderStoreDashboard()'); out.inv = w.app.run('renderInventory()');
        for (const [c, q, so] of [['neck_labels', '', 'az'], ['all', 'zip', 'low'], ['packaging', '', 'recent']]) { w.app.run('_invFilterCat=' + J(c) + ';_invSearchQ=' + J(q) + ';_invSort=' + J(so)); out['inv-' + c + so] = w.app.run('renderInventory()'); }
        out.log = w.app.run('renderStoreLog()'); w.app.run('refreshIssueLog()'); out.logBody = w.app.run('document.getElementById("il-body").innerHTML') + w.app.run('document.getElementById("il-pager").innerHTML');
        w.app.run('_ilPage=2;refreshIssueLog()'); out.log2 = w.app.run('document.getElementById("il-body").innerHTML');
        return out;
      };
      const a = render(base), b = render(read('js/store.js'));
      const dash = a.dash.replace(/(Pending )?PO Issue Requests/g, 'Trims for POs').replace(/Issue \u2192/g, 'Open \u2192');   // renamed 31 Dec 2026
      s.ok('Store Dashboard: identical HTML, but for the new names and the place of the trims line', dash === b.dash.replace('<div id="trp-dash"></div>\n  ', '').replace(/<div id="store-pirs">([\s\S]*?)<\/div>\n(  <div class="card"[^>]*>\s*<div class="card-title">[^<]*Low)/, '$1\n$2') && a.dash.length > 800);
      s.ok('Inventory: identical HTML (default and three filtered / sorted views)', a.inv === b.inv && a['inv-neck_labelsaz'] === b['inv-neck_labelsaz'] && a['inv-allzip' + 'low'] === b['inv-allziplow'] && a['inv-packagingrecent'] === b['inv-packagingrecent'] && a.inv.length > 3000);
      s.ok('Log: identical shell, identical rows and pager, identical page 2', a.log === b.log && a.logBody === b.logBody && a.log2 === b.log2 && a.logBody.length > 1000);
      s.ok('the three old pages carry no kit host when the flag is off', !/store-kit-host/.test(b.dash + b.inv + b.log));
    } }

  s.section('7 flag on: the kit is handed plain data and read-only actions');
  { for (const [page, view, fn] of [['store-dashboard', 'dashboard', 'renderStoreDashboard()'], ['store-inventory', 'inventory', 'renderInventory()'], ['store-log', 'log', 'renderStoreLog()']]) {
      const w = boot({ kit: true, page });
      const html = w.app.run(fn);
      s.eq(view + ': the page is only an empty host (shared.js sets it with innerHTML)', html, '<div id="store-kit-host"></div>');
      s.eq(view + ': nothing is mounted before the host is in the page (one tick later)', w.calls.length, 0);
      await tick();
      const c = w.calls[0];
      s.ok(view + ': mounted "StoreRoom" once, with a plain-data model (JSON round trip is lossless) and the action set', w.calls.length === 1 && c.n === 'StoreRoom' && J(JSON.parse(J(c.p.vm))) === J(c.p.vm) && c.p.vm.view === view && Object.keys(c.p.actions).sort().join() === 'addItem,edit,go,issuePo,openOld,preview,retry');
      s.eq(view + ': rendering read nothing from the network and wrote nothing', w.fetches.length, 0);
      const A = c.p.actions;
      A.go('store-log'); A.addItem(); A.edit('NL1'); A.issuePo('r1'); A.preview('u', 'NL1');
      s.eq(view + ': every button calls the function today\'s button calls', J(JSON.parse(w.app.run('JSON.stringify(globalThis.__called)'))), J([['showPage', 'store-log'], 'add', ['edit', 'NL1'], ['issue', 'r1'], ['preview', 'u', 'NL1']]));
      // a kit failure: the fallback draws today's page
      w.app.run('document.getElementById("main-content").innerHTML=""');
      c.fb();
      const drawn = w.app.run('document.getElementById("main-content").innerHTML');
      s.ok(view + ': a kit failure draws today\'s page (' + drawn.length + ' chars)', drawn.length > 500 && !/store-kit-host/.test(drawn));
      // "Open today's ..." does the same, and unmounts the kit
      w.app.run('document.getElementById("main-content").innerHTML=""'); A.openOld();
      s.ok(view + ': "Open today\'s page" draws today\'s page and unmounts the kit', w.app.run('document.getElementById("main-content").innerHTML').length > 500 && w.calls.some(x => x.unmount));
    }
    // the old Inventory controls still work when it was opened through the fallback while the flag is on
    const w = boot({ kit: true, page: 'store-inventory' });
    w.app.run('document.getElementById("main-content").innerHTML=""');
    w.app.run("window.invSetSort(\"az\")");
    s.ok('flag on, old Inventory shown through the fallback: its own sort control draws the old page, not a second kit host', !/store-kit-host/.test(w.app.run('document.getElementById("main-content").innerHTML')));
    // leaving the page before the tick: nothing is mounted over another page
    const w2 = boot({ kit: true, page: 'store-dashboard' });
    w2.app.run('renderStoreDashboard()'); w2.app.run('currentPage="dashboard"'); await tick();
    s.eq('left the page before the host was mounted: nothing is mounted', w2.calls.length, 0); }

  s.section('8 the Store danger zone is NOT in the kit (open decision)');
  { const tsx = read('ui-kit/src/screens/StoreRoom.tsx');
    s.ok('the kit calls neither syncStoreItems nor reconstructStockPreview, and has no Delete button', !/syncStoreItems|reconstructStockPreview|deleteStoreItem|fsSet|fsDelete|setDoc|addDoc|updateDoc/.test(tsx) && !/>Delete</.test(tsx));
    s.ok('js/store.js\'s kit block never writes: no fsSet / fsAdd / fsDelete / setDoc between the markers', (() => { const src = read('js/store.js'); const a = src.indexOf('// ── New look (ui-kit/src/screens/StoreRoom.tsx)'); const b = src.indexOf('// ── Store utilities ──'); return a > 0 && b > a && !/fsSet|fsAdd|fsDelete|setDoc|addDoc|updateDoc|deleteDoc|\.set\(/.test(src.slice(a, b)); })()); }

  s.section('9 worker access: the Store pages are not in a worker\'s menu (unchanged); the render functions add no new gate');
  { const src = read('js/store.js'); const a = src.indexOf('function renderStoreDashboard(){return'); const line = src.slice(a, a + 700);
    s.ok('the render functions only choose between the kit host and today\'s HTML', /_storeKitOn\(\)\?_storeKitHost\('dashboard'\):_storeDashboardOldHtml\(\)/.test(line) && /_storeKitOn\(\)\?_storeKitHost\('inventory'\):_storeInventoryOldHtml\(\)/.test(line) && /_storeKitOn\(\)\?_storeKitHost\('log'\):_storeLogOldHtml\(\)/.test(line)); }

  return s;
};
