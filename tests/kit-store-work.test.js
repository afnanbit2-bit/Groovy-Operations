/* Store work screens of the new kit (Receive, Issue, Templates, PO issue fulfil, Edit inbox): ui-kit/src/logic/store-work.js, plain node.
   Proves: the plain logic says the same words and sends the SAME movements / edit-request records as today's js/store.js handlers
   (submitReceive, submitIssueManual, submitPoIssue, submitLineEditRequest, submitAddLineRequest, rejectEditRequest, submitTemplate checks),
   driven on the same data. Not proved: how it looks; how stock is saved (owned by the stock-save thread, untouched here). */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const { loadApp, suite } = require('./harness');
const storeTx = require('./store-tx');
const ROOT = path.join(__dirname, '..');
const J = JSON.stringify;
const sortKeys = o => Array.isArray(o) ? o.map(sortKeys) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map(k => [k, sortKeys(o[k])])) : o;
const norm = o => J(sortKeys(o));
const noTs = m => { const c = { ...m }; delete c.ts; delete c.createdAt; delete c._id; return c; };

const BASE = { allItems: [], allTransactions: [], allTemplates: [], allRequests: [], allActivePOs: [], allStoreCategories: [], allPoIssueRequests: [], allPoEditRequests: [], allPoShortfalls: [],
  auth: { currentUser: { getIdToken: async () => 'tok' } }, currentPage: 'store', session: { u: 'afnan', name: 'Afnan', role: 'owner' } };
