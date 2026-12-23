/* The firebase-admin adapter for tools/migrations/hrm-second-db.js: one NAMED Firestore database of one project.
   Loaded only by the command-line entry point, never by the tests (they use tests/hrm-db-fake-store.js, same interface).
   Credentials come from GOOGLE_APPLICATION_CREDENTIALS (a FILE PATH) or FIRESTORE_EMULATOR_HOST, as in admin-store.js; nothing
   here reads, prints or stores a key, and nothing here prints a field value.

   Interface (one per database):
     id                                    '(default)' or a database id
     countDocs(coll)                       -> number
     listPage(coll, afterId|null, limit)   -> [{ id, data }]   ordered by doc id, strictly after afterId
     getMany(coll, ids)                    -> Map(id -> data)  only docs that exist
     writeBatch(coll, [{ id, data }])      -> void             ALL OR NONE, set (create or overwrite). There is no delete method.
     toPortable(data) / fromPortable(json) -> JSON-safe tagged form of Firestore types (Timestamp, GeoPoint, bytes, references) and back,
                                              rebuilt with THIS database's constructors, so a reference points into this database. */
'use strict';
const { encodeValue, decodeValue } = require('./common');

function openHrmDb(project, databaseId) {
  let app, fs_;
  try { app = require('firebase-admin/app'); fs_ = require('firebase-admin/firestore'); }
  catch (e) { throw Object.assign(new Error('firebase-admin is not installed here. Run "npm install" in the repo root (package.json lists it), then try again.'), { safe: true }); }
  const a = app.getApps().length ? app.getApp() : app.initializeApp({ projectId: project });
  const db = databaseId === '(default)' ? fs_.getFirestore(a) : fs_.getFirestore(a, databaseId);
  const T = fs_.Timestamp, G = fs_.GeoPoint;
  const mk = {
    timestamp: (v) => new T(v.s, v.n),
    geopoint: (v) => new G(v.lat, v.lng),
    bytes: (v) => Buffer.from(v.b64, 'base64'),
    ref: (v) => db.doc(v.path)
  };
  return {
    kind: 'firestore',
    id: databaseId,
    async countDocs(coll) {
      try { return (await db.collection(coll).count().get()).data().count; }
      catch (e) { return (await db.collection(coll).select().get()).size; }   // older emulators have no aggregation queries
    },
    async listPage(coll, afterId, limit) {
      let q = db.collection(coll).orderBy(fs_.FieldPath.documentId()).limit(limit);
      if (afterId) q = q.startAfter(afterId);
      const snap = await q.get();
      return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    },
    async getMany(coll, ids) {
      const out = new Map();
      if (!ids.length) return out;
      const snaps = await db.getAll(...ids.map((i) => db.collection(coll).doc(i)));
      snaps.forEach((s) => { if (s.exists) out.set(s.id, s.data()); });
      return out;
    },
    async writeBatch(coll, docs) {
      const b = db.batch();
      docs.forEach((d) => b.set(db.collection(coll).doc(d.id), d.data));
      await b.commit();
    },
    toPortable: encodeValue,
    fromPortable: (j) => decodeValue(j, mk)
  };
}
module.exports = { openHrmDb };
