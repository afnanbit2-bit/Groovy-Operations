// tools/testcopy/seed-ma.mjs: invented Master Accounts (ma_*) data for the test copy.
// The documents are built by the app's OWN builder (js/ma-core.js `maBuildDoc`, loaded here in a sandbox, read only) so their
// shape cannot drift from what the screens expect; only ids/numbers are minted here, as the app's writer does (`_maPostNew`).
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './lib.mjs';

export function buildMa(h) {
  const { dayStr, ms } = h;
  const day = n => dayStr(-n);
  const ctx = vm.createContext({ console, Date, Math, JSON, Number, String, Array, Object, Set, Map, Intl, RegExp, Error, parseFloat, parseInt, isFinite, isNaN, window: {}, document: {}, navigator: {} });
  vm.runInContext(fs.readFileSync(path.join(REPO, 'js', 'ma-core.js'), 'utf8') + '\n;globalThis.__ma={maBuildDoc,maChart,maChartIndex,MA_DEFAULT_SETTINGS,maValidate};', ctx);
  const M = ctx.__ma;
  const settings = JSON.parse(JSON.stringify(M.MA_DEFAULT_SETTINGS));
  const idx = M.maChartIndex(M.maChart('groovy', []));
  const out = { ma_settings: { main: Object.assign({}, settings, { updatedAt: ms(-60), updatedBy: 'afnan' }) }, ma_accounts: {}, ma_parties: {}, ma_items: {}, ma_commitments: {},
    ma_journal: {}, ma_transfer: {}, ma_counts: {}, ma_cpr: {}, ma_collection: {}, ma_closes: {}, ma_audit: {}, ma_counters: {}, ma_runs: {} };
  const col = { journal: 'ma_journal', transfer: 'ma_transfer', count: 'ma_counts', cpr: 'ma_cpr', collection: 'ma_collection' };
  const seqs = {}; const problems = [];
  let aud = 0;
  const post = (dt, input, by = 'afnan', byName = 'Afnan', extraMeta = {}) => {
    const built = M.maBuildDoc(dt, input, Object.assign({ by, byName, ts: ms(-1), source: 'manual' }, extraMeta), idx, settings);
    const bad = ((M.maValidate(Object.assign({}, built), { idx, settings, parties: [], docs: Object.values(out.ma_cpr).concat(Object.values(out.ma_journal)), lines: [], closes: [], today: day(0) }) || {}).issues || []).filter(x => x.level === 'refuse');
    if (bad.length) problems.push(dt + ' ' + (input.kind || '') + ' ' + input.date + ': ' + bad.map(b => b.rule).join(','));
    const k = dt + ':' + built.fy; seqs[k] = (seqs[k] || 0) + 1;
    const prefix = { journal: 'JV', transfer: 'TR', count: 'CT', cpr: 'CS', collection: 'CL' }[dt];
    const no = prefix + '-' + String(built.fy).replace(/^FY/, '') + '-' + String(seqs[k]).padStart(4, '0');
    const doc = JSON.parse(JSON.stringify(Object.assign({}, built, { no, id: no })));
    out[col[dt]][no] = doc;
    out.ma_counters[dt] = Object.assign(out.ma_counters[dt] || {}, { [built.fy]: seqs[k], updatedAt: ms(0) });
    out.ma_audit['a' + String(++aud).padStart(4, '0')] = { action: 'post', target: { dt, id: no, no }, detail: no, by, byName, at: ms(-1) + aud };
    return doc;
  };
  // parties
  const party = (id, kind, name, code, extra) => { out.ma_parties[id] = Object.assign({ id, kind, name, code, active: true, createdAt: ms(-80), by: 'afnan' }, extra || {}); };
  party('p-mills', 'vendor', 'Test Mills Fabric', 'TMIL', { vendor: { roles: ['fabric'], terms: { type: 'net', days: 30 }, tax: { regime: 'none' } } });
  party('p-print', 'vendor', 'Test Print House', 'TPRI', { vendor: { roles: ['embellishment'], terms: { type: 'net', days: 15 }, tax: { regime: 'none' } } });
  party('p-wash', 'vendor', 'Test Wash House', 'TWAS', { vendor: { roles: ['garment_service'], terms: { type: 'cash', days: 0 }, tax: { regime: 'none' } } });
  party('p-landlord', 'vendor', 'Test Landlord', 'TLAN', { vendor: { roles: ['other'], terms: { type: 'cash', days: 0 }, tax: { regime: 'none' } } });
  party('p-tcs', 'courier', 'TCS (test)', 'TCS', { courier: { cycle: 'typed' } });
  party('p-postex', 'courier', 'PostEx (test)', 'POST', { courier: { cycle: 'cpr' } });
  party('p-afnan', 'owner', 'Afnan', 'AFNA', { owner: { username: 'afnan' } });
  party('p-ammar', 'owner', 'Ammar', 'AMMA', { owner: { username: 'ammar' } });
  const item = (id, name, kind, unit, account) => { out.ma_items[id] = { id, name, kind, unit, account, active: true, createdAt: ms(-80) }; };
  item('i-fab', 'French Terry 320 gsm', 'fabric', 'kg', '1210'); item('i-print', 'Screen print, per piece', 'embellishment', 'pcs', '5030'); item('i-wash', 'Garment wash, per piece', 'garment_service', 'pcs', '5050'); item('i-pack', 'Poly bags', 'packaging', 'pcs', '5080');
  const commit = (id, name, kind, account, amount, dueDay, party) => { out.ma_commitments[id] = { id, name, kind, cadence: 'monthly', dueDay, amountExpected: amount, account, holder: '1020', party, from: '2026-10-01', active: true, createdAt: ms(-70), by: 'afnan' }; };
  commit('c-rent', 'Rent, factory', 'fixed', '6040', 120000, 5, 'p-landlord'); commit('c-power', 'Electricity', 'fixed', '6030', 85000, 12, null); commit('c-sub', 'Software subscriptions', 'fixed', '6100', 15000, 20, null);
  // the books: an opening balance on go-live, then a few weeks of activity
  post('journal', { date: '2026-10-01', kind: 'opening', lines: [{ account: '1011', side: 'dr', amount: 480000 }, { account: '1020', side: 'dr', amount: 1800000 }, { account: '1210', side: 'dr', amount: 600000 }, { account: '2010', side: 'cr', amount: 400000 }, { account: '3090', side: 'cr', amount: 2480000 }], note: 'Opening balances (invented)' });
  post('journal', { date: day(70), kind: 'capital', holder: '1020', owner: 'afnan', amount: 500000, note: 'Owner put money in (invented)' });
  const out_ = (n, acc, amount, payee, holder = '1020', extra = {}) => post('journal', Object.assign({ date: day(n), kind: 'money_out', holder, account: acc, amount, payee, costCentre: 'factory', note: 'Invented expense' }, extra));
  out_(60, '6040', 120000, 'Test Landlord'); out_(55, '6030', 82000, 'Test Power Co'); out_(48, '5010', 240000, 'Test Mills Fabric'); out_(44, '5030', 65000, 'Test Print House'); out_(40, '5050', 38000, 'Test Wash House');
  out_(33, '6040', 120000, 'Test Landlord'); out_(30, '6030', 91000, 'Test Power Co'); out_(26, '5010', 310000, 'Test Mills Fabric'); out_(21, '6020', 45000, 'Test Creator PR', '1011', { costCentre: 'online' });
  out_(15, '6100', 15000, 'Test Software', '1020', { costCentre: 'office' }); out_(9, '6060', 12000, 'Test Fuel Station', '1011'); out_(4, '6070', 6500, 'Test Stationery', '1011'); out_(2, '6190', 9000, 'Test Misc', '1011');
  const in_ = (n, acc, amount, payee, holder = '1020') => post('journal', { date: day(n), kind: 'money_in', holder, account: acc, amount, payee, channel: acc === '4020' ? 'warehouse' : 'other', note: 'Invented income' });
  in_(50, '4020', 185000, 'Walk-in sales'); in_(36, '4030', 240000, 'Test Trading Co'); in_(22, '4020', 156000, 'Walk-in sales'); in_(8, '4090', 12000, 'Scrap sale', '1011');
  post('journal', { date: day(12), kind: 'drawing', holder: '1020', owner: 'ammar', amount: 100000, note: 'Owner took money out (invented)' });
  post('transfer', { date: day(18), from: '1020', to: '1011', amount: 150000, note: 'Cash to Afnan (invented)' });
  post('transfer', { date: day(6), from: '1011', to: '1012', amount: 50000, note: 'To Ammar (invented)' });
  post('count', { date: day(7), holder: '1011', counted: 232000, note: 'Invented small difference' }, 'afnan', 'Afnan', { bookBalance: 230000 });
  // couriers (M2): a typed TCS statement and the collection of it
  const st = post('cpr', { courier: 'tcs', date: day(14), ref: 'TCS-STMT-1', lines: [{ date: day(20), ref: 'T1', parcels: 6, cod: 21000, fee: 1500, tax: 240 }, { date: day(19), ref: 'T2', parcels: 4, cod: 15000, fee: 1000, tax: 160 }, { date: day(18), ref: 'T3', parcels: 3, cod: 0, returned: true, fee: 600, tax: 96 }] });
  post('collection', { courier: 'tcs', date: day(5), holder: '1060', amount: st.net, collectedBy: 'Afnan', cprNos: [st.id] }, 'afnan', 'Afnan', { cprs: [st] });
  out.ma_runs['rollup-' + day(1)] = { at: ms(-1), ok: true, source: 'test copy (invented)', days: 3 };
  out._problems = problems;
  return out;
}
