/* Hub data (phase 1, EMULATOR ONLY): the Firestore backend of the Groups screen. ui-kit/src/logic/hub-data.js (createHubStore) holds the logic and talks to
   the small backend object this file builds; this file holds every Firebase call of Hub, nothing else does.

   THE NAMED DATABASE. One constant: HUBDB_DATABASE_ID = 'hub-db'. Nothing else in the app reads or writes it (the one emulator-only exception is in hubdbOpen).
   SAFETY, in code, not by habit. hubdbOpen() refuses unless ALL of these hold: the page is in emulator mode (js/env.js sets that on a LOCAL host only),
   the Firestore emulator host is this machine (127.0.0.1 or localhost) and the Firebase project id starts with `demo-` (a demo project can never be
   a real one). There is no code path to the live hub-db in this phase: adding one is a separate, owner-approved change after the rules are published.
   So on the real site hubdbOpen() throws and the screen falls back to its sample data. The emulator test (tests/hub-data-emulator.js) proves the refusals.

   Who may do what is decided by the rules candidate (rules-candidates/hub-db/firestore.hub.rules), not here: membership is hub_groups/{gid}.members,
   a message is created with a client-made id (a repeat is a refused update, so never a second message), a reaction is only the person's own key,
   an author edits their own text and deletes within 15 minutes, a read marker is hub_groups/{gid}/reads/{person}.lastRead.

   The Firebase functions are handed in (hubdbSdk: index.html puts them on window in the page; the node test hands in the same names from the web SDK),
   so this file imports nothing and runs in both. Names are prefixed hubdb / HUBDB_ because every classic script shares one scope. */
const HUBDB_DATABASE_ID = 'hub-db';
const HUBDB_EMULATOR_RULES_DB = '(default)';   // emulator-only stand-in so the rules test can enforce rules (see hubdbOpen)
const HUBDB_PAGE = 30;

function hubdbHostOk(h) { return h === '127.0.0.1' || h === 'localhost'; }

/* Opens (once per Firebase app) the hub-db handle, pointed at the emulator. Throws a plain Error when anything about the setup is not the local emulator. */
const _hubdbHandles = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
function hubdbOpen(sdk, env) {
  if (!sdk || !sdk.app || typeof sdk.getFirestore !== 'function' || typeof sdk.connectFirestoreEmulator !== 'function') throw new Error('hub-db: refused (no Firebase handle)');
  if (!env || env.mode !== 'emulator') throw new Error('hub-db: refused (not the emulator)');
  const f = env.firestore || {};
  if (!hubdbHostOk(f.host) || !(Number(f.port) > 0)) throw new Error('hub-db: refused (the emulator host must be this machine)');
  const pid = (sdk.app.options && sdk.app.options.projectId) || '';
  if (pid.indexOf('demo-') !== 0) throw new Error('hub-db: refused (the project is not a demo- project)');
  /* One exception, for the emulator only: the Firestore emulator (firebase-tools 13) enforces rules on the DEFAULT database only, never on a named one. The
     rules test (tests/hub-data-emulator.js) therefore asks for the default database of its own demo- project (env.hubDatabase '(default)') so that the real
     rules apply. Any other value is ignored; nothing but the emulator can get here. */
  const useDefault = env.hubDatabase === HUBDB_EMULATOR_RULES_DB;
  const cached = _hubdbHandles && _hubdbHandles.get(sdk.app);
  if (cached) return cached;
  const db = useDefault ? sdk.getFirestore(sdk.app) : sdk.getFirestore(sdk.app, HUBDB_DATABASE_ID);
  try { sdk.connectFirestoreEmulator(db, f.host, Number(f.port)); } catch (e) {
    /* Only for the (default) seam: inside the page the app's OWN default handle is the same object and index.html already connected it to this emulator (emulator mode only), so
       Firestore says "already started": keep using it. Every other case, and every other error, still refuses. */
    if (!(useDefault && /already been started/i.test(String(e && e.message)))) throw e;
  }
  if (_hubdbHandles) _hubdbHandles.set(sdk.app, db);
  return db;
}

