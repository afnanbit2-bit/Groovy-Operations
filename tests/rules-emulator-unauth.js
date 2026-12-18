/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-unauth.js: 17 Dec 2026. What can somebody who is NOT signed in do to Firestore?
   Loads TWO rulesets side by side: (a) origin/main's firestore.rules and (b) this branch's, finds EVERY collection
   named in each (top level and nested sub-collections, parsed from the match blocks), and as an unauthenticated client
   tries: get, list (unfiltered), create, update, delete. Prints, per ruleset, the collections where ANY of the five
   was allowed, and exits 1 if the BRANCH rules allow any (origin/main's result is reported, never fails the run).
   A collection with no match block is denied by default and is not listed (the script says so for the names the code
   uses that have none: it only knows what the rules name).
   Optional: with the Realtime Database emulator also running (FIREBASE_DATABASE_EMULATOR_HOST set), the same
   anonymous read/write is tried on database.rules.json (path `attendance` and the root).

   Not a *.test.js (firebase-tools, emulator, Java). Run by hand (deps as in tests/rules-emulator-employees.js):
     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     git -C <repo> show origin/main:firestore.rules > /tmp/main.rules
     cd <repo> && MAIN_RULES=/tmp/main.rules EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-unauth \
       "node tests/rules-emulator-unauth.js"
   For the RTDB half run it under `--only firestore,database` with a firebase.json that points the database rules at
   database.rules.json (see tests/rules-emulator-rtdb.js header for the scratch directory recipe).
   MAIN_RULES defaults to `git show origin/main:firestore.rules`; BRANCH_RULES to ./firestore.rules; T_ONLY=<regex>
   limits the collections. Probe documents are invented; a deny that comes from a field-shape rule (not the sign-in
   check) can hide an open write only if the rule is BOTH open to anonymous callers and shape-checked: none exists
   today (grep: no `if true`, no `auth == null` in firestore.rules), so a clean run here is a real "no".
   ───────────────────────────────────────────────────────────────────────── */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const REPO = path.join(__dirname, '..');
const L = require('./rules-probe-lib.js');
const { initializeTestEnvironment } = L.dep('@firebase/rules-unit-testing');
try { L.dep('firebase/firestore').setLogLevel('silent'); } catch (e) {}

const T_ONLY = process.env.T_ONLY ? new RegExp(process.env.T_ONLY, 'i') : null;
const sets = [
  ['origin/main', process.env.MAIN_RULES ? fs.readFileSync(process.env.MAIN_RULES, 'utf8') : cp.execSync('git show origin/main:firestore.rules', { cwd: REPO, maxBuffer: 1 << 26 }).toString()],
  ['branch', fs.readFileSync(process.env.BRANCH_RULES || path.join(REPO, 'firestore.rules'), 'utf8')]
];
const SENSITIVE = ['employees', 'payslips', 'loans', 'advance_requests', 'payroll_runs', 'pay_rates', 'staff_directory', 'user_profiles', 'user_accounts', 'signup_requests'];

(async () => {
  let branchOpen = 0;
  const summary = {};
  for (const [label, text] of sets) {
    const colls = L.parseCollections(text).filter(c => !T_ONLY || T_ONLY.test(c.pattern));
    const env = await initializeTestEnvironment({ projectId: 'demo-unauth-' + label.replace(/\W/g, ''), firestore: Object.assign({ rules: text }, L.hostOpt()) });
    const ctx = { env, identity: 'anon', as: () => env.unauthenticatedContext().firestore() };
    const open = [];
    // positive control: a signed-in owner must be able to do something on `products`, else the probe proves nothing
    const ctl = await L.probe({ env, identity: { uid: 'u-afnan', email: 'afnan@groovy.op', u: 'afnan' }, as: i => env.authenticatedContext(i.uid, { email: i.email }).firestore() }, { segs: ['products', '{doc}'], depth: 1 });
    if (!L.OPS.every(o => ctl[o])) { console.error('probe control failed for ' + label + ': ' + L.cell(ctl)); process.exit(2); }
    for (const c of colls) {
      const r = await L.probe(ctx, c);
      if (L.OPS.some(o => r[o])) open.push({ pattern: c.pattern, cell: L.cell(r) });
    }
    await env.cleanup();
    summary[label] = { total: colls.length, open };
    console.log('\n== ' + label + ': ' + colls.length + ' collections parsed from the match blocks; unauthenticated access allowed on ' + open.length + ' ==');
    open.forEach(o => console.log('  OPEN ' + o.cell + '  ' + o.pattern));
    const sens = SENSITIVE.filter(s => colls.some(c => c.pattern.split('/')[0] === s));
    const missing = SENSITIVE.filter(s => !colls.some(c => c.pattern.split('/')[0] === s));
    console.log('  sensitive collections with a match block and NO anonymous access: ' + sens.filter(s => !open.some(o => o.pattern.split('/')[0] === s)).join(', '));
    if (missing.length) console.log('  sensitive names with NO match block (default deny): ' + missing.join(', '));
    if (label === 'branch') branchOpen = open.length;
  }
  console.log('\n(cell letters = g get, l list, c create, u update, d delete; - = denied)');

  // Realtime Database (attendance), only when its emulator is up.
  if (process.env.FIREBASE_DATABASE_EMULATOR_HOST) {
    const { ref, get, set } = L.dep('firebase/database');
    const dbRules = fs.readFileSync(path.join(REPO, 'database.rules.json'), 'utf8');
    const [h, p] = process.env.FIREBASE_DATABASE_EMULATOR_HOST.split(':');
    const renv = await initializeTestEnvironment({ projectId: 'demo-unauth-rtdb', database: { rules: dbRules, host: h, port: Number(p) } });
    const db = renv.unauthenticatedContext().database();
    const tryIt = async f => { try { await f(); return 'ALLOWED'; } catch (e) { return 'denied'; } };
    console.log('\n== Realtime Database, unauthenticated ==');
    console.log('  read  /attendance : ' + await tryIt(() => get(ref(db, 'attendance'))));
    console.log('  write /attendance : ' + await tryIt(() => set(ref(db, 'attendance/probe'), 1)));
    console.log('  read  / (root)    : ' + await tryIt(() => get(ref(db, '/'))));
    console.log('  write /other      : ' + await tryIt(() => set(ref(db, 'other/probe'), 1)));
    await renv.cleanup();
  } else {
    console.log('\n(RTDB emulator not running: database.rules.json not probed. Its text: attendance .read auth != null, .write false.)');
  }
  process.exit(branchOpen ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
