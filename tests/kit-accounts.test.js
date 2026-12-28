/* Store Accounts money logic of the new kit (ui-kit/src/logic/accounts.js) against today's js/store-accounts.js: plain node.
   Loads the REAL old file in the harness (clock pinned) and the NEW pure module, loads the same made-up ledger into both (the old one through its
   module globals, the new one as an argument) and asserts deep equality of: every entry's effect (payment, cash_in, transfer, float_out / float_in,
   runner_pay, adjust, opening, credit purchase with lines edited down so amount != sum of lines, voided, pending, unknown accounts), per-account balances
   (all four accounts, up to a date, with and without a closed month, old-style cashBook/mcbBook closes and new books:{}), vendor payables, aging buckets
   (FIFO, overdue per terms, advance, balance at close), runners owed, open floats, the rate card and the latest rate, the purchase-form total and the
   review flags. Also: an open edit form (the edited entry left out / its preview put in).
   Nothing is written by either side; the old file's writes, REST commits and stock writes are not touched. Made-up figures only. */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const harness = require('./harness');
const { suite, ROOT } = harness;
const J = v => JSON.stringify(v);
const LS = { getItem: () => null, setItem() {}, removeItem() {} };
const OWNER = { uid: 'u1', u: 'afnan', name: 'Afnan', role: 'owner', email: 'afnan@groovy.op' };
const TODAY = '2026-09-25';

let n = 0;
const E = o => Object.assign({ _id: 'e' + (++n), type: 'cash_in', date: '2026-09-10', month: '2026-09', ts: n, status: 'posted', amount: 0, account: null, toAccount: null, vendorId: null, person: '', source: null, floatId: null, lines: [], category: '', ref: '', photo: null }, o || {});
const V1 = { _id: 'v1', name: 'Thread House', terms: { mode: 'credit', creditDays: 15 } };
const V2 = { _id: 'v2', name: 'Packing Co', terms: { mode: 'monthly' } };
const V3 = { _id: 'v3', name: 'Water Man', terms: { mode: 'weekly' } };
const V4 = { _id: 'v4', name: 'Cash Shop', terms: { mode: 'cash' } };
const V5 = { _id: 'v5', name: 'No Terms' };
const VENDORS = [V1, V2, V3, V4, V5];
const L = (itemCode, desc, qty, rate, unit) => ({ itemCode, desc, qty, rate, unit: unit || 'pcs', total: Math.round(qty * rate) });

