/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-lockdown.js: 18 Dec 2026. The rules lockdown: 25 collections that took a write from any signed-in account. For every changed collection it tries, as each caller,
   the writes the app really makes (and the ones it must refuse): owner, manager (Arfat), Mustafa, the named floor / store /
   print / packing / fabric / fulfilment accounts, an unrelated sign-up worker (empId claim), a sign-up viewer, QA, signed out.
   Not a *.test.js (emulator, Java). Run by hand (deps as in tests/rules-emulator.js):
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec \
       --only firestore --project demo-lockdown "node tests/rules-emulator-lockdown.js"
   RULES_FILE=<path> probes another ruleset. Exit 1 on any failed expectation.
   ───────────────────────────────────────────────────────────────────────── */
const fs = require('fs');
const path = require('path');
const L = require('./rules-probe-lib.js');
const { initializeTestEnvironment, assertSucceeds, assertFails } = L.dep('@firebase/rules-unit-testing');
const F = L.dep('firebase/firestore');
try { F.setLogLevel('silent'); } catch (e) {}
const { doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, collection, query, where, addDoc } = F;
const RULES = fs.readFileSync(process.env.RULES_FILE || path.join(__dirname, '..', 'firestore.rules'), 'utf8');

const P = (u, claims) => ({ uid: 'u-' + u, email: u + '@groovy.op', claims: claims || {} });
const WHO = {
  owner: P('afnan'), owner2: P('ammar'), arfat: P('arfat'), mustafa: P('mustafa'),
  raees: P('raees'), haris: P('haris'), abbas: P('abbas'), waqas: P('waqas'), asghar: P('asghar'), zohaib: P('zohaib'),
  kashif: P('uzaib'), faizan: P('faizan'), umair: P('umair'), sami: P('sami'), daniyal: P('daniyal'),
  sara: P('sara.khan', { role: 'worker', empId: 'e-sara', k40: '12' }),     // sign-up worker, unrelated to everything
  ali: P('ali.raza', { role: 'worker', empId: 'e-ali', k40: '13' }),
  sview: P('vera.view', { role: 'viewer', empId: 'e-vera', k40: '14' }),
  sstore: P('stella.store', { role: 'store', empId: 'e-stella', k40: '15' }),
  spack: P('pat.pack', { role: 'packing', empId: 'e-pat', k40: '16' }),
  qa: { uid: '8TKOO3GKhBb0NSEEK15LFTIAshI2', email: 'claude@groovy.op', claims: {} }
};

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; } catch (e) { fail++; console.log('FAIL  ' + name + '\n      ' + String(e && e.message || e).split('\n')[0]); }
};