function hubdbMs(t) { return t && typeof t.toMillis === 'function' ? t.toMillis() : null; }
function hubdbDoc(s) {
  const d = s.data({ serverTimestamps: 'estimate' });
  const pending = !!(s.metadata && s.metadata.hasPendingWrites);
  return {
    id: s.id, author: d.author || '', text: d.text || '', replyTo: d.replyTo || null,
    createdAtMs: hubdbMs(d.createdAt) || Date.now(), reactions: d.reactions || {}, attachments: d.attachments || [],
    kind: d.kind || 'text', fwd: d.fwd || null, editedAtMs: hubdbMs(d.editedAt), pending, _cursor: d.createdAt || null,
  };
}

/* The backend for one signed-in person: `db` from hubdbOpen, `fs` the Firebase function bag, `me` the username (the part of the sign-in before @). */
function hubdbBackend(hdb, fs, me) {  /* hdb, not db: the hub-db handle is never the app's window.db (tests/invariants.test.js looks for collection(db, ...) to find the old database's collections) */
  const msgs = (gid) => fs.collection(hdb, 'hub_groups', gid, 'messages');
  const one = (gid, id) => fs.doc(hdb, 'hub_groups', gid, 'messages', id);
  const onlineWatchers = new Set();
  let net = true;
  const tell = () => onlineWatchers.forEach((f) => { try { f(net && !(typeof navigator !== 'undefined' && navigator.onLine === false)); } catch (e) { /* a watcher must not break the rest */ } });
  const winListeners = [];
  if (typeof window !== 'undefined' && window.addEventListener) {
    const on = () => tell();
    window.addEventListener('online', on); window.addEventListener('offline', on);
    winListeners.push(['online', on], ['offline', on]);
  }
  return {
    watchGroups(fn, onErr) {
      const q = fs.query(fs.collection(hdb, 'hub_groups'), fs.where('members', 'array-contains', me));
      return fs.onSnapshot(q, (snap) => fn(snap.docs.map((s) => { const d = s.data(); return { id: s.id, name: d.name || s.id, members: d.members || [] }; })), onErr);
    },
    watchMessages(gid, limit, fn, onErr) {
      const q = fs.query(msgs(gid), fs.orderBy('createdAt', 'desc'), fs.limit(limit || HUBDB_PAGE));
      return fs.onSnapshot(q, { includeMetadataChanges: true }, (snap) => fn({ docs: snap.docs.map(hubdbDoc), fromCache: !!snap.metadata.fromCache }), onErr);
    },
    async fetchOlder(gid, cursor, limit) {
      const n = limit || HUBDB_PAGE;
      const parts = [fs.orderBy('createdAt', 'desc')];
      if (cursor) parts.push(fs.startAfter(cursor));
      parts.push(fs.limit(n));
      const snap = await fs.getDocs(fs.query(msgs(gid), ...parts));
      return { docs: snap.docs.map(hubdbDoc), hasMore: snap.docs.length >= n };
    },
    watchRead(gid, fn, onErr) {
      return fs.onSnapshot(fs.doc(hdb, 'hub_groups', gid, 'reads', me), (s) => { const d = s.exists() ? s.data() : null; fn(d ? hubdbMs(d.lastRead) : null, !!d && d.muted === true); }, onErr);
    },
    // merge: true on both writes, so the read marker and the mute switch (same document, rules: keys lastRead and muted) never overwrite each other
    setRead(gid, ms) { return fs.setDoc(fs.doc(hdb, 'hub_groups', gid, 'reads', me), { lastRead: fs.Timestamp.fromMillis(ms) }, { merge: true }); },
    /* Mute alerts for one group (stored with the person's read marker: nobody else can read it; hub-notify reads it with the Admin SDK and skips the person). */
    setMuted(gid, on) { return fs.setDoc(fs.doc(hdb, 'hub_groups', gid, 'reads', me), { muted: !!on }, { merge: true }); },
    send(gid, id, doc) {
      const d = { author: me, text: doc.text || '', createdAt: fs.serverTimestamp(), kind: doc.kind || 'text', attachments: doc.attachments || [] };
      if (doc.replyTo) d.replyTo = doc.replyTo;
      if (doc.fwd) d.fwd = String(doc.fwd).slice(0, 80);
      const w = fs.setDoc(one(gid, id), d);
      // phone alerts for the others (js/hub-push.js; does nothing while HUB_VAPID_PUBLIC_KEY is empty). The returned promise is the write itself, unchanged.
      w.then(() => { if (typeof hubpushNotify === 'function') hubpushNotify(gid, id); }, () => {});
      return w;
    },
    async exists(gid, id) {
      const s = await fs.getDoc(one(gid, id));
      return s.exists() ? { author: s.data().author } : null;
    },
    react(gid, id, emoji) { return fs.updateDoc(one(gid, id), new fs.FieldPath('reactions', me), emoji ? emoji : fs.deleteField()); },
    edit(gid, id, text) { return fs.updateDoc(one(gid, id), { text, editedAt: fs.serverTimestamp() }); },
    remove(gid, id) { return fs.deleteDoc(one(gid, id)); },
    /* Phone alerts (js/hub-push.js): this device's push token, one document per device under the person's own hub_devices collection (rules candidate:
       the person alone reads, writes and deletes it; owners cannot read others'). `id` is the client-made device id. */
    putDevice(id, token, platform) {
      const t = fs.serverTimestamp();
      return fs.setDoc(fs.doc(hdb, 'hub_devices', me, 'tokens', id), { token, platform, createdAt: t, lastSeen: t, seenAt: t });
    },
    /* Opening the app signed in refreshes seenAt on this device's own document (js/hub-push.js throttles it to once a day); hub-notify drops tokens not seen for 30 days. */
    touchDevice(id) { return fs.updateDoc(fs.doc(hdb, 'hub_devices', me, 'tokens', id), { seenAt: fs.serverTimestamp() }); },
    deleteDevice(id) { return fs.deleteDoc(fs.doc(hdb, 'hub_devices', me, 'tokens', id)); },
    watchOnline(fn) { onlineWatchers.add(fn); fn(net && !(typeof navigator !== 'undefined' && navigator.onLine === false)); return () => { onlineWatchers.delete(fn); }; },
    /* For tests and for a "work offline" switch: Firestore's own network switch. Writes made while it is off wait in Firestore's queue and go out, once, when it is back. */
    async setNetwork(up) { net = !!up; if (up) await fs.enableNetwork(hdb); else await fs.disableNetwork(hdb); tell(); },
    close() { winListeners.forEach((p) => window.removeEventListener(p[0], p[1])); winListeners.length = 0; onlineWatchers.clear(); },
  };
}

