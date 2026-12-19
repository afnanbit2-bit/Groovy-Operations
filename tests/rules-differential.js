/* tests/rules-differential.js (19 Dec 2026): OLD vs NEW firestore.rules differential. Loads two rulesets into two emulator projects and runs the
   same (path x identity x op x document-variant) matrix against both, asserting identical allow/deny. Used to prove a behaviour-preserving
   refactor of firestore.rules (e.g. moving service-scope helpers into the one match block that uses them). Not a *.test.js (needs the emulator).
     OLD_RULES=<file> NEW_RULES=<file> EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-diff "node tests/rules-differential.js"
   (firebase.json with a firestore entry must exist in cwd). The paths, wildcard names and identities are derived FROM the rules file itself, so
   it needs no maintenance when collections are added. Exit 1 on any mismatch. */
const fs = require('fs');
const dep = p => require(require.resolve(p, { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) }));
const { initializeTestEnvironment } = dep('@firebase/rules-unit-testing');
const { doc, setDoc, updateDoc, getDoc, getDocs, deleteDoc, collection } = dep('firebase/firestore');
try { dep('firebase/firestore').setLogLevel('silent'); } catch (e) {}
const OLD = fs.readFileSync(process.env.OLD_RULES, 'utf8'), NEW = fs.readFileSync(process.env.NEW_RULES, 'utf8');
const LIMIT = Number(process.env.PATH_LIMIT || 0);

