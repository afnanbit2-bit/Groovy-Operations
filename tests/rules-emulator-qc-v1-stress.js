/* tests/rules-emulator-qc-v1-stress.js - the STRESS of tests/qc-v1-stress.test.js against the REAL Firestore emulator (real web SDK transactions, real contention, the candidate rules).
   Not a *.test.js (needs firebase-tools, Java and the emulator). Run by hand:
     RULES_FILE=/mnt/project-files/qc-rules/combined-final/candidate.combined.stripped.rules EMU_DEPS=/tmp/emu/node_modules STRESS_ITER=200 \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-qc "node tests/rules-emulator-qc-v1-stress.js"
   RULES_FILE=open runs with the rules off (the database alone). STRESS_SCENARIOS=A,B,C,D,E picks scenarios. The app's REAL writers run in the simulated devices of tests/qc-m0-kit.js, but every Firestore call goes to the
   emulator through a web SDK instance of its own per PC, signed in as <login>@groovy.op. The PO is seeded with the rules off; afterwards the documents are read back and judged by the SAME invariants as the fake run.
   Injected failures here: 'pre' (error escapes, nothing saved) and 'post' (saved, the answer lost); 'lost' (SDK re-run) is a fake-only hook and is a plain press here. Not proved: the PIN function, a real browser/phone. */