/* The chat about ONE order (Hub Today, order sheet): hub-db collection hub_order_threads/{orderKey}/messages, the same message shape and the same 'sending' / ack logic as a
   group (the kit's createHubStore runs both; the order is a one-group world whose id is the order key). The backend is the group one minus what an order thread does not
   have: no group list (one fixed entry), no read marker, no mute, no reactions, no edits (the rules candidate refuses them). Who may read and write is the rules candidate's job (hub staff only). `key` = the order
   name without the hash, upper case ("48190", "EX224118"). */
function hubdbOrderBackend(hdb, fs, me, key) {
  const msgs = fs.collection(hdb, 'hub_order_threads', key, 'messages');
  const one = (id) => fs.doc(hdb, 'hub_order_threads', key, 'messages', id);
  return {
    watchGroups(fn) { fn([{ id: key, name: key, members: [me] }]); return () => {}; },
    watchMessages(gid, limit, fn, onErr) {
      const q = fs.query(msgs, fs.orderBy('createdAt', 'desc'), fs.limit(limit || HUBDB_PAGE));
      return fs.onSnapshot(q, { includeMetadataChanges: true }, (snap) => fn({ docs: snap.docs.map(hubdbDoc), fromCache: !!snap.metadata.fromCache }), onErr);
    },
    async fetchOlder(gid, cursor, limit) {
      const n = limit || HUBDB_PAGE;
      const parts = [fs.orderBy('createdAt', 'desc')];
      if (cursor) parts.push(fs.startAfter(cursor));
      parts.push(fs.limit(n));
      const snap = await fs.getDocs(fs.query(msgs, ...parts));
      return { docs: snap.docs.map(hubdbDoc), hasMore: snap.docs.length >= n };
    },
    watchRead(gid, fn) { fn(null, false); return () => {}; },
    setRead() { return Promise.resolve(); },
    setMuted() { return Promise.resolve(); },
    send(gid, id, doc) { return fs.setDoc(one(id), { author: me, text: doc.text || '', createdAt: fs.serverTimestamp(), kind: 'text', attachments: [] }); },
    async exists(gid, id) { const s = await fs.getDoc(one(id)); return s.exists() ? { author: s.data().author } : null; },
    remove(gid, id) { return fs.deleteDoc(one(id)); },
    watchOnline(fn) { fn(!(typeof navigator !== 'undefined' && navigator.onLine === false)); return () => {}; },
    close() {},
  };
}
/* Is hub-db usable on this page at all (the same guards as hubdbForPage, without making a backend)? */
function hubdbAvailable() {
  try {
    const sdk = typeof window !== 'undefined' ? window.hubdbSdk : null;
    return !!(sdk && hubdbOpen(sdk, typeof window !== 'undefined' ? window.__GV_ENV : null));
  } catch (e) { return false; }
}
/* The backend of one order's chat for the signed-in person, or null when hub-db may not be used here. */
function hubdbOrderThread(me, key) {
  try {
    const sdk = typeof window !== 'undefined' ? window.hubdbSdk : null;
    if (!sdk || !me || !/^[A-Z0-9]{1,24}$/.test(String(key))) return null;
    return hubdbOrderBackend(hubdbOpen(sdk, window.__GV_ENV), sdk, me, String(key));
  } catch (e) { return null; }
}

