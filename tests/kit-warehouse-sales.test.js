/* Warehouse Sales money logic of the new kit (ui-kit/src/logic/warehouse-sales.js) against today's js/warehouse-sales.js: plain node.
   Loads the REAL old file in the harness and the NEW pure module, runs both on the same made-up sales, and asserts deep equality of:
   discount (none / pct / rupees, at the 20% cap, over it, bad input), line totals (duplicate lines, half-typed input), the whole built sale document
   and every refusal message, the summary tiles, every filter chip (+ search words and phone numbers), the money-in of each sale, the handover
   items (pending / changed / orphans / outside) and the hand status (unknown / waiting / received), and the collection patch and its refusals.
   The new module is handed the confirmations as arguments; the old one reads its globals. Made-up figures only. Nothing is written by either side. */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const harness = require('./harness');
const { suite } = harness;
const ROOT = path.join(__dirname, '..');
const J = v => JSON.stringify(v);
const LS = { getItem: () => null, setItem() {}, removeItem() {} };
const FILES = ['js/store.js', 'js/store-accounts.js', 'js/fulfillment.js', 'js/warehouse-sales.js'];
const BILL = { url: 'https://res.cloudinary.com/demo/image/upload/v1/so1.jpg', kind: 'image', name: 'so1.jpg' };
const TODAY = '2026-09-25';
const CTX = { today: TODAY, uid: 'u1', name: 'Umair', u: 'umair', now: 1790000000000 };

const sale = o => Object.assign({
  _id: 'SO1', orderNo: 'SO1', date: '2026-09-20', customerName: 'A', customerPhone: '03001112222',
  lines: [{ title: 'Tee', variant: 'M', sku: 'GP092-M', qty: 2, price: 1000, total: 2000 }], qtyTotal: 2, subtotal: 2000, discount: 0, discountPct: 0, total: 2000,
  terms: 'paid', paidVia: 'cash', dueDate: null, status: 'active', needsReview: false, reviewFlags: [], createdAt: 1,
}, o || {});
const SALES = [
  sale({ _id: 'P1', orderNo: 'P1', date: TODAY, total: 2000 }),                                                              // paid cash, today
  sale({ _id: 'P2', orderNo: 'P2', date: '2026-09-01', paidVia: 'bank', total: 5400 }),                                      // paid bank, this month
  sale({ _id: 'P3', orderNo: 'P3', date: '2026-08-30', paidVia: 'bank', total: 700, needsReview: true, reviewFlags: ['price changed on 1 article'] }),
  sale({ _id: 'L1', orderNo: 'L1', date: '2026-09-10', terms: 'later', paidVia: null, dueDate: '2026-09-30', total: 8000, customerName: 'Bilal', customerPhone: '03004445555' }),   // later, not due
  sale({ _id: 'L2', orderNo: 'L2', date: '2026-09-02', terms: 'later', paidVia: null, dueDate: '2026-09-15', total: 3500, customerName: 'Bilal', customerPhone: '03004445555' }),  // overdue
  sale({ _id: 'L3', orderNo: 'L3', date: '2026-09-03', terms: 'later', paidVia: null, dueDate: '2026-09-25', total: 1500, customerName: 'Sana', customerPhone: '03007778888' }),  // due today: not overdue
  sale({ _id: 'C1', orderNo: 'C1', date: '2026-09-04', terms: 'later', paidVia: null, dueDate: '2026-09-12', total: 4200, collectedAt: 5, collectedVia: 'cash', collectedDate: '2026-09-11' }),
  sale({ _id: 'C2', orderNo: 'C2', date: '2026-09-05', terms: 'later', paidVia: null, dueDate: '2026-09-12', total: 6100, collectedAt: 6, collectedVia: 'bank', collectedDate: 'bad-date' }),
  sale({ _id: 'C3', orderNo: 'C3', date: '2026-09-05', terms: 'later', paidVia: null, dueDate: '2026-09-12', total: 900, collectedAt: 7, collectedVia: 'cheque' }),             // unknown via: not collected
  sale({ _id: 'V1', orderNo: 'V1', date: TODAY, status: 'void', total: 999 }),                                              // voided paid
  sale({ _id: 'V2', orderNo: 'V2', date: '2026-09-02', status: 'void', terms: 'later', paidVia: null, dueDate: '2026-09-10', total: 1234 }),
  sale({ _id: 'Z0', orderNo: 'Z0', date: '2026-09-06', total: 0, subtotal: 0 }),                                             // zero total puts no money in hand
  sale({ _id: 'R1', orderNo: 'R1', date: '2026-09-07', total: 3300, priorVoids: [{ at: 1 }, { at: 2 }], needsReview: true }),     // recorded again twice
  sale({ _id: 'N1', date: '2026-09-08', total: 450.6, paidVia: 'cash', lines: [{ title: 'Dupe', variant: 'S', sku: 'GP1-S', qty: 1, price: 450.6 }, { title: 'Dupe', variant: 'S', sku: 'GP1-S', qty: 1, price: 450.6 }] }),  // no orderNo, duplicate lines
  sale({ _id: 'G1', orderNo: 'G1', date: 'garbage', total: 1100 }),                                                          // bad date still counts money, day ''
];
const CONFS = [
  { _id: 'c1', whSale: 'P1#0', amount: 2000, whSaleTotal: 2000, account: 'cash', status: 'posted' },                    // matches
  { _id: 'c2', whSale: 'P2#0', amount: 5400, whSaleTotal: 5000, account: 'mcb', status: 'posted' },                     // sale total changed since
  { _id: 'c3', whSale: 'C1#0', amount: 4200, whSaleTotal: 4200, account: 'mcb', status: 'posted' },                     // account changed (cash vs bank)
  { _id: 'c4', whSale: 'P3#0', amount: 700, whSaleTotal: 700, account: 'mcb', status: 'void' },                          // voided: sale goes back to waiting
  { _id: 'c5', whSale: 'V1#0', amount: 999, whSaleTotal: 999, account: 'cash', status: 'posted' },                      // sale voided after: orphan
  { _id: 'c6', whSale: 'R1#0', whOrder: 'R1', amount: 3300, whSaleTotal: 3300, account: 'cash', status: 'posted' },     // earlier version of the same order
  { _id: 'c7', whSale: 'OLD9#0', amount: 100, whSaleTotal: 100, account: 'cash', status: 'posted' },                    // order not in the read
  { _id: 'c8', amount: 50, status: 'posted' },                                                                           // not a warehouse confirmation
  { _id: 'c9', whSale: 'C2#0', amount: 3000, whSaleTotal: 6100, account: 'mcb', status: 'posted' },                     // part-received twice
  { _id: 'c10', whSale: 'C2#0', amount: 3100, whSaleTotal: 6100, account: 'mcb', status: 'posted' },
];

