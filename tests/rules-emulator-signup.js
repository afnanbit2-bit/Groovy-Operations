/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-signup.js: Employee sign-up (Dec 2026): the signup_requests and user_accounts rules, in the REAL Firestore emulator.

   signup_requests: no client reads or writes it (Admin SDK only). user_accounts/{uid}: a signed-in person reads their own doc (owners and Mustafa also read, portal Login column); only an owner can switch fingerprintAllowed.
   signup_throttle and signup_usernames have no match block: denied to everyone.

   Not a *.test.js on purpose (needs firebase-tools, the emulator and Java; CI installs nothing). Run by hand whenever those rules change:

     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-signup "node tests/rules-emulator-signup.js"

   The demo- project id keeps the emulator offline. All names are invented. This checks the rules FILE; what the Firebase Console has published is a separate question.
   ───────────────────────────────────────────────────────────────────────── */
const fs = require('fs');
const path = require('path');
const REPO = path.join(__dirname, '..');
const dep = p => require(require.resolve(p, { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) }));
const { initializeTestEnvironment, assertSucceeds, assertFails } = dep('@firebase/rules-unit-testing');
const { doc, setDoc, getDoc, getDocs, deleteDoc, updateDoc, collection, query, where, addDoc } = dep('firebase/firestore');

const P = u => ({ uid: 'u-' + u, email: u + '@groovy.op', u });
const AFNAN = P('afnan'), AMMAR = P('ammar'), MUSTAFA = P('mustafa'), WORKER = P('sara.khan'), OTHER = P('ali.raza');
const QA = { uid: '8TKOO3GKhBb0NSEEK15LFTIAshI2', email: 'claude@groovy.op', u: 'claude' };

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + String(e && e.message || e).split('\n')[0]); }
}
const hostOpt = () => ({ host: process.env.FIRESTORE_EMULATOR_HOST ? process.env.FIRESTORE_EMULATOR_HOST.split(':')[0] : '127.0.0.1', port: process.env.FIRESTORE_EMULATOR_HOST ? Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]) : 8080 });

