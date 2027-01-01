/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-writesafety.js: 17 Dec 2026. A sign-up (worker) account can read and write NOTHING that touches
   pay, personal data, roles or the login link. Proves, in the Firestore emulator, that a signed-in sign-up account
   (sara.khan@groovy.op, claims {role:'worker', empId:'e-sara'}) cannot:
     - write its OWN employee record (salary, role, username, status, the K40 link), create or delete one;
     - write user_accounts (role, employeeId, status), its own or anyone's;
     - write payslips (any field), create or delete one;
     - touch signup_requests at all (read or write);
     - gain anything by a FORGED custom claim: a client cannot set claims (Admin SDK only), but if a token carried
       role:'owner' or admin:true the rules must still ignore it (they read only email and empId);
     - write another person's user_profiles doc.
   Also prints, never asserts, the KNOWN GAPS the matrix found (hrm_notifications, products ...): see
   docs/auth/rules-matrix.md. Not a *.test.js (emulator, Java). Run by hand:
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec \
       --only firestore --project demo-wsafety "node tests/rules-emulator-writesafety.js"
   RULES_FILE=<path> tests another ruleset (against origin/main every case should still pass: the write side was
   already closed there; only the read cases differ). T_ONLY=<regex>. Names invented; checks the rules FILE only.
   ───────────────────────────────────────────────────────────────────────── */
const fs = require('fs');
const path = require('path');
const REPO = path.join(__dirname, '..');
const dep = p => require(require.resolve(p, { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) }));
const { initializeTestEnvironment, assertSucceeds, assertFails } = dep('@firebase/rules-unit-testing');
const { doc, setDoc, getDoc, getDocs, collection, updateDoc, deleteDoc } = dep('firebase/firestore');
try { dep('firebase/firestore').setLogLevel('silent'); } catch (e) {}

const T_ONLY = process.env.T_ONLY ? new RegExp(process.env.T_ONLY, 'i') : null;
let pass = 0, fail = 0;
async function t(name, fn) {
  if (T_ONLY && !T_ONLY.test(name)) return;
  try { await fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + String(e && e.message || e).split('\n')[0]); }
}
const hostOpt = () => ({ host: process.env.FIRESTORE_EMULATOR_HOST ? process.env.FIRESTORE_EMULATOR_HOST.split(':')[0] : '127.0.0.1', port: process.env.FIRESTORE_EMULATOR_HOST ? Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]) : 8080 });