'use strict';
const fs = require('fs');
const dep = p => require(require.resolve(p, { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) }));
const { initializeTestEnvironment } = dep('@firebase/rules-unit-testing');
const F = dep('firebase/firestore');
const { makeStore } = require('./qc-m0-fs');
const { makeDevice, USERS } = require('./qc-m0-kit');
const L = require('./qc-v1-stress.test.js').lib;
const { SC, iterate, prng, fresh, hook, ITER, SEED, CLOCK, EXTRA, ON } = L;
const only = (process.env.STRESS_SCENARIOS || 'A,B,C,D,E').split(',');
const OPEN = process.env.RULES_FILE === 'open';
const COLS = ['pos', 'stock_transfers', 'counters', 'po_qc_entries', 'po_qc_lots', 'po_qc_recon', 'bstock_items', 'bstock_cartons', 'bundles'];
(async () => {
  const rulesFile = OPEN ? null : (process.env.RULES_FILE || '/mnt/project-files/qc-rules/combined-final/candidate.combined.stripped.rules');
  const rules = OPEN ? 'rules_version = "2"; service cloud.firestore { match /databases/{d}/documents { match /{document=**} { allow read, write: if true; } } }' : fs.readFileSync(rulesFile, 'utf8');
  const env = await initializeTestEnvironment({ projectId: 'demo-qc', firestore: { rules, host: '127.0.0.1', port: Number((process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':')[1]) } });
  const admin = () => env.withSecurityRulesDisabled(async c => c.firestore());
  const reseed = async S => { await env.clearFirestore(); await env.withSecurityRulesDisabled(async c => { const d = c.firestore(); for (const [p, data] of S.docs) await F.setDoc(F.doc(d, ...p.split('/')), JSON.parse(JSON.stringify(data))); }); };
  const readBack = async () => { const S2 = makeStore(); await env.withSecurityRulesDisabled(async c => { const d = c.firestore(); for (const col of COLS) { const snap = await F.getDocs(F.collection(d, col)); snap.docs.forEach(x => S2.put(col + '/' + x.id, x.data())); } }); return S2; };
  const realApi = (login) => {
    const U = USERS[login], db = env.authenticatedContext(U.uid, { email: U.email }).firestore(), api = Object.assign({}, F, { db });
    // The app runs in a vm realm: its plain objects have another Object prototype and the SDK refuses them ("a custom Object object"). Copy them into this realm on the way in
    // (undefined is KEPT, so the SDK still refuses an undefined field, as it would in the browser).
    const cp = v => Array.isArray(v) ? Array.from(v, cp) : (v && typeof v === 'object' && v.constructor && v.constructor !== Object && v.constructor.name === 'Object') ? Object.keys(v).reduce((o, k) => { o[k] = cp(v[k]); return o; }, {}) : v;
    api.runTransaction = (d, fn) => F.runTransaction(d, tx => { const w = { get: r => tx.get(r), set: (r, x, o) => { tx.set(r, cp(x), o); return w; }, update: (r, x, ...m) => { tx.update(r, cp(x), ...m); return w; }, delete: r => { tx.delete(r); return w; } }; return fn(w); });
    api.where = (f, op, v) => F.where(f, op, cp(v));
    api.setDoc = (r, x, o) => F.setDoc(r, cp(x), o); api.updateDoc = (r, x, ...m) => F.updateDoc(r, cp(x), ...m); api.addDoc = (c, x) => F.addDoc(c, cp(x));
    return { api, db };
  };
  const refreshFn = dev => async function () {
    const snap = await F.getDocs(F.collection(dev.__db, 'pos'));
    dev.app.ctx.__pos = snap.docs.map(d => Object.assign(d.data(), { fbKey: d.id })); dev.app.run('allPOs=__pos;');
    const rc = await F.getDocs(F.collection(dev.__db, 'po_qc_recon')).catch(() => null);
    if (rc) rc.docs.forEach(d => { dev.view.rev[d.id] = (d.data() || {}).rev || 0; });
    try { await dev.app.run('loadBstockData()'); } catch (e) { }
  };
  const mkReal = (S, login, label) => {
    const r = realApi(login);
    const d = makeDevice(S, login, label, { extraFiles: EXTRA, mut: ON, realApi: r.api, refreshFn: dev => { dev.__db = r.db; return refreshFn(dev)(); } });
    d.__db = r.db; hook(d, S); return d;
  };
  const bad = [], stats = { msgs: {}, outcome: {}, inj: {} }, rng = prng(SEED); let fails = 0, asserts = 0;
  const note = (it, what, ok, more) => { asserts++; if (!ok) { fails++; if (bad.length < 15) bad.push('iter ' + it + ': ' + what + (more !== undefined ? ' -> ' + JSON.stringify(more).slice(0, 400) : '')); } };
  const t0 = Date.now();
  for (const sc of SC.filter(x => only.includes(x.key))) {
    const before = fails, t1 = Date.now();
    for (let it = 0; it < ITER; it++) {
      const S = fresh(), n = 2 + Math.floor(rng() * 5); await sc.setup(S);
      CLOCK.t = Date.now(); CLOCK.frozen = true;   // the rules hold `at` within 5 minutes of the server clock
      await reseed(S);
      const devs = []; for (let k = 0; k < n; k++) { const d = mkReal(S, sc.user(k), sc.key.toLowerCase() + k); await d.refresh(); devs.push(d); }
      try { await iterate(sc, S, devs, rng, stats, note, it, readBack); } catch (e) { note(it, 'the run threw: ' + e.message, false); }   // judged on the emulator's documents, read back
    }
    console.log((fails === before ? 'ok   ' : 'FAIL ') + sc.name + ': ' + ITER + ' iterations, ' + (Date.now() - t1) + ' ms');
  }
  // a press the RULES refused is a failure here: every login in these runs is allowed, so a refusal can only be a save that lost a race (tests/qc-v1-stress-fixes.test.js section 5)
  const denied = Object.keys(stats.msgs).filter(k => /Not allowed|Refused by the database|permission/i.test(k)).reduce((a, k) => a + stats.msgs[k], 0);
  asserts++; if (denied) { fails++; bad.push('presses refused by the rules although every login is allowed: ' + denied); }
  console.log(JSON.stringify(stats.msgs)); console.log(JSON.stringify({ outcomes: stats.outcome, injected: stats.inj, asserts, fails, seconds: Math.round((Date.now() - t0) / 1000), rules: OPEN ? 'open' : rulesFile }));
  bad.forEach(b => console.log('   ' + b));
  await env.cleanup(); process.exit(fails ? 1 : 0);
})().catch(e => { console.error('ABORT', e); process.exit(2); });
