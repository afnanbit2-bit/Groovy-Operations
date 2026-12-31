/* New-look Courier Settings, PostEx Pipeline / COD / Cash Payment Receipts, and the Bridge screens (task 9).
   Plain node: the logic, the models against TODAY'S OWN screens on the same data, the switches, the fallback and source guards.
   It does not prove how anything looks (that is a browser run) and nothing here reads or writes real data. */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { loadApp, suite, ROOT } = require('./harness');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const J = JSON.stringify;
const OWNER = { uid: 'u1', u: 'afnan', name: 'Afnan', role: 'owner', email: 'afnan@groovy.op' };
const tick = () => new Promise(r => setTimeout(r, 15));

// Made-up parcels. Every kind of status, money on some, and one wording the app does not know.
const KINDS = [['Delivered', 'delivered'], ['Delivered', 'delivered'], ['Delivery En-Route', 'in_transit'], ['In Transit', 'in_transit'], ['Attempted', 'in_transit'], ['Return', 'returned'], ['Out for return', 'in_transit'], ['Unbooked', 'pending'], ['Cancelled', 'cancelled'], ['PostEx WareHouse', 'in_transit'], ['Moon Base', 'odd']];
function parcels() {
  const out = [];
  for (let i = 0; i < 330; i++) {
    const [status, statusCategory] = KINDS[i % KINDS.length], del = status === 'Delivered', ret = status === 'Return' || status === 'Out for return', d = String(1 + (i % 28)).padStart(2, '0'), paid = del && i % 3 > 0;
    out.push({ trackingNumber: 'T' + i, orderRefNumber: '#' + (41000 + i), cityName: i % 2 ? 'Lahore' : 'Multan', status, statusCategory, dispatched: status !== 'Unbooked', cod: 1000 + (i % 13) * 100, transactionDate: '2026-11-' + d + 'T10:00:00', orderPickupDate: '2026-11-' + d,
      orderDeliveryDate: del ? '2026-12-' + d : null, transactionFee: 180, transactionTax: 29, reversalFee: ret ? 90 : 0, reversalTax: ret ? 14 : 0, upfrontPayment: paid ? 900 : 0, cprNumber_1: paid ? 'C' + (i % 5) : null, cpr1Date: paid ? '2026-12-' + d : null, settle: paid && i % 5 < 3 });
  }
  return out;
}
const reports = () => Array.from({ length: 12 }, (_, i) => ({ id: '2026-12-' + String(i + 1).padStart(2, '0'), date: '2026-12-' + String(i + 1).padStart(2, '0'), dispatched: [{ brand: 'GROOVY', courier: 'POST-EX', shipments: 5, amount: 100 }].concat(i % 2 ? [{ brand: 'Groovy Old', courier: 'TCS', shipments: 2, amount: 10 }] : [], [{ brand: 'AGAINST', courier: 'POST-EX', shipments: 0, amount: 0 }]), returns: [], dispatchedTotal: { shipments: 5, amount: 100 }, returnsTotal: { shipments: 0, amount: 0 } }));
const settingsDoc = () => ({ v: 1, rev: 3, updatedAt: Date.now() - 86400000, updatedBy: 'Sample Owner', dispatched: [{ id: 'd1', brand: 'GROOVY', courier: 'POST-EX', active: true }, { id: 'd2', brand: 'GROOVY', courier: 'TCS', active: true }, { id: 'd3', brand: 'AGAINST', courier: 'POST-EX', active: false }], returns: [{ id: 'r1', brand: 'GROOVY', courier: 'POST-EX', active: true }], aliases: { brand: { 'Groovy Old': 'GROOVY' }, courier: {} } });

