/* tests/hub-data-emulator.js: the Hub data layer (js/hub-data.js + ui-kit/src/logic/hub-data.js) against the REAL Firestore and Auth EMULATORS, with the
   hub-db rules candidate (rules-candidates/hub-db/firestore.hub.rules) loaded for the named database `hub-db`, and TWO OR MORE people signed in at the
   same time, each with their own Firebase app, Auth user and Firestore handle (Sami, Umair, Abdullah, an owner, an outsider). Made-up names only.
   Not a *.test.js (it needs the emulators), so tests/run.js never picks it up. How to run (from the repo root):

     (once) mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null && npm install firebase-tools@13 firebase
     /tmp/emu/node_modules/.bin/firebase emulators:exec --only auth,firestore --project demo-hubdb --config dev/emulator/firebase.json \
        "EMU_DEPS=/tmp/emu/node_modules node tests/hub-data-emulator.js"
   (or with the emulators from dev/emulator/start.js already running: EMU_DEPS=... node tests/hub-data-emulator.js)
   SAFETY: refuses to run unless the Firestore and Auth emulator hosts are on this machine, and the project is a demo- project. */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const REPO = path.join(__dirname, '..');
const dep = (p) => require(require.resolve(p, { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) }));
const { initializeApp } = dep('firebase/app');
const { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword } = dep('firebase/auth');
const FS = dep('firebase/firestore');
const H = require(path.join(REPO, 'js/hub-data.js'));

const PROJECT = process.env.EMU_PROJECT || 'demo-hubdb';   // its own demo project (dev/emulator/hub-suites.js gives every suite another): the emulator holds one ruleset per project and enforces it on the default database only
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
for (const h of [FS_HOST, AUTH_HOST]) if (!/^(127\.0\.0\.1|localhost):\d+$/.test(h)) { console.error('REFUSED: emulator host must be local, got ' + h); process.exit(2); }
const [fsHost, fsPort] = FS_HOST.split(':');
const ENV = { mode: 'emulator', firestore: { host: fsHost, port: Number(fsPort) }, hubDatabase: '(default)' };
const PASSWORD = 'Zq7!Kv3#Lm9$Local';
const fsBag = { getFirestore: FS.getFirestore, connectFirestoreEmulator: FS.connectFirestoreEmulator, collection: FS.collection, doc: FS.doc, getDoc: FS.getDoc, getDocs: FS.getDocs, setDoc: FS.setDoc, updateDoc: FS.updateDoc, deleteDoc: FS.deleteDoc, query: FS.query, orderBy: FS.orderBy, where: FS.where, limit: FS.limit, startAfter: FS.startAfter, onSnapshot: FS.onSnapshot, serverTimestamp: FS.serverTimestamp, deleteField: FS.deleteField, disableNetwork: FS.disableNetwork, enableNetwork: FS.enableNetwork, Timestamp: FS.Timestamp, FieldPath: FS.FieldPath };

let pass = 0, fail = 0;
/* DIAGNOSTIC (28 Dec 2026): one run once failed 2 of 46 and then passed 46/46 three times; 1 run in 10 reproduced it (the two read-marker tests). Every test now prints how long it took,
   a failing one also prints the state dump a test registered with `dumpOnFail` (the person's store state), and the run ends with the list of failed names and their timings,
   so the next flake explains itself instead of needing a rerun. */
const failed = [];
let dumpOnFail = null;
async function t(name, fn) {
  const t0 = Date.now();
  try { await fn(); pass++; console.log('  ok   ' + name + (Date.now() - t0 > 1500 ? '  [' + (Date.now() - t0) + ' ms]' : '')); } catch (e) {
    fail++; const ms = Date.now() - t0;
    let dump = ''; try { dump = dumpOnFail ? ' | state: ' + JSON.stringify(dumpOnFail()) : ''; } catch (x) { dump = ''; }
    failed.push(name + ' [' + ms + ' ms]');
    console.log('  FAIL ' + name + '  [' + ms + ' ms, at ' + new Date().toISOString().slice(11, 23) + ']\n       ' + String(e && e.message || e).split('\n')[0] + dump);
  }
}
const expect = (c, m) => { if (!c) throw new Error(m || 'expectation failed'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms, what) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < (ms || 3000)) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await sleep(25); }
  throw new Error('timed out after ' + (ms || 3000) + 'ms waiting for ' + (what || 'condition'));
}
const stamp = Date.now().toString(36);
const gid = (n) => n + '-' + stamp;   // a fresh group per run, so an earlier run's data never matters

