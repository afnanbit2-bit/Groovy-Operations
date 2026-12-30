#!/usr/bin/env node
/* dev/emulator/seed.js: fills the LOCAL emulators with MADE-UP data. Nothing here is real: names, numbers, ids are invented.
     node dev/emulator/seed.js            users, POs, activity, ~16,800 fake orders
     node dev/emulator/seed.js --small    same without the 16,800 orders (fast)
   SAFETY: talks only to 127.0.0.1 and only to the demo-groovy-ops project; it refuses anything else. No dependencies (REST).
   Writes use the emulator's "Bearer owner" bypass, which exists only in the emulator.
   Fake sign-ins (emulator Auth only, passwords mean nothing anywhere else):
     owner   username  afnan        password  Zq7!Kv3#Lm9$Local   (the app maps this username to its owner role in USER_DEFS)
     worker  username  abbas        password  Zq7!Kv3#Lm9$Local   (a worker listed in USER_DEFS: can edit their own profile)
   worker  username  testworker   password  Zq7!Kv3#Lm9$Local   (a sign-up style account: user_accounts doc, role worker) */
'use strict';
const PROJECT = 'demo-groovy-ops';
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:' + (process.env.EMU_FS_PORT || 8080);
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:' + (process.env.EMU_AUTH_PORT || 9099);
const PASSWORD = 'Zq7!Kv3#Lm9$Local';
const SMALL = process.argv.includes('--small');
const N_ORDERS = 16800;

for (const h of [FS_HOST, AUTH_HOST]) {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(h)) { console.error('REFUSED: emulator host must be local, got ' + h); process.exit(2); }
}
const DOCS = 'http://' + FS_HOST + '/v1/projects/' + PROJECT + '/databases/(default)/documents';
const H = { 'content-type': 'application/json', authorization: 'Bearer owner' };

function val(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(val) } };
  if (typeof v === 'object') { const f = {}; Object.keys(v).forEach(k => { f[k] = val(v[k]); }); return { mapValue: { fields: f } }; }
  throw new Error('bad value');
}
const fields = o => { const f = {}; Object.keys(o).forEach(k => { f[k] = val(o[k]); }); return f; };
async function batch(writes) {
  const r = await fetch(DOCS + ':batchWrite', { method: 'POST', headers: H, body: JSON.stringify({ writes }) });
  const j = await r.json();
  if (!r.ok) throw new Error('batchWrite ' + r.status + ' ' + JSON.stringify(j).slice(0, 300));
  const bad = (j.status || []).filter(s => s && s.code);
  if (bad.length) throw new Error('batchWrite item failed ' + JSON.stringify(bad[0]));
}
async function put(col, rows) {      // rows: [[id, data], ...]
  for (let i = 0; i < rows.length; i += 400) {
    await batch(rows.slice(i, i + 400).map(([id, d]) => ({ update: { name: 'projects/' + PROJECT + '/databases/(default)/documents/' + col + '/' + id, fields: fields(d) } })));
  }
  console.log('  ' + col + ': ' + rows.length);
}
async function authUser(email, displayName) {
  const url = 'http://' + AUTH_HOST + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo';
  let r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, displayName, returnSecureToken: true }) });
  let j = await r.json();
  if (j.error && /EMAIL_EXISTS/.test(j.error.message)) {
    r = await fetch('http://' + AUTH_HOST + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }) });
    j = await r.json();
  }
  if (!j.localId) throw new Error('auth user ' + email + ': ' + JSON.stringify(j).slice(0, 200));
  return j.localId;
}

// Small deterministic generator, so a reseed gives the same data.
let _s = 20261226;
const rnd = () => { _s = (_s * 1664525 + 1013904223) % 4294967296; return _s / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];