(async () => {
  const env = await initializeTestEnvironment({ projectId: process.env.EMU_PROJECT || 'demo-lockdown', firestore: Object.assign({ rules: RULES }, L.hostOpt()) });
  const as = w => w === 'anon' ? env.unauthenticatedContext().firestore() : env.authenticatedContext(w.uid, Object.assign({ email: w.email }, w.claims)).firestore();
  const seed = async (p, data) => env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), p), data); });
  const D = (db, p) => doc(db, p);
  const can = (name, w, fn) => t(name, () => assertSucceeds(fn(as(w))));
  const cannot = (name, w, fn) => t(name, () => assertFails(fn(as(w))));
  const who = Object.keys(WHO);

  // ── 1. a plain open-write collection becomes writable only by the people who really use it ──
  // [collection, doc data, allowed callers]; every caller NOT in the list must be refused create, update AND (where the rule
  // has one) delete; every allowed caller must create and update.
  const OM = ['owner', 'owner2', 'arfat', 'mustafa'];
  const GROUPS = [
    ['bundles', { poId: 'PO-1', stage: 'cutting' }, OM.concat(['haris', 'abbas', 'waqas', 'asghar', 'zohaib', 'kashif', 'faizan'])],
    ['fabricin', { fabType: 'Denim', ts: 1 }, OM.concat(['kashif'])],
    ['fabric_drawstrings', { color: 'red', meters: 4 }, OM.concat(['kashif'])],
    ['products', { code: 'GH018', name: 'X' }, ['owner', 'owner2', 'mustafa']],
    ['bstock_items', { id: 'b1' }, OM.concat(['haris', 'faizan'])],
    ['bstock_cartons', { id: 'c1' }, OM.concat(['haris', 'faizan'])],
    ['stock_transfers', { id: 's1' }, OM.concat(['haris', 'faizan'])],
    ['store_notifications', { status: 'unread' }, OM.concat(['raees'])],
    ['store_categories', { label: 'Trims' }, OM.concat(['raees'])],
    ['store_requests', { id: 'r1' }, OM.concat(['raees'])],
    ['trim_templates', { productCode: 'GH018' }, OM.concat(['raees'])],
    ['po_issue_requests', { poId: 'PO-1' }, OM.concat(['raees'])],
    ['po_edit_requests', { poId: 'PO-1' }, OM.concat(['raees'])],
    ['po_shortfalls', { poId: 'PO-1' }, OM.concat(['raees'])],
    ['article_recipes', { code: 'A1' }, OM.concat(['asghar', 'zohaib', 'waqas', 'haris'])],
    ['printing_jobs', { poNumber: 'PO-1' }, OM.concat(['asghar', 'zohaib', 'waqas', 'haris'])],
    ['sla_events', { poNumber: 'PO-1' }, OM.concat(['asghar', 'zohaib', 'waqas', 'haris'])],
    ['communication_notes', { poNumber: 'PO-1' }, OM.concat(['asghar', 'zohaib', 'waqas', 'haris'])],
    ['color_library', { name: 'red' }, OM.concat(['asghar', 'zohaib', 'waqas', 'haris'])]
  ];
  for (const [c, data, allowed] of GROUPS) {
    await env.clearFirestore();
    await seed(c + '/seed', data);
    for (const k of who) {
      const w = WHO[k];
      if (allowed.includes(k)) {
        await can(c + ': ' + k + ' creates', w, db => setDoc(D(db, c + '/new-' + k), data));
        await can(c + ': ' + k + ' updates', w, db => updateDoc(D(db, c + '/seed'), { touched: k }));
      } else {
        await cannot(c + ': ' + k + ' cannot create', w, db => setDoc(D(db, c + '/new-' + k), data));
        await cannot(c + ': ' + k + ' cannot update', w, db => updateDoc(D(db, c + '/seed'), { touched: k }));
      }
      // reads are unchanged: every signed-in account reads (the lists drive other screens)
      await can(c + ': ' + k + ' still reads', w, db => getDoc(D(db, c + '/seed')));
    }
    await cannot(c + ': signed out cannot create', 'anon', db => setDoc(D(db, c + '/new-anon'), data));
    await cannot(c + ': signed out cannot read', 'anon', db => getDoc(D(db, c + '/seed')));
    await cannot(c + ': QA cannot create', WHO.qa, db => setDoc(D(db, c + '/new-qa'), data));
    await can(c + ': QA reads', WHO.qa, db => getDoc(D(db, c + '/seed')));
  }
  await env.clearFirestore();
  await seed('drawstring_moves/seed', { color: 'red' });
  for (const k of who) {
    const w = WHO[k], ok = OM.concat(['kashif']).includes(k);
    await (ok ? can : cannot)('drawstring_moves: ' + k + (ok ? ' appends' : ' cannot append'), w, db => setDoc(D(db, 'drawstring_moves/m-' + k), { color: 'red' }));
    await cannot('drawstring_moves: ' + k + ' cannot edit', w, db => updateDoc(D(db, 'drawstring_moves/seed'), { color: 'x' }));
  }

  // ── 2. pos: create/update only by the floor; the existing shape rules still apply on top ──
  await env.clearFirestore();
  await seed('pos/PO-1', { id: 'PO-1', name: 'Test', qty: 10, currentStage: 'cutting' });
  for (const k of who) {
    const w = WHO[k], floor = OM.concat(['haris', 'abbas', 'waqas', 'asghar', 'zohaib', 'kashif', 'faizan']).includes(k);
    if (!floor) {
      await cannot('pos: ' + k + ' cannot create a legacy PO', w, db => setDoc(D(db, 'pos/PO-' + k), { id: 'PO-' + k, name: 'x', qty: 1 }));
      await cannot('pos: ' + k + ' cannot update a PO', w, db => updateDoc(D(db, 'pos/PO-1'), { currentStage: 'qc' }));
    }
  }
  await can('pos: Mustafa still creates a legacy PO', WHO.mustafa, db => setDoc(D(db, 'pos/PO-m'), { id: 'PO-m', name: 'x', qty: 1 }));
  await can('pos: Waqas (stage worker) still updates the stage', WHO.waqas, db => updateDoc(D(db, 'pos/PO-1'), { currentStage: 'stitching' }));
  await cannot('pos: a sign-up worker cannot delete', WHO.sara, db => deleteDoc(D(db, 'pos/PO-1')));

  // ── 3. activity: create-only, and only as yourself ──
  await env.clearFirestore();
  for (const k of who.filter(k => k !== 'qa')) {
    const w = WHO[k], u = w.email.split('@')[0];
    await can('activity: ' + k + ' logs as self', w, db => addDoc(collection(db, 'activity'), { user: 'n', u, action: 'a', ts: 1 }));
    await cannot('activity: ' + k + ' cannot log as somebody else', w, db => addDoc(collection(db, 'activity'), { user: 'n', u: 'someone.else', action: 'a', ts: 1 }));
    await cannot('activity: ' + k + ' cannot log with no u', w, db => addDoc(collection(db, 'activity'), { user: 'n', action: 'a', ts: 1 }));
  }
  await seed('activity/a1', { u: 'afnan', action: 'x' });
  await cannot('activity: owner cannot rewrite a row', WHO.owner, db => updateDoc(D(db, 'activity/a1'), { action: 'y' }));
  await cannot('activity: owner cannot delete a row', WHO.owner, db => deleteDoc(D(db, 'activity/a1')));
  await cannot('activity: signed out cannot log', 'anon', db => addDoc(collection(db, 'activity'), { u: 'x' }));

  // ── 4. bug_reports ──
  await env.clearFirestore();
  await seed('bug_reports/b-sara', { reportedBy: 'sara.khan', status: 'open', comments: [], upvotes: [] });
  await seed('bug_reports/b-ali', { reportedBy: 'ali.raza', status: 'open', comments: [], upvotes: [] });
  await can('bug_reports: sara files her own report', WHO.sara, db => setDoc(D(db, 'bug_reports/n1'), { reportedBy: 'sara.khan', status: 'open' }));
  await cannot('bug_reports: sara cannot file one in Ali\'s name', WHO.sara, db => setDoc(D(db, 'bug_reports/n2'), { reportedBy: 'ali.raza', status: 'open' }));
  await cannot('bug_reports: sara cannot file one with no reporter', WHO.sara, db => setDoc(D(db, 'bug_reports/n3'), { status: 'open' }));
  await can('bug_reports: sara comments on her own', WHO.sara, db => updateDoc(D(db, 'bug_reports/b-sara'), { comments: [{ t: 'hi' }] }));
  await cannot('bug_reports: sara cannot touch Ali\'s', WHO.sara, db => updateDoc(D(db, 'bug_reports/b-ali'), { status: 'resolved' }));
  await cannot('bug_reports: sara cannot delete her own', WHO.sara, db => deleteDoc(D(db, 'bug_reports/b-sara')));
  await can('bug_reports: Arfat triages anyone\'s', WHO.arfat, db => updateDoc(D(db, 'bug_reports/b-ali'), { status: 'resolved' }));
  await can('bug_reports: Mustafa triages anyone\'s', WHO.mustafa, db => updateDoc(D(db, 'bug_reports/b-sara'), { assignedTo: 'x' }));
  await can('bug_reports: owner deletes', WHO.owner, db => deleteDoc(D(db, 'bug_reports/b-ali')));
  await cannot('bug_reports: Arfat cannot delete', WHO.arfat, db => deleteDoc(D(db, 'bug_reports/b-sara')));
  await cannot('bug_reports: umair cannot touch Sara\'s', WHO.umair, db => updateDoc(D(db, 'bug_reports/b-sara'), { status: 'x' }));
  await cannot('bug_reports: QA cannot file', WHO.qa, db => setDoc(D(db, 'bug_reports/q1'), { reportedBy: 'claude' }));
  await cannot('bug_reports: signed out cannot file', 'anon', db => setDoc(D(db, 'bug_reports/q2'), { reportedBy: 'x' }));
  await can('bug_reports: everyone signed in still reads (the list is filtered in the app)', WHO.sara, db => getDocs(collection(db, 'bug_reports')));

  // hrm_notifications: locked by the portal-merge rules (hnForMe); covered by tests/rules-emulator-hrm-portal.js, not here.

  // ── 5. left open on purpose: the same callers keep working (gate-pass fabric moves) ──
  await env.clearFirestore();
  await seed('fabric_inventory/k1', { rolls: [] });
  await can('fabric_inventory (unresolved, unchanged): sign-up worker still writes via a gate pass', WHO.sara, db => updateDoc(D(db, 'fabric_inventory/k1'), { rolls: [1] }));
  await can('fabric_movements (unresolved, unchanged): sign-up worker still appends', WHO.sara, db => setDoc(D(db, 'fabric_movements/m1'), { by: 'x' }));

  await env.cleanup();
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
