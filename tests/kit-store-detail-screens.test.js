/* Store Accounts Runner, Category and Vendor new-look page hooks (js/store-accounts.js, _acctKit*): plain node, no browser.
   Flag off: today's page, byte for byte. Flag on: an empty host, and a vm whose numbers equal what the OLD page prints, book by book,
   with and without a filter. Actions call today's functions. The kit block writes nothing. */
'use strict';
const fs = require('fs'), path = require('path');
const harness = require('./harness');
const { suite, ROOT } = harness;
const FILES = ['js/store-stock-core.js', 'js/store.js', 'js/gatepass.js', 'js/gp-core.js', 'js/gp-parties.js', 'js/store-accounts.js'];
const LS = { getItem: () => null, setItem() {}, removeItem() {} };
const OWNER = { uid: 'u1', u: 'afnan', name: 'Afnan', role: 'owner', email: 'afnan@groovy.op' };
const pad = n => String(n).padStart(2, '0');
const dayStr = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return dayStr(d); };
const J = v => JSON.stringify(v);
const BASE = { allItems: [], allTransactions: [], allTemplates: [], allRequests: [], allActivePOs: [], allStoreCategories: [], allPoIssueRequests: [], allPoEditRequests: [], allPoShortfalls: [], auth: { currentUser: { getIdToken: async () => 'tok' } }, _ilPage: 1, _ilQ: '', _ilPO: '', _ilDir: '', IL_PER: 15, IL_MAX_PAGES: 1000, _invFilterCat: 'all', _invSearchQ: '', _invSort: 'category', localStorage: LS };
let seq = 0;
const E = (type, o) => Object.assign({ _id: 'e' + (++seq), type, date: daysAgo(0), month: daysAgo(0).slice(0, 7), ts: 1000 + seq, by: 'raees', byName: 'Raees', vendorId: null, vendorName: '', person: '', account: null, toAccount: null, source: null, floatId: null, amount: 0, status: 'posted', category: '', note: '', ref: '' }, o);
const V = (id, o) => Object.assign({ _id: id, name: id, kind: 'goods', terms: { mode: 'credit', creditDays: 30, creditLimit: 0, billDay: 0, expectedAmount: 0 }, active: true }, o);

function boot(kit) {
  const calls = [];
  const globals = Object.assign({}, BASE);
  if (kit) { globals.kitEnabled = k => /^Store(Runner|Category|Vendor)$/.test(k); globals.kitMount = (host, n, p, fb, key) => { calls.push({ host, n, p, fb, key }); return Promise.resolve(true); }; globals.kitUnmount = h => calls.push({ unmount: h }); }
  const a = harness.loadApp({ files: FILES, session: OWNER, currentPage: 'acct-vendor', globals });
  const entries = [
    E('cash_in', { account: 'cash', amount: 50000, date: daysAgo(40) }), E('cash_in', { account: 'mcb', amount: 90000, date: daysAgo(40) }),
    E('purchase', { source: 'cash', account: 'cash', amount: 1200, vendorId: 'thread', vendorName: 'thread', date: daysAgo(5), ref: 'B1' }),
    E('purchase', { source: 'credit', amount: 8000, vendorId: 'thread', vendorName: 'thread', date: daysAgo(4) }),
    E('payment', { account: 'mcb', amount: 3000, vendorId: 'thread', vendorName: 'thread', date: daysAgo(2) }),
    E('purchase', { source: 'cash', account: 'cash', amount: 700, vendorId: 'zip', vendorName: 'zip', date: daysAgo(1), status: 'void' }),
    E('transfer', { account: 'mcb', toAccount: 'cash', amount: 4000, date: daysAgo(1) }),
  ];
  a.run(`acctEntries=${J(entries)};acctVendors=${J([V('thread'), V('zip')])};acctCloses=[];acctSettings=null;_acctLoaded=true;1`);
  return { a, calls };
}
const rs = (a, n) => a.run(`_acctPKR(${J(n)})`);

