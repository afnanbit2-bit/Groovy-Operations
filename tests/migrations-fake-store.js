/* In-memory Firestore stand-in for the tools/migrations tests. NOT a test (run.js only picks *.test.js).
   Implements exactly the store interface in tools/migrations/lib/common.js. Atomic write(): all ops land or none
   (an `update` of a missing doc rejects the whole batch, like Firestore). Everything inside is invented data. */
'use strict';
const clone = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));

function makeStore(seed, opts) {
  opts = opts || {};
  const docs = new Map();
  Object.keys(seed || {}).forEach((p) => docs.set(p, clone(seed[p])));
  const st = {
    kind: 'memory', project: opts.project || 'demo-test',
    committed: [],          // every op that landed, in order
    batches: 0, reads: 0,
    failBatchNumber: opts.failBatchNumber || 0, // 1-based: that write() call throws and lands nothing
    docs,
    async listRootCollections() { return [...new Set([...docs.keys()].map((p) => p.split('/')[0]))].sort(); },
    async listDocs(coll) {
      st.reads++;
      const n = coll.split('/').length;
      return [...docs.keys()].filter((p) => p.startsWith(coll + '/') && p.split('/').length === n + 1).sort()
        .map((p) => ({ id: p.split('/').pop(), path: p, data: clone(docs.get(p)) }));
    },
    async getDoc(p) { st.reads++; return docs.has(p) ? clone(docs.get(p)) : null; },
    async listSubcollections(docPath) {
      const n = docPath.split('/').length;
      return [...new Set([...docs.keys()].filter((p) => p.startsWith(docPath + '/') && p.split('/').length > n + 1).map((p) => p.split('/')[n]))].sort();
    },
    async write(ops) {
      st.batches++;
      if (st.failBatchNumber && st.batches === st.failBatchNumber) throw new Error('simulated write failure');
      const next = new Map(docs);
      for (const o of ops) {
        if (o.op === 'set') next.set(o.path, o.merge ? Object.assign({}, next.get(o.path) || {}, clone(o.data)) : clone(o.data));
        else if (o.op === 'update') {
          if (!next.has(o.path)) throw new Error('NOT_FOUND ' + o.path);
          const cur = Object.assign({}, next.get(o.path));
          Object.keys(o.data).forEach((k) => { if (o.data[k] && o.data[k].__delete === true) delete cur[k]; else cur[k] = clone(o.data[k]); });
          next.set(o.path, cur);
        } else if (o.op === 'delete') next.delete(o.path);
        else throw new Error('bad op');
      }
      docs.clear(); next.forEach((v, k) => docs.set(k, v));
      ops.forEach((o) => st.committed.push(clone(o)));
    },
    encode: (v) => clone(v), decode: (v) => clone(v),
    snapshot() { const o = {}; [...docs.keys()].sort().forEach((k) => { o[k] = clone(docs.get(k)); }); return o; }
  };
  return st;
}
module.exports = { makeStore, clone };
