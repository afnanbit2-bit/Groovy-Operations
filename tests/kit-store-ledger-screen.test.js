/* Store Accounts Ledger new-look screen hook (js/store-accounts.js, _acctKit*): plain node, no browser.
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
  if (kit) { globals.kitEnabled = k => k === 'StoreLedger' || k === 'StoreVendors'; globals.kitMount = (host, n, p, fb, key) => { calls.push({ host, n, p, fb, key }); return Promise.resolve(true); }; globals.kitUnmount = h => calls.push({ unmount: h }); }
  const a = harness.loadApp({ files: FILES, session: OWNER, currentPage: 'acct-ledger', globals });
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
  const s = suite('kit-store-ledger-screen');
  s.section('1 flag off');
  const off = boot(false);
  s.eq('flag off draws today\'s ledger', off.a.run('_acctLedgerPage()'), off.a.run('_acctLedgerOldHtml()'));
  s.ok('and it is the old markup', off.a.run('_acctLedgerPage()').includes('acct-tiles'));

  s.section('2 flag on: host and model');
  const on = boot(true);
  s.eq('flag on returns an empty host', on.a.run('_acctLedgerPage()'), '<div id="acct-kit-host"></div>');
  const views = ['all', 'cash', 'mcb', 'payables'];
  for (const withFilter of [false, true]) for (const v of views) {
    on.a.run(`_acctView=${J(v)};_acctPage=0;_acctPeriod.preset='all';_acctFilter.type='';_acctFilter.vendor=${J(withFilter ? 'thread' : '')};_acctFilter.q='';1`);
    const old = on.a.run('_acctLedgerOldHtml()');
    const vm = JSON.parse(J(on.a.run('_acctKitLedgerModel()')));
    const tag = v + (withFilter ? ' + vendor filter' : '');
    const tiles = [...old.matchAll(/<div class="acct-tile-v">([^<]*)<\/div>/g)].map(m => m[1]);
    s.eq(tag + ': tile values equal the old tiles', vm.tiles.map(t => rs(on.a, t.value)).join('|'), tiles.join('|'));
    const rowsHtml = (old.match(/<tbody>([\s\S]*?)<\/tbody>/) || [])[1] || '';
    const oldRows = rowsHtml.split('<tr ').slice(1);
    s.eq(tag + ': same number of rows', vm.rows.length, oldRows.filter(r => !/class="empty"/.test(r)).length);
    s.eq(tag + ': rows in the old order (newest first)', vm.rows.map(r => r.id).join(), [...old.matchAll(/acctOpenEntry\('([^']+)'\)/g)].map(m => m[1]).join());
    if (vm.book) {
      const bal = [...rowsHtml.matchAll(/<td class="num bal">([^<]*)<\/td>/g)].map(m => m[1]);
      s.eq(tag + ': running balance on every row', vm.rows.map(r => r.bal == null ? '' : rs(on.a, r.bal)).join('|'), bal.join('|'));
      const foot = old.match(/<tfoot>([\s\S]*?)<\/tfoot>/)[1];
      const cells = [...foot.matchAll(/<td class="num (?:bal|in|out)">([^<]*)<\/td>/g)].map(m => m[1]);
      const expect = [vm.opening != null ? rs(on.a, vm.opening) : '—', rs(on.a, vm.tin), rs(on.a, vm.tout), vm.closing != null ? rs(on.a, vm.closing) : '—'];
      s.eq(tag + ': opening, period totals and closing', cells.join('|'), expect.join('|'));
    } else {
      const sg = n => on.a.run(`_acctSigned(${J(n)})`);
      const foot = old.match(/<tfoot>([\s\S]*?)<\/tfoot>/)[1];
      const cells = [...foot.matchAll(/<td class="num">([^<]*)<\/td>/g)].map(m => m[1]);
      s.eq(tag + ': period net per account', cells.join('|'), vm.accounts.map(a => sg(vm.sums[a.key]) || '—').concat([sg(vm.sums.pay) || '—']).join('|'));
    }
  }
  on.a.run(`_acctView='all';_acctFilter.vendor='';1`);
  const vm2 = JSON.parse(J(on.a.run('_acctKitLedgerModel()')));
  s.eq('alerts: the same items the old page shows', vm2.alerts.length, [...on.a.run('_acctAlerts(_acctOpenFloats())').matchAll(/class="acct-alert /g)].length);
  s.ok('alert text carries no markup', vm2.alerts.every(a => a.segs.every(g => !/[<>]/.test(g.t))));

  s.section('3 mount and actions');
  on.a.run('document.body.innerHTML+="<div id=\\"main-content\\"><div id=\\"acct-kit-host\\"></div></div>";1');
  on.a.run('_acctLedgerKitMount()');
  const m = on.calls.find(c => c.n);
  s.ok('kitMount is called', !!m);
  if (m) {
    s.eq('screen name and flag key', m.n + ',' + m.key, 'StoreLedger,StoreLedger');
    on.a.run('globalThis.__c=[];window.acctSetView=v=>__c.push(["view",v]);window.acctSetPeriod=v=>__c.push(["period",v]);window.acctSetRange=(k,v)=>__c.push(["range",k,v]);window.acctSetFilter=(k,v)=>__c.push(["filter",k,v]);window.acctSearch=v=>__c.push(["q",v]);window.acctPageNav=n=>__c.push(["page",n]);window.acctOpenEntry=i=>__c.push(["open",i]);window.acctExportPrompt=()=>__c.push("export");1');
    const x = m.p.actions;
    x.setView('cash'); x.setPeriod('3m'); x.setRange('from', '2026-01-01'); x.setFilter('type', 'purchase'); x.search('thr'); x.pageNav(2); x.open('e1'); x.exportXlsx();
    s.eq('each action calls today\'s function', J(on.a.run('__c')), J([['view', 'cash'], ['period', '3m'], ['range', 'from', '2026-01-01'], ['filter', 'type', 'purchase'], ['q', 'thr'], ['page', 2], ['open', 'e1'], 'export']));
    s.eq('a typed search asks the next model to focus the search box', on.a.run('_acctKitFocusQ'), true);
    s.eq('and the model hands that on once', J([on.a.run('_acctKitLedgerModel().focusQ'), on.a.run('_acctKitLedgerModel().focusQ')]), '[true,false]');
  }

  s.section('5 vendors page');
  {
    const v = boot(true);
    v.a.run(`acctEntries=${J([
      E('cash_in', { account: 'cash', amount: 50000, date: daysAgo(40) }),
      E('purchase', { source: 'credit', amount: 8000, vendorId: 'thread', vendorName: 'thread', date: daysAgo(45) }),
      E('purchase', { source: 'credit', amount: 2500, vendorId: 'zip', vendorName: 'zip', date: daysAgo(3) }),
      E('float_out', { account: 'cash', amount: 1000, person: 'Abbas', date: daysAgo(6) }),
    ])};1`);
    const off = boot(false);
    off.a.run(`acctEntries=${J(v.a.run('acctEntries'))};1`);
    s.eq('flag off: today\'s vendors page, categories card included', off.a.run('_acctVendorsPage()'), off.a.run('_acctVendorsOldHtml()'));
    s.ok('flag on: the host, then today\'s categories card', v.a.run('_acctVendorsPage()').startsWith('<div id="acct-kit-host"></div>'));
    const old = v.a.run('_acctVendorsOldHtml(true)');
    const vm = JSON.parse(J(v.a.run('_acctKitVendorsModel()')));
    const body = old.split('<tbody>')[1].split('</tbody>')[0];
    const names = [...body.matchAll(/<td class="part"><b>([^<]*)<\/b>/g)].map(m => m[1]);
    s.eq('vendors: same order as the old table (most owed first)', vm.vendors.map(x => x.name).join('|'), names.slice(0, vm.vendors.length).join('|'));
    const owed = [...body.matchAll(/<td class="num[^"]*">([^<]*)<\/td>/g)].map(m => m[1]);
    const exp = vm.vendors.flatMap(x => [rs(v.a, x.owed), x.overdue ? rs(v.a, x.overdue) : '—', x.last || '—']);
    s.eq('owed, overdue and last purchase on every vendor row', owed.slice(0, exp.length).join('|'), exp.join('|'));
    s.eq('the total in the toolbar', old.match(/owed (₨[\d,]+)/)[1], rs(v.a, vm.total));
    const ab = vm.runners.find(x => x.name === 'Abbas');
    s.ok('runners: Abbas has his float to account for', !!ab && ab.openLeft === 1000);
    s.eq('runner row figures equal the old runners table', (old.match(/data-r="Abbas"[\s\S]*?<\/tr>/)[0].match(/<td class="num[^"]*">([^<]*)<\/td>/g) || []).map(x => x.replace(/<[^>]*>/g, '')).join('|'), [ab.given, ab.spent, ab.back].map(x => x ? rs(v.a, x) : '—').concat([rs(v.a, ab.openLeft), ab.owed ? rs(v.a, ab.owed) : '—', ab.last ? v.a.run(`_acctDateLabel(${J(daysAgo(6))})`) : '—']).join('|'));
    v.a.run('document.body.innerHTML+="<div id=\\"main-content\\"><div id=\\"acct-kit-host\\"></div></div>";1');
    v.a.run('_acctVendorsKitMount()');
    const m = v.calls.find(c => c.n === 'StoreVendors');
    s.ok('kitMount StoreVendors with its own flag key', !!m && m.key === 'StoreVendors');
  }

  s.section('4 the kit block writes nothing');
  const src = fs.readFileSync(path.join(ROOT, 'js/store-accounts.js'), 'utf8');
  const blk = src.slice(src.indexOf('let _acctKitFocusQ'), src.indexOf('window.acctSetView=function'));
  s.ok('no write call in the kit block', !/setDoc|addDoc|updateDoc|deleteDoc|runTransaction|writeBatch|\.commit\(|fetch\(|_acctRest|_acctPatch/.test(blk));
  return s;
};