(async () => {
  const RULES = fs.readFileSync(process.env.RULES_FILE || path.join(REPO, 'firestore.rules'), 'utf8');
  const env = await initializeTestEnvironment({ projectId: process.env.EMU_PROJECT || 'demo-signup', firestore: Object.assign({ rules: RULES }, hostOpt()) });
  const as = w => w === 'anon' ? env.unauthenticatedContext().firestore() : env.authenticatedContext(w.uid, { email: w.email }).firestore();
  const seed = (p, data) => env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), ...p.split('/')), data); });
  const reset = () => env.clearFirestore();
  const REQ = { name: 'Sara Khan', machineId: '7', cnicLast6: '345678', mobile: '03001234567', status: 'pending', createdAt: 1 };
  const ACCT = { username: 'sara.khan', role: 'worker', employeeId: 'E1', k40Id: '7', createdAt: 1, createdFrom: 'signup:r1', fingerprintAllowed: false, payBlockedUntil: null, status: 'active' };
  const everyone = [AFNAN, AMMAR, MUSTAFA, WORKER, QA, 'anon'];
  const label = w => w === 'anon' ? 'signed-out' : w.u;

  console.log('signup_requests: nobody, owners and QA included');
  for (const w of everyone) {
    await t(label(w) + ' cannot read one', async () => { await reset(); await seed('signup_requests/r1', REQ); await assertFails(getDoc(doc(as(w), 'signup_requests', 'r1'))); });
    await t(label(w) + ' cannot list them', async () => { await reset(); await seed('signup_requests/r1', REQ); await assertFails(getDocs(collection(as(w), 'signup_requests'))); });
    await t(label(w) + ' cannot create one', async () => { await reset(); await assertFails(setDoc(doc(as(w), 'signup_requests', 'r2'), REQ)); });
    await t(label(w) + ' cannot update one', async () => { await reset(); await seed('signup_requests/r1', REQ); await assertFails(updateDoc(doc(as(w), 'signup_requests', 'r1'), { status: 'approved' })); });
    await t(label(w) + ' cannot delete one', async () => { await reset(); await seed('signup_requests/r1', REQ); await assertFails(deleteDoc(doc(as(w), 'signup_requests', 'r1'))); });
  }

  console.log('user_accounts: own read only, no writes');
  await t('a person reads their own doc', async () => { await reset(); await seed('user_accounts/' + WORKER.uid, ACCT); await assertSucceeds(getDoc(doc(as(WORKER), 'user_accounts', WORKER.uid))); });
  await t('a person cannot read another person\'s doc', async () => { await reset(); await seed('user_accounts/' + WORKER.uid, ACCT); await assertFails(getDoc(doc(as(OTHER), 'user_accounts', WORKER.uid))); });
  // Portal Phase 6 (decided 18 Dec 2026): owners and Mustafa read the Login column; Arfat (manager, not Mustafa) does not.
  for (const w of [AFNAN, AMMAR, MUSTAFA])
    await t(label(w) + ' (owner / Mustafa) can read someone else\'s doc (the portal Login column)', async () => { await reset(); await seed('user_accounts/' + WORKER.uid, ACCT); await assertSucceeds(getDoc(doc(as(w), 'user_accounts', WORKER.uid))); });
  await t('arfat (manager, not Mustafa) cannot read someone else\'s doc', async () => { await reset(); await seed('user_accounts/' + WORKER.uid, ACCT); await assertFails(getDoc(doc(as(P('arfat')), 'user_accounts', WORKER.uid))); });
  await t('signed-out cannot read', async () => { await reset(); await seed('user_accounts/' + WORKER.uid, ACCT); await assertFails(getDoc(doc(as('anon'), 'user_accounts', WORKER.uid))); });
  await t('nobody can list the collection', async () => { await reset(); await seed('user_accounts/' + WORKER.uid, ACCT); await assertFails(getDocs(collection(as(WORKER), 'user_accounts'))); });
  await t('a person querying for their own username is still refused (no list)', async () => { await reset(); await seed('user_accounts/' + WORKER.uid, ACCT); await assertFails(getDocs(query(collection(as(WORKER), 'user_accounts'), where('username', '==', 'sara.khan')))); });
  await t('QA may read (every read rule admits QA, the QA read guard)', async () => { await reset(); await seed('user_accounts/' + WORKER.uid, ACCT); await assertSucceeds(getDoc(doc(as(QA), 'user_accounts', WORKER.uid))); });
  for (const w of everyone) {
    await t(label(w) + ' cannot create one', async () => { await reset(); await assertFails(setDoc(doc(as(w), 'user_accounts', w === 'anon' ? 'x' : w.uid), ACCT)); });
    await t(label(w) + ' cannot update one', async () => { await reset(); await seed('user_accounts/' + WORKER.uid, ACCT); await assertFails(updateDoc(doc(as(w), 'user_accounts', WORKER.uid), { role: 'owner' })); });
    await t(label(w) + ' cannot delete one', async () => { await reset(); await seed('user_accounts/' + WORKER.uid, ACCT); await assertFails(deleteDoc(doc(as(w), 'user_accounts', WORKER.uid))); });
  }
  await t('the person cannot raise their own role or flip the fingerprint flag', async () => {
    await reset(); await seed('user_accounts/' + WORKER.uid, ACCT);
    await assertFails(updateDoc(doc(as(WORKER), 'user_accounts', WORKER.uid), { role: 'manager' }));
    await assertFails(updateDoc(doc(as(WORKER), 'user_accounts', WORKER.uid), { fingerprintAllowed: true }));
    await assertFails(updateDoc(doc(as(WORKER), 'user_accounts', WORKER.uid), { payBlockedUntil: null }));
  });

  console.log('the server-only helper collections have no match block');
  for (const c of ['signup_throttle', 'signup_usernames'])
    for (const w of everyone) {
      await t(label(w) + ' cannot read ' + c, async () => { await reset(); await seed(c + '/k1', { count: 1 }); await assertFails(getDoc(doc(as(w), c, 'k1'))); });
      await t(label(w) + ' cannot write ' + c, async () => { await reset(); await assertFails(setDoc(doc(as(w), c, 'k2'), { count: 1 })); });
    }

  console.log('nothing else moved');
  await t('an ordinary signed-in read of user_profiles still works', async () => { await reset(); await seed('user_profiles/' + WORKER.uid, { uid: WORKER.uid, username: 'sara.khan' }); await assertSucceeds(getDoc(doc(as(OTHER), 'user_profiles', WORKER.uid))); });

  await env.cleanup();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