function boot(o) {
  o = o || {};
  const writes = [], calls = [], asked = [];
  const w = n => async () => { writes.push(n); };
  const globals = {
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, showToast() {}, logActivity() {}, db: {}, doc: () => ({}), collection: () => ({}), query: () => ({}), orderBy: () => ({}), limit: () => ({}), where: () => ({}),
    getDoc: async () => ({ exists: () => false, data: () => null }), getDocs: async () => { writes.push('read'); return { docs: [], forEach() {} }; },
    setDoc: w('set'), addDoc: w('add'), updateDoc: w('update'), deleteDoc: w('delete'), runTransaction: w('tx'), fetch: async u => { writes.push('fetch ' + u); return { ok: true }; }, currentPage: 'fulfillment'
  };
  if (o.keys) { globals.kitEnabled = k => { asked.push(k); return o.keys.includes(k); }; globals.kitPrepare = () => {}; globals.kitMount = (host, n, p, fb, key) => { calls.push({ host, n, p, fb, key }); return Promise.resolve(true); }; }
  const app = loadApp({ files: ['js/parcel-stage.js', 'js/fulfillment.js'], currentPage: 'fulfillment', session: o.session || OWNER, globals });
  app.run('session=' + J(o.session || OWNER) + ';fulfillReports=' + J(reports()) + ';fulfillReportsLoaded=true;postexOrders=' + J(o.parcels || parcels()) + ';postexOrdersLoaded=true;postexMeta={lastRun:Date.now()-3600000,written:330};_fulfillSettings={doc:' + J(settingsDoc()) + ',loaded:true,error:null}');
  return { app, run: x => app.run(x), calls, writes, asked };
}
const bigs = h => [...h.matchAll(/font-size:25px;font-weight:800[^>]*>([^<]*)</g)].map(m => m[1].trim());

