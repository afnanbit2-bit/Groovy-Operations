/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-employees.js: 17 Dec 2026. READ of `employees` and `payslips` is no longer "any signed-in user".
   Allowed: QA (read-only, unchanged), owners and managers (isOM, who read payroll_runs), and a person reading THEIR OWN
   record (employees: username equals the email local part, or the doc id equals the empId claim; payslips: employeeId
   equals the empId claim, or that employee record's username is the caller's). The fulfilment account stays refused.
   Writes are not touched here (rules-emulator-employees-hardening.js and rules-emulator-hrm.js cover them).

   Not a *.test.js on purpose (firebase-tools, emulator, Java; CI installs nothing). Run by hand:
     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-empread "node tests/rules-emulator-employees.js"
   RULES_FILE=<path> tests another ruleset (against origin/main's rules every case tagged NEW in its name must FAIL);
   T_ONLY=<regex>. All names invented; demo- project id keeps the emulator offline.
   Checks the rules FILE, not what the Firebase Console has published.
   ───────────────────────────────────────────────────────────────────────── */
const fs = require('fs');
const path = require('path');
const REPO = path.join(__dirname, '..');
const dep = p => require(require.resolve(p, { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) }));
const { initializeTestEnvironment, assertSucceeds, assertFails } = dep('@firebase/rules-unit-testing');
const { doc, setDoc, getDoc, getDocs, collection, query, where, updateDoc, writeBatch } = dep('firebase/firestore');

