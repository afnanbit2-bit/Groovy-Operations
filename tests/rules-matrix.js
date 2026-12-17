/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-matrix.js: 17 Dec 2026. Generates docs/auth/rules-matrix.md FROM THE REAL RULES: for every collection
   (and nested sub-collection) named in firestore.rules it runs five standard probes (get, list, create, update, delete)
   in the Firestore emulator as each role and writes what the rules ALLOWED. Evidence, not reading.
   Roles: unauthenticated (an unapproved sign-up has no Auth user, so it is the same row), worker (a sign-up account:
   sara.khan@groovy.op with claims {role:'worker', empId:'e-sara'}), fulfilment (umair@groovy.op), QA (claude@groovy.op),
   manager (arfat@groovy.op), Mustafa (mustafa@groovy.op, the manager with per-person grants), owner (afnan@groovy.op).
   Probe documents are plausible but generic, owned by someone else; a 'create' is a doc the caller owns. A deny on a
   WRITE for a privileged role can be a field-shape rule the generic doc does not satisfy (see tests/rules-emulator-*.js
   for the exact shapes); a deny for an UNAUTHENTICATED or WORKER caller is the sign-in/role check and is the useful row.
   A 'list' is an unfiltered collection read (rules are not filters), so own-record-only collections show list denied.

   Not a *.test.js (emulator, Java). Run by hand (deps as in tests/rules-emulator-employees.js):
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec \
       --only firestore --project demo-matrix "node tests/rules-matrix.js"
   RULES_FILE=<path> probes another ruleset; OUT=<path> writes elsewhere (default docs/auth/rules-matrix.md).
   Re-run it whenever firestore.rules changes and commit the regenerated file.
   ───────────────────────────────────────────────────────────────────────── */
const fs = require('fs');
const path = require('path');
const REPO = path.join(__dirname, '..');
const L = require('./rules-probe-lib.js');
try { L.dep('firebase/firestore').setLogLevel('silent'); } catch (e) {}
const { initializeTestEnvironment } = L.dep('@firebase/rules-unit-testing');
const { doc, setDoc, getDoc, getDocs, collection, query, where, updateDoc } = L.dep('firebase/firestore');

const RULES = fs.readFileSync(process.env.RULES_FILE || path.join(REPO, 'firestore.rules'), 'utf8');
const OUT = process.env.OUT || path.join(REPO, 'docs/auth/rules-matrix.md');
const P = (u, extra) => Object.assign({ uid: 'u-' + u, email: u + '@groovy.op', u }, extra || {});
const ROLES = [
  { key: 'unauth', title: 'unauth', id: 'anon' },
  { key: 'worker', title: 'worker', id: P('sara.khan', { empId: 'e-sara', claims: { role: 'worker', empId: 'e-sara', k40: '12' } }) },
  { key: 'fulfil', title: 'fulfil', id: P('umair') },
  { key: 'qa', title: 'QA', id: { uid: '8TKOO3GKhBb0NSEEK15LFTIAshI2', email: 'claude@groovy.op', u: 'claude' } },
  { key: 'manager', title: 'manager (Arfat)', id: P('arfat') },
  { key: 'mustafa', title: 'Mustafa', id: P('mustafa') },
  { key: 'owner', title: 'owner', id: P('afnan') }
];
const SENSITIVE = ['employees', 'payslips', 'loans', 'advance_requests', 'payroll_runs', 'pay_rates', 'staff_directory', 'user_profiles', 'user_accounts', 'signup_requests', 'increment_logs', 'hrm_notifications'];

