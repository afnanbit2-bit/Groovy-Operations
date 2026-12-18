/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-probe-lib.js: shared helpers for tests/rules-emulator-unauth.js and tests/rules-matrix.js
   (17 Dec 2026). Not a test. It does two things:
     1. parseCollections(rulesText): reads every `match /<name>/{id}` block of a firestore.rules text (top level
        AND nested sub-collections, by indentation) so a script covers EVERY collection the rules name, not a list
        somebody remembered;
     2. probe(db, env, spec): runs the five standard operations (get, list, create, update, delete) against one
        collection as one identity and returns which of them the rules ALLOWED.
   Needs the Firestore emulator (see the scripts that use it). All names and values are invented; the demo-
   project id keeps the emulator offline. It checks rules FILES, not what the Firebase Console has published.
   ───────────────────────────────────────────────────────────────────────── */
const path = require('path');
const dep = p => require(require.resolve(p, { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) }));
const fsdk = () => dep('firebase/firestore');

// ── 1. collections named in a rules text ─────────────────────────────────
// Returns [{ name, pattern, tmpl, depth, parent }]. `tmpl` is the path with {wildcards} resolved to sample ids:
// 'board_lists/L1/comments/c-probe'. Collection path = tmpl without its last segment.
function parseCollections(text) {
  const lines = text.split('\n');
  const stack = [];           // {indent, segs}
  const out = [];
  for (const raw of lines) {
    const line = raw.replace(/\/\/.*$/, '');
    const m = /^(\s*)match\s+(\/\S+)\s*\{/.exec(line);
    if (!m) continue;
    const indent = m[1].length, pat = m[2];
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    if (pat.indexOf('{database}') >= 0) { stack.push({ indent, segs: [] }); continue; }
    const parentSegs = stack.length ? stack[stack.length - 1].segs : [];
    const segs = parentSegs.concat(pat.split('/').filter(Boolean));
    stack.push({ indent, segs });
    if (segs.length % 2 !== 0) continue;           // a collection match always ends in a {doc} wildcard
    if (segs.some(s => /^\{.*\}$/.test(s) === false && s.indexOf('{') >= 0)) continue;
    const full = segs.join('/');
    out.push({ name: segs[0] + (segs.length > 2 ? '/…/' + segs[segs.length - 2] : ''), pattern: full, segs, depth: segs.length / 2 });
  }
  return out;
}
// Resolve wildcards: parents get 'P1', the leaf doc id is given.
function resolve(segs, leafId) {
  return segs.map((s, i) => /^\{.*\}$/.test(s) ? (i === segs.length - 1 ? leafId : 'P' + (i / 2 + 1)) : s).join('/');
}

// ── 2. probes ─────────────────────────────────────────────────────────────
// A "plausible" document: the fields most collections' rules look at, owned by SOMEONE ELSE for the seeded doc and by
// the caller for the doc the caller creates. A few collections get a purpose-built shape (OVERRIDES).
function genericDoc(owner, extra) {
  return Object.assign({
    name: 'Probe', title: 'Probe', status: 'open', note: 'probe', createdAt: 1, updatedAt: 1, ts: 1,
    uid: owner.uid, ownerUid: owner.uid, createdBy: owner.u, by: owner.u, user: owner.u, username: owner.u,
    employeeId: owner.empId || 'e-probe', empId: owner.empId || 'e-probe', amount: 1, kind: 'probe'
  }, extra || {});
}
const OTHER = { uid: 'u-someone-else', u: 'someone.else', empId: 'e-someone-else' };

const OVERRIDES = {
  employees: (o, mine) => ({ name: 'Probe Person', department: 'Stitching', basicSalary: 30000, cnic: '3520200000000', bankAccount: 'PK00X', phone: '0300000', username: mine ? o.u : 'someone.else', status: 'active' }),
  payslips: (o, mine) => ({ employeeId: mine ? (o.empId || 'e-probe') : 'e-someone-else', month: '2026-11', net: 30000, paid: false }),
  user_profiles: (o, mine) => ({ uid: mine ? o.uid : OTHER.uid, username: mine ? o.u : OTHER.u, displayName: 'Probe' }),
  hrm_notifications: (o, mine) => ({ forUser: mine ? o.u : 'someone.else', forRole: '', text: 'probe', read: false, ts: 1 }),
  user_accounts: (o, mine) => ({ username: mine ? o.u : 'someone.else', role: 'worker', employeeId: mine ? (o.empId || 'e-probe') : 'e-someone-else', status: 'active' })
};
// Collections keyed by the caller's own uid: the seeded "own" doc lives at the caller's uid.
const SELF_KEYED = ['user_profiles', 'user_accounts'];

function docFor(coll, owner, mine) {
  const leaf = coll.segs[coll.segs.length - 2];
  const base = genericDoc(mine ? owner : OTHER);
  return OVERRIDES[leaf] ? Object.assign(base, OVERRIDES[leaf](owner, mine)) : base;
}

// Run the five operations as one identity. ctx = { env, as(identity)->firestore, identity }.
// Returns { get, list, create, update, delete } booleans (true = the rules allowed it).
async function probe(ctx, coll) {
  const F = fsdk();
  const { doc, setDoc, getDoc, getDocs, collection, updateDoc, deleteDoc } = F;
  const { env, identity } = ctx;
  const owner = identity === 'anon' ? { uid: 'anon', u: 'anon' } : identity;
  const leaf = coll.segs[coll.segs.length - 2];
  const selfKeyed = SELF_KEYED.indexOf(leaf) >= 0 && coll.depth === 1;
  const seedId = 'seed-probe';
  const seedPath = resolve(coll.segs, seedId);
  const colPath = seedPath.split('/').slice(0, -1).join('/');
  const newId = selfKeyed && identity !== 'anon' ? owner.uid : 'new-probe';
  const newPath = resolve(coll.segs, newId);
  const seed = async (p, data) => env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), p), data); });
  const wipe = () => env.clearFirestore();
  const db = ctx.as(identity);
  const ok = async fn => { try { await fn(); return true; } catch (e) { return false; } };
  const res = {};
  await wipe();
  await seed(seedPath, docFor(coll, owner, false));
  res.get = await ok(() => getDoc(doc(db, seedPath)));
  res.list = await ok(() => getDocs(collection(db, colPath)));
  res.update = await ok(() => updateDoc(doc(db, seedPath), { probe: 1, note: 'probe-edit' }));
  await wipe(); await seed(seedPath, docFor(coll, owner, false));
  res.delete = await ok(() => deleteDoc(doc(db, seedPath)));
  await wipe();
  res.create = await ok(() => setDoc(doc(db, newPath), docFor(coll, owner, true)));
  // own-document extras for the collections keyed by uid (the signed-in person against THEIR OWN doc)
  if (selfKeyed && identity !== 'anon') {
    await wipe(); await seed(newPath, docFor(coll, owner, true));
    res.getOwn = await ok(() => getDoc(doc(db, newPath)));
    res.updateOwn = await ok(() => updateDoc(doc(db, newPath), { probe: 1, role: 'owner', status: 'active' }));
  }
  await wipe();
  return res;
}
const OPS = ['get', 'list', 'create', 'update', 'delete'];
const cell = r => OPS.map(o => r[o] ? ({ get: 'g', list: 'l', create: 'c', update: 'u', delete: 'd' })[o] : '-').join('');

const hostOpt = () => ({ host: process.env.FIRESTORE_EMULATOR_HOST ? process.env.FIRESTORE_EMULATOR_HOST.split(':')[0] : '127.0.0.1', port: process.env.FIRESTORE_EMULATOR_HOST ? Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]) : 8080 });

module.exports = { dep, parseCollections, resolve, probe, cell, OPS, hostOpt, SELF_KEYED, OVERRIDES, docFor, OTHER };