function ledger() {
  n = 0;
  return [
    E({ type: 'opening', date: '2026-08-01', month: '2026-08', vendorId: 'v1', amount: 10000 }),
    E({ type: 'cash_in', date: '2026-08-02', month: '2026-08', account: 'cash', amount: 50000, src: 'wh', whSale: 'SO1#0', whOrder: 'SO1', whSaleTotal: 50000 }),                  // warehouse handover (closed month)
    E({ type: 'purchase', date: '2026-08-05', month: '2026-08', vendorId: 'v1', source: 'credit', amount: 4000, lines: [L('NL1', 'Neck label', 100, 40)], ref: 'B-7' }),
    E({ type: 'cash_in', date: '2026-09-01', account: 'cash', amount: 20000 }),
    E({ type: 'cash_in', date: '2026-09-02', account: 'mcb', amount: 15000.4, src: 'wh', whSale: 'SO2#0', whOrder: 'SO2', whSaleTotal: 15000 }),                              // warehouse bank handover
    E({ type: 'cash_in', date: '2026-09-02', account: 'ubl', amount: 700 }),
    E({ type: 'cash_in', date: '2026-09-02', account: 'nowhere', amount: 999 }),                                                            // unknown account: no effect
    E({ type: 'transfer', date: '2026-09-03', account: 'cash', toAccount: 'groovymcb', amount: 5000 }),
    E({ type: 'transfer', date: '2026-09-03', account: 'mcb', toAccount: 'other', amount: 300 }),                                          // 'other' is not a money account
    E({ type: 'purchase', date: '2026-09-03', vendorId: 'v1', source: 'credit', amount: 3600, lines: [L('NL1', 'Neck label', 100, 40), L('ZP1', 'Zip 5in', 50, 12.5)], ref: 'B-9' }),   // lines sum 4625, edited down to 3600
    E({ type: 'purchase', date: '2026-09-04', vendorId: 'v2', source: 'credit', amount: 8000, lines: [L('PK1', 'Poly bag', 800, 10)] }),
    E({ type: 'purchase', date: '2026-09-05', vendorId: 'v4', source: 'cash', account: 'cash', amount: 1250, lines: [L('', 'Tape roll', 5, 250)] }),
    E({ type: 'purchase', date: '2026-09-05', source: 'cash', account: 'mcb', amount: 2200, payee: 'Auto Parts', lines: [{ itemCode: '', desc: 'Belt', qty: 1, rate: 2200 }] }),
    E({ type: 'purchase', date: '2026-09-06', vendorId: 'v3', source: 'credit', amount: 600, lines: [L('', 'Water', 6, 100)] }),
    E({ type: 'purchase', date: '2026-09-06', vendorId: 'v1', source: 'credit', amount: 9999, status: 'void', lines: [L('NL1', 'Neck label', 10, 9999)] }),     // voided: nothing
    E({ type: 'purchase', date: '2026-09-06', vendorId: 'v1', source: 'credit', amount: 7777, status: 'pending' }),                           // pending: nothing
    E({ type: 'payment', date: '2026-09-07', vendorId: 'v1', account: 'mcb', amount: 6000, ref: 'chq' }),                                   // pays the opening and part of B-9
    E({ type: 'payment', date: '2026-09-08', vendorId: 'v2', account: 'other', amount: 2000 }),                                             // paid outside the accounts: payable drops, no money moves
    E({ type: 'payment', date: '2026-09-08', vendorId: 'v5', account: 'cash', amount: 1500 }),                                              // overpaid: advance
    E({ _id: 'FLOAT1', type: 'float_out', date: '2026-09-09', account: 'cash', person: 'Noman', amount: 3000, category: 'Store purchase' }),
    E({ type: 'purchase', date: '2026-09-09', source: 'float', floatId: 'FLOAT1', person: 'Noman', amount: 2000, lines: [L('', 'Glue', 2, 1000)] }),
    E({ type: 'purchase', date: '2026-09-10', source: 'float', floatId: 'FLOAT1', person: 'noman', amount: 1800, lines: [L('', 'Tape', 3, 600)] }),           // overspent by 800
    E({ type: 'float_in', date: '2026-09-11', account: 'cash', floatId: 'FLOAT1', person: 'Noman', amount: 100 }),
    E({ type: 'runner_pay', date: '2026-09-12', account: 'cash', person: ' NOMAN ', amount: 300 }),
    E({ type: 'float_out', date: '2026-09-12', account: 'mcb', person: 'Kashif', amount: 1000 }),                                            // open float, nothing used
    E({ type: 'float_out', date: '2026-09-13', account: 'cash', person: 'Imran', amount: 500 }),
    E({ type: 'float_in', date: '2026-09-14', account: 'cash', floatId: 'LOOSE', person: 'Imran', amount: 50 }),                           // return against a float with no float_out in the read
    E({ type: 'runner_pay', date: '2026-09-15', account: 'other', person: 'Imran', amount: 40 }),
    E({ type: 'adjust', date: '2026-09-16', account: 'cash', amount: -250 }),
    E({ type: 'adjust', date: '2026-09-16', account: 'mcb', amount: 125.6 }),
    E({ type: 'cash_in', date: '2026-09-20', account: 'cash', amount: 1000, status: 'void' }),
    E({ type: 'cash_in', date: '2026-09-21', account: 'cash', amount: 2500, status: 'pending' }),
    E({ type: 'purchase', date: '2026-09-22', vendorId: 'v1', source: 'credit', amount: 0, lines: [] }),                                   // zero bill
    E({ type: 'purchase', date: '2026-09-23', vendorId: 'v1', source: 'credit', amount: 5000.5, lines: [L('NL1', 'Neck label', 100, 50.005)], ref: 'B-12' }),   // paisa rate, rounded total
    E({ type: 'purchase', date: '2026-09-24', vendorId: 'v2', source: 'credit', amount: 1200, lines: [L('PK1', 'Poly bag', 100, 12), L('', '  Gift Box ', 10, 0), L('', '   ', 1, 5)] }),
    E({ type: 'weird', date: '2026-09-24', account: 'cash', amount: 9 }),                                                                 // unknown type: no effect
    null,
  ].filter(Boolean);
}
const CLOSE_AUG = { _id: '2026-08', month: '2026-08', books: { cash: 30000, mcb: 12000, groovymcb: 0, ubl: 100 }, payables: { v1: 14000, v2: 500, v9: -50 } };
const CLOSE_OLD = { _id: '2026-07', month: '2026-07', cashBook: 22222, mcbBook: 8888, payables: { v1: 2000 } };
const CLOSE_PART = { _id: '2026-08', month: '2026-08', books: { cash: 'x', mcb: 5 }, cashBook: 77, ubl: 1, payables: {} };

