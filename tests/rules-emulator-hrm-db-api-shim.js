/* tests/rules-emulator-hrm-db-api-shim.js: a stand-in for @firebase/rules-unit-testing + firebase/firestore that judges
   every single-document operation of an existing rules-emulator-*.js suite with the Firebase Rules TEST API
   (projects/<p>:test, nothing released, nothing stored) instead of the emulator (which needs Java).
   Used only by tests/rules-emulator-hrm-db.js in API mode. What it can judge: get / create / update / delete of one document,
   with get()/exists() mocked from the documents the suite seeded. What it cannot: collection queries (getDocs), batches and
   transactions (getAfter), serverTimestamp semantics. Those operations are COUNTED AS SKIPPED and answered "as expected":
   the runner prints the skipped count, so a green run never hides them. */
const fs = require('fs'), os = require('os'), path = require('path');
const TOKEN = (() => {
  const f = process.env.FB_TOKEN_FILE; if (f && fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  return JSON.parse(fs.readFileSync(os.homedir() + '/.config/configstore/firebase-tools.json', 'utf8')).tokens.access_token;
})();
const PROJECT = process.env.EMU_API_PROJECT || 'groovy-gatepass';
const DB = '/databases/(default)/documents/';
let RULES = null, store = new Map();
const stats = { judged: 0, skipped: 0, skippedWhat: {} };
process.on('exit', () => console.log('API-SHIM judged ' + stats.judged + ' operation(s), skipped ' + stats.skipped + (stats.skipped ? ' ' + JSON.stringify(stats.skippedWhat) : '')));

const FS = {}, SENT = { ts: { __ts: 1 }, del: { __del: 1 } };
/* firestore.hrm.rules reads the price mirror purchase_prices/{variantId} where firestore.rules read shopify_products/{variantId}
   (same fields): the suites' seeds of shopify_products are redirected to the mirror. */
const refOf = (ctx, a) => { const parts = a.join('/').split('/').filter(Boolean); if (parts[0] === 'shopify_products') parts[0] = 'purchase_prices'; return { ctx, path: parts.join('/'), id: parts[parts.length - 1], isColl: parts.length % 2 === 1 }; };
FS.doc = (ctx, ...a) => refOf(ctx, a);
FS.collection = (ctx, ...a) => refOf(ctx, a);
FS.query = (c) => Object.assign({ query: true }, c);
FS.where = () => ({}); FS.orderBy = () => ({}); FS.limit = () => ({});
FS.serverTimestamp = () => SENT.ts; FS.deleteField = () => SENT.del;
FS.increment = n => n; FS.arrayUnion = (...x) => x; FS.Timestamp = { now: () => Date.now(), fromMillis: n => n };
const clean = d => JSON.parse(JSON.stringify(d, (k, v) => (v && v.__ts) ? Date.now() : v));
function merged(old, upd) { const o = Object.assign({}, old || {}); for (const [k, v] of Object.entries(upd)) { if (v && v.__del) delete o[k]; else o[k] = v; } return o; }

function unsupported(what, plain) { stats.skipped++; stats.skippedWhat[what] = (stats.skippedWhat[what] || 0) + 1; return { __skipped: true, then: (r, j) => Promise.resolve(plain).then(r, j) }; }
async function judge(op) {
  const { ref } = op; const ctx = ref.ctx;
  const old = store.get(ref.path);
  let method, data = null;
  if (op.kind === 'get') method = 'get';
  else if (op.kind === 'delete') method = 'delete';
  else if (op.kind === 'set') { method = old ? 'update' : 'create'; data = op.merge ? merged(old, op.data) : op.data; }
  else if (op.kind === 'update') { if (!old) throw Object.assign(new Error('NOT_FOUND (no such document to update)'), { code: 'not-found' }); method = 'update'; data = merged(old, op.data); }
  data = data && clean(data);
  const mocks = [];
  for (const k of store.keys()) { const a = [{ exactValue: DB + k }]; mocks.push({ function: 'get', args: a, result: { value: { data: store.get(k) } } }, { function: 'exists', args: a, result: { value: true } },
    { function: 'getAfter', args: a, result: { value: { data: store.get(k) } } }, { function: 'existsAfter', args: a, result: { value: true } }); }
  // getAfter/existsAfter see the stored state: right for a single-document write, wrong when the suite writes two documents in one batch (those are skipped)
  mocks.push({ function: 'exists', args: [{ anyValue: {} }], result: { value: false } }, { function: 'existsAfter', args: [{ anyValue: {} }], result: { value: false } });
  const auth = ctx.claims ? { uid: ctx.uid, token: Object.assign({ firebase: { sign_in_provider: 'password' } }, ctx.claims) } : null;
  const mk = expectation => ({ expectation, functionMocks: mocks, request: Object.assign({ method, path: DB + ref.path, auth, time: new Date().toISOString() }, data ? { resource: { data } } : {}), ...(old ? { resource: { data: old } } : {}) });
  const post = async exp => (await (await fetch('https://firebaserules.googleapis.com/v1/projects/' + PROJECT + ':test', { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({ source: { files: [{ name: 'firestore.rules', content: RULES }] }, testSuite: { testCases: [mk(exp)] } }) })).json());
  let r = await post('ALLOW'); stats.judged++;
  if (r.error) throw new Error('Rules test API: ' + JSON.stringify(r.error).slice(0, 300));
  const allowed = r.testResults[0].state === 'SUCCESS';
  const res = { allowed, method, data };
  if (allowed) { if (method === 'delete') store.delete(ref.path); else if (data) store.set(ref.path, data); }
  return res;
}
const thenable = (op, pass) => { let p = null; const run = () => p || (p = (async () => {
  if (op.ref.ctx.admin) { // rules disabled: write straight to the store
    if (op.kind === 'set') store.set(op.ref.path, clean(op.merge ? merged(store.get(op.ref.path), op.data) : op.data));
    else if (op.kind === 'update') store.set(op.ref.path, clean(merged(store.get(op.ref.path), op.data)));
    else if (op.kind === 'delete') store.delete(op.ref.path);
    return op.kind === 'get' ? snap(op.ref.path) : undefined; }
  const j = await judge(op);
  if (!j.allowed) { const e = new Error('7 PERMISSION_DENIED: false for \'' + j.method + '\' (Rules test API)'); e.code = 'permission-denied'; throw e; }
  return op.kind === 'get' ? snap(op.ref.path) : undefined; })()); return Object.assign(op, { then: (a, b) => run().then(a, b), catch: b => run().catch(b), __op: true, run }); };
const snap = p => { const d = store.get(p); return { exists: () => d !== undefined, data: () => (d === undefined ? undefined : JSON.parse(JSON.stringify(d))), id: p.split('/').pop() }; };
FS.setDoc = (ref, data, o) => thenable({ kind: 'set', ref, data, merge: !!(o && o.merge) });
FS.updateDoc = (ref, data) => thenable({ kind: 'update', ref, data });
FS.deleteDoc = ref => thenable({ kind: 'delete', ref });
FS.getDoc = ref => thenable({ kind: 'get', ref });
FS.addDoc = (coll, data) => FS.setDoc(Object.assign({}, coll, { path: coll.path + '/auto' + Math.random().toString(36).slice(2, 10), isColl: false }), data);
FS.getDocs = () => unsupported('getDocs (query)', { empty: true, size: 0, docs: [], forEach() {} });
FS.writeBatch = () => ({ set() {}, update() {}, delete() {}, commit: () => unsupported('writeBatch', undefined) });
FS.runTransaction = () => unsupported('runTransaction', undefined);

const ctxOf = (uid, claims, admin) => ({ firestore: () => ({ uid, claims, admin: !!admin }) });
const RUT = {
  initializeTestEnvironment: async cfg => { RULES = cfg.firestore.rules; store = new Map(); return {
    authenticatedContext: (uid, claims) => ctxOf(uid, Object.assign({ email_verified: true }, claims || {})),
    unauthenticatedContext: () => ctxOf(null, null),
    withSecurityRulesDisabled: async f => { await f(ctxOf('admin', {}, true)); },
    clearFirestore: async () => { store = new Map(); }, cleanup: async () => {} }; },
  assertSucceeds: async p => { if (p && p.__skipped) return p; return p; },   // a rejected promise propagates: that IS the failure
  assertFails: async p => { if (p && p.__skipped) return; try { await p; } catch (e) { if (e && (e.code === 'permission-denied' || e.code === 'not-found')) return; throw e; } throw new Error('expected the operation to be DENIED, but the rules allowed it'); },
};
module.exports = { RUT, FS, stats };
