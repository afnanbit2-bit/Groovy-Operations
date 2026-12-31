/* rules-emulator-receipts.js: warehouse_receipts in the REAL Firestore emulator. Umair and the owners save a receipt once; only an owner corrects it, with a reason and the old values
   kept; nobody deletes. Run (RULES_FILE = the candidate or any ruleset, default firestore.rules):
     RULES_FILE=<file> EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-receipts "node tests/rules-emulator-receipts.js"
   All data invented. */
const fs = require('fs'), path = require('path');
const dep = p => require(require.resolve(p, { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) }));
const { initializeTestEnvironment, assertSucceeds, assertFails } = dep('@firebase/rules-unit-testing');
const { doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, collection, serverTimestamp, Timestamp, deleteField } = dep('firebase/firestore');
const P = u => ({ uid: 'u-' + u, email: u + '@groovy.op', u });
const UMAIR = P('umair'), AFNAN = P('afnan'), AMMAR = P('ammar'), QA = { uid: '8TKOO3GKhBb0NSEEK15LFTIAshI2', email: 'claude@groovy.op', u: 'claude' };
let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + String(e && e.message || e).split('\n')[0]); } }
const H = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
(async () => {
  const env = await initializeTestEnvironment({ projectId: process.env.EMU_PROJECT || 'demo-receipts', firestore: { rules: fs.readFileSync(process.env.RULES_FILE || path.join(__dirname, '..', 'firestore.rules'), 'utf8'), host: H[0], port: Number(H[1]) } });
  const as = w => w === 'anon' ? env.unauthenticatedContext().firestore() : env.authenticatedContext(w.uid, { email: w.email }).firestore();
  const ref = (w, id) => doc(as(w), 'warehouse_receipts', id);
  const LINES = ['GRV-TEE-BLK|L|14|0', 'GRV-TEE-BLK|M|1|39', 'GRV-JEAN-IND|One size|0|18'];
  const R = (w, o) => Object.assign({ uid: w.uid, byName: w.u, at: serverTimestamp(), countedBy: 'Fawad', lines: LINES, total: 72, note: '', edits: [] }, o || {});
  let n = 0;
  const yes = (name, w, o) => t(name, () => assertSucceeds(setDoc(ref(w, 'y' + (++n)), R(w, o))));
  const no = (name, w, o, drop) => t(name, () => { const d = R(w === 'anon' ? UMAIR : w, o); if (drop) delete d[drop]; return assertFails(setDoc(ref(w, 'n' + (++n)), d)); });

  console.log('save');
  await yes('Umair saves a receipt with several articles', UMAIR);
  await yes('an owner saves one', AFNAN); await yes('the other owner saves one', AMMAR, { countedBy: 'Umair', note: 'Two bags', poRef: 'PO-1' });
  await yes('200 lines', UMAIR, { lines: Array.from({ length: 200 }, (_, i) => 'GRV-DEMO-ARTICLE-' + i + '|XXL|9999|9999') });
  await yes('an article name with spaces, a dash and Urdu letters', UMAIR, { lines: ['Zip hoodie / olive قمیض|30-32|1|0'] });
  for (const u of ['mustafa', 'arfat', 'raees', 'sami', 'fawad', 'emp-a']) await no(u + ' cannot save', P(u));
  await no('the test login cannot save', QA); await no('signed out cannot save', 'anon');
  await no('under someone else\'s id', UMAIR, { uid: AFNAN.uid });
  await no('with a time from the device', UMAIR, { at: Timestamp.fromMillis(Date.now() - 3600000) }); await no('with a number as time', UMAIR, { at: Date.now() });
  for (const c of ['', 'Someone', null]) await no('counted by ' + JSON.stringify(c), UMAIR, { countedBy: c });
  for (const k of ['uid', 'byName', 'at', 'countedBy', 'lines', 'total', 'note', 'edits']) await no('without ' + k, UMAIR, null, k);
  await no('a field nobody knows', UMAIR, { status: 'ok' }); await no('born with an edit', UMAIR, { edits: [{ reason: 'x' }] });
  await no('a note of 300 characters', UMAIR, { note: 'x'.repeat(300) }); await no('a total of 0', UMAIR, { total: 0 }); await no('a total with a fraction', UMAIR, { total: 1.5 });
  for (const [k, l] of [['no lines', []], ['201 lines', Array(201).fill('A|M|1|0')], ['lines as text', 'A|M|1|0'], ['nothing counted', ['A|M|0|0']], ['a negative count', ['A|M|-1|0']], ['a fraction', ['A|M|1.5|0']],
    ['10000 pieces', ['A|M|10000|0']], ['10000 typed', ['A|M|0|10000']], ['no article', ['|M|1|0']], ['no size', ['A||1|0']], ['a part missing', ['A|M|1']], ['a part too many', ['A|M|1|0|9']], ['one bad line after a good one', ['A|M|1|0', 'x']],
    ['an empty line at the end', ['A|M|1|0', '']], ['two lines hidden in one', ['A|M|1|0\nB|M|0|0']], ['a map as a line', [{ article: 'A', size: 'M', scanned: 1, typed: 0 }]], ['a number as a line', [5]]])
    await no(k, UMAIR, { lines: l });

  console.log('one receipt, once');
  await t('the same receipt sent again is refused, for Umair', async () => { await assertSucceeds(setDoc(ref(UMAIR, 'once'), R(UMAIR))); await assertFails(setDoc(ref(UMAIR, 'once'), R(UMAIR))); });
  await t('and for an owner', async () => { await assertSucceeds(setDoc(ref(AFNAN, 'once2'), R(AFNAN))); await assertFails(setDoc(ref(AFNAN, 'once2'), R(AFNAN))); });

  console.log('correct');
  await assertSucceeds(setDoc(ref(UMAIR, 'c1'), R(UMAIR)));
  const get = async id => (await getDoc(ref(AFNAN, id))).data();
  const fix = async (w, o, e) => { const was = await get('c1'); return updateDoc(ref(w, 'c1'), Object.assign({ lines: ['GRV-TEE-BLK|L|13|0'], total: 13, editedAt: serverTimestamp(),
    edits: [...was.edits, Object.assign({ uid: w.uid, byName: w.u, at: Date.now(), reason: 'One piece was counted twice', lines: was.lines, total: was.total, note: was.note, countedBy: was.countedBy }, e || {})] }, o || {})); };
  await t('Umair cannot correct', async () => assertFails(fix(UMAIR))); await t('Mustafa cannot correct', async () => { const was = await get('c1'); await assertFails(updateDoc(ref(P('mustafa'), 'c1'), { note: 'x', edits: was.edits })); });
  for (const [k, o, e] of [['with no reason', null, { reason: '' }], ['with spaces as the reason', null, { reason: '   ' }], ['with other old lines', null, { lines: ['X|M|1|0'] }], ['with another old total', null, { total: 1 }], ['under another owner\'s id', null, { uid: AMMAR.uid }],
    ['with a time from the device', { editedAt: Timestamp.fromMillis(1) }], ['without an edit entry', { edits: [] }], ['with a bad line', { lines: ['A|M|0|0'] }], ['of who saved it', { uid: AFNAN.uid }], ['of when it was saved', { at: serverTimestamp() }], ['that adds a field', { status: 'x' }], ['that removes the PO hint or name', { byName: deleteField() }]])
    await t('no correction ' + k, async () => assertFails(fix(AFNAN, o, e)));
  await t('an owner corrects with a reason', async () => assertSucceeds(fix(AFNAN)));
  await t('the other owner corrects again', async () => assertSucceeds(fix(AMMAR, { lines: ['GRV-TEE-BLK|L|14|0'], total: 14, countedBy: 'Umair' })));
  await t('both corrections and the first count are there', async () => { const d = await get('c1'); if (d.edits.length !== 2 || d.edits[0].total !== 72 || d.edits[1].total !== 13 || d.uid !== UMAIR.uid) throw new Error(JSON.stringify(d)); });
  await t('an old correction cannot be changed', async () => { const d = await get('c1'); const l = d.edits.map(x => ({ ...x })); l[0].reason = 'other'; await assertFails(fix(AFNAN, { edits: [...l, { uid: AFNAN.uid, at: 1, reason: 'x', lines: d.lines, total: d.total, note: d.note, countedBy: d.countedBy }] })); });

  console.log('read and delete');
  for (const w of [UMAIR, AFNAN, AMMAR, QA]) await t(w.u + ' reads and lists', async () => { await assertSucceeds(getDoc(ref(w, 'c1'))); await assertSucceeds(getDocs(collection(as(w), 'warehouse_receipts'))); });
  for (const w of [P('mustafa'), P('emp-a'), 'anon']) await t((w.u || w) + ' cannot read', () => assertFails(getDoc(ref(w, 'c1'))));
  for (const w of [UMAIR, AFNAN, QA]) await t(w.u + ' cannot delete', () => assertFails(deleteDoc(ref(w, 'c1'))));
  await env.cleanup();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