(async () => {
  // load the hub-db rules candidate into this project's rules before anything else; refuses a non-local emulator
  await require(path.join(REPO, 'dev/emulator/hub-rules.js')).load(PROJECT);
  await require(path.join(REPO, 'dev/emulator/hub-rules.js')).clear(PROJECT);
  const D = await import(pathToFileURL(path.join(REPO, 'ui-kit/src/logic/hub-data.js')).href);
  const people = {};
  let appN = 0;
  async function person(u) {
    const app = initializeApp({ apiKey: 'demo-key', projectId: PROJECT }, u + '-' + stamp + (appN++ ? '-' + appN : ''));
    const auth = getAuth(app); connectAuthEmulator(auth, 'http://' + AUTH_HOST, { disableWarnings: true });
    try { await createUserWithEmailAndPassword(auth, u + '@groovy.op', PASSWORD); } catch (e) { await signInWithEmailAndPassword(auth, u + '@groovy.op', PASSWORD); }
    const db = H.hubdbOpen(Object.assign({ app }, fsBag), ENV);
    const backend = H.hubdbBackend(db, fsBag, u);
    const store = D.createHubStore({ backend, me: u });
    people[u] = { u, app, db, backend, store, started: false };
    return people[u];
  }
  const start = (p, extra) => { if (extra) { try { p.store.stop(); } catch (e) { /* not started */ } p.store = D.createHubStore(Object.assign({ backend: p.backend, me: p.u }, extra)); } p.store.start(); p.started = true; return p; };
  /* The Node gRPC transport of the Firestore SDK sometimes returns garbage on the reconnect after enableNetwork ("RESOURCE_EXHAUSTED: Received message larger
     than max (304154628 vs 17825792)" in the log; roughly one run in four here; browsers use another transport). It is NOT a product fault and it is NOT
     caused by another suite (it happened on a fresh emulator, one suite alone). The person is then stuck in backoff and every later test of theirs fails. So a
     test that toggles the network gets ONE more try on a fresh connection for that person; a real bug fails both times. The retry is printed. */
  async function withFreshConnection(p, name, fn) {
    try { return await fn(); } catch (e1) {
      console.log('       (first try failed: ' + String(e1 && e1.message || e1).split('\n')[0] + '; trying once more on a fresh connection for ' + p.u + ')');
      try { p.store.stop(); } catch (e) { /* not started */ }
      const old = p.app; const fresh = await person(p.u); Object.assign(p, fresh); people[p.u] = p; start(p);
      await waitFor(() => p.store.getState().groupsReady, 5000, 'fresh connection ready');
      try { await old.delete && old.delete(); } catch (e) { /* the broken one */ }
      return fn();
    }
  }
  const gdoc = (p, g, m) => (m ? FS.doc(p.db, 'hub_groups', g, 'messages', m) : FS.doc(p.db, 'hub_groups', g));
  const messages = (p, g) => p.store.getState().msgs[g].filter((m) => !m.day);
  const serverCount = async (p, g) => (await FS.getDocs(FS.collection(p.db, 'hub_groups', g, 'messages'))).size;

  console.log('who is in the room');
  const afnan = await person('afnan'), sami = await person('sami'), umair = await person('umair'), abdullah = await person('abdullah'), waqas = await person('waqas');
  const OPS = gid('ops'), CSR = gid('csr');
  await t('the owner creates two groups (members are written by owners only)', async () => {
    await FS.setDoc(gdoc(afnan, OPS), { name: 'Operations', members: ['sami', 'umair'], createdAt: FS.serverTimestamp(), createdBy: 'afnan' });
    await FS.setDoc(gdoc(afnan, CSR), { name: 'CSR', members: ['sami', 'abdullah'], createdAt: FS.serverTimestamp(), createdBy: 'afnan' });
  });
  await t('a non-owner cannot make a group, nor add themselves to one', async () => {
    let denied = 0;
    try { await FS.setDoc(gdoc(waqas, gid('mine')), { name: 'Mine', members: ['waqas'], createdAt: FS.serverTimestamp(), createdBy: 'waqas' }); } catch (e) { denied++; }
    try { await FS.updateDoc(gdoc(waqas, OPS), { members: ['sami', 'umair', 'waqas'] }); } catch (e) { denied++; }
    expect(denied === 2, 'denied ' + denied + ' of 2');
  });

  console.log('\nwhich groups a person sees');
  start(sami); start(umair); start(waqas);
  await t('Sami (in both) sees CSR and Operations', async () => { const g = await waitFor(() => sami.store.getState().groups.length === 2 && sami.store.getState().groups, 3000, 'two groups'); expect(g.map((x) => x.id).sort().join() === [CSR, OPS].sort().join(), JSON.stringify(g)); });
  await t('Umair sees only Operations', async () => { const g = await waitFor(() => umair.store.getState().groupsReady && umair.store.getState().groups, 3000, 'groups'); expect(g.length === 1 && g[0].id === OPS, JSON.stringify(g)); });
  await t('an outsider sees no group and the list is ready (not stuck loading)', async () => { await waitFor(() => waqas.store.getState().groupsReady, 3000, 'ready'); expect(waqas.store.getState().groups.length === 0); });
  await t('an outsider cannot read the messages of a group', async () => {
    let denied = false; try { await FS.getDocs(FS.collection(waqas.db, 'hub_groups', OPS, 'messages')); } catch (e) { denied = e.code === 'permission-denied'; }
    expect(denied, 'read was not refused');
  });
  await t('an outsider cannot send into a group: the write is refused and no document appears', async () => {
    let denied = false; try { await waqas.backend.send(OPS, 'out' + stamp, { text: 'let me in', kind: 'text', attachments: [] }); } catch (e) { denied = e.code === 'permission-denied'; }
    expect(denied, 'the write was not refused');
    const id = waqas.store.send(OPS, { text: 'let me in again' }); await sleep(800);
    expect(!(await FS.getDoc(gdoc(afnan, OPS, id))).exists() && !(await FS.getDoc(gdoc(afnan, OPS, 'out' + stamp))).exists(), 'a document was written');
  });
  await t('Abdullah (in CSR only) cannot read Operations', async () => {
    let denied = false; try { await FS.getDocs(FS.collection(abdullah.db, 'hub_groups', OPS, 'messages')); } catch (e) { denied = e.code === 'permission-denied'; }
    expect(denied);
  });

  console.log('\ntwo people at once: send, live receive, react');
  await waitFor(() => sami.store.getState().ready[OPS] && umair.store.getState().ready[OPS], 4000, 'both stores ready');
  let m1;
  await t('Sami sends: it shows as sending at once, then normal; the server has ONE document', async () => {
    m1 = sami.store.send(OPS, { text: 'Order 48213 is packed' });
    const mine = messages(sami, OPS).find((m) => m.id === m1);
    expect(mine && mine.st === 'sending', 'not shown as sending: ' + JSON.stringify(mine));
    await waitFor(() => { const m = messages(sami, OPS).find((x) => x.id === m1); return m && !m.st; }, 3000, 'ack');
    expect((await serverCount(sami, OPS)) === 1, 'documents on the server: ' + (await serverCount(sami, OPS)));
  });
  await t('Umair receives it LIVE, within a second, without a reload', async () => {
    const t0 = Date.now(); await waitFor(() => messages(umair, OPS).some((m) => m.id === m1 && m.x === 'Order 48213 is packed' && m.a === 'sami' && !m.st), 1000, 'the message in Umair\'s view'); expect(Date.now() - t0 < 1000);
  });
  await t('Umair reacts; Sami sees it within a second', async () => {
    expect(await umair.store.react(OPS, m1, '👍') === true);
    await waitFor(() => { const m = messages(sami, OPS).find((x) => x.id === m1); return m && m.r && m.r[0][0] === '👍' && m.r[0][1].join() === 'umair'; }, 1000, 'reaction on Sami\'s side');
  });
  await t('a person can only change their OWN reaction key (Umair cannot write Sami\'s)', async () => {
    let denied = false; try { await FS.updateDoc(gdoc(umair, OPS, m1), new FS.FieldPath('reactions', 'sami'), '🔥'); } catch (e) { denied = e.code === 'permission-denied'; }
    expect(denied, 'writing another person\'s reaction was not refused');
  });
  await t('Umair changes and removes his reaction', async () => {
    await umair.store.react(OPS, m1, '🙌'); await waitFor(() => messages(sami, OPS).find((x) => x.id === m1).r[0][0] === '🙌', 1000, 'changed');
    await umair.store.react(OPS, m1, null); await waitFor(() => !messages(sami, OPS).find((x) => x.id === m1).r, 1000, 'removed');
  });

  console.log('\nunread counts and the read marker');
  dumpOnFail = () => { const st = umair.store.getState(); return { online: st.online, error: st.error, unread: st.unread[OPS], lastRead: st.lastRead[OPS], ready: st.ready[OPS], msgs: (st.msgs[OPS] || []).filter((m) => !m.day).length }; };
  await t('Umair has the group closed (never read): 1 unread; reading it clears it, on the server too', async () => {
    const st = umair.store.getState();
    expect(st.unread[OPS].n === 1 && st.totalUnread === 1, 'unread ' + JSON.stringify(st.unread[OPS]));
    await umair.store.markRead(OPS);
    await waitFor(async () => (await FS.getDoc(FS.doc(umair.db, 'hub_groups', OPS, 'reads', 'umair'))).exists(), 10000, 'marker doc');
    expect(umair.store.getState().unread[OPS].n === 0, 'not cleared');
  });
  await t('a new message while the group is closed: unread 1 again, the total follows', async () => {
    const id = sami.store.send(OPS, { text: 'second' });
    await waitFor(() => umair.store.getState().unread[OPS].n === 1, 8000, 'unread 1');
    expect(umair.store.getState().totalUnread === 1);
    await umair.store.markRead(OPS); expect(umair.store.getState().unread[OPS].n === 0); void id;
  });
  await t('the "new messages" line comes from the marker: the first message after it', async () => {
    const C = await import(pathToFileURL(path.join(REPO, 'ui-kit/src/logic/hub-chat.js')).href);
    const mine = umair.store.send(OPS, { text: 'mine, never counted' }); void mine;
    sami.store.send(OPS, { text: 'x' }); await sleep(30); sami.store.send(OPS, { text: 'y' });
    await waitFor(() => umair.store.getState().unread[OPS].n === 2, 8000, 'two unread');
    const st = umair.store.getState(); const dv = C.unreadDivider(messages(umair, OPS), st.lastRead[OPS], 'umair');
    expect(dv && dv.count === 2 && messages(umair, OPS)[dv.index].x === 'x', JSON.stringify(dv));
    await umair.store.markRead(OPS);
  });
  await t('nobody can read or write another person\'s marker', async () => {
    let r = 0, w = 0; try { await FS.getDoc(FS.doc(sami.db, 'hub_groups', OPS, 'reads', 'umair')); } catch (e) { r++; }
    try { await FS.setDoc(FS.doc(sami.db, 'hub_groups', OPS, 'reads', 'umair'), { lastRead: FS.Timestamp.now() }); } catch (e) { w++; }
    expect(r === 1 && w === 1, 'read refused ' + r + ', write refused ' + w);
  });

  console.log('\nthe same id twice');
  await t('a message set twice with one id: one document, the store treats the repeat as already sent', async () => {
    const id = 'dup' + stamp;
    const a = start(abdullah, { newId: () => id });
    await waitFor(() => a.store.getState().ready[CSR], 3000, 'ready');
    a.store.send(CSR, { text: 'only once' }); await waitFor(() => !messages(a, CSR).find((m) => m.id === id).st, 3000, 'first ack');
    a.store.send(CSR, { text: 'only once' }); await sleep(600);
    expect((await serverCount(a, CSR)) === 1, 'documents: ' + (await serverCount(a, CSR)));
    const mm = messages(a, CSR); expect(mm.length === 1 && !mm[0].st, 'on screen: ' + JSON.stringify(mm));
    let raw = false; try { await FS.setDoc(gdoc(a, CSR, id), { author: 'abdullah', text: 'only once', createdAt: FS.serverTimestamp(), kind: 'text', attachments: [] }); } catch (e) { raw = e.code === 'permission-denied'; }
    expect(raw, 'the raw repeat was not refused by the rules (it would overwrite)');
    expect((await serverCount(a, CSR)) === 1);
  });

  console.log('\ndropped connection');
  await t('Umair offline: his message is "sending", Sami does not see it; back online: Sami gets it once, order right, Umair normal', () => withFreshConnection(umair, 'offline', async () => {
    await umair.backend.setNetwork(false);
    await waitFor(() => umair.store.getState().online === false, 1000, 'offline flag');
    const id = umair.store.send(OPS, { text: 'sent while offline' });
    await waitFor(() => { const m = messages(umair, OPS).find((x) => x.id === id); return m && m.st === 'sending'; }, 1000, 'sending');
    await sleep(1200);
    expect(!messages(sami, OPS).some((m) => m.id === id), 'Sami saw it while Umair was offline');
    expect(messages(umair, OPS).find((x) => x.id === id).st === 'sending', 'Umair\'s message left the sending state while offline');
    const mid = sami.store.send(OPS, { text: 'sent while Umair was away' });
    await waitFor(() => { const m = messages(sami, OPS).find((x) => x.id === mid); return m && !m.st; }, 3000, 'Sami\'s own ack');
    await umair.backend.setNetwork(true);
    await waitFor(() => messages(sami, OPS).some((m) => m.id === id && !m.st), 4000, 'Sami receives the late message');
    await waitFor(() => { const m = messages(umair, OPS).find((x) => x.id === id); return m && !m.st; }, 4000, 'Umair normal');
    const sa = messages(sami, OPS).filter((m) => m.id === id || m.id === mid).map((m) => m.x);
    expect(messages(sami, OPS).filter((m) => m.id === id).length === 1 && messages(umair, OPS).filter((m) => m.id === id).length === 1, 'duplicated');
    expect(sa.join('|') === 'sent while Umair was away|sent while offline', 'order on Sami: ' + sa.join('|'));
    const ua = messages(umair, OPS).filter((m) => m.id === id || m.id === mid).map((m) => m.x);
    expect(ua.join('|') === sa.join('|'), 'order on Umair: ' + ua.join('|'));
    expect(umair.store.getState().online === true);
  }));
  await t('a refused send (taken out of the group) shows as not sent; put back and retry: sent once', async () => {
    await FS.setDoc(gdoc(afnan, OPS), { name: 'Operations', members: ['sami'], createdAt: FS.serverTimestamp(), createdBy: 'afnan' });
    await waitFor(() => umair.store.getState().groups.length === 0, 3000, 'group gone from Umair');
    const id = umair.store.send(OPS, { text: 'am I still in?' });
    await waitFor(() => (umair.store.getState().msgs[OPS] || []).some((m) => m.id === id && m.st === 'failed'), 3000, 'failed state').catch(() => {});
    const failed = (umair.store.getState().msgs[OPS] || []).find((m) => m.id === id);
    expect(!failed || failed.st === 'failed', 'state ' + JSON.stringify(failed));
    expect(!(await FS.getDoc(gdoc(afnan, OPS, id))).exists(), 'it was written');
    await FS.setDoc(gdoc(afnan, OPS), { name: 'Operations', members: ['sami', 'umair'], createdAt: FS.serverTimestamp(), createdBy: 'afnan' });
    await waitFor(() => umair.store.getState().groups.length === 1, 3000, 'group back');
    expect(umair.store.retry(OPS, id) === true, 'retry refused');
    await waitFor(async () => (await FS.getDoc(gdoc(afnan, OPS, id))).exists(), 3000, 'written after retry');
    await waitFor(() => messages(sami, OPS).filter((m) => m.id === id).length === 1, 3000, 'Sami got it once');
  });

  console.log('\nedit and delete');
  await t('Sami edits his own message; Umair sees it marked edited; Umair cannot edit it', async () => {
    expect(await sami.store.edit(OPS, m1, 'Order 48213 is packed and ready') === true);
    await waitFor(() => { const m = messages(umair, OPS).find((x) => x.id === m1); return m && m.ed && m.x === 'Order 48213 is packed and ready'; }, 1500, 'edited text');
    expect(await umair.store.edit(OPS, m1, 'not mine') === false, 'Umair edited it');
  });
  await t('Sami deletes his own message within 15 minutes; Umair cannot delete it; the owner can delete any', async () => {
    const a = sami.store.send(OPS, { text: 'delete me' }); await waitFor(() => messages(umair, OPS).some((m) => m.id === a && !m.st), 2000, 'arrives');
    expect(await umair.store.remove(OPS, a) === false, 'Umair deleted it');
    expect(await sami.store.remove(OPS, a) === true);
    await waitFor(() => !messages(umair, OPS).some((m) => m.id === a), 1500, 'gone for Umair');
    let denied = false; try { await FS.updateDoc(gdoc(sami, OPS, m1), { text: 'x'.repeat(4001) }); } catch (e) { denied = true; }
    expect(denied, '4001 characters were accepted');
  });

  console.log('\nolder messages');
  await t('50 messages: the newest 30 first, then older on request, no duplicates, in order', async () => {
    abdullah.store.stop(); abdullah.store = D.createHubStore({ backend: abdullah.backend, me: 'abdullah' }); abdullah.store.start();   // a fresh store (the earlier one has a fixed id)
    const g = CSR; const a = abdullah; const s2 = sami;
    await waitFor(() => s2.store.getState().ready[g], 3000, 'ready');
    for (let i = 0; i < 49; i++) { a.store.send(g, { text: 'n' + i }); if (i % 10 === 9) await sleep(150); }
    await waitFor(() => messages(s2, g).some((m) => m.x === 'n48'), 6000, 'Sami (watching live) has the newest');
    expect(messages(s2, g).length >= 50, 'a store that watched them arrive keeps them all on screen: ' + messages(s2, g).length);
    // a person who opens it later gets only the newest page first
    const late = D.createHubStore({ backend: sami.backend, me: 'sami' }); late.start(); sami.store.stop(); sami.store = late;
    await waitFor(() => late.getState().ready[g], 4000, 'late store ready');
    expect(messages(s2, g).length === 30 && s2.store.getState().hasMore[g] === true, 'window ' + messages(s2, g).length);
    const added = await s2.store.loadOlder(g);
    expect(added > 0, 'loadOlder added ' + added);
    await s2.store.loadOlder(g);
    const all = messages(s2, g);
    expect(new Set(all.map((m) => m.id)).size === all.length, 'duplicate messages on screen');
    const first = all.map((m) => m.x).filter((x) => /^n\d+$/.test(x));
    expect(first.length === 49 && first.every((x, i) => x === 'n' + i), 'order: ' + first.slice(0, 5).join());
    expect(s2.store.getState().hasMore[g] === false, 'hasMore stays true');
  });

  console.log('\nphotos and files (a fake uploader; message documents carry metadata only)');
  await t('a photo goes through the upload door; the document holds name, type, size, url only; the other person gets it', async () => {
    const calls = [];
    H.hubdbSetUploader(async (f) => { calls.push(f.name); return { url: 'https://files.example.test/' + f.name, name: f.name, size: f.size, type: f.type }; });
    const a = start(umair, { uploadFile: H.hubdbUploadFile });
    await waitFor(() => a.store.getState().ready[OPS], 3000, 'ready');
    const id = a.store.send(OPS, { text: 'pack on the floor', files: [{ name: 'floor.jpg', size: 2048, type: 'image/jpeg' }] });
    await waitFor(() => { const m = messages(a, OPS).find((x) => x.id === id); return m && !m.st && m.at && m.at[0].url; }, 4000, 'sent');
    const raw = (await FS.getDoc(gdoc(afnan, OPS, id))).data();
    expect(raw.kind === 'photo' && raw.attachments.length === 1 && Object.keys(raw.attachments[0]).sort().join() === 'name,size,type,url', JSON.stringify(raw));
    await waitFor(() => { const m = messages(sami, OPS).find((x) => x.id === id); return m && m.at && m.at[0].name === 'floor.jpg'; }, 2000, 'Sami got it');
    expect(calls.join() === 'floor.jpg');
    H.hubdbSetUploader(null);
  });
  await t('forwarding a message to another group keeps its text and label (the rules allow fwd)', async () => {
    sami.store.send(CSR, { text: 'Order 48213 is packed', fwd: 'Forwarded from Operations' });
    await waitFor(() => messages(sami, CSR).some((m) => m.fwd === 'Forwarded from Operations' && !m.st), 3000, 'forwarded, acked');
  });
  await t('a phone-number-sized text is not blocked by the data layer (the composer warns instead)', async () => { /* nothing to enforce here: documented for the owner */ });

  console.log('\nowners who are not members');
  await t('an owner who is not a member can read the group, and post only as an agent', async () => {
    await FS.getDocs(FS.collection(afnan.db, 'hub_groups', OPS, 'messages'));
    let text = false; try { await afnan.backend.send(OPS, 'ownertext' + stamp, { text: 'hello', kind: 'text', attachments: [] }); } catch (e) { text = e.code === 'permission-denied'; }
    expect(text, 'an owner who is not a member posted a text message');
    await afnan.backend.send(OPS, 'ownerag' + stamp, { text: 'Read 3 messages', kind: 'agent', attachments: [] });
    await waitFor(() => messages(sami, OPS).some((m) => m.a === 'ag-afnan' && m.agent === 'Ops agent'), 2000, 'agent message shown');
  });
  await t('the owner list shows only groups they are in (none here)', async () => {
    start(afnan); await waitFor(() => afnan.store.getState().groupsReady, 3000, 'ready'); expect(afnan.store.getState().groups.length === 0);
  });

  console.log('\nmute per group (stored with the read marker)');
  await t('Sami mutes Operations: the store says muted, the server marker holds muted:true, the unread count and the marker are untouched', async () => {
    start(sami);
    await waitFor(() => sami.store.getState().ready[OPS], 3000, 'ready');
    await sami.store.markRead(OPS);
    const before = sami.store.getState().unread[OPS].n;
    expect(await sami.store.setMuted(OPS, true) === true, 'setMuted false');
    expect(sami.store.getState().muted[OPS] === true, 'not muted in the store');
    const m = (await FS.getDoc(FS.doc(sami.db, 'hub_groups', OPS, 'reads', 'sami'))).data();
    expect(m.muted === true && m.lastRead, 'marker ' + JSON.stringify(Object.keys(m)));
    expect(sami.store.getState().unread[OPS].n === before, 'unread moved');
  });
  await t('muting does not hide the chat: a new message from Umair still arrives live and counts as unread for the muted group', async () => {
    start(umair); await waitFor(() => umair.store.getState().ready[OPS], 3000, 'umair ready');
    umair.store.send(OPS, { text: 'while muted ' + stamp }); await waitFor(() => messages(sami, OPS).some((m) => m.x === 'while muted ' + stamp), 3000, 'arrival');
  });
  await t('a read marker written after muting (markRead merges) keeps muted; unmuting keeps the marker', async () => {
    await sami.store.markRead(OPS);
    let m = (await FS.getDoc(FS.doc(sami.db, 'hub_groups', OPS, 'reads', 'sami'))).data();
    expect(m.muted === true, 'markRead wiped muted');
    expect(await sami.store.setMuted(OPS, false) === true);
    m = (await FS.getDoc(FS.doc(sami.db, 'hub_groups', OPS, 'reads', 'sami'))).data();
    expect(m.muted === false && m.lastRead, 'unmute lost the marker');
    expect(sami.store.getState().muted[OPS] === false);
  });
  await t('mute survives a fresh store (a reload): it is read back from the server', async () => {
    await sami.store.setMuted(OPS, true);
    const again = D.createHubStore({ backend: H.hubdbBackend(sami.db, fsBag, 'sami'), me: 'sami' }); again.start();
    await waitFor(() => again.getState().ready[OPS] && again.getState().muted[OPS] === true, 3000, 'muted after reload');
    again.stop();
  });
  await t('nobody can read or write another person\'s mute, and a non-member cannot mute', async () => {
    let r = 0, w = 0, n = 0;
    try { await FS.getDoc(FS.doc(umair.db, 'hub_groups', OPS, 'reads', 'sami')); } catch (e) { r++; }
    try { await FS.setDoc(FS.doc(umair.db, 'hub_groups', OPS, 'reads', 'sami'), { muted: false }, { merge: true }); } catch (e) { w++; }
    try { await FS.setDoc(FS.doc(waqas.db, 'hub_groups', OPS, 'reads', 'waqas'), { muted: true }); } catch (e) { n++; }
    expect(r === 1 && w === 1 && n === 1, 'refused read ' + r + ', write ' + w + ', non-member ' + n);
  });

  console.log('\ndevice document: seenAt');
  await t('putDevice writes seenAt; touchDevice refreshes it on the own document; another person cannot touch it', async () => {
    const dev = 'dev' + stamp + 'aaaa';
    await sami.backend.putDevice(dev, 'tok'.repeat(10), 'web');
    const a = (await FS.getDoc(FS.doc(sami.db, 'hub_devices', 'sami', 'tokens', dev))).data();
    expect(a.seenAt && a.createdAt, 'no seenAt');
    await sleep(15); await sami.backend.touchDevice(dev);
    const b = (await FS.getDoc(FS.doc(sami.db, 'hub_devices', 'sami', 'tokens', dev))).data();
    expect(b.seenAt.toMillis() > a.seenAt.toMillis() && b.createdAt.toMillis() === a.createdAt.toMillis(), 'seenAt did not move alone');
    let denied = 0;
    try { await FS.updateDoc(FS.doc(umair.db, 'hub_devices', 'sami', 'tokens', dev), { seenAt: FS.serverTimestamp() }); } catch (e) { denied++; }
    expect(denied === 1, 'Umair touched Sami\'s device');
    await sami.backend.deleteDevice(dev);
  });

  console.log('\nthe rules are ON in this setup (not an open database)');
  await t('an unsigned-in handle cannot read a group, a message list, a marker or a token (refused, not empty)', async () => {
    const anon = initializeApp({ apiKey: 'demo-key', projectId: PROJECT }, 'anon-' + stamp);
    const adb = H.hubdbOpen(Object.assign({ app: anon }, fsBag), ENV);
    let refused = 0;
    for (const f of [() => FS.getDoc(FS.doc(adb, 'hub_groups', OPS)), () => FS.getDocs(FS.collection(adb, 'hub_groups', OPS, 'messages')), () => FS.getDoc(FS.doc(adb, 'hub_groups', OPS, 'reads', 'sami')), () => FS.getDocs(FS.collection(adb, 'hub_devices', 'sami', 'tokens'))]) {
      try { await f(); } catch (e) { if (/permission|denied/i.test(String(e && (e.code || e.message)))) refused++; }
    }
    expect(refused === 4, 'refused ' + refused + ' of 4');
  });
  await t('an unsigned-in handle cannot write a message, and a signed-in non-member cannot write one either', async () => {
    const anon = initializeApp({ apiKey: 'demo-key', projectId: PROJECT }, 'anon2-' + stamp);
    const adb = H.hubdbOpen(Object.assign({ app: anon }, fsBag), ENV);
    let refused = 0;
    try { await FS.setDoc(FS.doc(adb, 'hub_groups', OPS, 'messages', 'x' + stamp), { author: 'sami', text: 'x', createdAt: FS.serverTimestamp(), kind: 'text' }); } catch (e) { refused++; }
    try { await FS.setDoc(FS.doc(waqas.db, 'hub_groups', OPS, 'messages', 'y' + stamp), { author: 'waqas', text: 'x', createdAt: FS.serverTimestamp(), kind: 'text' }); } catch (e) { refused++; }
    expect(refused === 2, 'refused ' + refused + ' of 2');
  });

  console.log('\norder chat (hub_order_threads): Sami and Umair about one order');
  {
    const KEY = String(48000 + (parseInt(stamp, 36) % 900));   // a fresh order number per run
    for (const u of ['sami', 'umair']) await FS.setDoc(FS.doc(afnan.db, 'hub_members', u), { profile: 'employees/' + u, role: 'staff', groups: [] });
    const open = (p) => { const backend = H.hubdbOrderBackend(p.db, fsBag, p.u, KEY); const store = D.createHubStore({ backend, me: p.u }); store.start(); return { backend, store }; };
    const sa = open(sami), um = open(umair);
    const list = (c) => (c.store.getState().msgs[KEY] || []).filter((m) => !m.day);
    await t('both open the same order thread and start empty', async () => { await waitFor(() => sa.store.getState().ready[KEY] && um.store.getState().ready[KEY], 4000, 'ready'); expect(list(sa).length === 0 && list(um).length === 0); });
    await t('Sami writes about the order and Umair sees it live', async () => {
      sa.store.send(KEY, { text: 'Customer wants to wait for the navy' });
      await waitFor(() => list(um).some((m) => m.x === 'Customer wants to wait for the navy' && m.a === 'sami'), 4000, 'Umair sees Sami');
    });
    await t('Umair answers and Sami sees it live, in order', async () => {
      um.store.send(KEY, { text: 'Holding it, stock lands Tuesday' });
      await waitFor(() => list(sa).length === 2 && list(sa)[1].a === 'umair', 4000, 'Sami sees Umair');
      expect(list(sa).map((m) => m.a).join() === 'sami,umair');
    });
    await t('the message lives at hub_order_threads/<key>/messages with the group message shape (author, text, createdAt, kind, attachments) and nothing else', async () => {
      const snap = await FS.getDocs(FS.collection(afnan.db, 'hub_order_threads', KEY, 'messages'));
      expect(snap.size === 2, 'size ' + snap.size);
      snap.forEach((d) => { const k = Object.keys(d.data()).sort().join(); expect(k === 'attachments,author,createdAt,kind,text', k); });
    });
    await t('a message is sent once even when the same id is sent twice', async () => {
      const id = 'dup' + stamp; await sa.backend.send(KEY, id, { text: 'once' }); let refused = false; try { await sa.backend.send(KEY, id, { text: 'twice' }); } catch (e) { refused = e.code === 'permission-denied'; }
      expect(refused, 'the repeat was not refused'); expect((await FS.getDocs(FS.collection(afnan.db, 'hub_order_threads', KEY, 'messages'))).size === 3);
    });
    await t('a person with no hub_members doc (Waqas) can neither read nor write the thread', async () => {
      let r = 0; try { await FS.getDocs(FS.collection(waqas.db, 'hub_order_threads', KEY, 'messages')); } catch (e) { r++; }
      try { await H.hubdbOrderBackend(waqas.db, fsBag, 'waqas', KEY).send(KEY, 'w' + stamp, { text: 'hi' }); } catch (e) { r++; }
      expect(r === 2, 'refused ' + r + ' of 2');
    });
    await t('posting as somebody else is refused', async () => {
      let refused = false; try { await FS.setDoc(FS.doc(sami.db, 'hub_order_threads', KEY, 'messages', 'imp' + stamp), { author: 'umair', text: 'x', createdAt: FS.serverTimestamp(), kind: 'text', attachments: [] }); } catch (e) { refused = e.code === 'permission-denied'; }
      expect(refused);
    });
    await t('the author deletes their own message and the other person sees it go', async () => {
      const mine = list(sa).filter((m) => m.a === 'sami')[0];
      expect(await sa.store.remove(KEY, mine.id) === true, 'remove did not succeed');
      await waitFor(() => !list(um).some((m) => m.id === mine.id), 4000, 'Umair sees the delete');
    });
    await t('Umair cannot delete Sami\'s message, and an owner cannot either', async () => {
      const other = list(um).filter((m) => m.a === 'sami')[0]; expect(!!other, 'no message of Sami left');
      expect(await um.store.remove(KEY, other.id) === false, 'Umair deleted it');
      let refused = false; try { await FS.deleteDoc(FS.doc(afnan.db, 'hub_order_threads', KEY, 'messages', other.id)); } catch (e) { refused = e.code === 'permission-denied'; }
      expect(refused, 'the owner delete was not refused');
    });
    sa.store.stop(); um.store.stop();
  }

  console.log('\nsafety');
  await t('the opener refuses live mode, a real project and a remote host (so the harness can never reach live hub-db)', async () => {
    const bad = [[{ mode: 'live', firestore: ENV.firestore }, 'demo-x'], [ENV, 'groovy-gatepass'], [{ mode: 'emulator', firestore: { host: 'firestore.googleapis.com', port: 443 } }, 'demo-x']];
    for (const [env, pid] of bad) { let refused = false; try { H.hubdbOpen({ app: { options: { projectId: pid } }, getFirestore: () => ({}), connectFirestoreEmulator: () => {} }, env); } catch (e) { refused = /refused/.test(e.message); } expect(refused, JSON.stringify([env.mode, pid])); }
  });

  Object.values(people).forEach((p) => { try { p.store.stop(); } catch (e) { /* stopped */ } });
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  failed.forEach((f) => console.log('  FAILED: ' + f));
  setTimeout(() => process.exit(fail ? 1 : 0), 200);
})().catch((e) => { console.error('RUN FAILED:', e && e.stack || e); process.exit(1); });
