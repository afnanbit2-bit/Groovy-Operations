/* PostEx tab: HOW the parcels are read (js/fulfillment.js loadPostexData / _postexReadParcels / the saved copy).
   Plain node, made-up parcels only. Held: the read asks for a field list and goes through the fast window read of js/order-lookup.js (REST, 3-day slices,
   pages of 1,000), not the Firestore SDK month by month; every parcel comes once and every figure equals the figure on the whole documents; the SDK is the
   fallback; the field list covers EVERY field any PostEx screen reads (a recorder runs all screens); the saved copy round-trips and is not attempted when
   it cannot fit; the old month loader is gone.
   NOT proved: how long a real read takes (a browser run on the live data does that, see the PR text). */
'use strict';
const fs = require('fs');
const path = require('path');
const { loadApp, suite, ROOT } = require('./harness');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const J = JSON.stringify;
const OWNER = { uid: 'u1', u: 'afnan', name: 'Afnan', role: 'owner', email: 'afnan@groovy.op' };

const STATUS = [['Delivered', 'delivered'], ['Delivered', 'delivered'], ['Delivery En-Route', 'in_transit'], ['In Transit', 'in_transit'], ['Attempted', 'in_transit'], ['Return', 'returned'], ['Return In-Transit', 'returned'], ['Unbooked', 'pending'], ['Cancelled', 'cancelled'], ['Picked', 'in_transit']];
const pad = (n, w) => String(n).padStart(w || 2, '0');
// n made-up parcels spread over 2026-06-01 .. 2026-12-28, each with a distinct booking second, plus fields the PostEx tab never reads.
function parcels(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const [status, statusCategory] = STATUS[i % STATUS.length], del = status === 'Delivered', day = i % 210, d = new Date(Date.UTC(2026, 5, 1 + day));
    const ymd = d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
    const sec = Math.floor(i / 210), t = pad(8 + Math.floor(sec / 3600) % 12) + ':' + pad(Math.floor(sec / 60) % 60) + ':' + pad(sec % 60);
    out.push({ trackingNumber: 'T' + pad(i, 7), orderRefNumber: '#' + (50000 + i), cityName: i % 2 ? 'Lahore' : 'Multan', status, statusCategory, dispatched: status !== 'Unbooked' && status !== 'Cancelled',
      cod: 1000 + (i % 13) * 100, transactionDate: ymd + 'T' + t, orderPickupDate: ymd, orderDeliveryDate: del ? ymd : null, transactionFee: 180, transactionTax: 29, reversalFee: status === 'Return' ? 90 : 0, reversalTax: status === 'Return' ? 14 : 0,
      upfrontPayment: del && i % 3 ? 900 : 0, reservePayment: 0, balancePayment: 0, cprNumber_1: del && i % 3 ? 'C' + (i % 7) : null, cpr1Date: del && i % 3 ? ymd : null, settle: del && i % 3 > 1,
      // never read by the tab:
      orderDetail: 'SKU-A x1, SKU-B x2 (made-up text, long enough to matter)', merchantName: 'Made-up Merchant', items: 2, invoiceDivision: 0, courier: 'postex', syncedAt: 1767000000000, upfrontPaymentDate: ymd });
  }
  return out;
}
const toFs = v => v === null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };

function boot(docs, o) {
  o = o || {};
  const calls = { rest: [], sdk: [], set: [], remove: [] }, store = o.store || {};
  const fetchFn = (url, init) => {
    if (!/firestore\.googleapis\.com/.test(String(url))) return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
    if (o.restFails) return Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve([]) });
    const b = JSON.parse(init.body).structuredQuery, col = b.from[0].collectionId, field = b.orderBy[0].field.fieldPath, keep = b.select.fields.map(f => f.fieldPath);
    const fl = b.where.compositeFilter ? b.where.compositeFilter.filters : [b.where];
    calls.rest.push({ col, select: keep, limit: b.limit });
    const hit = docs.filter(d => fl.every(f => { const v = d[field], c = f.fieldFilter.value.stringValue; return f.fieldFilter.op === 'GREATER_THAN_OR_EQUAL' ? v >= c : v < c; }))
      .sort((x, y) => (x[field] < y[field] ? -1 : 1)).slice(0, b.limit);
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(hit.map(d => ({ document: { name: 'projects/p/databases/(default)/documents/' + col + '/' + d.trackingNumber,
      fields: Object.fromEntries(Object.entries(d).filter(([k]) => keep.includes(k)).map(([k, v]) => [k, toFs(v)])) } }))) });
  };
  // the SDK stand-ins: query() records its parts, getDocs() answers a page of whole documents
  const globals = {
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { calls.set.push(k); store[k] = v; }, removeItem: k => { calls.remove.push(k); delete store[k]; } },
    showToast() {}, logActivity() {}, db: { app: { options: { projectId: 'groovy-test' } } }, auth: { currentUser: { getIdToken: () => Promise.resolve('TOK') } }, fetch: fetchFn,
    doc: (_d, c, id) => ({ c, id }), collection: (_d, c) => ({ path: c, w: [] }), orderBy: (f, d) => ({ ob: [f, d] }), limit: n => ({ lim: n }), where: (f, op, v) => ({ w: [f, op, v] }),
    query: (c, ...parts) => { const q = { path: c.path, w: [], lim: null }; parts.forEach(p => { if (p.w) q.w.push(p.w); if (p.lim) q.lim = p.lim; }); return q; },
    getDoc: async () => ({ exists: () => true, data: () => ({ lastRun: Date.now(), written: docs.length }) }),
    getDocs: async q => {
      calls.sdk.push(q.path);
      const hit = docs.filter(d => q.w.every(([f, op, v]) => (op === '>=' ? d[f] >= v : op === '<' ? d[f] < v : true))).sort((x, y) => (x.transactionDate < y.transactionDate ? -1 : 1)).slice(0, q.lim || 1e9);
      return { size: hit.length, empty: !hit.length, docs: hit.map(d => ({ id: d.trackingNumber, data: () => Object.assign({}, d) })), forEach(fn) { hit.forEach(d => fn({ id: d.trackingNumber, data: () => Object.assign({}, d) })); } };
    },
    currentPage: 'fulfillment'
  };
  const app = loadApp({ files: ['js/parcel-stage.js', 'js/order-lookup.js', 'js/fulfillment.js'], currentPage: 'fulfillment', session: OWNER, globals });
  app.run('window.__GV_ENV = { mode: "live", restBase: "https://firestore.googleapis.com/v1/projects/groovy-test/databases/(default)/documents" }');
  return { app, calls, store, run: x => app.run(x) };
}
const FIELDS_OF = h => h.run('_postexFields()');