module.exports = async function () {
  const s = suite('kit-warehouse-sales');
  const N = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/warehouse-sales.js')).href);
  const app = harness.loadApp({ files: FILES, currentPage: 'fulfillment', globals: { localStorage: LS, auth: { currentUser: null } } });
  const old = (expr, ...args) => { app.run('globalThis.__a=' + J(args)); return JSON.parse(JSON.stringify(app.run('(function(){const r=(' + expr + ');return r===undefined?"__undef":r})()'))); };
  const oldCall = (fn, ...args) => { app.run('globalThis.__a=' + J(args)); return JSON.parse(app.run('JSON.stringify((function(){const r=' + fn + '(...globalThis.__a);return r===undefined?"__undef":r})())')); };
  const nu = v => JSON.parse(J(v === undefined ? '__undef' : v));
  const same = (label, a, b) => s.ok(label, J(a) === J(b), J(a) === J(b) ? undefined : 'old ' + J(a) + ' vs new ' + J(b));
  const setConf = (confs, loaded, err) => app.run(`whsConfirmations=${J(confs)};whsConfLoaded=${!!loaded};_whsConfErr=${J(err || null)};1`);
  const CONF_OK = { loaded: true, err: null, confs: CONFS };

  s.section('1 constants');
  same('discount cap', app.run('WHS_MAX_DISCOUNT_PCT'), N.WHS_MAX_DISCOUNT_PCT);
  same('max qty', app.run('WHS_MAX_QTY'), N.WHS_MAX_QTY);
  same('paid-via list', oldCall('(()=>WHS_PAID_VIA)'), N.WHS_PAID_VIA);
  same('account map', oldCall('(()=>WHS_ACCT_OF)'), N.WHS_ACCT_OF);
  same('filter list', oldCall('(()=>WHS_FILTERS)'), N.WHS_FILTERS);

  s.section('2 discount (none, pct, rupees; at the cap, over it, bad input)');
  let n = 0;
  for (const sub of [0, 1, 99, 1000, 2000, 3490, 7777.4, 12345, -50, 'x', null]) {
    for (const [mode, vals] of [['none', ['5']], ['pct', ['', '0', '5', '10.5', '19.99', '20', '20.01', '21', '-1', 'abc', ' 7 ', null]], ['rs', ['', '0', '100', '1999.5', '2000', '2000.4', '2001', '99999', '-3', 'zz', null]], ['other', ['5']], [undefined, ['5']]]) {
      for (const v of vals) { n++; const o = oldCall('whsDiscount', sub, mode, v), w = nu(N.whsDiscount(sub, mode, v)); if (J(o) !== J(w)) s.ok(`discount(${J(sub)},${mode},${J(v)})`, false, 'old ' + J(o) + ' new ' + J(w)); }
    }
  }
  s.ok(`${n} discount combinations equal`, true);
  same('exactly at the cap in rupees is allowed', oldCall('whsDiscount', 2000, 'rs', 400), nu(N.whsDiscount(2000, 'rs', 400)));
  same('one rupee over the cap is refused with the cap named', oldCall('whsDiscount', 2000, 'rs', 401), nu(N.whsDiscount(2000, 'rs', 401)));
  s.ok('the refusal names Rs 400', /Rs 400 on this bill/.test(N.whsDiscount(2000, 'rs', 401).error));
  s.eq('20% of 2000 is 400', N.whsDiscount(2000, 'pct', 20).amount, 400);

  s.section('3 line totals');
  const LT = [
    [], null, undefined,
    [{ qty: 2, price: 1000 }, { qty: 2, price: 1000 }],                                  // duplicate lines add up
    [{ qty: '3', price: '450.6' }, { qty: 1, price: 0.4 }, { qty: 0, price: 10 }, { qty: 1.5, price: 10 }, { qty: 10000, price: 10 }, { qty: 9999, price: 2 }],
    [{ qty: 1, price: '' }, { qty: '', price: 5 }, null, {}, { qty: -1, price: 5 }, { qty: 2, price: 'abc' }],
    [{ qty: 4, price: 2.5 }, { qty: 4, price: 2.49 }],
  ];
  LT.forEach((l, i) => same('lines set ' + i, oldCall('whsLineTotals', l), nu(N.whsLineTotals(l))));

  s.section('4 building a sale: every refusal and the whole document');
  const form = o => Object.assign({
    orderNo: 'so0334', date: '2026-09-18', customerName: '  Sheikh   Bilal ', customerPhone: '0300 9225227',
    lines: [{ variantId: 'v1', sku: 'GP092-M', code: '', title: 'EFFORTLESS TEE', variant: 'Mint / M', price: 3490, catalogPrice: 3490, qty: 1 }],
    discMode: 'none', discVal: '', terms: 'later', paidVia: '', dueDate: '2026-09-30', note: ' Awaiting ', bill: BILL,
  }, o || {});
  const dup = { variantId: 'v1', sku: 'GP092-M', title: 'EFFORTLESS TEE', variant: 'Mint / M', price: 3490, catalogPrice: 3490, qty: 1 };
  const FORMS = {
    ok: form(), noBill: form({ bill: null }), badBillUrl: form({ bill: { url: 'http://x/y.jpg' } }), pdf: form({ bill: { url: BILL.url, kind: 'pdf', name: 'a'.repeat(200) } }),
    noOrder: form({ orderNo: '' }), badOrder: form({ orderNo: '!' }), noDate: form({ date: '' }), future: form({ date: '2026-09-26' }),
    noName: form({ customerName: '  ' }), longName: form({ customerName: 'x'.repeat(81) }), noPhone: form({ customerPhone: '123' }), plus92: form({ customerPhone: '+92 300 9225227' }),
    noLines: form({ lines: [] }), manualNoTitle: form({ lines: [{ manual: true, qty: 1, price: 5 }] }), manualOk: form({ lines: [{ manual: true, title: 'Odd thing', qty: 2, price: 99.5 }] }),
    unlinked: form({ lines: [{ title: 'Floating', qty: 1, price: 5 }] }), badQty: form({ lines: [Object.assign({}, dup, { qty: '1.5' })] }), zeroQty: form({ lines: [Object.assign({}, dup, { qty: 0 })] }),
    bigQty: form({ lines: [Object.assign({}, dup, { qty: 10000 })] }), badPrice: form({ lines: [Object.assign({}, dup, { price: '0.4' })] }), noPrice: form({ lines: [Object.assign({}, dup, { price: '' })] }),
    edited: form({ lines: [Object.assign({}, dup, { price: 3000 })] }), editedMany: form({ lines: [Object.assign({}, dup, { price: 3000 }), Object.assign({}, dup, { variantId: 'v2', price: 3000 }), { manual: true, title: 'M1', qty: 1, price: 10 }, { manual: true, title: 'M2', qty: 1, price: 10 }] }),
    duplicateLines: form({ lines: [dup, dup, dup] }),
    pct20: form({ discMode: 'pct', discVal: '20' }), pct21: form({ discMode: 'pct', discVal: '21' }), pct7: form({ discMode: 'pct', discVal: '7.5' }),
    rsAtCap: form({ discMode: 'rs', discVal: '698' }), rsOver: form({ discMode: 'rs', discVal: '699' }), rsBad: form({ discMode: 'rs', discVal: 'x' }),
    noTerms: form({ terms: '' }), paidNoVia: form({ terms: 'paid', paidVia: '' }), paidCash: form({ terms: 'paid', paidVia: 'cash' }), paidBank: form({ terms: 'paid', paidVia: 'bank', dueDate: '' }), paidBadVia: form({ terms: 'paid', paidVia: 'cheque' }),
    laterNoDue: form({ dueDate: '' }), dueBefore: form({ dueDate: '2026-09-17' }), dueSame: form({ dueDate: '2026-09-18' }), longNote: form({ note: 'n'.repeat(400) }),
    nothing: undefined, empty: {},
  };
  for (const [k, f] of Object.entries(FORMS)) {
    same('form ' + k, oldCall('whsBuildSale', f, CTX), nu(N.whsBuildSale(f, CTX)));
    same('form ' + k + ' (default ctx: no today/now given, but a fixed `now`)', oldCall('whsBuildSale', f, { today: TODAY, now: 1 }), nu(N.whsBuildSale(f, { today: TODAY, now: 1 })));
  }
  const built = N.whsBuildSale(FORMS.pct20, CTX);
  s.eq('20% discount on 3490 is 698', built.data.discount, 698);
  s.eq('total is subtotal minus discount', built.data.total, 3490 - 698);
  s.eq('the over-cap rupee discount is refused', !!N.whsBuildSale(FORMS.rsOver, CTX).error, true);
  s.eq('three duplicate lines make 3 qty and 3 x 3490', N.whsBuildSale(FORMS.duplicateLines, CTX).data.subtotal, 10470);

  s.section('5 reading the ledger: collected, overdue, money in');
  for (const x of SALES.concat([null, {}])) {
    const id = x && (x._id || x.orderNo) || String(x);
    same('collected ' + id, oldCall('whsCollected', x), nu(N.whsCollected(x)));
    same('overdue ' + id, oldCall('whsIsOverdue', x, TODAY), nu(N.whsIsOverdue(x, TODAY)));
    same('moneyIn ' + id, oldCall('whsMoneyIn', x), nu(N.whsMoneyIn(x)));
    same('handKey ' + id, oldCall('whsHandKey', x), nu(N.whsHandKey(x)));
  }
  s.eq('due today is NOT overdue', N.whsIsOverdue(SALES.find(x => x._id === 'L3'), TODAY), false);
  s.eq('due yesterday is overdue', N.whsIsOverdue(SALES.find(x => x._id === 'L2'), TODAY), true);
  s.eq('a voided pay-later is never overdue', N.whsIsOverdue(SALES.find(x => x._id === 'V2'), TODAY), false);
  s.eq('a collected bill is not overdue', N.whsIsOverdue(SALES.find(x => x._id === 'C1'), TODAY), false);
  s.eq('a voided sale puts no money in hand', N.whsMoneyIn(SALES.find(x => x._id === 'V1')), null);

  s.section('6 handovers (pending / changed / orphans / outside)');
  for (const [label, sales, confs, opts] of [
    ['full ledger', SALES, CONFS, {}],
    ['truncated read', SALES, CONFS, { truncated: true }],
    ['no confirmations', SALES, [], {}],
    ['no sales', [], CONFS, { truncated: true }],
    ['nulls', null, null, null],
    ['only voids', SALES.filter(x => x.status === 'void'), CONFS, {}],
  ]) {
    const o = oldCall('whsHandovers', sales, confs, opts), w = nu(N.whsHandovers(sales, confs, opts));
    same('handovers: ' + label, o, w);
    s.ok(label + ' has items array', Array.isArray(w.items));
  }
  const H = N.whsHandovers(SALES, CONFS, {});
  s.eq('pending: P3 (confirmation voided), N1 and G1 (never confirmed)', H.pending.map(x => x.sale._id).sort().join(), 'G1,N1,P3');
  s.ok('P1 is received and unchanged', (() => { const i = H.items.find(x => x.sale._id === 'P1'); return i.confs.length === 1 && !i.changed })());
  s.ok('P2 changed total shows changed', H.items.find(x => x.sale._id === 'P2').changed);
  s.ok('C1 cash vs bank shows changed', H.items.find(x => x.sale._id === 'C1').changed);
  s.ok('P3 voided confirmation sends it back to pending', H.pending.some(x => x.sale._id === 'P3'));
  s.ok('R1 earlier version is flagged earlier', H.items.find(x => x.sale._id === 'R1').earlier);
  s.eq('orphans: the voided sale and the unknown order', H.orphans.map(e => e._id).sort().join(), 'c5,c7');
  s.eq('truncated: the unknown order is outside, not an orphan', N.whsHandovers(SALES, CONFS, { truncated: true }).outside.map(e => e._id).join(), 'c7');

  s.section('7 hand status (unknown / waiting / received) and the summary tiles');
  const cases = [['loaded, no error', true, null, CONF_OK], ['not loaded yet', false, null, { loaded: false, err: null, confs: [] }], ['read failed', true, { code: 'permission-denied', message: 'no' }, { loaded: true, err: { code: 'permission-denied' }, confs: CONFS }], ['loaded, nothing confirmed', true, null, { loaded: true, err: null, confs: [] }]];
  for (const [label, loaded, err, conf] of cases) {
    setConf(conf.confs, loaded, err);
    for (const x of SALES) same(`${label}: handStatus ${x._id}`, oldCall('whsHandStatus', x), nu(N.whsHandStatus(x, conf)));
    same(`${label}: summary`, oldCall('whsSummary', SALES, TODAY), nu(N.whsSummary(SALES, TODAY, conf)));
    same(`${label}: summary of nothing`, oldCall('whsSummary', [], TODAY), nu(N.whsSummary([], TODAY, conf)));
    same(`${label}: summary of null`, oldCall('whsSummary', null, TODAY), nu(N.whsSummary(null, TODAY, conf)));
  }
  setConf(CONFS, true, null);
  const sum = N.whsSummary(SALES, TODAY, CONF_OK);
  s.eq('today total (P1 only; the voided one is out)', sum.todayTotal, 2000);
  s.eq('overdue is L2 and C3 (unknown collection method counts as not collected)', sum.overdueTotal, 3500 + 900);
  s.eq('pay-later customers counted by phone (Bilal x2, Sana, and C3 on the default phone)', sum.laterCustomers, 3);
  s.eq('pay-later total is L1 + L2 + L3 + C3 (unknown via is not collected)', sum.laterTotal, 8000 + 3500 + 1500 + 900);
  s.ok('summary equal on the hand-set conf (old globals) and new args', J(oldCall('whsSummary', SALES, TODAY)) === J(nu(N.whsSummary(SALES, TODAY, CONF_OK))));

  s.section('8 filters and search');
  const QS = ['', '   ', 'bilal', 'BILAL tee', 'so', 'P1', 'dupe', 'gp092-m', '0300', '03004445555', '+92 300 4445555', '(0300) 444', '4445', '3004445', 'zzz', 'awaiting', 'note'];
  for (const [label, loaded, err, conf] of [cases[0], cases[2], cases[3], cases[1]]) {
    setConf(conf.confs, loaded, err);
    for (const [fk] of N.WHS_FILTERS.concat([['nonsense'], [undefined], [null]])) {
      for (const q of QS) {
        const o = oldCall('whsFilterSales', SALES, fk, q, TODAY), w = nu(N.whsFilterSales(SALES, fk, q, TODAY, conf));
        if (J(o) !== J(w)) s.ok(`${label} filter ${fk} q ${q}`, false, 'old ' + o.length + ' vs new ' + w.length);
      }
      same(`${label}: filter ${fk} (no search) ids`, oldCall('whsFilterSales', SALES, fk, '', TODAY).map(x => x._id), nu(N.whsFilterSales(SALES, fk, '', TODAY, conf)).map(x => x._id));
    }
  }
  setConf(CONFS, true, null);
  s.ok('every filter x search combination equal', true);
  s.eq('overdue filter = L2, C3', N.whsFilterSales(SALES, 'overdue', '', TODAY, CONF_OK).map(x => x._id).join(), 'L2,C3');
  s.eq('void filter = V1,V2', N.whsFilterSales(SALES, 'void', '', TODAY, CONF_OK).map(x => x._id).join(), 'V1,V2');
  s.eq('all filter keeps the voided ones too', N.whsFilterSales(SALES, 'all', '', TODAY, CONF_OK).length, SALES.length);
  s.eq('a search by phone digits finds both of Bilal\'s bills', N.whsFilterSales(SALES, 'all', '0300 444 5555', TODAY, CONF_OK).map(x => x._id).join(), 'L1,L2');
  s.eq('an order-number-like query never searches by phone', N.phoneQuery('SO0334'), '');

  s.section('9 collecting a pay-later bill');
  const L1 = SALES.find(x => x._id === 'L1');
  const COLS = [
    [L1, { via: 'cash', date: '2026-09-24' }], [L1, { via: 'bank', date: TODAY }], [L1, { via: 'cash', date: '2026-09-26' }], [L1, { via: 'cash', date: '2026-09-09' }],
    [L1, { via: 'cash', date: '2026-09-10' }], [L1, { via: '', date: TODAY }], [L1, { via: 'cheque', date: TODAY }], [L1, { via: 'cash', date: 'nope' }], [L1, { via: 'cash' }],
    [SALES.find(x => x._id === 'C1'), { via: 'cash', date: TODAY }], [SALES.find(x => x._id === 'P1'), { via: 'cash', date: TODAY }], [SALES.find(x => x._id === 'V2'), { via: 'cash', date: TODAY }],
    [null, { via: 'cash', date: TODAY }], [L1, null],
  ];
  COLS.forEach(([x, f], i) => same('collect case ' + i, oldCall('whsCollectPatch', x, f, CTX), nu(N.whsCollectPatch(x, f, CTX))));
  same('collect with no ctx but a fixed now', oldCall('whsCollectPatch', L1, { via: 'cash', date: '2026-09-10' }, { now: 5, today: TODAY }), nu(N.whsCollectPatch(L1, { via: 'cash', date: '2026-09-10' }, { now: 5, today: TODAY })));
  s.eq('collected patch is exactly the five fields', Object.keys(N.whsCollectPatch(L1, { via: 'cash', date: TODAY }, CTX).patch).sort().join(), 'collectedAt,collectedBy,collectedByName,collectedDate,collectedVia');

  s.section('10 date helpers and normalisers');
  for (const d of ['2026-09-25', '2026-02-30', '2026-13-01', '26-09-25', '', null, 'x', '2024-02-29']) same('isDay ' + d, oldCall('_whsIsDay', d), nu(N.isDay(d)));
  for (const [a, b] of [['2026-09-01', '2026-09-25'], ['2026-09-25', '2026-09-01'], ['2026-12-31', '2027-01-01']]) same(`daysBetween ${a} ${b}`, oldCall('_whsDaysBetween', a, b), nu(N.daysBetween(a, b)));
  for (const d of ['2026-09-05', 'junk', '', null]) same('fmtDay ' + d, oldCall('_whsFmtDay', d), nu(N.fmtDay(d)));
  for (const v of [0, 1234567, -4500, 12.6, null, 'x']) same('fmtRs ' + v, oldCall('_whsRs', v), nu(N.fmtRs(v)));
  for (const p of ['0300 1112222', '+92 300 1112222', '0092 300 1112222', '3001112222', '03001112', '021 1234567', '0211234567', '', null]) same('phone ' + p, oldCall('whsPhone', p), nu(N.whsPhone(p)));
  for (const p of ['0300', '+92 300 111', 'SO334', '', '0092 300 1112222', '92300111']) same('phoneQuery ' + p, oldCall('_whsPhoneQuery', p), nu(N.phoneQuery(p)));
  for (const o of ['so0334', ' SO 0334 ', 'a', '!!', null, 'x'.repeat(41)]) same('orderId ' + o, oldCall('whsOrderId', o), nu(N.whsOrderId(o)));
  for (const u of [BILL.url, 'http://res.cloudinary.com/x', 'https://evil.example/x', 'https://res.cloudinary.com/a b', null, 5]) same('billUrl ' + u, oldCall('whsBillUrl', u), nu(N.whsBillUrl(u)));
  for (const k of ['GP092-M', 'gp092-m', 'GP092', 'GST001-T-M', 'X1', '', null]) same('articleCode ' + k, oldCall('whsArticleCode', k), nu(N.whsArticleCode(k)));
  s.eq('whsToday is a day', N.isDay(N.whsToday()), true);
  same('whsToday equals the old one', app.run('whsToday()'), N.whsToday());

  return s;
};
