/* rules-emulator-leave-self.js: a worker sends their OWN leave request (pending only), HR decides it, in the REAL Firestore emulator.
   Run (RULES_FILE = the candidate or any ruleset, default firestore.rules):
     RULES_FILE=<file> EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-leave-self "node tests/rules-emulator-leave-self.js"
   The worker's document is the shape the portal sends (hrm-portal/src/logic/leave.ts buildSelf): the app's hleaveBuild document with requestedBy = the person and onBehalf = false.
   Decisions are built by the app's own hleaveDecideBuild (js/hrm-leave.js). All names invented. */
const fs = require('fs'), path = require('path');
const dep = p => require(require.resolve(p, { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) }));
const { initializeTestEnvironment, assertSucceeds, assertFails } = dep('@firebase/rules-unit-testing');
const { doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, collection, query, where } = dep('firebase/firestore');
const HL = require('../js/hrm-leave.js');
const P = u => ({ uid: 'u-' + u, email: u + '@groovy.op', u });
const AFNAN = P('afnan'), AMMAR = P('ammar'), MUSTAFA = P('mustafa'), ARFAT = P('arfat'), W1 = P('emp-a'), W2 = P('emp-b'), STRANGER = P('no-record');
const QA = { uid: '8TKOO3GKhBb0NSEEK15LFTIAshI2', email: 'claude@groovy.op', u: 'claude' };
let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + String(e && e.message || e).split('\n')[0]); } }
const H = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
(async () => {
  const env = await initializeTestEnvironment({ projectId: process.env.EMU_PROJECT || 'demo-leave-self', firestore: { rules: fs.readFileSync(process.env.RULES_FILE || path.join(__dirname, '..', 'firestore.rules'), 'utf8'), host: H[0], port: Number(H[1]) } });
  const as = w => w === 'anon' ? env.unauthenticatedContext().firestore() : env.authenticatedContext(w.uid, { email: w.email }).firestore();
  const seed = (p, d) => env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), ...p.split('/')), d); });
  const ref = (w, id) => doc(as(w), 'leave_requests', id);
  const EMP = { e1: ['Worker One', 'emp-a'], e2: ['Worker Two', 'emp-b'], e3: ['Manager', 'mustafa'], e4: ['Second Manager', 'arfat'], e5: ['Test login', 'claude'] };
  const reset = async () => { await env.clearFirestore(); for (const id of Object.keys(EMP)) await seed('employees/' + id, { name: EMP[id][0], username: EMP[id][1], status: 'active' }); };
  const POL = HL.hleavePolicy({ leaveActive: true, leaveFrom: '2026-01-01', leaveDaysAnnual: 14, leaveDaysCasual: 10, leaveDaysSick: 8 });
  // what the portal form sends (hleaveBuild itself refuses anyone but HR, so it is built as HR and turned into the person's own)
  const REQ = (o, id) => {
    const e = id || 'e1';
    const b = HL.hleaveBuild({ _id: e, name: EMP[e][0], username: EMP[e][1] }, { type: 'casual', from: '2026-12-15', to: '2026-12-16', halfDay: false, reason: 'A family wedding' }, 'mustafa', 'Manager', Date.now(), { policy: POL, requests: [] });
    if (!b.data) throw new Error('test setup: ' + JSON.stringify(b));
    return Object.assign({}, b.data, { requestedBy: EMP[e][1], requestedByName: EMP[e][0], onBehalf: false }, o || {});
  };

  console.log('worker create');
  await reset();
  await t('a worker sends their own pending request', () => assertSucceeds(setDoc(ref(W1, 'r1'), REQ())));
  await t('a half day', () => assertSucceeds(setDoc(ref(W1, 'r2'), REQ({ from: '2026-12-17', to: '2026-12-17', dates: ['2026-12-17'], halfDay: true, days: 0.5 }))));
  await t('sick leave', () => assertSucceeds(setDoc(ref(W1, 'r3'), REQ({ type: 'sick' }))));
  await t('Arfat (not an approver) sends their own', () => assertSucceeds(setDoc(ref(ARFAT, 'r4'), REQ(null, 'e4'))));
  await t('the worker reads it back', () => assertSucceeds(getDoc(ref(W1, 'r1'))));
  await t('the worker lists their own', () => assertSucceeds(getDocs(query(collection(as(W1), 'leave_requests'), where('employeeUsername', '==', 'emp-a')))));
  await t('another worker cannot read it', () => assertFails(getDoc(ref(W2, 'r1'))));

  console.log('worker create, refused');
  let n = 0;
  const bad = (name, o, who, id) => t(name, () => assertFails(setDoc(ref(who || W1, 'b' + (++n)), REQ(o, id))));
  await bad('for someone else (their whole document)', null, W1, 'e2');
  await bad('someone else\'s employeeId with my username', { employeeId: 'e2' });
  await bad('my employeeId with someone else\'s username', { employeeUsername: 'emp-b' });
  await bad('an employee that does not exist', { employeeId: 'ghost' });
  await bad('requestedBy another login', { requestedBy: 'mustafa' });
  await bad('marked as entered on behalf', { onBehalf: true });
  for (const s of ['approved', 'rejected', 'cancelled']) await bad('status ' + s, { status: s });
  await bad('decidedBy filled in', { decidedBy: 'mustafa' });
  await bad('decidedByName filled in', { decidedByName: 'Manager' });
  await bad('decidedAt filled in', { decidedAt: Date.now() });
  await bad('an HR note filled in', { note: 'Approved by HR' });
  await bad('approved, with every decision field', { status: 'approved', decidedBy: 'mustafa', decidedByName: 'Manager', decidedAt: Date.now() });
  await bad('extra field approver', { approver: 'mustafa' });
  await bad('extra field balance', { balance: 30 });
  await bad('rev 2', { rev: 2 });
  await bad('a made-up history', { edits: [{ status: 'pending' }] });
  await bad('a type GRVY does not have (unpaid)', { type: 'unpaid' });
  await bad('days not matching the dates', { days: 9 });
  await bad('no real reason', { reason: '       ' });
  await bad('reason too short', { reason: 'abc' });
  await bad('a clock ten minutes old', { createdAt: Date.now() - 600000 });
  await bad('a clock ten minutes ahead', { createdAt: Date.now() + 600000 });
  await t('a missing field', () => { const d = REQ(); delete d.note; return assertFails(setDoc(ref(W1, 'm1'), d)); });
  await bad('signed out', null, 'anon');
  await bad('a login with no employee record', { employeeUsername: 'no-record', requestedBy: 'no-record' }, STRANGER);
  await bad('the test login, even with an employee record', null, QA, 'e5');
  await bad('Arfat still cannot enter it for a worker', { requestedBy: 'arfat', onBehalf: true }, ARFAT);

  console.log('worker change and delete, refused');
  await t('edit the reason', () => assertFails(updateDoc(ref(W1, 'r1'), { reason: 'Something else now' })));
  await t('approve it', () => assertFails(updateDoc(ref(W1, 'r1'), { status: 'approved' })));
  await t('overwrite it with a fresh request', () => assertFails(setDoc(ref(W1, 'r1'), REQ())));
  await t('withdraw it with the app\'s own cancel shape', () => { const { ...prev } = REQ(); const b = HL.hleaveDecideBuild(prev, 'cancel', 'I changed my mind today', 'mustafa', 'Manager', Date.now(), { policy: POL, requests: [], emp: { username: 'emp-a' } }); if (!b.data) throw new Error('test setup: ' + b.error); return assertFails(setDoc(ref(W1, 'r1'), Object.assign({}, b.data, { decidedBy: 'emp-a' }))); });
  await t('delete it', () => assertFails(deleteDoc(ref(W1, 'r1'))));
  await t('the test login deletes it', () => assertFails(deleteDoc(ref(QA, 'r1'))));

  console.log('HR as before, on requests a worker sent');
  const decide = async (who, id, action, note) => {
    let prev; await env.withSecurityRulesDisabled(async c => { prev = (await getDoc(doc(c.firestore(), 'leave_requests', id))).data(); });
    const b = HL.hleaveDecideBuild(Object.assign({ _id: id }, prev), action, note || '', who.u, who.u, Date.now(), { policy: POL, requests: [], emp: { username: prev.employeeUsername } });
    if (!b.data) throw new Error('test setup: ' + b.error);
    const d = Object.assign({}, b.data); delete d._id; return setDoc(ref(who, id), d);
  };
  const put = async (id, e) => seed('leave_requests/' + id, REQ(null, e));
  await put('h1', 'e1'); await put('h2', 'e1'); await put('h3', 'e1'); await put('h4', 'e1'); await put('h5', 'e3');
  await t('Mustafa approves it', () => assertSucceeds(decide(MUSTAFA, 'h1', 'approve')));
  await t('Afnan rejects it with a note', () => assertSucceeds(decide(AFNAN, 'h2', 'reject', 'Too many people are away')));
  await t('Ammar cancels an approved one', () => assertSucceeds(decide(AMMAR, 'h1', 'cancel', 'The dates have been moved')));
  await t('Arfat cannot decide', async () => { const d = REQ({ status: 'approved', decidedBy: 'arfat', decidedByName: 'Second Manager', decidedAt: Date.now(), rev: 2 }); d.edits = [{ status: 'pending', decidedBy: '', decidedByName: '', decidedAt: 0, note: '', rev: 1 }]; return assertFails(setDoc(ref(ARFAT, 'h3'), d)); });
  await t('Mustafa enters one on behalf of a worker', () => assertSucceeds(setDoc(ref(MUSTAFA, 'o1'), REQ({ requestedBy: 'mustafa', requestedByName: 'Manager', onBehalf: true }))));
  await t('Mustafa sends their own', () => assertSucceeds(setDoc(ref(MUSTAFA, 'o2'), REQ(null, 'e3'))));
  await t('Mustafa cannot approve their own', async () => { const d = REQ({ status: 'approved', decidedBy: 'mustafa', decidedByName: 'Manager', decidedAt: Date.now(), rev: 2 }, 'e3'); d.edits = [{ status: 'pending', decidedBy: '', decidedByName: '', decidedAt: 0, note: '', rev: 1 }]; return assertFails(setDoc(ref(MUSTAFA, 'h5'), d)); });
  await t('Mustafa cannot delete', () => assertFails(deleteDoc(ref(MUSTAFA, 'h4'))));
  await t('an owner deletes', () => assertSucceeds(deleteDoc(ref(AMMAR, 'h4'))));

  await env.cleanup();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