(async () => {
  const t0 = Date.now(), now = Date.now();
  console.log('seeding emulator project ' + PROJECT + ' (made-up data only)');
  const ownerUid = await authUser('afnan@groovy.op', 'Fake Owner');
  const workerUid = await authUser('testworker@groovy.op', 'Fake Worker');
  const abbasUid = await authUser('abbas@groovy.op', 'Abbas');   // a USER_DEFS worker: the app lets this kind of account edit its own profile (sign-up style accounts like testworker are not in USER_DEFS)
  await put('user_accounts', [[workerUid, { username: 'testworker', role: 'worker', status: 'active', displayName: 'Fake Worker', createdAt: now }]]);
  await put('user_profiles', [[ownerUid, { uid: ownerUid, username: 'afnan', updatedAt: now }], [workerUid, { uid: workerUid, username: 'testworker', updatedAt: now }], [abbasUid, { uid: abbasUid, username: 'abbas', updatedAt: now }]]);

  const stages = ['cutting', 'stitching', 'washing', 'finishing', 'qc', 'packing'];
  const names = ['Fake Denim Jacket', 'Fake Cargo Pant', 'Fake Hoodie', 'Fake Tee', 'Fake Shirt', 'Fake Skirt'];
  const pos = [];
  for (let i = 1; i <= 24; i++) {
    const id = 'PO-' + String(9000 + i);
    const qty = 50 + Math.floor(rnd() * 20) * 10;
    const stage = i % 6 === 0 ? 'completed' : (i % 5 === 0 ? null : pick(stages));
    pos.push([id, { poNo: id, name: pick(names) + ' ' + i, qty, sizes: { S: Math.floor(qty * 0.2), M: Math.floor(qty * 0.4), L: Math.floor(qty * 0.3), XL: qty - Math.floor(qty * 0.2) - Math.floor(qty * 0.4) - Math.floor(qty * 0.3) },
      currentStage: stage, poStatus: stage === 'completed' ? 'complete' : (stage ? 'in_production' : 'reserved'),
      createdBy: 'Fake Owner', createdAt: new Date(now - i * 86400000 * 2).toISOString(), fake: true }]);
  }
  await put('pos', pos);
  await put('counters', [['main', { po: 9024, fake: true }]]);

  const acts = [];
  const verbs = ['PO created', 'Stage moved', 'Note added', 'Gate pass issued', 'Fabric issued'];
  for (let i = 0; i < 120; i++) {
    const ts = now - i * 3600000 * 3;
    acts.push(['act' + String(i).padStart(4, '0'), { user: i % 3 ? 'Fake Worker' : 'Fake Owner', u: i % 3 ? 'testworker' : 'afnan', role: i % 3 ? 'Worker' : 'Co-founder',
      action: pick(verbs), detail: 'PO-' + (9001 + (i % 24)) + ' (made-up entry)', ts, date: new Date(ts).toLocaleDateString('en-GB') }]);
  }
  await put('activity', acts);

  if (!SMALL) {
    const ords = [];
    const fstat = ['fulfilled', 'fulfilled', 'fulfilled', null, 'partial'];
    for (let i = 0; i < N_ORDERS; i++) {
      const created = new Date(now - Math.floor(rnd() * 120) * 86400000 - Math.floor(rnd() * 86400000)).toISOString();
      const no = 100000 + i;
      ords.push(['fake-ord-' + no, { order_number: no, name: '#' + no, created_at: created, cancelled_at: rnd() < 0.03 ? created : null,
        total_price: 1990 + Math.floor(rnd() * 150) * 50, financial_status: rnd() < 0.8 ? 'paid' : 'pending', fulfillment_status: pick(fstat),
        line_item_count: 1 + Math.floor(rnd() * 3), tags: rnd() < 0.1 ? 'fake-tag' : '', discount_codes: [], fulfillments: [], fake: true }]);
    }
    await put('shopify_orders', ords);
  }
  console.log('done in ' + Math.round((Date.now() - t0) / 1000) + 's');
})().catch(e => { console.error('SEED FAILED:', e.message); process.exit(1); });