module.exports = async function () {
  const s = suite('kit-accounts');
  const N = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/accounts.js')).href);
  const app = harness.loadApp({ files: ['js/store.js', 'js/store-accounts.js'], session: OWNER, currentPage: 'acct-ledger', globals: { localStorage: LS } });
  app.run(`_acctToday=function(){return ${J(TODAY)};};1`);
  const setOld = st => app.run(`acctEntries=${J(st.entries)};acctVendors=${J(st.vendors || [])};acctCloses=${J(st.closes || [])};acctSettings=${J(st.settings || null)};_acctEditId=${J(st.editId || null)};_acctEditPreview=${J(st.editPreview || null)};1`);
  const oldCall = (fn, ...args) => { app.run('globalThis.__a=' + J(args)); const r = app.run('JSON.stringify((function(){const r=' + fn + '(...globalThis.__a);return r===undefined?"__undef":r})())'); return JSON.parse(r); };
  const nu = v => JSON.parse(J(v === undefined ? '__undef' : v));
  const same = (label, a, b) => s.ok(label, J(a) === J(b), J(a) === J(b) ? undefined : 'old ' + J(a).slice(0, 400) + ' vs new ' + J(b).slice(0, 400));

  const ENTRIES = ledger();
  const SETTINGS = [null, { approvalLimit: 5000, receiptRequiredAbove: 1000 }, { approvalLimit: 0, receiptRequiredAbove: 0 }];
  const STATES = {
    'no close': { entries: ENTRIES, vendors: VENDORS, closes: [] },
    'new-style close (Aug)': { entries: ENTRIES, vendors: VENDORS, closes: [CLOSE_AUG] },
    'old-style close (cashBook/mcbBook)': { entries: ENTRIES, vendors: VENDORS, closes: [CLOSE_OLD] },
    'two closes (last wins)': { entries: ENTRIES, vendors: VENDORS, closes: [CLOSE_OLD, CLOSE_AUG] },
    'odd close fields': { entries: ENTRIES, vendors: VENDORS, closes: [CLOSE_PART] },
    'edit form open on a payment': { entries: ENTRIES, vendors: VENDORS, closes: [CLOSE_AUG], editId: ENTRIES.find(e => e.type === 'payment' && e.vendorId === 'v1')._id },
    'edit preview replaces a purchase': { entries: ENTRIES, vendors: VENDORS, closes: [], editId: null, editPreview: Object.assign({}, ENTRIES.find(e => e.ref === 'B-9'), { amount: 1000 }) },
    'edit preview of a new entry': { entries: ENTRIES, vendors: VENDORS, closes: [], editPreview: E({ _id: 'NEW', type: 'cash_in', account: 'cash', amount: 123, date: '2026-09-25' }) },
    'empty ledger': { entries: [], vendors: [], closes: [] },
  };

  s.section('1 constants and small helpers');
  same('accounts list', oldCall('(()=>ACCT_ACCOUNTS)'), N.ACCT_ACCOUNTS);
  same('other', oldCall('(()=>ACCT_OTHER)'), N.ACCT_OTHER);
  same('defaults', oldCall('(()=>ACCT_DEFAULTS)'), nu(N.ACCT_DEFAULTS));
  same('zeroAccounts', oldCall('_acctZeroAccounts'), N.zeroAccounts());
  for (const k of ['cash', 'mcb', 'groovymcb', 'ubl', 'other', '', null, 'x']) { same('isMoney ' + k, oldCall('_acctIsMoney', k), N.isMoney(k)); same('isBank ' + k, oldCall('_acctIsBank', k), N.isBank(k)); }
  for (const [a, b] of [['2026-09-01', '2026-09-25'], ['2026-09-25', '2026-09-01'], ['2026-12-31', '2027-01-01']]) same('daysBetween', oldCall('_acctDaysBetween', a, b), N.daysBetween(a, b));
  for (const m of ['2026-08', '2026-13', 'x']) same('monthLabel ' + m, oldCall('_acctMonthLabel', m), N.monthLabel(m));
  same('runnerKey', oldCall('_acctRunnerKey', '  NoMan '), N.runnerKey('  NoMan '));

  s.section('2 each entry\'s effect on every account, payable and float');
  for (const e of ENTRIES.concat([null, undefined, {}, { type: 'purchase', amount: 100 }, { type: 'payment', amount: '250.5', account: 'mcb' }, { type: 'payment', amount: 250.5, account: 'ubl' }])) {
    same('effect ' + (e ? (e.type || '?') + ' ' + (e.amount) + ' ' + (e.status || '') + ' ' + (e.account || '') : String(e)), oldCall('_acctEffect', e), nu(N.acctEffect(e)));
  }
  const fx = N.acctEffect(ENTRIES.find(e => e.ref === 'B-9'));
  s.eq('a credit purchase edited down books its AMOUNT as payable, not the sum of its lines', fx.payable, 3600);
  s.eq('a payment to Other moves no account but drops the payable', J(N.acctEffect(ENTRIES.find(e => e.account === 'other' && e.type === 'payment'))), J(Object.assign(N.zeroAccounts(), { payable: -2000, floatOut: 0, floatUsed: 0, floatBack: 0, runnerPaid: 0 })));
  s.eq('a voided entry has no effect', N.acctEffect(ENTRIES.find(e => e.status === 'void')).payable, 0);

  for (const [label, base] of Object.entries(STATES)) {
    for (const [si, settings] of SETTINGS.entries()) {
      if (si && !/no close|new-style/.test(label)) continue;
      const st = Object.assign({}, base, { settings });
      setOld(st);
      const t = label + (si ? ' / settings ' + si : '');
      s.section('3 ledger: ' + t);
      same('lastClose', oldCall('_acctLastClose'), nu(N.lastClose(st)));
      same('live', oldCall('_acctLive').map(e => e._id), nu(N.acctLive(st).map(e => e._id)));
      same('live incl. closed', oldCall('_acctLive', true).map(e => e._id), nu(N.acctLive(st, true).map(e => e._id)));
      same('balances now', oldCall('_acctBalances'), nu(N.acctBalances(st)));
      for (const d of ['2026-09-01', '2026-09-03', '2026-09-09', '2026-09-12', '2026-09-30', '2026-01-01']) same('balances up to ' + d, oldCall('_acctBalances', d), nu(N.acctBalances(st, d)));
      same('open floats', oldCall('_acctOpenFloats'), nu(N.openFloats(st)));
      same('runner owed', oldCall('_acctRunnerOwed'), nu(N.runnerOwed(st)));
      for (const d of ['2026-09-10', '2026-09-12', '2026-09-30']) same('runner owed up to ' + d, oldCall('_acctRunnerOwed', d), nu(N.runnerOwed(st, d)));
      for (const nm of ['Noman', ' NOMAN', 'imran', 'ghost', '']) same('runner owed to ' + nm, oldCall('_acctRunnerOwedTo', nm), N.runnerOwedTo(st, nm));
      same('total runner owed', oldCall('_acctTotalRunnerOwed'), N.totalRunnerOwed(st));
      same('total payables', oldCall('_acctTotalPayables'), N.totalPayables(st));
      for (const v of ['v1', 'v2', 'v3', 'v4', 'v5', 'v9', 'nobody', null]) {
        same('vendor balance ' + v, oldCall('_acctVendorBalance', v), N.vendorBalance(st, v));
        same('aging ' + v, oldCall('_acctVendorAging', v), nu(N.vendorAging(st, v, TODAY)));
      }
      same('rate card (all vendors)', oldCall('_acctRateCard', null), nu(N.rateCard(st, null)));
      for (const v of ['v1', 'v2', 'v4', 'v9']) same('rate card ' + v, oldCall('_acctRateCard', v), nu(N.rateCard(st, v)));
      for (const [ic, v] of [['NL1', 'v1'], ['NL1', 'v2'], ['NL1', null], ['PK1', 'v1'], ['ZP1', null], ['', 'v1'], ['NOPE', null]]) same(`latest rate ${ic} ${v}`, oldCall('_acctLatestRate', ic, v), nu(N.latestRate(st, ic, v)));
      for (const e of ENTRIES) same('vendor name ' + e._id, oldCall('_acctVendorName', e), N.vendorName(st, e));
    }
  }

  s.section('4 the figures themselves (hand-checked, so a shared mistake would show)');
  {
    const st = { entries: ENTRIES, vendors: VENDORS, closes: [CLOSE_AUG] };
    const b = N.acctBalances(st);
    // The August close is the checkpoint: 30000 cash, 12000 MCB, 100 UBL; only entries after it count.
    s.eq('cash', b.cash, 30000 + 20000 - 5000 - 1250 - 1500 - 3000 + 100 - 300 - 500 + 50 - 250);
    s.eq('mcb: close + warehouse bank handover - purchase - payment - float + adjust', b.mcb, Math.round(12000 + 15000.4 - 2200 - 6000 - 1000 - 300 + 125.6 + 0));
    s.eq('ubl', b.ubl, 100 + 700);
    s.eq('groovymcb', b.groovymcb, 5000);
    s.eq('v1 payable: close 14000 + 3600 + 5000.5 rounds to 5001 - payment 6000', b.payables.v1, 14000 + 3600 + 5001 - 6000);
    s.eq('total of payables counts only the positive ones', N.totalPayables(st), Object.values(b.payables).filter(v => v > 0).reduce((a, v) => a + v, 0));
    const ag = N.vendorAging(st, 'v1', TODAY);
    s.eq('aging balance equals the payable', ag.balance, b.payables.v1);
    s.ok('credit terms 15 days: the 4 Sep bill is overdue on 25 Sep', ag.overdue > 0);
    s.eq('Noman is owed: spent 3800 + returned 100 - float 3000 = 900 over, less 300 settled', N.runnerOwed(st).noman.owed, 600);
  }

  s.section('5 the purchase form total and the review flags');
  const LINES = [
    [], [{ qty: 2, rate: 1000 }], [{ qty: '3', rate: '33.33' }, { qty: 1.5, rate: 3 }], [{ qty: 100, rate: 50.005 }], [{ qty: 'x', rate: 5 }, {}, { qty: 4 }], [{ qty: 3, rate: 33.33 }, { qty: 3, rate: 33.33 }],
    [{ qty: 7, rate: 0.5 }, { qty: 7, rate: 0.5 }, { qty: 7, rate: 0.5 }],
  ];
  for (const [i, ls] of LINES.entries()) {
    app.run(`_acctFormLines=${J(ls)};1`);
    for (const [kind, amt] of [['stock', ''], ['expense', '1500.4'], ['expense', 'abc'], ['expense', ''], ['expense', '2500.5']]) {
      const old = (() => {
        app.run(`globalThis.__orig=document.getElementById;document.getElementById=function(i){return ${J({ 'f-kind': { value: kind }, 'f-exp-amount': { value: amt } })}[i]||null;};1`);
        const r = app.run('_acctFormTotal()');
        app.run('document.getElementById=globalThis.__orig;1');
        return r;
      })();
      same(`form total lines#${i} ${kind} ${amt}`, old, N.formTotal(kind, amt, ls));
    }
  }
  s.eq('three lines of 3 x 33.33 each round per line (100 each)', N.formTotal('stock', '', [{ qty: 3, rate: 33.33 }, { qty: 3, rate: 33.33 }]), 200);
  const FL = [
    { type: 'purchase', amount: 100 }, { type: 'purchase', amount: 2000 }, { type: 'purchase', amount: 2001 }, { type: 'purchase', amount: 2001, photo: 'https://x/y.jpg' }, { type: 'purchase', amount: 2001, meterKey: 'm1' },
    { type: 'payment', amount: 5001 }, { type: 'runner_pay', amount: -5001 }, { type: 'cash_in', amount: 999999 }, { type: 'transfer', amount: 999999 }, { type: 'float_in', amount: 999999 }, { type: 'float_out', amount: 999999 },
    { type: 'adjust', amount: -10 }, { type: 'adjust', amount: 6000 }, { type: 'opening', amount: 1 }, {}, { type: 'purchase' },
  ];
  for (const [si, settings] of SETTINGS.entries()) {
    setOld({ entries: [], settings });
    for (const f of FL) same(`flags settings#${si} ${J(f)}`, oldCall('_acctReviewFlags', f), nu(N.reviewFlags({ entries: [], settings }, f)));
  }
  s.eq('over the limit and no receipt both flag', J(N.reviewFlags({ entries: [], settings: { approvalLimit: 5000 } }, { type: 'payment', amount: 5001 })), J(['over limit', 'no receipt']));
  s.eq('cash in is never flagged over limit', N.reviewFlags({ entries: [], settings: { approvalLimit: 10 } }, { type: 'cash_in', amount: 99999 }).length, 0);

  s.section('6 the read does not write');
  s.eq('no fetch or write was made by the old reads either', app.state.fetches.length + app.state.writes.length, 0);
  return s;
};
