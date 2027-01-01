/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-employee-private.js: the PROPOSED employee_private rules (docs/auth/split-proposed-rules.md,
   step 1 and step 2) spliced into the CURRENT firestore.rules and run in the Firestore emulator. firestore.rules itself
   is not changed by this. Not a *.test.js on purpose (firebase-tools, emulator, Java; CI installs nothing).
     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-emppriv "node tests/rules-emulator-employee-private.js"
   T_ONLY=<regex> picks cases. All names invented; the demo- project id keeps the emulator offline.
   ───────────────────────────────────────────────────────────────────────── */
const fs = require('fs');
const path = require('path');
const REPO = path.join(__dirname, '..');
const dep = p => require(require.resolve(p, { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) }));
const { initializeTestEnvironment, assertSucceeds, assertFails } = dep('@firebase/rules-unit-testing');
const { doc, setDoc, getDoc, updateDoc, deleteDoc, writeBatch } = dep('firebase/firestore');

const P = u => ({ uid: 'u-' + u, email: u + '@groovy.op', u });
const AFNAN = P('afnan'), AMMAR = P('ammar'), MUSTAFA = P('mustafa'), ARFAT = P('arfat'), UMAIR = P('umair');
const ZOHAIB = P('zohaib'), SARA = P('sara.khan'), OTHER = P('nina.noname');
const QA = { uid: '8TKOO3GKhBb0NSEEK15LFTIAshI2', email: 'claude@groovy.op', u: 'claude' };
const T_ONLY = process.env.T_ONLY ? new RegExp(process.env.T_ONLY, 'i') : null;
let pass = 0, fail = 0;
async function t(name, fn) {
  if (T_ONLY && !T_ONLY.test(name)) return;
  try { await fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + String(e && e.message || e).split('\n')[0]); }
}
const hostOpt = () => ({ host: process.env.FIRESTORE_EMULATOR_HOST ? process.env.FIRESTORE_EMULATOR_HOST.split(':')[0] : '127.0.0.1', port: process.env.FIRESTORE_EMULATOR_HOST ? Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]) : 8080 });

function proposedBlock() {
  const md = fs.readFileSync(path.join(REPO, 'docs/auth/split-proposed-rules.md'), 'utf8');
  const m = /<!-- BEGIN employee_private rules -->\s*```\n([\s\S]*?)```\s*<!-- END employee_private rules -->/.exec(md);
  if (!m) throw new Error('markers not found in split-proposed-rules.md');
  return m[1];
}
function withStep1(rules) {
  const marker = '    // ── Payroll ──\n';
  if (rules.indexOf(marker) < 0) throw new Error('splice marker not found in firestore.rules');
  return rules.replace(marker, proposedBlock() + '\n' + marker);
}
function withStep2(rules) {
  const a = '&& (isOwner() || (!request.resource.data.keys().hasAny(pieceOwnerKeys()) && !empIsMine(request.resource.data)));';
  const b = '&& (isOwner() || !request.resource.data.diff(resource.data).affectedKeys().hasAny(pieceOwnerKeys()))\n        && empSelfOk();';
  if (rules.indexOf(a) < 0 || rules.indexOf(b) < 0) throw new Error('step 2 lines not found in firestore.rules');
  return rules.replace(a, '&& !request.resource.data.keys().hasAny(privKeys()) && (isOwner() || !empIsMine(request.resource.data));')
    .replace(b, '&& !request.resource.data.diff(resource.data).affectedKeys().hasAny(privKeys())\n        && empSelfOk();');
}

