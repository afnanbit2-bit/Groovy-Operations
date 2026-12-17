/* The real Firestore adapter (firebase-admin). Loaded only by the command-line entry points, never by the tests.
   Credentials come from GOOGLE_APPLICATION_CREDENTIALS (a FILE PATH) or from FIRESTORE_EMULATOR_HOST. This module never
   reads, prints or stores a key. Nothing here is run by the test suite; the in-memory store covers the same interface. */
'use strict';
const { encodeValue, decodeValue, isDeleteField } = require('./common');

function openStore(project) {
  let app, fs_;
  try { app = require('firebase-admin/app'); fs_ = require('firebase-admin/firestore'); }
  catch (e) { throw new Error('firebase-admin is not installed here. Run "npm install" in the repo root (package.json lists it), then try again.'); }
  if (!app.getApps().length) app.initializeApp({ projectId: project });
  const db = fs_.getFirestore();
  const T = fs_.Timestamp, G = fs_.GeoPoint;
  const refOf = (p) => db.doc(p);
  const mk = {
    timestamp: (v) => new T(v.s, v.n),
    geopoint: (v) => new G(v.lat, v.lng),
    bytes: (v) => Buffer.from(v.b64, 'base64'),
    ref: (v) => db.doc(v.path)
  };
  return {
    kind: 'firestore',
    project,
    async listRootCollections() { return (await db.listCollections()).map((c) => c.id).sort(); },
    async listDocs(collPath) {
      const snap = await db.collection(collPath).get();
      return snap.docs.map((d) => ({ id: d.id, path: d.ref.path, data: d.data() })).sort((a, b) => (a.id < b.id ? -1 : 1));
    },
    async getDoc(p) { const s = await refOf(p).get(); return s.exists ? s.data() : null; },
    async listSubcollections(docPath) { return (await refOf(docPath).listCollections()).map((c) => c.id).sort(); },
    async write(ops) {
      const batch = db.batch();
      const prep = (data) => { const o = {}; Object.keys(data).forEach((k) => { o[k] = isDeleteField(data[k]) ? fs_.FieldValue.delete() : data[k]; }); return o; };
      for (const o of ops) {
        const r = refOf(o.path);
        const data = o.data ? prep(o.data) : undefined;
        if (o.op === 'set') o.merge ? batch.set(r, data, { merge: true }) : batch.set(r, data);
        else if (o.op === 'update') batch.update(r, data);
        else if (o.op === 'delete') batch.delete(r);
        else throw new Error('unknown op ' + o.op);
      }
      await batch.commit();
    },
    encode: encodeValue,
    decode: (v) => decodeValue(v, mk)
  };
}
module.exports = { openStore };
