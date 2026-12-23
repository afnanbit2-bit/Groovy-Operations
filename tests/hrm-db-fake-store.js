/* In-memory stand-in for tools/migrations/lib/hrm-db-store.js (same interface), for tests/hrm-db-migration.test.js. Not a *.test.js.
   It has NO delete method, like the real adapter. Fault injection: db.fault = { op: 'write'|'read', times: n, code, message } makes the
   next n calls of that kind throw an error with that code (message may deliberately hold a "secret", to prove logs never show it). */
'use strict';
const { encodeValue, decodeValue } = require('../tools/migrations/lib/common');

class FakeTs { constructor(s, n) { this._seconds = s; this._nanoseconds = n; } toDate() { return new Date(this._seconds * 1000); } }
class FakeGeo { constructor(a, b) { this._latitude = a; this._longitude = b; } }

function makeFakeDb(id, seed) {
  const colls = {};
  const db = { id, colls, batches: [], reads: 0, fault: null };
  const mk = {
    timestamp: (v) => new FakeTs(v.s, v.n),
    geopoint: (v) => new FakeGeo(v.lat, v.lng),
    bytes: (v) => Buffer.from(v.b64, 'base64'),
    ref: (v) => ({ path: v.path, firestore: db })
  };
  db.toPortable = encodeValue;
  db.fromPortable = (j) => decodeValue(j, mk);
  const own = (data) => db.fromPortable(encodeValue(data));      // a deep copy built with THIS db's types
  const coll = (c) => (colls[c] = colls[c] || new Map());
  const ids = (c) => Array.from(coll(c).keys()).sort();
  const maybeFail = (op) => {
    if (db.fault && db.fault.op === op && db.fault.times > 0) {
      db.fault.times--;
      throw Object.assign(new Error(db.fault.message || 'injected'), { code: db.fault.code });
    }
  };
  db.put = (c, docId, data) => { coll(c).set(docId, own(data)); return db; };
  db.get = (c, docId) => coll(c).get(docId);
  db.has = (c, docId) => coll(c).has(docId);
  db.size = (c) => coll(c).size;
  db.countDocs = async (c) => { maybeFail('read'); return coll(c).size; };
  db.listPage = async (c, after, limit) => {
    maybeFail('read'); db.reads++;
    return ids(c).filter((i) => after == null || i > after).slice(0, limit).map((i) => ({ id: i, data: own(coll(c).get(i)) }));
  };
  db.getMany = async (c, want) => {
    maybeFail('read');
    const m = new Map();
    want.forEach((i) => { if (coll(c).has(i)) m.set(i, own(coll(c).get(i))); });
    return m;
  };
  db.writeBatch = async (c, docs) => {
    maybeFail('write');
    if (docs.length > 500) throw Object.assign(new Error('too many writes in a batch'), { code: 3 });
    docs.forEach((d) => coll(c).set(d.id, own(d.data)));
    db.batches.push({ coll: c, size: docs.length, firstId: docs[0].id, lastId: docs[docs.length - 1].id });
  };
  Object.keys(seed || {}).forEach((c) => Object.keys(seed[c]).forEach((i) => db.put(c, i, seed[c][i])));
  return db;
}
module.exports = { makeFakeDb, FakeTs, FakeGeo };
