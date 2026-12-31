/* Shared test double for the sign-up functions (Dec 2026): an in-memory
   Firestore (collections, where ==, >= and <, orderBy, limit, add, transactions with
   an optimistic version check so a race is real) and an Auth stub behind a
   stubbed firebase-admin. Not a *.test.js, so run.js does not pick it up.
   NOT run against live Firebase. */
'use strict';
const Module = require('module');

function make() {
  const cols = {}, ver = {}, writes = [], users = {}, logs = [];
  const tokens = {
    afnan: { email: 'afnan@groovy.op', uid: 'U-AF' }, ammar: { email: 'Ammar@groovy.op', uid: 'U-AM' },
    mustafa: { email: 'mustafa@groovy.op', uid: 'U-MU' }, uzaib: { email: 'uzaib@groovy.op', uid: 'U-KA' },
    actas: { email: 'afnan@groovy.op', uid: 'U-AF', actAs: 'U-AF' }
  };
  const env = { cols, writes, users, tokens, logs, authFail: null, claims: {}, nextUid: 1 };
  const k = (c, id) => c + '/' + id;
  const clone = o => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
  const snapOf = (c, id) => {
    const d = cols[c] && cols[c][id];
    return { id, exists: d !== undefined, data: () => clone(d), ref: { path: k(c, id) } };
  };
  const putDoc = (c, id, d) => { (cols[c] = cols[c] || {})[id] = clone(d); ver[k(c, id)] = (ver[k(c, id)] || 0) + 1; ver[c] = (ver[c] || 0) + 1; writes.push([c, id, clone(d)]); };
  const delDoc = (c, id) => { if (cols[c]) delete cols[c][id]; ver[k(c, id)] = (ver[k(c, id)] || 0) + 1; ver[c] = (ver[c] || 0) + 1; writes.push([c, id, null]); };
  const merge = (c, id, u) => {
    const cur = (cols[c] && cols[c][id]) || {};
    putDoc(c, id, Object.assign({}, cur, u));
  };
  const docRef = (c, id) => ({
    col: c, id, path: k(c, id),
    get: async () => snapOf(c, id),
    set: async d => putDoc(c, id, d),
    update: async u => { if (!(cols[c] && cols[c][id])) throw Object.assign(new Error('nf'), { code: 5 }); merge(c, id, u); },
    delete: async () => delDoc(c, id)
  });
  const matches = (x, op, v) => (op === 'in' ? Array.isArray(v) && v.includes(x) : op === '>=' ? typeof x === typeof v && x >= v : op === '<=' ? typeof x === typeof v && x <= v : op === '<' ? typeof x === typeof v && x < v : x === v);
  const query = (c, st) => {
    st = st || { f: [], ord: null, lim: Infinity };
    const q = {
      path: c,   // a query read in a transaction is watched by its whole collection
      where: (fld, op, v) => query(c, { f: st.f.concat([[fld, v, op || '==']]), ord: st.ord, lim: st.lim }),
      orderBy: (fld, dir) => query(c, { f: st.f, ord: [fld, dir || 'asc'], lim: st.lim }),
      limit: n => query(c, { f: st.f, ord: st.ord, lim: n }),
      // aggregation: count() of the filtered documents (limit ignored, as Firestore does for a count without one)
      count: () => ({ get: async () => ({ data: () => ({ count: Object.keys(cols[c] || {}).filter(id => st.f.every(([fl, v, op]) => matches(cols[c][id][fl], op, v))).length }) }) }),
      get: async () => {
        let ids = Object.keys(cols[c] || {}).filter(id => st.f.every(([fl, v, op]) => matches(cols[c][id][fl], op, v)));
        if (st.ord) { const [fl, dir] = st.ord; ids.sort((a, b) => { const x = cols[c][a][fl], y = cols[c][b][fl]; return (x < y ? -1 : x > y ? 1 : 0) * (dir === 'desc' ? -1 : 1); }); }
        ids = ids.slice(0, st.lim);
        return { docs: ids.map(id => snapOf(c, id)), size: ids.length, empty: !ids.length };
      }
    };
    return q;
  };
  const db = {
    collection: c => Object.assign(query(c), {
      doc: id => docRef(c, id === undefined ? 'auto' + (++env.nextUid) : id),
      add: async d => { const id = 'auto' + (++env.nextUid); putDoc(c, id, d); return docRef(c, id); }
    }),
    runTransaction: async fn => {
      for (let attempt = 0; attempt < 6; attempt++) {
        const reads = {}, pend = [];
        const tx = {
          get: async ref => { reads[ref.path] = ver[ref.path] || 0; return ref.col ? snapOf(ref.col, ref.id) : ref.get(); },
          set: (ref, d) => pend.push(() => putDoc(ref.col, ref.id, d)),
          update: (ref, u) => pend.push(() => merge(ref.col, ref.id, u)),
          delete: ref => pend.push(() => delDoc(ref.col, ref.id))
        };
        const out = await fn(tx);
        if (Object.keys(reads).every(p => (ver[p] || 0) === reads[p])) { pend.forEach(f => f()); return out; }
      }
      throw new Error('tx contention');
    }
  };
  const nfErr = () => Object.assign(new Error('nf'), { code: 'auth/user-not-found' });
  const auth = {
    verifyIdToken: async t => { if (!tokens[t]) throw new Error('bad'); return tokens[t]; },
    getUserByEmail: async e => { const u = users[String(e).toLowerCase()]; if (!u) throw nfErr(); return u; },
    createUser: async p => {
      if (env.authFail === 'create') throw Object.assign(new Error('boom'), { code: 'auth/internal-error' });
      const email = String(p.email).toLowerCase();
      if (users[email]) throw Object.assign(new Error('dup'), { code: 'auth/email-already-exists' });
      const u = { uid: 'N' + (++env.nextUid), email, displayName: p.displayName, disabled: !!p.disabled, _pw: p.password };
      users[email] = u; return u;
    },
    setCustomUserClaims: async (uid, c) => { if (env.authFail === 'claims') throw new Error('claims'); env.claims[uid] = c; },
    deleteUser: async uid => { Object.keys(users).forEach(e => { if (users[e].uid === uid) delete users[e]; }); delete env.claims[uid]; }
  };
  const fsFn = () => db; fsFn.FieldPath = { documentId: () => '__name__' };
  const fake = { apps: [{}], initializeApp() {}, credential: { cert: () => ({}) }, auth: () => auth, firestore: fsFn };
  env.db = db; env.auth = auth; env.fake = fake;
  env.seed = (c, id, d) => { (cols[c] = cols[c] || {})[id] = clone(d); ver[k(c, id)] = 1; };
  env.count = c => Object.keys(cols[c] || {}).length;
  return env;
}

// Load a module with firebase-admin stubbed; console output captured in env.logs.
function load(env, rel) {
  const orig = Module._load;
  Module._load = function (req) { return req === 'firebase-admin' ? env.fake : orig.apply(this, arguments); };
  const oe = console.error, ol = console.log, ow = console.warn;
  const cap = (...a) => env.logs.push(a.map(String).join(' '));
  console.error = cap; console.log = cap; console.warn = cap;
  const restore = () => { Module._load = orig; console.error = oe; console.log = ol; console.warn = ow; };
  return { mod: require(rel), restore };
}
module.exports = { make, load };