function app(items, extra) {
  const writes = [], toasts = [], adds = [], sets = [];
  const a = loadApp({ files: ['js/trims.js', 'js/store.js'], globals: Object.assign({}, BASE, {
    doc: (d, n, id) => ({ n, id }),
    runTransaction: storeTx(() => a.ctx, (r, v) => writes.push({ url: '/' + r.n + '/' + encodeURIComponent(r.id), body: { fields: a.ctx.toFsFields(v) } })),
    allItems: items, showToast: (m, bad) => toasts.push([m, !!bad]), confirm: () => false, prompt: () => 'too late',
    fetch: async (url, init) => { if (init && init.method === 'PATCH') writes.push({ url: String(url), body: JSON.parse(init.body) }); return { ok: true, status: 200, statusText: 'OK', json: async () => ({ documents: [] }) }; } }, extra || {}) });
  try { a.run('_rcvNewMode=false'); } catch (e) { a.run('globalThis._rcvNewMode=false'); }
  a.writes = writes; a.toasts = toasts;
  a.txWrites = () => writes.filter(x => /\/store_transactions\//.test(x.url)).map(x => a.ctx.fromFsDoc({ fields: x.body.fields }));
  return a;
}
const flat = () => ({ code: 'ZP1', name: 'Zip 5in', unit: 'pcs', balance: 50 });
const sized = () => ({ code: 'NL9', name: 'Sized label', unit: 'pcs', sizeSpecific: true, sizes: { S: 100, M: 0, L: 50 } });

module.exports = async function () {
  const s = suite('kit-store-work');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/store-work.js')).href);

  s.section('1 Receive: same refusals and the same movement as today');
  { const a = app([flat(), sized()]);
    const set = (id, v) => { a.el(id).value = v; };
    set('rcv-supplier', '  Acme ltd '); set('rcv-date', '2026-12-20'); set('rcv-notes', ' dock 3 ');
    set('rcv-item', 'ZP1'); set('rcv-flat', '12.5');
    await a.run('submitReceive()');
    const old = a.txWrites()[0];
    const form = { supplier: '  Acme ltd ', date: '2026-12-20', notes: ' dock 3 ', flat: '12.5', sizeQtys: {} };
    const chk = L.receiveCheck(flat(), form);
    s.ok('flat receive accepted', chk.ok && chk.qty === 12.5);
    s.eq('flat movement equals today\'s', norm(noTs(L.receiveMove(flat(), chk.qty, form, 'Afnan', 1, '2026-12-28'))), norm(noTs(old)));
    s.eq('preview adds to balance', L.receivePreview(flat(), chk.add).balance, 62.5);
    // sized
    const b = app([flat(), sized()]);
    b.el('rcv-supplier').value = 'S1'; b.el('rcv-date').value = '2026-12-21'; b.el('rcv-item').value = 'NL9';
    b.el('rcv-S').value = '10'; b.el('rcv-L').value = '5';
    await b.run('submitReceive()');
    const f2 = { supplier: 'S1', date: '2026-12-21', notes: '', sizeQtys: { S: '10', L: '5' } };
    const c2 = L.receiveCheck(sized(), f2);
    s.eq('sized movement equals today\'s (total qty)', norm(noTs(L.receiveMove(sized(), c2.qty, f2, 'Afnan', 1, 'x'))), norm(noTs(b.txWrites()[0])));
    s.eq('sized preview', J(L.receivePreview(sized(), c2.add)), J({ sizes: { S: 110, M: 0, L: 55 }, total: 165 }));
    // refusals
    const r = (it, f, old) => { const c = app([flat(), sized()]); Object.entries(old.dom).forEach(([k, v]) => { c.el(k).value = v; }); return c.run('submitReceive()').then(() => c.toasts.map(t => t[0]).join('|')).then(t => s.eq(old.name, L.receiveCheck(it, f).error, t)); };
    await r(flat(), { flat: '' }, { name: 'flat: no quantity', dom: { 'rcv-item': 'ZP1' } });
    await r(sized(), { sizeQtys: {} }, { name: 'sized: no size', dom: { 'rcv-item': 'NL9' } });
    await r(null, {}, { name: 'no item', dom: {} });
    s.eq('negative entry refused', L.receiveCheck(flat(), { anyNegative: true, flat: '3' }).error, 'A received quantity cannot be less than 0. To correct the stock, edit the item in Inventory.');
  }

  s.section('2 Issue (manual): same refusals (short stock, sized rules) and same movements');
  { const items = [flat(), sized()];
    const run = async (lines, poRaw) => { const a = app(items.map(i => JSON.parse(J(i)))); a.run('_miLines=' + J(lines)); a.el('iss-po-ref').value = poRaw; a.el('iss-to').value = ' Kashif '; a.el('iss-purpose').value = 'cutting'; a.el('iss-date').value = '2026-12-22'; await a.run('submitIssueManual()'); return a; };
    const cases = [
      ['no PO', [{ itemCode: 'ZP1', qty: '1' }], ''],
      ['row without item', [{ itemCode: '', qty: '' }], 'po 7'],
      ['unknown item', [{ itemCode: 'NOPE', qty: '1' }], '7'],
      ['same item twice', [{ itemCode: 'ZP1', qty: '1' }, { itemCode: 'ZP1', qty: '2' }], 'PO-7'],
      ['flat qty zero', [{ itemCode: 'ZP1', qty: '0' }], 'PO-7'],
      ['flat short stock', [{ itemCode: 'ZP1', qty: '51' }], 'PO-7'],
      ['sized no qty', [{ itemCode: 'NL9', sizeQtys: {} }], 'PO-7'],
      ['sized one size short', [{ itemCode: 'NL9', sizeQtys: { S: '10', L: '60' } }], 'PO-7'],
      ['sized size with no stock', [{ itemCode: 'NL9', sizeQtys: { M: '1' } }], 'PO-7'],
    ];
    for (const [n, lines, po] of cases) {
      const a = await run(lines, po);
      const c = L.issueCheck({ poRefRaw: po, lines, items });
      s.eq('refuses the same way: ' + n, c.ok ? 'OK' : c.error, a.toasts.length ? a.toasts[0][0] : 'OK');
    }
    const lines = [{ itemCode: 'ZP1', qty: '5.5' }, { itemCode: 'NL9', sizeQtys: { S: '10', L: '5' } }];
    const a = await run(lines, ' po-0012 ');
    const c = L.issueCheck({ poRefRaw: ' po-0012 ', lines, items });
    s.eq('PO number tidied', c.poRef, 'PO-12');
    const mine = L.issueMoves(c.plan, c.poRef, { issuedTo: ' Kashif ', purpose: 'cutting', date: '2026-12-22' }, 'Afnan', 1, 'x');
    s.eq('movements equal today\'s (flat one, sized one per size)', norm(mine.map(noTs)), norm(a.txWrites().map(noTs)));
    s.eq('3 movements', mine.length, 3);
    s.eq('submit label', L.issueSubmitLabel(lines, items), 'Issue 2 items (20.5 pcs)');
    s.eq('empty label', L.issueSubmitLabel([{ itemCode: '', qty: '' }], items), 'Issue Stock');
    s.eq('new row shape follows the item', J([L.issueRow(sized()), L.issueRow(flat())]), J([{ itemCode: 'NL9', sizeQtys: {} }, { itemCode: 'ZP1', qty: '' }]));
  }

  s.section('3 PO issue fulfil');
  { const a = app([flat()]);
    a.ctx.allItems.splice(0, 1, flat());
    a.run('_poIssueData=' + J({ po: { id: 'PO-5', qty: 10 }, tpl: { items: [{ itemCode: 'ZP1', qtyPerPiece: 2 }] } }));
    a.el('iss-chk-ZP1').checked = true;
    await a.run('submitPoIssue()');
    const old = a.txWrites()[0];
    s.eq('movement equals today\'s', norm(noTs(L.poIssueMove(flat(), 20, { id: 'PO-5' }, 'Afnan', 1, old.date))), norm(noTs(old)));
    const b = app([flat()]); b.run('_poIssueData=' + J({ po: { id: 'PO-5', qty: 10 }, tpl: { items: [{ itemCode: 'ZP1', qtyPerPiece: 2 }] } })); await b.run('submitPoIssue()');
    s.eq('nothing ticked: same words', L.poIssueCheck([{ itemCode: 'ZP1' }], {}).error, b.toasts[0][0]);
    const reqs = [{ id: 'a', poId: 'P1', snapshot: [{ issued: 0, required: 3 }, { issued: 2, required: 2 }] }, { id: 'b', poId: 'P2', snapshot: [{ issued: 2, required: 2 }] }, { id: 'c', poId: 'P3', status: 'fully_issued' }, { id: 'd', poId: 'PX', snapshot: [{ issued: 0, required: 1 }] }, { id: 'e', poId: 'P5' }]
    const c = app([], { allPoIssueRequests: reqs, allActivePOs: [{ id: 'PX', poStatus: 'cancelled' }] });
    const oldOpen = reqs.filter(r => c.run('_pirOpen(' + J(r) + ')')).map(r => r.id).join();
    s.eq('open request list equals today\'s _pirOpen', L.openRequests(reqs, id => id === 'PX').map(r => r.id).join(), oldOpen);
    s.eq('lines left counted', L.openRequests(reqs, id => id === 'PX')[0].linesLeft, 1);
  }

  s.section('4 Edit requests and the Edit inbox');
  { const req = { id: 'PIR-PO-9', poId: 'PO-9', snapshot: [{ lineId: 'L1', itemCode: 'ZP1', itemName: 'Zip 5in', required: 8, issued: 0 }] };
    const mk = () => app([flat(), sized()], { allPoIssueRequests: [req], allPoEditRequests: [], _hrmNotify: async () => {} });
    const modal = async (type, vals) => { const a = mk(); a.el('_pe-type').value = type; a.el('_pe-reason').value = vals.reason || ''; a.el('_pe-qty').value = vals.qty || ''; a.el('_pe-swap-item').value = vals.swap || ''; a.run('showToast=showToast'); await a.run("window.submitLineEditRequest('PIR-PO-9','L1')"); return a; };
    const line = req.snapshot[0];
    for (const [n, type, v, f] of [['no reason', 'qty', { qty: '5' }, { qtyText: '5' }], ['qty 0', 'qty', { reason: 'x', qty: '0' }, { reason: 'x', qtyText: '0' }], ['swap none', 'swap', { reason: 'x' }, { reason: 'x' }]]) {
      const a = await modal(type, v);
      const c = L.lineEditCheck({ req, line, form: { type, ...f }, items: [flat()], hasOpenEdit: false, by: 'Afnan', ts: 1 });
      s.eq('refuses the same way: ' + n, c.error, a.toasts[0][0]);
    }
    s.eq('line missing', L.lineEditCheck({ req, line: null, form: {} }).error, 'Line not found.');
    s.eq('open edit blocks', L.lineEditCheck({ req, line, form: { type: 'qty', reason: 'x' }, hasOpenEdit: true }).error, 'This line already has an edit waiting for approval.');
    for (const [type, v, f] of [['qty', { reason: ' r ', qty: '5' }, { reason: ' r ', qtyText: '5' }], ['swap', { reason: 'r', swap: 'NL9' }, { reason: 'r', swapCode: 'NL9' }], ['remove', { reason: 'r' }, { reason: 'r' }]]) {
      const a = await modal(type, v);
      const sent = a.ctx.allPoEditRequests[0];
      const c = L.lineEditCheck({ req, line, form: { type, ...f }, items: [flat(), sized()], hasOpenEdit: false, by: 'Afnan', ts: 1 });
      s.eq('payload equals today\'s: ' + type, norm(noTs(c.payload)), norm(noTs(sent)));
    }
    const a = mk(); a.el('_pa-item').value = 'NL9'; a.el('_pa-qty').value = '4'; a.el('_pa-reason').value = 'need';
    await a.run("window.submitAddLineRequest('PIR-PO-9')");
    const sent = a.ctx.allPoEditRequests[0];
    const c = L.addLineCheck({ req, form: { code: 'NL9', qtyText: '4', reason: 'need' }, items: [flat(), sized()], lineId: sent.lineId, by: 'Afnan', ts: 1 });
    s.eq('add-line payload equals today\'s', norm(noTs(c.payload)), norm(noTs(sent)));
    s.eq('add-line refusals', [L.addLineCheck({ req, form: { code: '', qtyText: '1', reason: 'r' }, items: [] }).error, L.addLineCheck({ req, form: { code: 'A', qtyText: '1', reason: '' }, items: [] }).error].join('|'), 'Pick an item and enter a quantity of 1 or more.|Reason is required.');
    // reject
    const er = { _id: 'E1', poId: 'PO-9', type: 'qty', status: 'pending', requestedBy: 'Raees', currentItemCode: 'ZP1' };
    const rj = app([], { allPoEditRequests: [er], fsSet: undefined }); const saved = [];
    rj.run('fsSet=async function(c,i,d){globalThis.__saved=(globalThis.__saved||[]);globalThis.__saved.push([c,i,d]);}');
    await rj.run("window.rejectEditRequest('E1')");
    const got = rj.run('globalThis.__saved') || [];
    if (got.length) s.eq('reject payload equals today\'s', norm(noTs({ ...L.rejectCheck(er, 'too late', 'Afnan', 1).payload, rejectedAt: 0 })), norm(noTs({ ...got[0][2], rejectedAt: 0 })));
    else s.ok('reject payload (old handler could not be driven here)', false, 'fsSet override did not take');
    s.eq('reject needs a reason', L.rejectCheck(er, '', 'A', 1).ok, false);
    const ed = [{ status: 'pending', createdAt: 1 }, { status: 'approved', createdAt: 5 }, { status: 'pending', createdAt: 3 }];
    s.eq('inbox: pending only, newest first', L.pendingEdits(ed).map(r => r.createdAt).join(), '3,1');
    s.ok('approvers', L.canApproveEdits('ammar') && !L.canApproveEdits('raees'));
  }

  s.section('5 Templates: same refusals and same confirm lines as today');
  { const held = { _id: 't1', productCode: 'P1', items: [{ itemCode: 'BY1', bySize: { S: 1 } }] };
    const drive = (code, rows, h) => { const a = app([], { allTemplates: h ? [h] : [] }); let said = ''; a.ctx.confirm = m => { said = m; return false; };
      a.run('_tplProdCode=' + J(code) + ';_tplProdName="Hoodie";_tplEditId=null');
      const mkRow = r => ({ querySelector: q => ({ '.tpl-item-code': { value: r.itemCode }, '.tpl-item-name': { value: r.itemName }, '.tpl-qty': { value: r.qtyPerPiece }, '.tpl-price': { value: r.pricePerUnit, focus() {} } })[q] });
      a.ctx.document.querySelectorAll = q => q === '#tpl-rows .tpl-item-row' ? rows.map(mkRow) : [];
      return a.run('submitTemplate()').then(() => ({ toast: a.toasts.length ? a.toasts[0][0] : '', said })); };
    const row = (c, q, p) => ({ itemCode: c, itemName: 'n' + c, qtyPerPiece: q, pricePerUnit: p });
    const cases = [['no product', '', [row('A', '1', '2')], null], ['no rows', 'P1', [], null], ['missing price', 'P1', [row('A', '1', '')], null], ['by size twice', 'P1', [row('BY1', '1', '3')], held], ['ok', 'P1', [row('A', '2', '3.5'), row('B', '', '1')], held]];
    for (const [n, code, rows, h] of cases) {
      const o = await drive(code, rows, h);
      const c = L.templateCheck({ prodCode: code, rows, held: h });
      if (c.ok) s.eq('confirm lines equal today\'s: ' + n, L.templateLines(c.items).join('\n'), o.said.split('\n\n')[1]);
      else s.eq('refuses the same way: ' + n, c.error, o.toast);
    }
    const c = L.templateCheck({ prodCode: 'P1', rows: [row('A', '2', '3')], held });
    s.eq('saved list keeps by-size lines last and earlier extras', J(L.templateItems(c.items, { items: [{ itemCode: 'A', extra: 1 }] }, c.bySize)), J([{ itemCode: 'A', extra: 1, itemName: 'nA', qtyPerPiece: 2, pricePerUnit: 3 }, held.items[0]]));
    s.eq('template search', L.templateList([{ productCode: 'HD1', productName: 'Hoodie' }, { productCode: 'TS1', productType: 'Tee' }], 'tee').length, 1);
  }
  return s;
};