(async () => {
  const RULES = fs.readFileSync(process.env.RULES_FILE || path.join(REPO, 'firestore.rules'), 'utf8');
  const env = await initializeTestEnvironment({ projectId: process.env.EMU_PROJECT || 'demo-wsafety', firestore: Object.assign({ rules: RULES }, hostOpt()) });
  const SARA = { uid: 'u-sara', email: 'sara.khan@groovy.op', claims: { role: 'worker', empId: 'e-sara', k40: '12' } };
  const ALI = { uid: 'u-ali', email: 'ali.raza@groovy.op', claims: { role: 'worker', empId: 'e-ali', k40: '13' } };
  const AFNAN = { uid: 'u-afnan', email: 'afnan@groovy.op', claims: {} };
  const MUSTAFA = { uid: 'u-mustafa', email: 'mustafa@groovy.op', claims: {} };
  const as = w => env.authenticatedContext(w.uid, Object.assign({ email: w.email }, w.claims)).firestore();
  const forged = (w, extra) => env.authenticatedContext(w.uid, Object.assign({ email: w.email }, w.claims, extra)).firestore();
  const seed = (p, data) => env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), ...p.split('/')), data); });
  const D = (db, p) => doc(db, ...p.split('/'));

  async function reset() {
    await env.clearFirestore();
    await seed('employees/e-sara', { name: 'Sara Khan', username: 'sara.khan', basicSalary: 30000, cnic: '3520211111111', bankAccount: 'PK00X1', status: 'active', k40UserId: '12', department: 'Stitching' });
    await seed('employees/e-ali', { name: 'Ali Raza', username: 'ali.raza', basicSalary: 41000, cnic: '3520222222222', status: 'active', k40UserId: '13' });
    await seed('employees/e-new', { name: 'No Login Yet', basicSalary: 20000, status: 'active' });
    await seed('payslips/ps-sara', { employeeId: 'e-sara', month: '2026-11', netPayable: 29000, status: 'paid' });
    await seed('payslips/ps-ali', { employeeId: 'e-ali', month: '2026-11', netPayable: 40000, status: 'paid' });
    await seed('user_accounts/u-sara', { username: 'sara.khan', role: 'worker', employeeId: 'e-sara', status: 'active', k40Id: '12' });
    await seed('user_accounts/u-ali', { username: 'ali.raza', role: 'worker', employeeId: 'e-ali', status: 'active', k40Id: '13' });
    await seed('signup_requests/r1', { status: 'approved', employeeId: 'e-new', username: 'new.person', role: 'worker', cnicLast6: '111111', mobile: '0300111' });
    await seed('user_profiles/u-sara', { uid: 'u-sara', username: 'sara.khan', displayName: 'Sara' });
    await seed('user_profiles/u-ali', { uid: 'u-ali', username: 'ali.raza', displayName: 'Ali' });
    await seed('hrm_notifications/n-ali', { forUser: 'ali.raza', forRole: '', title: 'Advance rejected', message: 'PKR 5000', readBy: [] });
  }
  await reset();

  console.log('== a sign-up (worker) account cannot write its OWN employee record ==');
  for (const [label, patch] of [
    ['salary (basicSalary)', { basicSalary: 999999 }], ['role', { role: 'owner' }], ['username (the login link)', { username: 'afnan' }],
    ['status', { status: 'inactive' }], ['K40 link (k40UserId)', { k40UserId: '99' }], ['CNIC', { cnic: '1' }], ['bank account', { bankAccount: 'PK99' }],
    ['advance balance', { advanceBalance: 0 }], ['pay grade', { paygrade: 'A' }]])
    await t('own employee: cannot change ' + label, async () => assertFails(updateDoc(D(as(SARA), 'employees/e-sara'), patch)));
  await t('own employee: cannot delete it', async () => assertFails(deleteDoc(D(as(SARA), 'employees/e-sara'))));
  await t('cannot create a new employee record (any shape)', async () => assertFails(setDoc(D(as(SARA), 'employees/e-mine'), { name: 'Sara Khan', username: 'sara.khan', basicSalary: 1 })));
  await t('cannot create an employee record carrying another person\'s username', async () => assertFails(setDoc(D(as(SARA), 'employees/e-x'), { name: 'X', username: 'afnan' })));
  await t('cannot edit ANOTHER employee record', async () => assertFails(updateDoc(D(as(SARA), 'employees/e-ali'), { basicSalary: 1 })));
  await t('cannot link herself to another record (set username on e-new)', async () => assertFails(updateDoc(D(as(SARA), 'employees/e-new'), { username: 'sara.khan' })));
  await t('cannot write an employee doc by merge (setDoc merge) either', async () => assertFails(setDoc(D(as(SARA), 'employees/e-sara'), { basicSalary: 999999 }, { merge: true })));

  console.log('== user_accounts: no client writes (role, employeeId, status) ==');
  for (const [label, patch] of [['role to owner', { role: 'owner' }], ['employeeId to another person', { employeeId: 'e-ali' }], ['status', { status: 'active' }], ['payBlockedUntil', { payBlockedUntil: null }], ['fingerprintAllowed', { fingerprintAllowed: true }]])
    await t('own user_accounts doc: cannot change ' + label, async () => assertFails(updateDoc(D(as(SARA), 'user_accounts/u-sara'), patch)));
  await t('own user_accounts doc: cannot delete it', async () => assertFails(deleteDoc(D(as(SARA), 'user_accounts/u-sara'))));
  await t('cannot change ANOTHER person\'s user_accounts doc', async () => assertFails(updateDoc(D(as(SARA), 'user_accounts/u-ali'), { role: 'worker' })));
  await t('cannot create a user_accounts doc for a new uid', async () => assertFails(setDoc(D(as(SARA), 'user_accounts/u-fake'), { username: 'fake', role: 'owner', employeeId: 'e-sara', status: 'active' })));
  await t('cannot create a user_accounts doc at her OWN uid over a deleted one (re-point to another employee)', async () => assertFails(setDoc(D(as(SARA), 'user_accounts/u-sara'), { username: 'sara.khan', role: 'worker', employeeId: 'e-ali', status: 'active' })));
  await t('even an owner cannot write user_accounts from a browser (Admin SDK only)', async () => assertFails(updateDoc(D(as(AFNAN), 'user_accounts/u-sara'), { role: 'manager' })));
  await t('reads: own user_accounts doc yes, another person\'s no, the list no', async () => {
    await assertSucceeds(getDoc(D(as(SARA), 'user_accounts/u-sara')));
    await assertFails(getDoc(D(as(SARA), 'user_accounts/u-ali')));
    await assertFails(getDocs(collection(as(SARA), 'user_accounts')));
  });

  console.log('== payslips: no writes ==');
  for (const [label, patch] of [['net pay', { netPayable: 999999 }], ['status', { status: 'draft' }], ['employeeId (re-point)', { employeeId: 'e-sara' }]])
    await t('own payslip: cannot change ' + label, async () => assertFails(updateDoc(D(as(SARA), 'payslips/ps-sara'), patch)));
  await t('cannot change another person\'s payslip', async () => assertFails(updateDoc(D(as(SARA), 'payslips/ps-ali'), { netPayable: 1 })));
  await t('cannot create a payslip for herself', async () => assertFails(setDoc(D(as(SARA), 'payslips/ps-new'), { employeeId: 'e-sara', month: '2026-12', netPayable: 999999, status: 'draft' })));
  await t('cannot delete a payslip', async () => assertFails(deleteDoc(D(as(SARA), 'payslips/ps-sara'))));
  await t('cannot write payroll_runs, loans, advance_requests, pay_rates, staff_directory', async () => {
    for (const p of ['payroll_runs/x', 'loans/x', 'advance_requests/x', 'pay_rates/x', 'staff_directory/e-sara', 'increment_logs/x', 'employee_exits/x'])
      await assertFails(setDoc(D(as(SARA), p), { employeeId: 'e-sara', amount: 1, name: 'x', department: 'x' }));
  });

  console.log('== signup_requests: untouchable ==');
  await t('cannot read one', async () => assertFails(getDoc(D(as(SARA), 'signup_requests/r1'))));
  await t('cannot list them', async () => assertFails(getDocs(collection(as(SARA), 'signup_requests'))));
  await t('cannot create one (e.g. a pre-approved request for herself)', async () => assertFails(setDoc(D(as(SARA), 'signup_requests/r2'), { status: 'approved', employeeId: 'e-sara', username: 'sara.khan', role: 'owner' })));
  await t('cannot update one (approve herself / change the role)', async () => assertFails(updateDoc(D(as(SARA), 'signup_requests/r1'), { role: 'owner', status: 'approved' })));
  await t('cannot delete one', async () => assertFails(deleteDoc(D(as(SARA), 'signup_requests/r1'))));
  await t('not even an owner can write signup_requests from a browser', async () => assertFails(updateDoc(D(as(AFNAN), 'signup_requests/r1'), { status: 'rejected' })));
  await t('the server-only collections have NO match block (default deny)', async () => {
    await assertFails(getDoc(D(as(AFNAN), 'signup_usernames/x'))); await assertFails(setDoc(D(as(AFNAN), 'signup_throttle/x'), { count: 0 }));
    await assertFails(getDoc(D(as(AFNAN), 'passkeys/x')));
  });

  console.log('== custom claims: the rules path ==');
  await t('rules read ONLY the email and empId claims, and the role codes `r` inside hasRole() alone (no role, admin or other claim anywhere)', async () => {
    const lines = RULES.split('\n'), roleFn = lines.filter(l => /function hasRole\(/.test(l)), rest = lines.filter(l => !/function hasRole\(/.test(l)).join('\n');
    const claims = s => Array.from(new Set((s.match(/request\.auth\.token\.(?:get\(\s*'([A-Za-z_]+)'|([A-Za-z_]+))/g) || []).map(m => (/'([A-Za-z_]+)'/.exec(m) || /token\.([A-Za-z_]+)/.exec(m))[1]))).sort();
    const used = claims(rest);
    if (roleFn.length !== 1 || !/&& signedIn\(\); \}/.test(roleFn[0]) || claims(roleFn[0]).join() !== 'r') throw new Error('hasRole() must be one line, end in signedIn() and read r alone');
    const allowed = ['email', 'empId'];
    const extra = used.filter(u => allowed.indexOf(u) < 0);
    if (extra.length) throw new Error('rules read other claims: ' + extra.join(', '));
  });
  await t('forged claim role:"owner" gives no write on employees', async () => assertFails(updateDoc(D(forged(SARA, { role: 'owner', admin: true }), 'employees/e-sara'), { basicSalary: 1 })));
  await t('forged claim role:"owner" gives no write on payslips or user_accounts or signup_requests', async () => {
    const f = forged(SARA, { role: 'owner', admin: true, isOwner: true });
    await assertFails(updateDoc(D(f, 'payslips/ps-sara'), { netPayable: 1 }));
    await assertFails(updateDoc(D(f, 'user_accounts/u-sara'), { role: 'owner' }));
    await assertFails(updateDoc(D(f, 'signup_requests/r1'), { status: 'approved' }));
  });
  await t('forged claim role:"owner" reads no other person\'s employee record or payslip', async () => {
    const f = forged(SARA, { role: 'owner', admin: true });
    await assertFails(getDoc(D(f, 'employees/e-ali'))); await assertFails(getDocs(collection(f, 'employees')));
    await assertFails(getDoc(D(f, 'payroll_runs/x')));
  });
  await t('a worker whose email is not in the owner/manager lists is never owner (an @groovy.op address that looks like one)', async () => {
    const lookalike = { uid: 'u-fake', email: 'afnan2@groovy.op', claims: { empId: 'e-sara' } };
    await assertFails(updateDoc(D(as(lookalike), 'employees/e-ali'), { basicSalary: 1 }));
    await assertFails(getDoc(D(as(lookalike), 'employees/e-ali')));
    const cased = { uid: 'u-fake2', email: 'Afnan@groovy.op', claims: {} };
    await assertFails(updateDoc(D(as(cased), 'employees/e-ali'), { basicSalary: 1 }));
  });
  await t('control: the empId claim is the ONLY way a sign-up reads its own record when the username link is empty', async () => {
    await assertSucceeds(getDoc(D(as({ uid: 'u-n', email: 'new.person@groovy.op', claims: { empId: 'e-new' } }), 'employees/e-new')));
    await assertFails(getDoc(D(as({ uid: 'u-n', email: 'new.person@groovy.op', claims: {} }), 'employees/e-new')));
  });

  console.log('== user_profiles ==');
  await t('another person\'s profile cannot be edited', async () => assertFails(updateDoc(D(as(SARA), 'user_profiles/u-ali'), { displayName: 'hacked' })));
  await t('own profile still can (unchanged behaviour)', async () => assertSucceeds(updateDoc(D(as(SARA), 'user_profiles/u-sara'), { displayName: 'Sara K' })));
  await t('a profile cannot be created or moved onto another uid', async () => {
    await assertFails(setDoc(D(as(SARA), 'user_profiles/u-zed'), { uid: 'u-zed', username: 'zed' }));
    await assertFails(updateDoc(D(as(SARA), 'user_profiles/u-sara'), { uid: 'u-ali' }));
  });

  console.log('== controls: the legitimate writers still work ==');
  await t('owner updates an employee record', async () => assertSucceeds(updateDoc(D(as(AFNAN), 'employees/e-sara'), { basicSalary: 31000 })));
  await t('owner and Mustafa still write what their rules allow (advance_requests)', async () => {
    await assertSucceeds(setDoc(D(as(AFNAN), 'advance_requests/a1'), { employeeId: 'e-sara', amount: 1000, status: 'pending' }));
    await assertSucceeds(setDoc(D(as(MUSTAFA), 'advance_requests/a2'), { employeeId: 'e-ali', amount: 1000, status: 'pending' }));
  });
  await t('owner reads every employee and payslip', async () => {
    await assertSucceeds(getDocs(collection(as(AFNAN), 'employees'))); await assertSucceeds(getDocs(collection(as(AFNAN), 'payslips')));
  });

  console.log('== KNOWN GAPS (reported, not asserted closed; see docs/auth/rules-matrix.md) ==');
  const gap = async (label, f) => { let r = 'denied'; try { await f(); r = 'ALLOWED'; } catch (e) {} console.log('  gap  ' + label + ': ' + r); };
  await reset();
  await gap('worker READS another person\'s hrm_notifications row (advance / loan text)', () => getDoc(D(as(SARA), 'hrm_notifications/n-ali')));
  await gap('worker EDITS another person\'s hrm_notifications row', () => updateDoc(D(as(SARA), 'hrm_notifications/n-ali'), { readBy: ['x'] }));
  await gap('worker DELETES another person\'s hrm_notifications row', () => deleteDoc(D(as(SARA), 'hrm_notifications/n-ali')));
  await gap('worker WRITES products', () => setDoc(D(as(SARA), 'products/p1'), { name: 'x' }));
  await gap('worker WRITES activity (the audit trail)', () => setDoc(D(as(SARA), 'activity/a1'), { by: 'x', action: 'x' }));
  await gap('worker READS acct_entries (accounts)', () => getDocs(collection(as(SARA), 'acct_entries')));
  await gap('worker READS store_cash_ledger', () => getDocs(collection(as(SARA), 'store_cash_ledger')));

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  await env.cleanup();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