// ---- paths from the rules text (top-level match, plus one nested level)
function paths(src) {
  const lines = src.split('\n').map(l => l.replace(/\/\/.*$/, ''));
  const out = []; let depth = 0, top = null, stack = [];
  for (const l of lines) {
    const m = l.match(/^\s*match\s+(\S+)\s*\{/);
    if (m) { const p = m[1]; if (depth === 2) { top = p; out.push(p); } else if (depth === 3 && top) out.push(top + p); }
    for (const ch of l) { if (ch === '{') depth++; else if (ch === '}') depth--; }
  }
  return out;
}
const concrete = p => p.split('/').filter(Boolean).map(seg => { const w = seg.match(/^\{(\w+)(=\*\*)?\}$/); return w ? (w[2] ? 'x1/x2' : 'k' + w[1]) : seg; }).join('/');
const allPaths = [...new Set([...paths(OLD), ...paths(NEW)])].filter(p => !p.startsWith('/databases')).map(concrete);
const PATHS = LIMIT ? allPaths.slice(0, LIMIT) : allPaths;
PATHS.push('zz_unknown_collection/d1');
// a path with an even segment count is a document path; odd ones are collection-with-wildcard-as-collection (skip)
const DOCPATHS = PATHS.map(p => p.split('/').length % 2 === 0 ? p : p + '/d1').map(p => p.replace(/^\//, ''));

// ---- identities from the rules text
const emails = [...new Set((OLD.match(/[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.[a-z]+/g) || []))].filter(e => !/\.$/.test(e));
const ID = [{ n: 'unauth', anon: true }];
emails.forEach((e, i) => ID.push({ n: e, uid: 'u' + i, email: e }));
ID.push({ n: 'qa-uid-only', uid: '8TKOO3GKhBb0NSEEK15LFTIAshI2', email: 'claude@groovy.op' });
ID.push({ n: 'qa-uid-other-email', uid: '8TKOO3GKhBb0NSEEK15LFTIAshI2', email: 'x@groovy.op' });
ID.push({ n: 'staff-random', uid: 'ustaff', email: 'newstaff@groovy.op' });
ID.push({ n: 'outsider', uid: 'uout', email: 'someone@gmail.com' });
ID.push({ n: 'noemail', uid: 'uno' });
ID.push({ n: 'worker', uid: 'uw', email: 'sara.khan@groovy.op', claims: { role: 'worker', empId: 'e-sara', k40: '12' } });
ID.push({ n: 'worker-kempId', uid: 'uw2', email: 'w2@groovy.op', claims: { empId: 'kdoc' } });
['BABERB26@GMAIL.COM', 'baberb26@gmail.com.evil', 'accounts@evil.baberenterprises.biz', 'AFNAN@groovy.op'].forEach((e, i) => ID.push({ n: 'look' + i, uid: 'ul' + i, email: e }));

const rnd = (u, extra) => Object.assign({ uid: u ? u.uid : 'other', email: u && u.email ? u.email : 'other@x', by: u ? (u.email || '').split('@')[0] : 'other', createdBy: u ? u.uid : 'other', empId: 'e-sara', status: 'draft', ts: 1000, createdAt: 1000, at: 1000, note: 'n', title: 't', name: 'n', qty: 1, amount: 100, role: 'staff', active: true, type: 'a', code: 'c1', date: '2026-12-19', month: '2026-12' }, extra || {});
const ops = ['get', 'list', 'create', 'update-other', 'update-own', 'delete-other', 'delete-own'];

(async () => {
  const mk = async (id, rules) => initializeTestEnvironment({ projectId: id, firestore: { rules, host: '127.0.0.1', port: Number((process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':')[1]) } });
  const E = { old: await mk('demo-diff-old', OLD), nw: await mk('demo-diff-new', NEW) };
  const ctxOf = (env, u) => u.anon ? env.unauthenticatedContext().firestore() : env.authenticatedContext(u.uid, Object.assign({}, u.claims || {}, u.email ? { email: u.email } : {})).firestore();
  const run = async fn => { try { await fn(); return 'A'; } catch (e) { return 'D'; } };
  let n = 0, mism = [], allowed = 0;
  for (const dp of DOCPATHS) {
    const parts = dp.split('/'); const colPath = parts.slice(0, -1).join('/'); const other = dp, own = parts.slice(0, -1).concat(['dOwn']).join('/'), nw = parts.slice(0, -1).concat(['dNew']).join('/');
    for (const u of ID) {
      const res = {};
      for (const key of ['old', 'nw']) {
        const env = E[key]; const db = ctxOf(env, u); const r = {};
        const seed = async () => env.withSecurityRulesDisabled(async c => { const f = c.firestore(); await setDoc(doc(f, other), rnd(null)); await setDoc(doc(f, own), rnd(u.anon ? null : u)); });
        const wipe = async () => env.withSecurityRulesDisabled(async c => { const f = c.firestore(); await deleteDoc(doc(f, nw)); });
        await seed();
        r.get = await run(() => getDoc(doc(db, other)));
        r['get-own'] = await run(() => getDoc(doc(db, own)));
        r.list = await run(() => getDocs(collection(db, colPath)));
        r.create = await run(() => setDoc(doc(db, nw), rnd(u.anon ? null : u)));
        await wipe();
        r['create-other'] = await run(() => setDoc(doc(db, nw), rnd(null)));
        await wipe();
        r['update-other'] = await run(() => updateDoc(doc(db, other), { note: 'x', updatedAt: 2000 }));
        await seed();
        r['update-own'] = await run(() => updateDoc(doc(db, own), { note: 'x', updatedAt: 2000 }));
        await seed();
        r['update-status'] = await run(() => updateDoc(doc(db, own), { status: 'approved' }));
        await seed();
        r['delete-other'] = await run(() => deleteDoc(doc(db, other)));
        await seed();
        r['delete-own'] = await run(() => deleteDoc(doc(db, own)));
        res[key] = r;
      }
      for (const op of Object.keys(res.old)) { n++; if (res.old[op] === 'A') allowed++; if (res.old[op] !== res.nw[op]) mism.push(dp + ' | ' + u.n + ' | ' + op + ' | old=' + res.old[op] + ' new=' + res.nw[op]); }
    }
  }
  console.log('paths', DOCPATHS.length, 'identities', ID.length, 'ops/pair', Object.keys(ops).length ? 10 : 0, 'checks', n, 'old-allowed', allowed, 'MISMATCHES', mism.length);
  mism.slice(0, 50).forEach(m => console.log('  MISMATCH ' + m));
  await E.old.cleanup(); await E.nw.cleanup();
  process.exit(mism.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