/* What the page asks for: a backend for the signed-in person, or null when hub-db may not be used here (then Hub shows its sample data). */
function hubdbForPage(me) {
  try {
    const sdk = typeof window !== 'undefined' ? window.hubdbSdk : null;
    const env = typeof window !== 'undefined' ? window.__GV_ENV : null;
    if (!sdk || !me) return null;
    const db = hubdbOpen(sdk, env);
    return hubdbBackend(db, sdk, me);
  } catch (e) { return null; }
}

/* The uploader the screen calls: uploadFile(file, {gid}) -> Promise<{ url, name, size, type }>. `url` is a private REFERENCE (hubmedia:hub/<id>.<ext>), never a
   link: js/hub-media.js signs the upload through the hub-media function and the screen asks for a 10 minute link whenever it shows a photo. The tests (and the
   emulator browser test) put a FAKE uploader in with hubdbSetUploader. Without the media client on the page the default refuses, honestly. */
let _hubdbUploader = null;
function hubdbSetUploader(fn) { _hubdbUploader = typeof fn === 'function' ? fn : null; }
function hubdbUploadFile(file, ctx) {
  if (_hubdbUploader) return _hubdbUploader(file, ctx);
  const c = typeof hubmediaShared === 'function' ? hubmediaShared() : null;
  if (c) return c.upload(file, ctx || {});
  return Promise.reject(new Error('Photos and files are not set up yet.'));
}
/* How the screen turns a message's photo reference into something it can show: resolveMedia({url, gid, mid}, {fresh}) -> Promise<{url, expiresAt}>. A fake can be
   put in with hubdbSetResolver (browser test). Old-style http(s) urls (sample data, older messages) pass through untouched. */
let _hubdbResolver = null;
function hubdbSetResolver(fn) { _hubdbResolver = typeof fn === 'function' ? fn : null; }
function hubdbResolveMedia(att, opts) {
  if (_hubdbResolver) return _hubdbResolver(att, opts);
  if (typeof hubmediaResolve === 'function') return hubmediaResolve(att, opts);
  return Promise.reject(new Error('Photos are not available here.'));
}

if (typeof module !== 'undefined' && module.exports) module.exports = { HUBDB_DATABASE_ID, hubdbOpen, hubdbBackend, hubdbOrderBackend, hubdbOrderThread, hubdbAvailable, hubdbForPage, hubdbSetUploader, hubdbUploadFile, hubdbSetResolver, hubdbResolveMedia, hubdbHostOk };