module.exports = async function () {
  const s = suite('kit-courier-more');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/courier-more.js')).href);
  const num = n => Math.round(n).toLocaleString('en-US');

  s.section('1 plain logic');
  { const g = L.ageGroups([{ d: 0, v: 5 }, { d: 2, v: 5 }, { d: 3, v: 1 }, { d: 21, v: 9 }, { d: null, v: 7 }], r => r.d, r => r.v);
    s.ok('age groups: edges fall in one group each; an unknown age is in none', J(g).includes('21 or more') && !/"n":3/.test(J(g))); }
  s.eq('search matches any field, any case, and an empty search matches all', [L.matches('LAH', ['Lahore']), L.matches('x', ['Lahore']), L.matches('', ['a'])].join(), 'true,false,true');
  { const r = [{ a: 2 }, { a: 10 }, { a: 1 }], before = J(r); s.eq('sorting by number, both ways', L.sortRows(r, 'a', 'desc').map(x => x.a).join() + '|' + L.sortRows(r, 'a', 'asc').map(x => x.a).join(), '10,2,1|1,2,10'); s.eq('sorting never changes the list it was given', J(r), before); }
  s.eq('a second press turns the order round; another column starts from the top', J([L.nextDir({ key: 'a', dir: 'desc' }, 'a').dir, L.nextDir({ key: 'a', dir: 'asc' }, 'b').dir]), '["asc","desc"]');
  s.eq('a receipt is cleared only when every shipment on it is settled', [L.receiptCleared({ n: 3, settled: 3 }), L.receiptCleared({ n: 3, settled: 2 }), L.receiptCleared({ n: 0, settled: 0 })].join(), 'true,false,false');
  s.eq('bars: nothing for zero, always visible when there is something', [L.barWidth(0, 10), L.barWidth(1, 1000), L.barWidth(10, 10), L.barWidth(5, 0)].join(), '0,2,100,0');
  s.eq('a negative amount keeps its minus sign', L.rsSigned(-4180), '-Rs 4,180');

  s.section('2 PostEx: every figure equals today\'s own tab on the same parcels');
  { const w = boot();
    const pipe = w.run('_postexMorePipe()'), old = bigs(w.run('_renderPostexPipeline()'));
    s.eq('Pipeline tiles', [num(pipe.inFlight), 'Rs ' + num(pipe.codFlight), num(pipe.delivered), num(pipe.returned), num(pipe.back), num(pipe.cancelled)].join('|'), old.join('|'));
    s.eq('Pipeline stages add up to every parcel, none twice', pipe.stages.reduce((a, x) => a + x.n, 0), 330);
    s.eq('the stage list is the shared one, in its order', pipe.stages.map(x => x.key).join(), w.run('PS_STAGES.map(x=>x.key).join()'));
    s.ok('Delivery En-Route still counts as in flight (today\'s meaning)', w.run('_postexKitRows()').filter(r => r.raw === 'Delivery En-Route').every(r => r.flight));
    s.eq('Raw statuses add up too', pipe.raw.reduce((a, x) => a + x.n, 0), 330);
    s.ok('an unknown wording is said to be unknown', pipe.raw.find(x => x.status === 'Moon Base').unknown === true);
    const cod = w.run('_postexMoreModel("cod")').cod;
    s.eq('COD figures are today\'s object, not a second sum', J(cod), J(w.run('_postexCOD()')));
    const rows = w.run('_postexKitRows()');
    s.eq('COD: the parcel rows add up to "Outstanding from PostEx"', Math.round(rows.reduce((a, r) => a + r.owed, 0)), Math.round(cod.outstanding));
    s.ok('  (and that figure is not zero, so the check means something)', Math.abs(cod.outstanding) > 1000);
    s.eq('the list holds every parcel once', rows.length + '/' + new Set(rows.map(r => r.id)).size, '330/330');
    s.ok('the rows are built once per data load', w.run('_postexKitRows()===_postexKitRows()') === true);
    w.run('postexOrders=postexOrders.slice(0,10)'); s.eq('and again after new data', w.run('_postexKitRows().length'), 10); }
  { const w = boot(), r = w.run('_postexMoreReceipts()'), old = bigs(w.run('_renderPostexCPR()'));
    s.eq('Receipts tiles', num(r.list.length) + '|Rs ' + num(r.list.reduce((a, c) => a + c.net, 0)), old.join('|'));
    s.ok('some receipts are open and some cleared; none is called unmatched', r.list.some(L.receiptCleared) && r.list.some(c => !L.receiptCleared(c)));
    s.eq('Open + Cleared = all', L.filterReceipts(r.list, { view: 'open' }).length + L.filterReceipts(r.list, { view: 'cleared' }).length, r.list.length); }
  { const w = boot(); w.run('_postexError="read failed"'); const m = w.run('_postexMoreModel("cod")'); s.ok('a failed read gives the error and no figures (never zeros)', m.error === 'read failed' && !m.cod);
    const e = boot({ parcels: [] }).run('_postexMoreModel("pipeline")'); s.ok('no parcels: no figures either', e.parcels === 0 && !e.pipe); }

  s.section('3 switches: off = today, one key per screen, a failure gives today\'s tab back');
  const TABS = { pipeline: ['Postex:pipeline', 'PostexPipeline'], cod: ['Postex:cod', 'PostexCod'], cpr: ['Postex:receipts', 'PostexReceipts'] };
  for (const [tab, [key, screen]] of Object.entries(TABS)) {
    const off = boot({ keys: [] }), plain = boot(); for (const w of [off, plain]) w.run('_postexTab=' + J(tab));
    s.eq(tab + ': switch off = the same page as without the kit', off.run('_renderPostexTab()'), plain.run('_renderPostexTab()'));
    s.ok(tab + ': and it is today\'s page', !/postex-kit-host/.test(off.run('_renderPostexTab()')) && off.calls.length === 0);
    const others = boot({ keys: Object.values(TABS).map(x => x[0]).filter(k => k !== key).concat('Courier:postex', 'Courier:settings') }); others.run('_postexTab=' + J(tab));
    s.ok(tab + ': the other keys do not switch it on', !/postex-kit-host/.test(others.run('_renderPostexTab()')));
    const on = boot({ keys: [key] }); on.run('_postexTab=' + J(tab)); on.run('_renderPostexTab()'); await tick();
    const c = on.calls[0];
    s.ok(tab + ': on = its own screen with its own key', on.calls.length === 1 && c.n === screen && c.key === key && Object.keys(c.p).sort().join() === 'actions,vm');
    s.eq(tab + ': opening it reads and writes nothing', on.writes.join(), '');
    c.fb(); s.eq(tab + ': the kit fails = today\'s tab', c.host.innerHTML, on.run('_postexOldTab()'));
    const store = boot({ keys: [key], session: { u: 'faizan', name: 'F', role: 'store' } }); store.run('_postexTab=' + J(tab));
    s.eq(tab + ': a login without Courier Performance never gets it', store.run('_postexMoreOn(' + J(tab) + ')'), false);
  }
  { const off = boot({ keys: ['Courier:analytics', 'Postex:cod'] }), plain = boot(); for (const w of [off, plain]) w.run('_fulfillTab="settings"');
    s.eq('Settings: off = the same page as without the kit', off.run('_fulfillBody()'), plain.run('_fulfillBody()'));
    const on = boot({ keys: ['Courier:settings'] }); on.run('_fulfillTab="settings"'); on.run('_fulfillBody()'); await tick();
    const c = on.calls[0]; s.ok('Settings: on = its own screen, nothing read or written', on.calls.length === 1 && c.n === 'CourierSettings' && c.key === 'Courier:settings' && on.writes.length === 0);
    c.fb(); s.ok('Settings: the kit fails = today\'s form', c.host.innerHTML === on.run('_fulfillOldBody()') && /fs-save/.test(c.host.innerHTML)); }

  s.section('4 Settings: today\'s rows, used days from reports already read');
  { const w = boot(), m = w.run('_fulfillSetKitModel()');
    s.eq('rows and their order are today\'s', m.dispatched.map(r => r.id + r.active).join(), 'd1true,d2true,d3false');
    s.eq('days used: a renamed brand counts for its new name; a zero row is not use', m.dispatched.map(r => r.used).join(), '12,6,0');
    s.eq('no new read for it', w.writes.join(), '');
    w.run('_fulfillReadErr="x"'); s.ok('reports not readable: no figure, not "0 days"', w.run('_fulfillSetKitModel()').dispatched[0].used === null && w.run('_fulfillSetKitModel()').usageDays === null);
    s.eq('looking at Settings starts no edit', w.run('_fulfillSetDirty()'), false); }

  s.section('5 buttons call today\'s functions only');
  { const w = boot({ keys: [] }); w.run('window.__c=[];window.fulfillSyncPostex=()=>window.__c.push("sync");window.fulfillRetryPostex=()=>window.__c.push("retry");window.switchPostexTab=t=>window.__c.push("tab "+t);window.fulfillFetchCPR=()=>window.__c.push("cpr")');
    w.run('_postexMoreActions.sync();_postexMoreActions.retry();_postexMoreActions.tab("cod");_postexMoreActions.fetchCpr()');
    s.eq('sync, try again, tab, fetch receipts', w.run('window.__c.join()'), 'sync,retry,tab cod,cpr'); s.eq('and nothing else is called', w.writes.join(), '');
    const src = read('js/fulfillment.js'), a = src.indexOf('function _postexMoreOn('), block = src.slice(a);
    s.ok('the new block has no Firestore or network call of its own', a > 0 && !/\b(setDoc|addDoc|updateDoc|deleteDoc|runTransaction|getDocs?|onSnapshot|fetch|fsSet|fsAdd)\(/.test(block));
    s.ok('stages come from psStage and psTone, never from the other stage helper', /psStage\(o\)/.test(block) && /psTone\(/.test(block) && !/parcelStage\(/.test(block)); }
  const kitFiles = ['courier/PostexPipeline', 'courier/PostexCod', 'courier/PostexReceipts', 'courier/CourierSettings', 'courier/parts/blocks', 'courier/parts/PostexFrame', 'courier/parts/ParcelSheet', 'bridge/BridgeBooking', 'bridge/BridgeParcels', 'bridge/BridgeConnection', 'bridge/parts/Portal'].map(f => read('ui-kit/src/screens/' + f + '.tsx').replace(/\/\/ .*$/gm, ''));   // comments off
  s.ok('the kit screens never read, write, call the network or keep anything on the device', kitFiles.every(t => !/firebase|firestore|\bfetch\(|localStorage|sessionStorage|window\./i.test(t)));
  s.ok('no raw colours, no browser pop-ups', kitFiles.every(t => !/#[0-9a-fA-F]{6}\b|\bconfirm\(|\balert\(/.test(t)));

  s.section('6 Bridge: switched per screen, the same decisions as today, booking rules untouched');
  { const src = read('js/bridge.js');
    const mk = (session, qa, keys) => { const calls = [];
      const app = loadApp({ files: ['js/bridge.js'], session, globals: { auth: { currentUser: { getIdToken: async () => 'x' } }, fetch: async (u, i) => { calls.push(u); return { ok: true, status: 200, json: async () => ({}) }; }, qaCanLook: () => !!qa, kitEnabled: k => keys.includes(k), kitMount: (h, n, p, fb, key) => { calls.push('mount ' + n + ' ' + key); return Promise.resolve(true); } } });
      app.run('session=' + J(session)); return { app, calls, run: x => app.run(x) }; };
    for (const n of ['booking', 'parcels', 'connection']) {
      s.eq(n + ': off by default', mk({ u: 'umair' }, false, []).run('_brgKitOn(' + J(n) + ')'), false);
      s.eq(n + ': its own key only', ['booking', 'parcels', 'connection'].filter(x => mk({ u: 'umair' }, false, ['Bridge:' + n]).run('_brgKitOn(' + J(x) + ')')).join(), n);
      s.eq(n + ': a login that may not see Bridge never gets it', mk({ u: 'faizan' }, false, ['Bridge:' + n]).run('_brgKitOn(' + J(n) + ')'), false);
    }
    const w = mk({ u: 'umair' }, false, ['Bridge:booking']);
    const view = (parcel, more) => { w.run('Object.assign(_brgP,{key:"6482",parcel:' + (parcel === undefined ? 'undefined' : J(parcel)) + ',parcelErr:"",olkStage:"Not booked",step:"form",form:null,facts:{orderId:"9001",name:"#6482",cod:4850,pieces:2},cities:[],msg:null,busy:"",ack:false},' + J(more || {}) + ')'); return w.run('_brgKitPanelVm()'); };
    const P = stage => ({ stage, mode: 'test', trackingNumber: 'TEST-1', cod: 4850, bookedBy: 'umair@x', bookedAt: 1, lastSyncAt: 2, message: '', rawStatus: '', charges: null });
    s.eq('which view opens', [view(undefined).view, view(null).view, view(null, { olkStage: 'Delivered' }).view, view(null, { parcelErr: 'rules' }).view, view(null, { step: 'confirm' }).view].concat(['booked', 'failed', 'cancelled', 'check_needed', 'booking', 'cancelling'].map(x => view(P(x)).view)).join(), 'loading,form,none,error,confirm,booked,form,cancelled,check,check,check');
    s.ok('cancel is offered only for the stages today\'s list allows', ['booked', 'transit', 'delivered', 'returned'].every(x => view(P(x)).parcel.canCancel === w.run('BRG_CANCELABLE.indexOf(' + J(x) + ')>=0')));
    const form = { cityId: '2', cityName: 'Lahore', weight: '0.5', cod: '4850', pieces: '2', open: false, name: 'Sample', phone: '03001234567', address: 'House 1', note: '' }, booked = x => x.calls.filter(c => /bridge-book$/.test(c)).length;
    view(null, { step: 'confirm', form }); w.run('_brgKitActs.act("book")'); await tick();
    s.eq('no tick = no booking call, whatever the screen does', booked(w), 0);
    view(null, { step: 'confirm', form }); w.run('_brgKitActs.field("ack",true)'); w.run('_brgKitActs.act("book")'); w.run('_brgKitActs.act("book")'); await tick();
    s.eq('ticked = today\'s booking call, once even when pressed twice', booked(w), 1);
    const q = mk({ u: 'claude', role: 'qa', qa: true }, true, ['Bridge:booking', 'Bridge:parcels', 'Bridge:connection']);
    q.run('Object.assign(_brgP,{key:"6482",parcel:null,olkStage:"Not booked",step:"form",facts:{orderId:"9001",name:"#6482",cod:1,pieces:1},form:' + J(form) + ',ack:true,busy:""})');
    s.ok('the look-only login gets no form', q.run('_brgKitPanelVm()').view === 'empty');
    for (const a of ['book', 'yesCancel', 'yesAdvice', 'label', 'testConn']) { q.run('_brgP.busy="";_brgP.ack=true;_brgKitActs.act(' + J(a) + ')'); await tick(); }
    s.eq('and no button of it can reach the server', q.calls.filter(c => !/^mount/.test(c)).length, 0);
    q.run('_brgCall("bridge-book",{})'); await tick(); s.eq('  (the call itself refuses too, behind the buttons)', q.calls.filter(c => !/^mount/.test(c)).length, 0);
    s.ok('Settings finds the Bridge card by the agreed name', /^function brgRenderBridgeCard\(host\)/m.test(src) && /window\.brgRenderBridgeCard\(host\)/.test(read('js/fulfillment.js')));
    s.eq('the same server calls as before, no new one (none of them can turn booking on)', [...new Set([...src.matchAll(/_brgCall\('([a-z-]+)'/g)].map(m => m[1]))].sort().join(), 'bridge-advise,bridge-book,bridge-cancel,bridge-cities,bridge-label,bridge-ping'); }

  s.section('7 nobody has it yet');
  { const km = read('js/kit-mount.js'); s.ok('no pilot list names a new screen', !/Postex:|Courier:settings|Bridge:/.test(km.slice(km.indexOf('KIT_PILOT_SCREENS ='), km.indexOf('KIT_PILOT_SCREENS =') + 200))); }
  return s;
};