const P = u => ({ uid: 'u-' + u, email: u + '@groovy.op', u });
const AFNAN = P('afnan'), AMMAR = P('ammar'), MUSTAFA = P('mustafa'), ARFAT = P('arfat'), UMAIR = P('umair');
const ZOHAIB = P('zohaib'), RAEES = P('raees'), UZAIB = P('uzaib'), FAIZAN = P('faizan');
const SARA = P('sara.khan'), ALI = P('ali.raza'), NOUSER = P('nina.noname');
const QA = { uid: '8TKOO3GKhBb0NSEEK15LFTIAshI2', email: 'claude@groovy.op', u: 'claude' };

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
  const env = await initializeTestEnvironment({ projectId: process.env.EMU_PROJECT || 'demo-empread', firestore: Object.assign({ rules: RULES }, hostOpt()) });
  // claims: sign-up accounts carry {role, empId, k40}; the seven existing logins carry none
  const as = (w, claims) => w === 'anon' ? env.unauthenticatedContext().firestore() : env.authenticatedContext(w.uid, Object.assign({ email: w.email }, claims || {})).firestore();
  const asNoEmail = (uid, claims) => env.authenticatedContext(uid, claims || {}).firestore();
  const seed = (p, data) => env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), ...p.split('/')), data); });
  const reset = () => env.clearFirestore();
  const lbl = w => w === 'anon' ? 'signed-out' : w.u;

  // employee docs: e-sara (a sign-up account, username NOT set on the record), e-ali (sign-up, username set),
  // e-zohaib / e-raees / e-mustafa (existing logins, username set), e-other (no login at all)
  const EMPS = {
    'e-sara': { name: 'Sara Khan', department: 'Stitching', basicSalary: 30000, cnic: '3520211111111', bankAccount: 'PK00X1', phone: '0300111' },
    'e-ali': { name: 'Ali Raza', username: 'ali.raza', department: 'Cutting', basicSalary: 41000, cnic: '3520222222222' },
    'e-zohaib': { name: 'Zohaib', username: 'zohaib', department: 'Bundling', basicSalary: 38000, cnic: '3520233333333' },
    'e-raees': { name: 'Raees', username: 'raees', department: 'Store', basicSalary: 52000 },
    'e-mustafa': { name: 'Mustafa', username: 'mustafa', department: 'Ops', basicSalary: 90000 },
    'e-umair': { name: 'Umair', username: 'umair', department: 'Warehouse', basicSalary: 60000 },
    'e-other': { name: 'Bilal Sheikh', username: 'bilal', department: 'Stitching', basicSalary: 33000, cnic: '3520244444444' }
  };
  const SLIPS = {
    'ps-sara': { employeeId: 'e-sara', employeeName: 'Sara Khan', status: 'paid', netPayable: 29000, grossSalary: 30000 },
    'ps-ali': { employeeId: 'e-ali', employeeName: 'Ali Raza', status: 'paid', netPayable: 40000, grossSalary: 41000 },
    'ps-zohaib': { employeeId: 'e-zohaib', employeeName: 'Zohaib', status: 'draft', netPayable: 37000, grossSalary: 38000 },
    'ps-other': { employeeId: 'e-other', employeeName: 'Bilal Sheikh', status: 'paid', netPayable: 32000, grossSalary: 33000 },
    'ps-umair': { employeeId: 'e-umair', employeeName: 'Umair', status: 'paid', netPayable: 59000, grossSalary: 60000 },
    'ps-legacy': { employeeName: 'No Id Person', status: 'paid', netPayable: 1, grossSalary: 1 }
  };
  const seedAll = async () => {
    await reset();
    for (const k of Object.keys(EMPS)) await seed('employees/' + k, EMPS[k]);
    for (const k of Object.keys(SLIPS)) await seed('payslips/' + k, SLIPS[k]);
  };
  const SARA_C = { role: 'worker', empId: 'e-sara', k40: '7' };   // sign-up account: claim link only
  const ALI_C = { role: 'viewer', empId: 'e-ali', k40: '8' };     // sign-up account: claim link AND username

  console.log('employees: owners and managers read every record');
  for (const w of [AFNAN, AMMAR, MUSTAFA, ARFAT]) {
    await t(lbl(w) + ' lists the whole collection', async () => { await seedAll(); const s = await assertSucceeds(getDocs(collection(as(w), 'employees'))); if (s.size !== 7) throw new Error('got ' + s.size); });
    await t(lbl(w) + ' gets a record by id', async () => { await seedAll(); await assertSucceeds(getDoc(doc(as(w), 'employees', 'e-other'))); });
  }

  console.log('employees: an existing login (no claims) reads only its own');
  await t('zohaib gets his own record by id', async () => { await seedAll(); await assertSucceeds(getDoc(doc(as(ZOHAIB), 'employees', 'e-zohaib'))); });
  await t('zohaib queries his own record by username', async () => { await seedAll(); const s = await assertSucceeds(getDocs(query(collection(as(ZOHAIB), 'employees'), where('username', '==', 'zohaib')))); if (s.size !== 1) throw new Error('got ' + s.size); });
  await t('NEW zohaib cannot get another person\'s record', async () => { await seedAll(); await assertFails(getDoc(doc(as(ZOHAIB), 'employees', 'e-other'))); });
  await t('NEW zohaib cannot list the whole collection', async () => { await seedAll(); await assertFails(getDocs(collection(as(ZOHAIB), 'employees'))); });
  await t('NEW zohaib cannot query another username', async () => { await seedAll(); await assertFails(getDocs(query(collection(as(ZOHAIB), 'employees'), where('username', '==', 'bilal')))); });
  await t('NEW zohaib cannot query a department', async () => { await seedAll(); await assertFails(getDocs(query(collection(as(ZOHAIB), 'employees'), where('department', '==', 'Stitching')))); });
  await t('raees (store) reads own, not others', async () => { await seedAll(); await assertSucceeds(getDoc(doc(as(RAEES), 'employees', 'e-raees'))); await assertFails(getDoc(doc(as(RAEES), 'employees', 'e-zohaib'))); });
  for (const w of [UZAIB, FAIZAN])
    await t('NEW ' + lbl(w) + ' (no record of his own here) reads nobody', async () => { await seedAll(); await assertFails(getDocs(collection(as(w), 'employees'))); await assertFails(getDoc(doc(as(w), 'employees', 'e-other'))); });
  await t('a username with a capital letter in the record still matches (lower-cased, trimmed)', async () => { await seedAll(); await seed('employees/e-caps', { name: 'Z', username: ' Zohaib ' }); await assertSucceeds(getDoc(doc(as(ZOHAIB), 'employees', 'e-caps'))); });
  await t('a record with no username and no claim is nobody\'s own', async () => { await seedAll(); await assertFails(getDoc(doc(as(ZOHAIB), 'employees', 'e-sara'))); });
  await t('a non-string username is nobody\'s own (no evaluation leak)', async () => { await seedAll(); await seed('employees/e-num', { name: 'N', username: 5 }); await assertFails(getDoc(doc(as(ZOHAIB), 'employees', 'e-num'))); });

  console.log('employees: a sign-up account (claims, email <username>@groovy.op, not in USER_DEFS)');
  await t('sara gets her record by id through the empId claim (the record has no username)', async () => { await seedAll(); await assertSucceeds(getDoc(doc(as(SARA, SARA_C), 'employees', 'e-sara'))); });
  await t('NEW sara cannot get another record', async () => { await seedAll(); await assertFails(getDoc(doc(as(SARA, SARA_C), 'employees', 'e-ali'))); await assertFails(getDoc(doc(as(SARA, SARA_C), 'employees', 'e-other'))); });
  await t('NEW sara cannot list the collection', async () => { await seedAll(); await assertFails(getDocs(collection(as(SARA, SARA_C), 'employees'))); });
  await t('ali (claim AND username) reads his own by id and by username query', async () => {
    await seedAll();
    await assertSucceeds(getDoc(doc(as(ALI, ALI_C), 'employees', 'e-ali')));
    await assertSucceeds(getDocs(query(collection(as(ALI, ALI_C), 'employees'), where('username', '==', 'ali.raza'))));
  });
  await t('the rule trusts the empId claim (set only by signup-activate, Admin SDK): a token carrying it reads that record', async () => {
    await seedAll(); await assertSucceeds(getDoc(doc(as(SARA, { empId: 'e-other' }), 'employees', 'e-other')));
  });
  await t('NEW a sign-up account whose claim is a different record cannot read its own username-less record', async () => { await seedAll(); await assertFails(getDoc(doc(as(SARA, { role: 'worker', empId: 'e-ali' }), 'employees', 'e-sara'))); });
  await t('NEW an account with neither claim nor a matching username reads nothing', async () => { await seedAll(); await assertFails(getDoc(doc(as(NOUSER), 'employees', 'e-sara'))); await assertFails(getDocs(collection(as(NOUSER), 'employees'))); });
  await t('NEW a token with no email claim and no empId claim reads nothing (passkey sign-in; see report)', async () => { await seedAll(); await assertFails(getDoc(doc(asNoEmail('u-zohaib'), 'employees', 'e-zohaib'))); });
  await t('a token with no email but the empId claim reads the matching record', async () => { await seedAll(); await assertSucceeds(getDoc(doc(asNoEmail('u-sara', SARA_C), 'employees', 'e-sara'))); });

  console.log('employees: QA, fulfilment, signed-out');
  await t('QA reads one record and lists the collection (unchanged)', async () => { await seedAll(); await assertSucceeds(getDoc(doc(as(QA), 'employees', 'e-other'))); const s = await assertSucceeds(getDocs(collection(as(QA), 'employees'))); if (s.size !== 7) throw new Error('got ' + s.size); });
  await t('QA still cannot write: a plain update (no audit row) is refused; a create is refused (the logged detail edit is the one exception, see tests/rules-emulator-qa-employee-edit.js)', async () => { await seedAll(); await assertFails(updateDoc(doc(as(QA), 'employees', 'e-other'), { name: 'x' })); await assertFails(setDoc(doc(as(QA), 'employees', 'e-new'), { name: 'x', username: 'new.one' })); });
  await t('QA reads a record after its logged detail edit (the audit row and the edit in one batch)', async () => {
    await seedAll(); const db = as(QA), b = writeBatch(db);
    b.set(doc(db, 'activity', 'qa-emp-read-0001'), { u: 'claude', action: 'Employee details changed', detail: 'x', ts: 1, date: '2027-01-01' });
    b.update(doc(db, 'employees', 'e-other'), { designation: 'Lead', qaEditLog: 'qa-emp-read-0001' });
    await assertSucceeds(b.commit()); await assertSucceeds(getDoc(doc(db, 'employees', 'e-other')));
  });
  await t('umair (fulfilment) is refused even his own record (unchanged since Phase D)', async () => { await seedAll(); await assertFails(getDoc(doc(as(UMAIR), 'employees', 'e-umair'))); await assertFails(getDocs(collection(as(UMAIR), 'employees'))); });
  await t('NEW a sign-up account does not inherit umair\'s refusal (different email)', async () => { await seedAll(); await assertSucceeds(getDoc(doc(as(P('umair.ahmed'), { empId: 'e-umair' }), 'employees', 'e-umair'))); });
  await t('signed-out reads nothing', async () => { await seedAll(); await assertFails(getDoc(doc(as('anon'), 'employees', 'e-sara'))); await assertFails(getDocs(collection(as('anon'), 'employees'))); });

  console.log('payslips: owners and managers read every slip');
  for (const w of [AFNAN, AMMAR, MUSTAFA, ARFAT]) {
    await t(lbl(w) + ' lists every payslip', async () => { await seedAll(); const s = await assertSucceeds(getDocs(collection(as(w), 'payslips'))); if (s.size !== 6) throw new Error('got ' + s.size); });
    await t(lbl(w) + ' gets a slip with no employeeId', async () => { await seedAll(); await assertSucceeds(getDoc(doc(as(w), 'payslips', 'ps-legacy'))); });
  }
  await t('owners and managers read payroll_runs too (the mirrored helper): same four people', async () => {
    await seedAll(); await seed('payroll_runs/r1', { month: '2026-11' });
    for (const w of [AFNAN, AMMAR, MUSTAFA, ARFAT]) await assertSucceeds(getDoc(doc(as(w), 'payroll_runs', 'r1')));
    await assertFails(getDoc(doc(as(ZOHAIB), 'payroll_runs', 'r1')));
  });

  console.log('payslips: an existing login (no claims) reads only its own slips');
  await t('zohaib gets his own slip by id', async () => { await seedAll(); await assertSucceeds(getDoc(doc(as(ZOHAIB), 'payslips', 'ps-zohaib'))); });
  await t('zohaib queries his own slips by employeeId', async () => { await seedAll(); const s = await assertSucceeds(getDocs(query(collection(as(ZOHAIB), 'payslips'), where('employeeId', '==', 'e-zohaib')))); if (s.size !== 1) throw new Error('got ' + s.size); });
  await t('NEW zohaib cannot get another person\'s slip', async () => { await seedAll(); await assertFails(getDoc(doc(as(ZOHAIB), 'payslips', 'ps-other'))); await assertFails(getDoc(doc(as(ZOHAIB), 'payslips', 'ps-sara'))); });
  await t('NEW zohaib cannot list every slip', async () => { await seedAll(); await assertFails(getDocs(collection(as(ZOHAIB), 'payslips'))); });
  await t('NEW zohaib cannot query another person\'s slips', async () => { await seedAll(); await assertFails(getDocs(query(collection(as(ZOHAIB), 'payslips'), where('employeeId', '==', 'e-other')))); });
  await t('NEW zohaib cannot list all PAID slips either (the app\'s old status query)', async () => { await seedAll(); await assertFails(getDocs(query(collection(as(ZOHAIB), 'payslips'), where('status', '==', 'paid')))); });
  await t('NEW zohaib cannot read a slip with no employeeId', async () => { await seedAll(); await assertFails(getDoc(doc(as(ZOHAIB), 'payslips', 'ps-legacy'))); });
  await t('NEW a slip whose employee record is missing is unreadable to a login without the claim (get() errors, deny)', async () => { await seedAll(); await seed('payslips/ps-ghost', { employeeId: 'e-gone', status: 'paid' }); await assertFails(getDoc(doc(as(ZOHAIB), 'payslips', 'ps-ghost'))); });

  console.log('payslips: a sign-up account');
  await t('sara gets her own slip by id and queries by employeeId (claim link; record has no username)', async () => {
    await seedAll();
    await assertSucceeds(getDoc(doc(as(SARA, SARA_C), 'payslips', 'ps-sara')));
    const s = await assertSucceeds(getDocs(query(collection(as(SARA, SARA_C), 'payslips'), where('employeeId', '==', 'e-sara')))); if (s.size !== 1) throw new Error('got ' + s.size);
  });
  await t('NEW sara cannot read ali\'s slip, list all, or query his id', async () => {
    await seedAll();
    await assertFails(getDoc(doc(as(SARA, SARA_C), 'payslips', 'ps-ali')));
    await assertFails(getDocs(collection(as(SARA, SARA_C), 'payslips')));
    await assertFails(getDocs(query(collection(as(SARA, SARA_C), 'payslips'), where('employeeId', '==', 'e-ali'))));
  });
  await t('ali (username link as well) reads his own slip', async () => { await seedAll(); await assertSucceeds(getDoc(doc(as(ALI, ALI_C), 'payslips', 'ps-ali'))); await assertSucceeds(getDoc(doc(as(ALI), 'payslips', 'ps-ali'))); });
  await t('NEW an account with no link reads no slip', async () => { await seedAll(); await assertFails(getDoc(doc(as(NOUSER), 'payslips', 'ps-sara'))); });

  console.log('payslips: QA, fulfilment, signed-out, writes');
  await t('QA reads one slip and lists them (unchanged)', async () => { await seedAll(); await assertSucceeds(getDoc(doc(as(QA), 'payslips', 'ps-other'))); const s = await assertSucceeds(getDocs(collection(as(QA), 'payslips'))); if (s.size !== 6) throw new Error('got ' + s.size); });
  await t('umair (fulfilment) is refused his own slip (unchanged since Phase D)', async () => { await seedAll(); await assertFails(getDoc(doc(as(UMAIR), 'payslips', 'ps-umair'))); await assertFails(getDocs(collection(as(UMAIR), 'payslips'))); });
  await t('signed-out reads nothing', async () => { await seedAll(); await assertFails(getDoc(doc(as('anon'), 'payslips', 'ps-sara'))); await assertFails(getDocs(collection(as('anon'), 'payslips'))); });
  await t('a worker still cannot write his own slip or record (writes untouched)', async () => {
    await seedAll();
    await assertFails(updateDoc(doc(as(ZOHAIB), 'payslips', 'ps-zohaib'), { netPayable: 99999 }));
    await assertFails(updateDoc(doc(as(ZOHAIB), 'employees', 'e-zohaib'), { basicSalary: 99999 }));
  });
  await t('owners and Mustafa still write payslips as before', async () => {
    await seedAll();
    await assertSucceeds(updateDoc(doc(as(AFNAN), 'payslips', 'ps-zohaib'), { note: 'x' }));
    await assertSucceeds(updateDoc(doc(as(MUSTAFA), 'payslips', 'ps-zohaib'), { note: 'y' }));
    await assertFails(updateDoc(doc(as(ARFAT), 'payslips', 'ps-zohaib'), { note: 'z' }));
  });

  console.log('the staff directory (non-sensitive mirror) is untouched');
  await t('owners, Mustafa and Umair still read staff_directory; a worker still does not', async () => {
    await seedAll(); await seed('staff_directory/e-other', { employeeId: 'e-other', name: 'Bilal Sheikh' });
    for (const w of [AFNAN, MUSTAFA, UMAIR]) await assertSucceeds(getDoc(doc(as(w), 'staff_directory', 'e-other')));
    await assertFails(getDoc(doc(as(ZOHAIB), 'staff_directory', 'e-other')));
  });

  await env.cleanup();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