module.exports = async function () {
  const s = suite('kit-store-detail-screens');
  const off = boot(false), on = boot(true);
  const seed = a => a.run(`acctSettings={runners:['Abbas']};_acctRunnerId='Abbas';_acctCategoryId='Fuel';_acctVendorId='thread';_acctVendorTab='statement';_acctVendorRange={from:'',to:''};1`);
  [off, on].forEach(x => {
    x.a.run(`acctEntries=acctEntries.concat(${J([
      E('float_out', { _id: 'f1', person: 'Abbas', amount: 5000, category: 'Fuel', date: daysAgo(3) }),
      E('purchase', { source: 'float', floatId: 'f1', person: 'Abbas', amount: 2000, category: 'Fuel', vendorName: 'Pump', date: daysAgo(2) }),
      E('purchase', { source: 'cash', account: 'cash', amount: 900, category: 'Fuel', vendorName: 'Pump', date: daysAgo(1) }),
    ])});1`);
    seed(x.a);
  });
  s.section('1 flag off: today\'s pages, byte for byte');
  s.eq('runner', off.a.run('_acctRunnerPage()'), off.a.run('_acctRunnerOldHtml()'));
  s.eq('category', off.a.run('_acctCategoryPage()'), off.a.run('_acctCategoryOldHtml()'));
  s.eq('vendor', off.a.run('_acctVendorPage()'), off.a.run('_acctVendorOldHtml()'));

  s.section('2 flag on: an empty host');
  s.eq('runner host', on.a.run('_acctRunnerPage()'), '<div id="acct-kit-host"></div>');
  s.eq('category host', on.a.run('_acctCategoryPage()'), '<div id="acct-kit-host"></div>');
  s.ok('vendor host plus the old passes card', on.a.run('_acctVendorPage()').startsWith('<div id="acct-kit-host"></div><div id="acct-kit-passes">'));

  s.section('3 runner: figures equal the old page');
  const rOld = on.a.run('_acctRunnerOldHtml()'), rm = JSON.parse(J(on.a.run('_acctKitRunnerModel()')));
  s.ok('found', rm.found && rm.name === 'Abbas');
  s.eq('tiles', rm.tiles.map(t => rs(on.a, t.v)).join('|'), [...rOld.matchAll(/<div class="acct-tile-v">([^<]*)<\/div>/g)].map(m => m[1]).join('|'));
  s.eq('rows in the old order', rm.rows.map(r => r.id).join(), [...rOld.matchAll(/acctOpenEntry\('([^']+)'\)/g)].map(m => m[1]).join());
  s.ok('has rows', rm.rows.length >= 2);
  on.a.run(`_acctRunnerId='Nobody';1`);
  s.eq('unknown runner is not found', JSON.parse(J(on.a.run('_acctKitRunnerModel()'))).found, false);
  on.a.run(`_acctRunnerId='Abbas';1`);

  s.section('4 category: figures equal the old page');
  const cOld = on.a.run('_acctCategoryOldHtml()'), cm = JSON.parse(J(on.a.run('_acctKitCategoryModel()')));
  s.ok('found', cm.found && cm.name === 'Fuel');
  s.eq('rows in the old order', cm.rows.map(r => r.id).join(), [...cOld.matchAll(/acctOpenEntry\('([^']+)'\)/g)].map(m => m[1]).join());
  s.eq('total equals the old total row', rs(on.a, cm.total), (cOld.match(/<tr class="tot">[\s\S]*?<b>([^<]*)<\/b>/) || [])[1]);
  s.eq('purchases tile', rs(on.a, cm.tiles[0].v), [...cOld.matchAll(/<div class="acct-tile-v">([^<]*)<\/div>/g)][0][1]);

  s.section('5 vendor: balance, statement, rates, unpaid bills');
  for (const tab of ['statement', 'rates', 'aging']) {
    on.a.run(`_acctVendorTab=${J(tab)};1`);
    const old = on.a.run('_acctVendorOldHtml()'), vm = JSON.parse(J(on.a.run('_acctKitVendorModel(_acctVendor("thread"))')));
    const tiles = [...old.matchAll(/<div class="acct-tile-v">([^<]*)<\/div>/g)].map(m => m[1]);
    s.eq(tab + ': balance and overdue tiles', [rs(on.a, vm.bal), rs(on.a, vm.overdue)].join('|'), tiles.slice(0, 2).join('|'));
    if (tab === 'statement') {
      s.eq('closing balance equals the old closing row', rs(on.a, vm.statement.closing), (old.match(/Closing balance<\/td><td class="num bal">([^<]*)</) || [])[1]);
      s.eq('statement rows in the old order', vm.statement.rows.map(r => r.id).join(), [...old.matchAll(/<tr class="[^"]*" onclick="window.acctOpenEntry\('([^']+)'\)"/g)].map(m => m[1]).join());
    }
    if (tab === 'aging') s.eq('unpaid bill count', vm.aging.unpaid.length, (old.match(/<td class="date">/g) || []).length);
    s.ok(tab + ': only that tab\'s data is built', ['statement', 'rates', 'aging'].filter(k => vm[k]).join() === tab);
  }
  on.a.run(`_acctVendorTab='statement';1`);

  s.section('6 actions call today\'s functions');
  const hits = [];
  on.a.run(`window.acctGo=x=>__h.push(['go',x]);window.acctForm=(t,p)=>__h.push(['form',t,p]);window.acctOpenEntry=x=>__h.push(['open',x]);window.acctVendorTab=t=>__h.push(['tab',t]);window.acctVendorWizard=x=>__h.push(['wiz',x]);window.acctOpenConsumable=x=>__h.push(['daily',x]);1`.replace('__h', 'globalThis.__h'));
  on.a.run('globalThis.__h=[];1');
  const ra = on.a.run('_acctKitRunnerActions()'); ra.give('Abbas'); ra.settle('Abbas'); ra.open('e1'); ra.back();
  const va = on.a.run('_acctKitVendorActions("thread")'); va.record(); va.pay(); va.edit(); va.tab('rates'); va.daily();
  const h = JSON.parse(J(on.a.run('globalThis.__h')));
  s.eq('runner and vendor buttons route to the old functions', h.map(x => x.join(':').replace(/\[object Object\]/, 'o')).join('|'),
    'form:float_out:[object Object]|form:runner_pay:[object Object]|open:e1|go:acct-vendors|form:purchase:[object Object]|form:payment:[object Object]|wiz:thread|tab:rates|daily:thread'.replace(/\[object Object\]/g, 'o'));
  s.section('7 the kit block writes nothing');
  const blk = fs.readFileSync(path.join(ROOT, 'js/store-accounts.js'), 'utf8').split('// ── Kit pages: Runner, Category, Vendor')[1].split('window.acctSetView=')[0];
  s.ok('no fsSet, fsAdd, fsDelete or batch in the kit block', !/fsSet|fsAdd|fsDelete|writeBatch|updateDoc|setDoc|addDoc/.test(blk));
  return s;
};