(async () => {
  const env = await initializeTestEnvironment({ projectId: 'demo-matrix', firestore: Object.assign({ rules: RULES }, L.hostOpt()) });
  const as = id => id === 'anon' ? env.unauthenticatedContext().firestore()
    : env.authenticatedContext(id.uid, Object.assign({ email: id.email }, id.claims || {})).firestore();
  const colls = L.parseCollections(RULES);
  const rows = [];
  for (const c of colls) {
    const row = { pattern: c.pattern, res: {} };
    for (const r of ROLES) row.res[r.key] = await L.probe({ env, identity: r.id, as }, c);
    rows.push(row);
    process.stderr.write('.');
  }
  process.stderr.write('\n');

  // ── special probes: the worker against the pay/PII collections, the way the app actually asks ──
  const seed = (p, data) => env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), p), data); });
  const ok = async f => { try { await f(); return true; } catch (e) { return false; } };
  await env.clearFirestore();
  await seed('employees/e-sara', { name: 'Sara Khan', basicSalary: 30000, cnic: '3520211111111', bankAccount: 'PK00X1', username: 'sara.khan' });
  await seed('employees/e-ali', { name: 'Ali Raza', basicSalary: 41000, cnic: '3520222222222', username: 'ali.raza' });
  await seed('payslips/ps-sara', { employeeId: 'e-sara', netPayable: 29000, status: 'paid' });
  await seed('payslips/ps-ali', { employeeId: 'e-ali', netPayable: 40000, status: 'paid' });
  await seed('user_accounts/u-sara.khan', { username: 'sara.khan', role: 'worker', employeeId: 'e-sara', status: 'active' });
  await seed('user_accounts/u-ali.raza', { username: 'ali.raza', role: 'worker', employeeId: 'e-ali', status: 'active' });
  await seed('user_profiles/u-sara.khan', { uid: 'u-sara.khan', username: 'sara.khan', displayName: 'Sara' });
  await seed('hrm_notifications/n1', { forUser: 'ali.raza', forRole: '', text: 'x', read: false });
  const W = as(ROLES[1].id);
  const special = [
    ['worker reads OWN employee record by id (empId claim)', await ok(() => getDoc(doc(W, 'employees/e-sara')))],
    ['worker reads OWN employee record by where(username == me)', await ok(() => getDocs(query(collection(W, 'employees'), where('username', '==', 'sara.khan'))))],
    ['worker reads ANOTHER employee record by id', await ok(() => getDoc(doc(W, 'employees/e-ali')))],
    ['worker lists the whole employees collection', await ok(() => getDocs(collection(W, 'employees')))],
    ['worker reads OWN payslips by where(employeeId == mine)', await ok(() => getDocs(query(collection(W, 'payslips'), where('employeeId', '==', 'e-sara'))))],
    ['worker reads ANOTHER person\'s payslips (where employeeId == other)', await ok(() => getDocs(query(collection(W, 'payslips'), where('employeeId', '==', 'e-ali'))))],
    ['worker writes OWN employee record (salary, username)', await ok(() => updateDoc(doc(W, 'employees/e-sara'), { basicSalary: 999999, username: 'sara.khan' }))],
    ['worker writes OWN payslip', await ok(() => updateDoc(doc(W, 'payslips/ps-sara'), { netPayable: 999999 }))],
    ['worker reads OWN user_accounts doc', await ok(() => getDoc(doc(W, 'user_accounts/u-sara.khan')))],
    ['worker reads ANOTHER user_accounts doc', await ok(() => getDoc(doc(W, 'user_accounts/u-ali.raza')))],
    ['worker writes OWN user_accounts doc (role: owner)', await ok(() => updateDoc(doc(W, 'user_accounts/u-sara.khan'), { role: 'owner' }))],
    ['worker creates a signup_requests doc', await ok(() => setDoc(doc(W, 'signup_requests/x1'), { status: 'approved', employeeId: 'e-sara' }))],
    ['worker reads signup_requests', await ok(() => getDocs(collection(W, 'signup_requests')))],
    ['worker updates OWN user_profiles doc', await ok(() => updateDoc(doc(W, 'user_profiles/u-sara.khan'), { displayName: 'Sara K' }))],
    ['worker updates ANOTHER user_profiles doc', await ok(() => updateDoc(doc(W, 'user_profiles/u-ali.raza'), { displayName: 'x' }))],
    ['worker reads ANOTHER person\'s hrm_notifications row', await ok(() => getDoc(doc(W, 'hrm_notifications/n1')))],
    ['worker edits ANOTHER person\'s hrm_notifications row', await ok(() => updateDoc(doc(W, 'hrm_notifications/n1'), { read: true }))]
  ];
  await env.clearFirestore();
  await env.cleanup();

  // ── markdown ──
  const cellOf = (row, k) => L.cell(row.res[k]) + (row.res[k].getOwn !== undefined ? (' own:' + (row.res[k].getOwn ? 'g' : '-') + (row.res[k].updateOwn ? 'u' : '-')) : '');
  const anyAllow = r => L.OPS.some(o => r[o]);
  const md = [];
  md.push('# Firestore rules matrix (generated)');
  md.push('');
  md.push('GENERATED by `tests/rules-matrix.js` from `firestore.rules` on ' + new Date().toISOString().slice(0, 10) + ', by running the Firestore emulator with a standard probe per role. Do not edit by hand: re-run the script and commit. It checks the rules FILE, not what the Firebase Console has published (Ammar publishes). ' + colls.length + ' collections and sub-collections were found in the match blocks.');
  md.push('');
  md.push('How to read a cell: five letters, in order `g l c u d` = get, list (unfiltered), create, update, delete. A letter means the rules ALLOWED it; `-` means denied. Example `gl---` = may read, may not write. For `user_profiles` and `user_accounts` a second token `own:gu` is the caller against THEIR OWN uid-keyed document (g = get allowed, u = update allowed, here an attempt to set `role: owner` and `status: active`).');
  md.push('');
  md.push('Probe notes: the seeded document is owned by someone else; the created document is owned by the caller. A deny on a WRITE for a manager/owner can be a field-shape rule the generic probe doc does not meet (the per-feature emulator suites in `tests/rules-emulator-*.js` use the exact shapes), so read the unauth, worker and fulfil columns as the hard result and the privileged columns as "role is not the blocker" evidence. `unapproved` (a sign-up with no Auth user yet) is identical to `unauth`: it has no token at all. The `worker` column is a sign-up account (`sara.khan@groovy.op`, claims role worker, empId e-sara, not in the rules\' email lists). A sign-up account with role `fulfillment`/`store`/`packing`/`viewer` is the same to the rules as `worker`, because the rules decide by email address and the `empId` claim, never by the `role` claim.');
  md.push('');
  md.push('## Findings from this run');
  md.push('');
  const col = (k, f) => rows.filter(r => f(r.res[k]));
  const names = rs => rs.map(r => '`' + r.pattern.replace(/\{[^}]*\}/g, '*') + '`').join(', ') || 'none';
  const readOf = r => r.get || r.list, writeOf = r => r.create || r.update || r.delete;
  md.push('- **Unauthenticated read:** ' + names(col('unauth', readOf)) + '.');
  md.push('- **Unauthenticated write:** ' + names(col('unauth', writeOf)) + '.');
  md.push('- **Worker (sign-up account) can READ (get or list):** ' + col('worker', readOf).length + ' of ' + rows.length + ' collections. Sensitive ones among them: ' + names(col('worker', readOf).filter(r => SENSITIVE.indexOf(r.pattern.split('/')[0]) >= 0)) + '.');
  md.push('- **Worker can WRITE (create, update or delete):** ' + col('worker', writeOf).length + ' of ' + rows.length + ' collections. Sensitive ones among them: ' + names(col('worker', writeOf).filter(r => SENSITIVE.indexOf(r.pattern.split('/')[0]) >= 0)) + '.');
  md.push('- **Fulfilment account (Umair) can WRITE:** ' + names(col('fulfil', writeOf).filter(r => SENSITIVE.indexOf(r.pattern.split('/')[0]) >= 0)) + ' (sensitive ones only).');
  md.push('- **Collections with no write path for anybody in this probe (server-only or locked):** ' + names(rows.filter(r => !ROLES.some(x => writeOf(r.res[x.key])))) + '.');
  md.push('');
  md.push('### Worker special probes (the way the app really asks)');
  md.push('');
  md.push('| Probe | Result |');
  md.push('|---|---|');
  special.forEach(s => md.push('| ' + s[0] + ' | ' + (s[1] ? 'ALLOWED' : 'denied') + ' |'));
  md.push('');
  md.push('## Matrix');
  md.push('');
  md.push('| collection | ' + ROLES.map(r => r.title).join(' | ') + ' |');
  md.push('|---|' + ROLES.map(() => '---').join('|') + '|');
  rows.forEach(r => md.push('| `' + r.pattern.replace(/\{[^}]*\}/g, '*') + '` | ' + ROLES.map(x => '`' + cellOf(r, x.key) + '`').join(' | ') + ' |'));
  md.push('');
  md.push(fs.readFileSync(path.join(REPO, 'docs/auth/rules-matrix-appendix.md'), 'utf8').replace(/\s+$/, ''));
  md.push('');
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, md.join('\n'));
  console.log('wrote ' + OUT + ' (' + rows.length + ' collections)');
})().catch(e => { console.error(e); process.exit(2); });
