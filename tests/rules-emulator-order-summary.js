/* tests/rules-emulator-order-summary.js: the CANDIDATE rule block for order_lookup_summary (rules-candidates/order-lookup-summary/match-block.txt) in the real Firestore emulator.
   It READS the repo's firestore.rules (never writes it), inserts the block after the order_holds line IN MEMORY, loads the result under a demo- project and checks who may read and
   write. Same harness as tests/rules-emulator-hub-db.js (not a *.test.js: it needs the emulator). Run by dev/emulator/hub-suites.js.
     EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-ordersum "node tests/rules-emulator-order-summary.js" */
const fs = require('fs');
const path = require('path');
const REPO = path.join(__dirname, '..');
const dep = (p) => require(require.resolve(p, { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) }));
const { initializeTestEnvironment, assertSucceeds, assertFails } = dep('@firebase/rules-unit-testing');
const { doc, setDoc, getDoc, getDocs, collection, deleteDoc } = dep('firebase/firestore');
const P = (u) => ({ uid: 'u-' + u, email: u + '@groovy.op' });
const QA = { uid: '8TKOO3GKhBb0NSEEK15LFTIAshI2', email: 'claude@groovy.op' };
let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + String(e && e.message || e).split('\n')[0]); } }
(async () => {
  const live = fs.readFileSync(path.join(REPO, 'firestore.rules'), 'utf8');
  const block = fs.readFileSync(path.join(REPO, 'rules-candidates/order-lookup-summary/match-block.txt'), 'utf8').replace(/\s+$/, '');
  const lines = live.split('\n'); const at = lines.findIndex((l) => /match \/order_holds\/\{doc\}/.test(l));
  if (at < 0 || lines.filter((l) => /match \/order_holds\/\{doc\}/.test(l)).length !== 1) throw new Error('the order_holds line was not found exactly once');
  const rules = lines.slice(0, at + 1).concat([block], lines.slice(at + 1)).join('\n');
  const host = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
  const env = await initializeTestEnvironment({ projectId: 'demo-ordersum', firestore: { rules, host: host[0], port: Number(host[1]) } });
  const as = (w) => (w === 'anon' ? env.unauthenticatedContext().firestore() : env.authenticatedContext(w.uid, { email: w.email }).firestore());
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'order_lookup_summary', 'today'), { version: 1, generatedAt: 1, orders: [] }); });
  const D = (w) => doc(as(w), 'order_lookup_summary', 'today');
  await t('a signed-in person reads the summary', () => assertSucceeds(getDoc(D(P('sami')))));
  await t('an owner reads it', () => assertSucceeds(getDoc(D(P('afnan')))));
  await t('the QA login reads it (read only)', () => assertSucceeds(getDoc(D(QA))));
  await t('a signed-in person can list the collection (get and list both allowed)', () => assertSucceeds(getDocs(collection(as(P('umair')), 'order_lookup_summary'))));
  await t('a signed-out visitor is refused', () => assertFails(getDoc(D('anon'))));
  await t('an owner cannot write it from a browser', () => assertFails(setDoc(D(P('afnan')), { version: 1, generatedAt: 2, orders: [] })));
  await t('Umair cannot write it', () => assertFails(setDoc(D(P('umair')), { version: 1 })));
  await t('QA cannot write it', () => assertFails(setDoc(D(QA), { version: 1 })));
  await t('nobody can delete it', () => assertFails(deleteDoc(D(P('afnan')))));
  await t('a second document id is also read only', () => assertFails(setDoc(doc(as(P('afnan')), 'order_lookup_summary', 'other'), { a: 1 })));
  await t('the neighbouring order_holds rule is unchanged: Umair still writes a hold', () => assertSucceeds(setDoc(doc(as(P('umair')), 'order_holds', '48213'), { order: '48213', reason: 'Other', setAt: 1 })));
  await env.cleanup();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
