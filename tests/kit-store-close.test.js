/* Store Accounts Consumables and Review & close, new look (js/store-accounts.js, _acctKit*): plain node, no browser.
   Flag off: today's pages. Flag on: an empty host with hidden inputs, a vm whose figures equal the old page's, the old functions doing every save,
   a refusal put on the page instead of a toast, and a window instead of confirm() that is not a yes once the figures have moved. */
'use strict';
const harness = require('./harness');
const { suite } = harness;
const FILES = ['js/store-stock-core.js', 'js/store.js', 'js/gatepass.js', 'js/gp-core.js', 'js/gp-parties.js', 'js/store-accounts.js', 'js/acct-view.js'];
const OWNER = { uid: 'u1', u: 'afnan', name: 'Afnan', role: 'owner', email: 'afnan@groovy.op' };
const pad = n => String(n).padStart(2, '0'), J = v => JSON.stringify(v), tick = () => new Promise(r => setTimeout(r, 15));
const BASE = { allItems: [], allTransactions: [], allTemplates: [], allRequests: [], allActivePOs: [], allStoreCategories: [], allPoIssueRequests: [], allPoEditRequests: [], allPoShortfalls: [], auth: { currentUser: { getIdToken: async () => 'tok' } } };
const now = new Date(), THIS = now.getFullYear() + '-' + pad(now.getMonth() + 1), pv = new Date(now.getFullYear(), now.getMonth() - 1, 1), PREV = pv.getFullYear() + '-' + pad(pv.getMonth() + 1);
const LAST = PREV + '-' + pad(new Date(now.getFullYear(), now.getMonth(), 0).getDate()), TODAY = THIS + '-' + pad(now.getDate());