(async () => {
  const BASE = fs.readFileSync(path.join(REPO, 'firestore.rules'), 'utf8');
  const mk = async (rules, project) => initializeTestEnvironment({ projectId: project, firestore: Object.assign({ rules }, hostOpt()) });
  const env = await mk(withStep1(BASE), 'demo-emppriv');
  const as = (w, claims) => w === 'anon' ? env.unauthenticatedContext().firestore() : env.authenticatedContext(w.uid, Object.assign({ email: w.email }, claims || {})).firestore();
  const seed = (p, data) => env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), ...p.split('/')), data); });
  const PRIV = { basicSalary: 30000, cnic: '9000000000011', bankAccount: 'FAKE1', advanceBalance: 0, loanBalance: 0, loanMonthlyDeduction: 0 };
  const reset = async () => {
    await env.clearFirestore();
    await seed('employees/e-sara', { name: 'Sara Khan', department: 'Stitching' });                    // sign-up account: no username on the record
    await seed('employees/e-zohaib', { name: 'Zohaib', username: 'zohaib', department: 'Bundling' });   // older login
    await seed('employees/e-mustafa', { name: 'Mustafa', username: 'mustafa' });
    await seed('employees/e-other', { name: 'Bilal', username: 'bilal' });
    for (const id of ['e-sara', 'e-zohaib', 'e-mustafa', 'e-other']) await seed('employee_private/' + id, PRIV);
  };
  await reset();
  const get = (w, id, claims) => getDoc(doc(as(w, claims), 'employee_private', id));

  console.log('read');
  await t('owner reads any private doc', () => assertSucceeds(get(AFNAN, 'e-other')));
  await t('manager (Mustafa) reads any private doc', () => assertSucceeds(get(MUSTAFA, 'e-other')));
  await t('manager (Arfat) reads any private doc', () => assertSucceeds(get(ARFAT, 'e-zohaib')));
  await t('sign-up account reads ITS OWN doc by the empId claim', () => assertSucceeds(get(SARA, 'e-sara', { empId: 'e-sara' })));
  await t('sign-up account cannot read another person\'s doc', () => assertFails(get(SARA, 'e-zohaib', { empId: 'e-sara' })));
  await t('older login reads its own doc through the employee record\'s username', () => assertSucceeds(get(ZOHAIB, 'e-zohaib')));
  await t('older login cannot read someone else\'s doc', () => assertFails(get(ZOHAIB, 'e-other')));
  await t('a signed-in user with no link to any record reads nothing', () => assertFails(get(OTHER, 'e-sara')));
  await t('a wrong empId claim reads nothing', () => assertFails(get(SARA, 'e-zohaib', { empId: 'e-sara' })));
  await t('fulfilment (Umair) is refused', () => assertFails(get(UMAIR, 'e-other')));
  await t('QA is refused (not given isQaRead here)', () => assertFails(get(QA, 'e-other')));
  await t('signed out is refused', () => assertFails(get('anon', 'e-sara')));
  await t('a private doc whose employee doc is missing is not readable by an older login', () => assertFails(get(ZOHAIB, 'e-nope')));
  await t('listing the collection is refused for a worker', () => assertFails(require(require.resolve('firebase/firestore', { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) })).getDocs(require(require.resolve('firebase/firestore', { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) })).collection(as(ZOHAIB), 'employee_private'))));

  console.log('write');
  const upd = (w, id, d, claims) => updateDoc(doc(as(w, claims), 'employee_private', id), d);
  await t('owner updates any private doc', () => assertSucceeds(upd(AFNAN, 'e-other', { basicSalary: 35000 })));
  await t('Mustafa updates another person\'s doc', () => assertSucceeds(upd(MUSTAFA, 'e-other', { loanBalance: 100 })));
  await t('Mustafa cannot update HIS OWN doc', () => assertFails(upd(MUSTAFA, 'e-mustafa', { basicSalary: 99999 })));
  await t('an owner can update the manager\'s doc', () => assertSucceeds(upd(AFNAN, 'e-mustafa', { basicSalary: 90000 })));
  await t('a manager cannot touch referenceIncome (owner-only keys)', () => assertFails(upd(MUSTAFA, 'e-other', { referenceIncome: 1 })));
  await t('an owner can set referenceIncome', () => assertSucceeds(upd(AFNAN, 'e-other', { referenceIncome: 1, referenceIncomeBasis: 'x' })));
  await t('a worker cannot write their own private doc', () => assertFails(upd(ZOHAIB, 'e-zohaib', { basicSalary: 1 })));
  await t('a sign-up account cannot write its own private doc', () => assertFails(upd(SARA, 'e-sara', { basicSalary: 1 }, { empId: 'e-sara' })));
  await t('Fulfilment cannot write', () => assertFails(upd(UMAIR, 'e-other', { basicSalary: 1 })));
  await t('QA cannot write', () => assertFails(upd(QA, 'e-other', { basicSalary: 1 })));
  await t('QA cannot write a private doc even with an employee detail edit log entry (the one QA exception is the employees record itself)', async () => {
    const db = as(QA), b = writeBatch(db);
    b.set(doc(db, 'activity', 'qa-priv-0000001'), { u: 'claude', action: 'x', detail: 'x', ts: 1, date: '2027-01-01' });
    b.update(doc(db, 'employee_private', 'e-other'), { basicSalary: 1, qaEditLog: 'qa-priv-0000001' });
    await assertFails(b.commit());
  });
  await t('a public key (name) cannot be put into a private doc', () => assertFails(upd(AFNAN, 'e-other', { name: 'x' })));
  await t('owner creates a private doc', () => assertSucceeds(setDoc(doc(as(AFNAN), 'employee_private', 'e-new'), { basicSalary: 1 })));
  await t('owner creates employee + private doc in ONE batch (getAfter)', async () => {
    const db = as(AFNAN), b = writeBatch(db);
    b.set(doc(db, 'employees', 'e-batch'), { name: 'Batch Person', username: 'batchy' });
    b.set(doc(db, 'employee_private', 'e-batch'), { basicSalary: 1, cnic: '9000000000999' });
    await assertSucceeds(b.commit());
  });
  await t('Mustafa creates another person\'s private doc', () => assertSucceeds(setDoc(doc(as(MUSTAFA), 'employee_private', 'e-new2'), { basicSalary: 1 })));
  await t('Mustafa cannot create a private doc for his OWN new record in one batch', async () => {
    const db = as(MUSTAFA), b = writeBatch(db);
    b.set(doc(db, 'employees', 'e-mine'), { name: 'M', username: 'mustafa' });
    b.set(doc(db, 'employee_private', 'e-mine'), { basicSalary: 1 });
    await assertFails(b.commit());
  });
  await t('a manager cannot create a private doc carrying referenceIncome', () => assertFails(setDoc(doc(as(MUSTAFA), 'employee_private', 'e-new3'), { referenceIncome: 5 })));
  await t('delete: owner yes', () => assertSucceeds(deleteDoc(doc(as(AFNAN), 'employee_private', 'e-new'))));
  await t('delete: manager no', () => assertFails(deleteDoc(doc(as(MUSTAFA), 'employee_private', 'e-other'))));
  await t('migration + audit keys are allowed', () => assertSucceeds(upd(AFNAN, 'e-other', { migration: { from: 'employees' }, updatedAt: 1, updatedBy: 'afnan' })));
  await t('step 1 leaves the old behaviour of employees alone (an owner can still write basicSalary there)', () => assertSucceeds(updateDoc(doc(as(AFNAN), 'employees', 'e-other'), { basicSalary: 1 })));

  console.log('step 2 (employees refuses the private keys)');
  await env.cleanup();
  const env2 = await mk(withStep2(withStep1(BASE)), 'demo-emppriv2');
  const as2 = (w, claims) => env2.authenticatedContext(w.uid, Object.assign({ email: w.email }, claims || {})).firestore();
  await env2.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), 'employees', 'e-other'), { name: 'Bilal', username: 'bilal' }); });
  await t('owner cannot write basicSalary to employees any more', () => assertFails(updateDoc(doc(as2(AFNAN), 'employees', 'e-other'), { basicSalary: 5 })));
  await t('owner cannot write cnic to employees any more', () => assertFails(updateDoc(doc(as2(AFNAN), 'employees', 'e-other'), { cnic: '1' })));
  await t('owner cannot create an employee carrying bankAccount', () => assertFails(setDoc(doc(as2(AFNAN), 'employees', 'e-x'), { name: 'X', username: 'x', bankAccount: 'a' })));
  await t('owner can still edit a public field', () => assertSucceeds(updateDoc(doc(as2(AFNAN), 'employees', 'e-other'), { department: 'Cutting' })));
  await t('Mustafa can still edit a public field of another record', () => assertSucceeds(updateDoc(doc(as2(MUSTAFA), 'employees', 'e-other'), { designation: 'Packer' })));
  await t('private docs still work under step 2', () => assertSucceeds(setDoc(doc(as2(AFNAN), 'employee_private', 'e-other'), { basicSalary: 7 })));
  await env2.cleanup();

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