module.exports = async function () {
  const s = suite('postex-load');
  const DOCS = parcels(7200);

  s.section('1 the read asks for a field list and uses the window read');
  {
    const h = boot(DOCS);
    await h.run('loadPostexData()');
    const fields = FIELDS_OF(h);
    s.eq('every parcel arrives, once', h.run('postexOrders.length + "/" + new Set(postexOrders.map(function(o){return o.trackingNumber;})).size'), '7200/7200');
    s.eq('no error', h.run('_postexError'), null);
    s.ok('the read went through REST requests (many slices, pages of up to 1,000), none through the SDK', h.calls.rest.length >= 70 && h.calls.sdk.filter(c => c === 'postex_orders').length === 0);
    s.ok('every request is for postex_orders with a field list (never a whole document)', h.calls.rest.every(q => q.col === 'postex_orders' && q.select.length > 0 && q.limit <= 1000));
    s.ok('the field list asked for is the declared one (plus the date key)', h.calls.rest.every(q => J(q.select.slice().sort()) === J(fields.concat(['transactionDate']).filter((f, i, a) => a.indexOf(f) === i).sort())));
    s.ok('nothing that no screen reads is asked for or kept (SKU text, merchant, sync stamps)', h.calls.rest.every(q => !q.select.some(f => /orderDetail|merchantName|syncedAt|invoiceDivision|courier|^items$/.test(f))) && h.run('postexOrders.every(function(o){return !("orderDetail" in o)&&!("merchantName" in o)&&!("syncedAt" in o);})'));
    // same numbers as on the whole documents
    const slim = { ov: h.run('_postexOverview()'), cod: h.run('_postexCOD()'), pipe: h.run('_postexPipeline()'), cpr: h.run('_postexCPRs().cprs.length'), coh: h.run('_postexCohorts("weekly")') };
    h.run('postexOrders=' + J(DOCS) + ';_postexIdxCache=null');
    const whole = { ov: h.run('_postexOverview()'), cod: h.run('_postexCOD()'), pipe: h.run('_postexPipeline()'), cpr: h.run('_postexCPRs().cprs.length'), coh: h.run('_postexCohorts("weekly")') };
    s.eq('Overview, COD, Pipeline, Receipts and the cohorts equal the figures on the whole documents', J(slim), J(whole));
    s.ok('  (and they are not empty, so the check means something)', slim.ov.total === 7200 && slim.ov.delivered > 1000 && slim.cpr > 5, J([slim.ov.total, slim.ov.delivered, slim.cpr]));
  }

  s.section('2 the SDK is the fallback, and it keeps only the listed fields');
  {
    const h = boot(DOCS.slice(0, 1500), { restFails: true });
    await h.run('loadPostexData()');
    s.ok('REST refused: the whole window is read through the SDK, after a failed REST try', h.calls.sdk.filter(c => c === 'postex_orders').length >= 1 && h.run('postexOrders.length') === 1500 && h.run('_postexError') === null);
    s.ok('the whole documents from the SDK are cut to the listed fields', h.run('postexOrders.every(function(o){return Object.keys(o).every(function(k){return _postexFields().indexOf(k)>=0;});})'));
  }

  s.section('3 the field list covers every field any screen reads');
  {
    const h = boot([]);
    const seen = h.run(`(function(){
      var seen=new Set();
      var sts=['Delivered','Delivery En-Route','Return','Return In-Transit','Out for return','Unbooked','Cancelled','In Transit','Attempted','Picked','Moon'];
      var mk=function(i){var o={trackingNumber:'T'+i,orderRefNumber:'#'+i,cityName:'X',status:sts[i%sts.length],statusCategory:['delivered','in_transit','returned','pending','cancelled'][i%5],dispatched:i%4!==0,cod:1000,transactionDate:'2026-11-0'+(1+i%9)+'T10:00:00',orderPickupDate:'2026-11-05',orderDeliveryDate:'2026-12-01',transactionFee:1,transactionTax:1,reversalFee:1,reversalTax:1,upfrontPayment:i%2?5:0,reservePayment:1,balancePayment:1,cprNumber_1:i%3?'C1':null,cprNumber_2:i%3?null:'C2',cpr1Date:i%4?'2026-12-01':null,cpr2Date:i%5?'2026-12-02':null,settle:i%2===0,settlementDate:'2026-12-03'};
        return new Proxy(o,{get:function(t,k){if(typeof k==='string')seen.add(k);return t[k];},has:function(t,k){if(typeof k==='string')seen.add(k);return k in t;},ownKeys:function(t){seen.add('(ownKeys)');return Reflect.ownKeys(t);}});};
      postexOrders=Array.from({length:66},function(_,i){return mk(i);});postexOrdersLoaded=true;postexMeta={lastRun:Date.now(),written:66};_postexIdxCache=null;
      ['overview','pipeline','cohort','cod','cpr'].forEach(function(t){_postexTab=t;_postexOldTab();});
      _postexKitModel();_postexKitRows();_postexMorePipe();_postexMoreReceipts();['pipeline','cod','cpr'].forEach(function(t){_postexMoreModel(t);});_postexKitCohort('weekly');_postexKitCohort('monthly');
      return Array.from(seen).sort();
    })()`);
    const listed = FIELDS_OF(h), missing = seen.filter(k => k !== 'then' && k !== 'toJSON' && !listed.includes(k));
    s.eq('no screen reads a field that is not in the list', J(missing), '[]');
    s.ok('the stage reader\'s own fields (PS_FIELDS, js/parcel-stage.js) are part of the list',h.run('PS_FIELDS.every(function(f){return _postexFields().indexOf(f)>=0;})')===true);
    s.ok('  (the recorder did see the fields the screens use)', ['status', 'cod', 'transactionDate', 'cprNumber_1', 'settle'].every(k => seen.includes(k)));
    s.ok('every listed field is in fact read (the list carries nothing extra)', listed.every(k => seen.includes(k)), listed.filter(k => !seen.includes(k)));
  }

  s.section('4 the saved copy');
  {
    const small = parcels(400), h = boot(small);
    await h.run('loadPostexData()');
    s.ok('a normal-size load saves a copy, once', h.calls.set.filter(k => k === 'groovy_postex_cache_v1').length === 1);
    const raw = h.store.groovy_postex_cache_v1, o = JSON.parse(raw);
    s.ok('the copy holds every parcel and the sync meta', o.parcels.length === 400 && !!o.meta && Number.isFinite(o.ts));
    // a new page load on the same browser storage: instant, no read at all
    const h2 = boot([], { store: h.store });
    await h2.run('_postexEnsure()');
    s.ok('the next open takes the copy and reads nothing', h2.run('postexOrdersLoaded') === true && h2.run('postexOrders.length') === 400 && h2.calls.rest.length === 0 && h2.calls.sdk.length === 0);
    s.eq('the copy gives the same figures as the live read', J(h2.run('_postexOverview()')), J(h.run('_postexOverview()')));
    s.ok('a realistic copy of 5,000 parcels fits in about 3 MB of text', (() => { const b = boot(parcels(5000)); return b.run('_POSTEX_CACHE_MAX_ROWS') >= 5000 && J(parcels(5000).map(d => { const x = {}; FIELDS_OF(b).forEach(f => { if (d[f] !== undefined) x[f] = d[f]; }); return x; })).length < 3.2e6; })());
    // too many to save: no write is attempted, an older copy is removed
    const big = parcels(5600), hb = boot(big, { store: { groovy_postex_cache_v1: J({ ts: 1, parcels: [{ status: 'old' }] }) } });
    await hb.run('loadPostexData()');
    s.ok('above the limit no copy is written (it could never fit in the browser store)', hb.calls.set.length === 0 && hb.run('postexOrders.length') === 5600);
    s.ok('and the old copy is removed, so it cannot be read back as current', hb.calls.remove.includes('groovy_postex_cache_v1') && !('groovy_postex_cache_v1' in hb.store));
  }

  s.section('5 the old month loader is gone');
  {
    const src = read('js/fulfillment.js');
    s.ok('no month-by-month SDK read of postex_orders, no per-month limit of 10,000, no _postexMonths', !/_postexMonths/.test(src) && !/limit\(10000\)/.test(src) && !/collection\(db,'postex_orders'\)/.test(src));
    s.ok('the 45 second timeout and the Retry button stay', /45000/.test(src) && /fulfillRetryPostex/.test(src) && /Timed out reading courier data/.test(src));
    const idx = read('index.html');
    s.ok('order-lookup.js (olkLoadWindow) is loaded in the shell', /js\/order-lookup\.js/.test(idx));
  }
  return s.done ? s.done() : s;
};