// A very small page: elements found by id, and the hidden inputs written with innerHTML.
function page(a) {
  const ids = {}, inputs = [];
  const attrs = t => { const o = {}; t.replace(/([a-z-]+)="([^"]*)"/g, (_, k, v) => { o[k] = v.replace(/&quot;/g, '"').replace(/&amp;/g, '&'); return ''; }); return o; };
  const el = id => { const e = { id, isConnected: true, value: '', getAttribute: k => (k === 'data-kit' ? e.kit : null), get innerHTML() { return e.html || ''; }, set innerHTML(h) { e.html = h; fill(h, id); } }; return e; };
  const fill = (h, owner) => {
    for (let i = inputs.length - 1; i >= 0; i--) if (inputs[i].owner === owner) inputs.splice(i, 1);
    for (const k of Object.keys(ids)) if (ids[k].owner === owner) delete ids[k];
    (h.match(/<input[^>]*>/g) || []).forEach(t => { const o = attrs(t), x = { owner, value: o.value || '', checked: / checked/.test(t), date: o['data-date'], f: o['data-f'] }; inputs.push(x); if (o.id) { ids[o.id] = x; } });
  };
  const show = html => { ids['acct-kit-host'] = Object.assign(el('acct-kit-host'), { kit: (html.match(/data-kit="(\w+)"/) || [])[1] }); ids['acct-kit-bridge'] = el('acct-kit-bridge'); ids['acct-kit-set'] = el('acct-kit-set'); fill(html.split('id="acct-kit-bridge" hidden>')[1] || '', 'page'); };
  a.ctx.document.getElementById = id => ids[id] || null;
  a.ctx.document.querySelector = q => { const m = q.match(/data-date="([^"]+)"\]\[data-f="(\w+)"/); return m ? inputs.find(i => i.date === m[1] && i.f === m[2]) || null : null; };
  return { ids, inputs, show, clear: () => Object.keys(ids).forEach(k => delete ids[k]) };
}
function boot(kit) {
  const st = { mounts: [], toasts: [], sets: [], confirms: [], confirmAnswer: true, fail: false };
  const g = Object.assign({}, BASE);
  if (kit) { g.kitEnabled = k => k === 'StoreConsumables' || k === 'StoreReview'; g.kitMount = (host, n, p, fb, key) => { st.mounts.push({ host, n, p, fb, key }); return Promise.resolve(true); }; g.kitUnmount = () => {}; }
  const a = harness.loadApp({ files: FILES, session: OWNER, currentPage: 'acct-review', globals: g });
  a.ctx.showToast = (t, bad) => st.toasts.push([t, !!bad]); a.ctx.confirm = t => { st.confirms.push(t); return st.confirmAnswer; };
  a.ctx.fsSet = async (c, id, d) => { if (st.fail) throw new Error('no network'); st.sets.push([c, id, JSON.parse(J(d))]); };
  const entries = [
    { _id: 'e1', type: 'cash_in', account: 'cash', amount: 50000, date: PREV + '-02', month: PREV, ts: 1, status: 'posted', byName: 'Raees' },
    { _id: 'e2', type: 'cash_in', account: 'mcb', amount: 90000, date: PREV + '-02', month: PREV, ts: 2, status: 'posted', byName: 'Raees' },
    { _id: 'e3', type: 'purchase', source: 'cash', account: 'cash', amount: 7000, date: TODAY, month: THIS, ts: 3, status: 'posted', byName: 'Raees', vendorName: 'Zip House', needsReview: true, reviewFlags: ['no receipt'] },
  ];
  const vendors = [{ _id: 'water', name: 'Made Up Water', kind: 'consumable', active: true, meter: { type: 'count', unit: 'bottle', rate: 150 } }, { _id: 'gas_1', name: 'Made Up Gas', kind: 'consumable', active: true, meter: { type: 'weighed', unit: 'kg', rate: 250.5 } }];
  a.run(`acctEntries=${J(entries)};acctVendors=${J(vendors)};acctCloses=[];acctSettings=null;_acctLoaded=true;_acctConsVendor=null;_acctConsMonth=null;loadAccountsData=async()=>{};_acctWhOn=()=>false;_acctRerender=()=>{window.__re=(window.__re||0)+1;};
    _acctWrite=async e=>{window.__w=(window.__w||[]);window.__w.push(JSON.parse(JSON.stringify(e)));const r=Object.assign({},e,{_id:'n'+window.__w.length});acctEntries.push(r);return r;};
    _acctMeterCache={'water|${THIS}':[{_id:'water_${THIS}-01',vendorId:'water',date:'${THIS}-01',month:'${THIS}',qty:6,residual:null,rate:150,note:'two broken',byName:'Raees'}],'gas_1|${THIS}':[{_id:'gas_1_${THIS}-01',vendorId:'gas_1',date:'${THIS}-01',month:'${THIS}',qty:45,residual:4.5,rate:250.5,note:'',byName:'Raees'}]};
    _acctMeterLogs=async(v,m)=>_acctMeterCache[v+'|'+m]||(_acctMeterCache[v+'|'+m]=[]);1`);
  return { a, st, dom: page(a), last: () => st.mounts[st.mounts.length - 1] };
}

module.exports = async function () {
  const s = suite('kit-store-close'), same = (n, a, b) => s.eq(n, J(a), J(b));
  const off = boot(false), on = boot(true), R = c => on.a.run(c), money = n => on.a.run(`_acctPKR(${n})`);

  s.section('1 flag off: today\'s pages, and today\'s confirm and toasts');
  s.eq('consumables', off.a.run('_acctConsumablesPage()'), off.a.run('_acctConsumablesOldHtml()'));
  s.eq('review and close', off.a.run('_acctReviewPage()'), off.a.run('_acctReviewOldHtml()'));
  s.ok('the old page still ends with the legacy ledger card', off.a.run('_acctReviewPage()').endsWith(off.a.run('_acctLegacyCard()')) && off.a.run('_acctReviewPage()').split('Legacy cash ledger').length === 2);
  off.dom.ids['acct-close-counted'] = { value: '' };
  await off.a.run(`window.acctCloseMonth('${PREV}')`);
  same('a refusal is a toast', off.st.toasts.pop(), ['Enter the counted cash.', true]);
  off.dom.ids['acct-close-counted'] = { value: '50000' }; off.st.confirmAnswer = false;
  await off.a.run(`window.acctCloseMonth('${PREV}')`);
  s.ok('the browser confirm asks, and no writes nothing', off.st.confirms.length === 1 && /^Close /.test(off.st.confirms[0]) && !off.st.sets.length);
  await off.a.run(`window.acctConsGenerate('water','${THIS}')`);
  s.ok('Generate bill asks with the browser confirm', /^Generate /.test(off.st.confirms[1]) && !off.a.run('window.__w'));

  s.section('2 consumables: host, figures, both kinds of vendor');
  R(`currentPage='acct-consumables'`);
  const show = () => on.dom.show(R('_acctConsumablesPage()'));
  show();
  s.ok('an empty host and an empty hidden box', /^<div id="acct-kit-host" data-kit="StoreConsumables"><\/div><div id="acct-kit-bridge" hidden><\/div>$/.test(R('_acctConsumablesPage()')));
  R('_acctConsAfterRender()');
  s.ok('it says it is loading first', on.last().p.vm.loading === true && on.last().n === 'StoreConsumables' && on.last().key === 'StoreConsumables');
  await tick();
  let vm = on.last().p.vm;
  const grid = (v) => R(`_acctConsGrid(_acctVendor('${v}'),'${THIS}',_acctMeterCache['${v}|${THIS}'])`), foot = v => R(`_acctConsFoot(_acctVendor('${v}'),'${THIS}',_acctMeterCache['${v}|${THIS}'])`);
  s.eq('one row a day up to today', vm.rows.length, now.getDate());
  same('the logged day', [vm.rows[0].qty, vm.rows[0].amount, vm.rows[0].by, vm.rows[0].note], ['6', 900, 'Raees', 'two broken']);
  s.ok('the total is the old page\'s', vm.total === 6 && vm.amount === 900 && grid('water').includes(money(900)) && foot('water').includes(`6 bottles × ${vm.rate} = ${money(900)}`));
  R(`_acctConsVendor='gas_1'`); show(); R('_acctConsAfterRender()'); await tick(); vm = on.last().p.vm;
  s.ok('weighed: net and amount', vm.weighed && vm.rows[0].net === 40.5 && vm.amount === Math.round(40.5 * 250.5) && foot('gas_1').includes(money(vm.amount)) && vm.units === 'kg');

  s.section('3 consumables: a box saves through the old function');
  R(`_acctConsVendor='water'`); show(); R('_acctConsAfterRender()'); await tick();
  const act = () => on.last().p.actions;
  s.eq('saved', await act().save(TODAY, { qty: '4', residual: '', note: 'a "quoted" & note' }), true);
  const put = on.st.sets.pop();
  s.ok('the same document as today', put[0] === 'acct_meter_logs' && put[1] === 'water_' + TODAY && put[2].qty === 4 && put[2].residual === null && put[2].note === 'a "quoted" & note' && put[2].net === 4 && put[2].byName === 'Afnan');
  s.ok('the hidden inputs are gone again', on.dom.inputs.length === 0);
  s.eq('and the page shows the new total', on.last().p.vm.total, now.getDate() === 1 ? 4 : 10);
  on.st.fail = true;
  s.eq('a save that fails says so', await act().save(TODAY, { qty: '9', residual: '', note: '' }), false);
  s.ok('the day is marked, the old figure stays', on.last().p.vm.rows[now.getDate() - 1].bad === true && on.last().p.vm.rows[now.getDate() - 1].qty === '4');
  on.st.fail = false;
  s.eq('below zero is refused', await act().save(TODAY, { qty: '-2', residual: '', note: '' }), false);
  same('a good save clears the mark', [await act().save(TODAY, { qty: '4', residual: '', note: '' }), on.last().p.vm.rows[now.getDate() - 1].bad], [true, false]);

  s.section('4 consumables: Generate bill');
  on.st.confirms.length = 0;
  let run = act().generate(); await tick();
  let want = R(`_acctMeterCache['water|${THIS}'].reduce((s,l)=>s+l.qty,0)`) * 150;
  s.ok('a window, not a confirm', on.last().p.vm.ask.kind === 'bill' && on.last().p.vm.ask.amount === want && !on.st.confirms.length);
  act().generate(); await tick();
  act().answer(false); await run;
  s.ok('Cancel makes no bill', !R('window.__w') && on.last().p.vm.ask === null && !on.last().p.vm.busy);
  run = act().generate(); await tick();
  R(`_acctMeterCache['water|${THIS}'][0].qty=60;1`); act().answer(true); await run;
  s.ok('a yes after the log changed is not a yes', !R('window.__w') && /changed while the window was open/.test(on.last().p.vm.say));
  R(`_acctMeterCache['water|${THIS}'][0].qty=6;1`);
  // on the 1st the save above and this first log are the same day, so the figure moves when the log is put back: ask again (the app always bills what the log holds)
  want = R(`_acctMeterCache['water|${THIS}'].reduce((s,l)=>s+l.qty,0)`) * 150;
  run = act().generate(); await tick(); act().answer(true); await run;
  const w = R('window.__w');
  s.ok('one credit purchase with the month key', w.length === 1 && w[0].type === 'purchase' && w[0].source === 'credit' && w[0].amount === want && w[0].meterKey === 'water_' + THIS && w[0].date === TODAY);
  show(); R('_acctConsAfterRender()'); await tick();
  s.ok('the page shows the bill', on.last().p.vm.bill && on.last().p.vm.bill.amount === want && on.last().p.vm.bill.vendor === null);
  await act().generate();
  s.eq('a second bill is refused on the page, not by a toast', on.last().p.vm.say, 'A bill for this month already exists.');
  R(`_acctPatch=async(id,p)=>{if(window.__no)return false;Object.assign(_acctById(id),p);return true;};1`);
  same('the vendor\'s own amount', [await act().compare(on.last().p.vm.bill.id, 'abc'), await act().compare(on.last().p.vm.bill.id, String(want + 300))], ['Enter a number.', '']);
  R('_acctKitFormMount()');
  s.eq('and the difference', on.last().p.vm.bill.diff, 300);
  R('window.__no=true;1');
  s.ok('a failed save is said', /not saved/.test(await act().compare(on.last().p.vm.bill.id, '1')));

  s.section('5 consumables: the old screen in its place');
  R(`_acctEntriesWere=acctEntries;1`);
  const mount = on.last(); mount.fb(); await tick();
  s.ok('the old page is drawn and no hidden input is left', /acct-cons-grid/.test(mount.host.innerHTML) && mount.host.id === 'acct-old-host' && on.dom.ids['acct-kit-bridge'].innerHTML === '');

  s.section('6 review and close: figures and the form');
  R(`currentPage='acct-review'`); on.dom.clear();
  const rev = () => { const h = R('_acctReviewPage()'); on.dom.show(h); R('_acctKitFormMount()'); return h; };
  const html = rev(); vm = on.last().p.vm;
  s.ok('host, hidden form, and the legacy card once', /data-kit="StoreReview"/.test(html) && html.split('Legacy cash ledger').length === 2 && /id="acct-close-counted"/.test(html));
  same('waiting for review', vm.queue.map(q => [q.id, q.amount, q.flags]), [['e3', 7000, ['no receipt']]]);
  const old = R('_acctReviewOldHtml()');
  s.ok('book balances as on the old page', vm.close.cash === 50000 && vm.close.banks[0].book === 90000 && old.includes(money(50000)) && old.includes(money(90000)) && vm.close.lastDay === LAST);
  same('the list is task 04\'s list', vm.close.state.left.map(x => [x.key, x.done]), [['count', false], ['pending', true], ['warehouse', true], ['bank', true], ['note', true]]);
  let state = act().type('acct-close-counted', '49800');
  s.ok('short by 200, with today\'s wording', state.diffs.length === 1 && state.diffs[0].label === `Cash short ${money(200)}` && state.diffs[0].text.includes('−₨200') && state.left.find(x => x.key === 'note').status === 'fix');
  s.ok('a bank statement that differs', act().type('acct-close-bank-mcb', '90100').diffs[1].label === `MCB surplus ${money(100)}`);
  act().type('acct-close-bank-mcb', '');

  s.section('7 review and close: refusals stay on the page');
  on.st.toasts.length = 0;
  await act().close();
  s.eq('no note', on.last().p.vm.close.say, 'A variance needs a note.');
  s.eq('no toast for it', on.st.toasts.length, 0);
  rev();
  s.ok('a redraw keeps what was typed and the message', on.last().p.vm.close.draft['acct-close-counted'] === '49800' && on.dom.ids['acct-close-counted'].value === '49800' && on.last().p.vm.close.say === 'A variance needs a note.');
  act().type('acct-close-counted', ''); await act().close();
  s.eq('no count', on.last().p.vm.close.say, 'Enter the counted cash.');
  act().type('acct-close-counted', '49800'); act().type('acct-close-note', 'torn note');
  R(`acctEntries.push({_id:'p1',type:'cash_in',account:'cash',amount:10,date:'${LAST}',month:'${PREV}',status:'pending',byName:'Umair'});1`);
  await act().close();
  s.ok('a pending cash in stops it', /pending cash-in/.test(on.last().p.vm.close.say) && on.last().p.vm.pending.length === 1);
  R(`acctEntries=acctEntries.filter(e=>e._id!=='p1');1`);

  s.section('8 review and close: the window, and the close itself');
  on.st.sets.length = 0; on.st.confirms.length = 0; R('window.__w=[];1');
  run = act().close(); await tick();
  const ask = on.last().p.vm.ask;
  s.ok('the figures are listed', ask.kind === 'close' && ask.book === 50000 && ask.counted === 49800 && ask.variance === -200 && ask.banks[0].variance === 0 && !on.st.confirms.length);
  act().answer(false); await run;
  s.ok('Cancel closes nothing', !on.st.sets.length && !R('window.__w').length);
  run = act().close(); await tick();
  R(`acctEntries.push({_id:'late',type:'cash_in',account:'cash',amount:500,date:'${LAST}',month:'${PREV}',status:'posted'});1`);
  act().answer(true); await run;
  s.ok('a yes after the books moved closes nothing', !on.st.sets.length && /changed while the window was open/.test(on.last().p.vm.close.say));
  R(`acctEntries=acctEntries.filter(e=>e._id!=='late');1`);
  run = act().close(); await tick(); act().answer(true); await run;
  const doc = on.st.sets.find(x => x[0] === 'acct_closes'), adj = R('window.__w');
  s.ok('one adjustment and one checkpoint, as today', adj.length === 1 && adj[0].type === 'adjust' && adj[0].amount === -200 && adj[0].date === LAST && /torn note/.test(adj[0].note) && doc[1] === PREV && doc[2].cashCounted === 49800 && doc[2].variance === -200 && doc[2].cashBook === 49800);
  rev();
  s.ok('the page says it is closed', on.last().p.vm.close.closed === true && on.last().p.vm.close.months[0] === PREV && on.last().p.vm.admin.reopen !== '');
  await act().close();
  s.eq('closing it again is refused', on.last().p.vm.close.say, 'Already closed.');

  s.section('9 leaving the page, and the settings');
  R('_acctKitForm.ask={info:{},done:y=>{window.__ans=y;}};1'); on.dom.clear(); rev();
  s.ok('coming back starts clean: the open window was a no, nothing typed is left', R('window.__ans') === false && on.last().p.vm.ask === null && on.last().p.vm.close.say === '' && !Object.keys(on.last().p.vm.close.draft).length);
  on.st.sets.length = 0;
  const set = JSON.parse(J(on.last().p.vm.settings)); set.limit = '5000'; set.runners = 'Noman, Abbas'; set.days = set.days.map((d, i) => ({ n: d.n, on: i === 2 }));
  await act().saveSettings(set);
  const sd = on.st.sets[0][2];
  s.ok('settings go through the old save', on.st.sets[0][0] === 'acct_settings' && sd.approvalLimit === 5000 && J(sd.runners) === J(['Noman', 'Abbas']) && J(sd.payDays) === J([2]) && sd.receiptRequiredAbove === Number(set.receipt) && sd.categories.length > 1);
  R(`SESSION_WAS=typeof SESSION!=='undefined'?SESSION:null;_acctCanAdmin=()=>false;1`);
  s.ok('someone who is not an owner gets the old refusal, no kit', /Owners only/.test(R('_acctReviewPage()')));
  return s;
};
