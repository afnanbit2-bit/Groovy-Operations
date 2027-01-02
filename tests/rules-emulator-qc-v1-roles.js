/* tests/rules-emulator-qc-v1-roles.js - QC v1: WHO, BY NAME, the database rules accept or refuse, through the REAL Firestore emulator.
   Not a *.test.js (needs firebase-tools, Java and the emulator). Run by hand:
     RULES_FILE=/mnt/project-files/qc-rules/v2/candidate-with-qcmgr-void-and-count-read.stripped.rules RULESET=full EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-qc "node tests/rules-emulator-qc-v1-roles.js"
   RULESET says which file it is: `full` (v2 candidate + the +40 B QC-manager void edit + the +20 B count-read edit; the release candidate), `base` (v2 candidate alone), `repo` (firestore.rules as it is in
   the repo today: it refuses the new saves). The expected answer of every named case is listed per RULESET below; `full` is the one that has to be all PASS.

   HOW THE WRITES ARE MADE (nothing is typed by hand): each case runs the REAL writer (phQcAddLot, window.qcRecord, window.qcResolveRework, window.bookTransfer, window.packRecord, phQcClose,
   qcv1VoidBundle, window.qcRecordBundleDecision, qcrwCount / qcrwRead ...) inside the simulated device of tests/qc-m0-kit.js (the app's real files over the fake Firestore of tests/qc-m0-fs.js, the
   switch turned on in a test copy, the PIN stamp in the same shape the browser code accepts). The fake store is recorded: every commit of the action is kept as it was written (set / update, path,
   data). Then the emulator gets the store as it was BEFORE the action (rules off) and the recorded commits are replayed as ONE batch each, as a real signed-in login (email token
   <login>@groovy.op, which is what the rules read). Accepted = every commit went through; refused = the first one was denied.
   A NEGATIVE case takes the commits of an allowed run and replays them as another login, with the login name / uid inside the data changed to that login's own, so the only thing left to refuse is the
   role, not a name that does not match.
   Time: the simulated clock is set to the real clock at the start of a case and stays frozen, so the rules' 5-minute window on `at` is met; the app's own stamp is checked in the browser, not here.
   What this does NOT prove: the PIN function, a stamp (the rules only see the LOGIN), the LIVE rules, a real browser. */
'use strict';
const fs = require('fs'), path = require('path');
const dep = p => require(require.resolve(p, { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) }));
const { initializeTestEnvironment } = dep('@firebase/rules-unit-testing');
const F = dep('firebase/firestore');
const { makeStore } = require('./qc-m0-fs');
const { makeDevice, seed, CLOCK } = require('./qc-m0-kit');
const J = JSON.stringify;
const RULESET = process.env.RULESET || 'full';
const EXTRA = ['js/qc-flow.js', 'js/qc-v1-write.js', 'js/qc-flow-recv.js', 'js/receive-core.js', 'js/qc-recv-write.js'];
const ON = { 'js/qc-v1-write.js': [['const QCV1_ALL=false;', 'const QCV1_ALL=true;']],
  'js/ph-data.js': [["Object.freeze(['faizan','haris','shahmeer'])", "Object.freeze(['faizan','haris','shahmeer','qcteam','packing'])"]] };
// logins (the kit has the same rows; uzaib and qa are added here for the negatives)
const LOGIN = { qcteam: { uid: 'u7' }, haris: { uid: 'u5' }, shahmeer: { uid: 'u6' }, packing: { uid: 'u8' }, umair: { uid: 'u9' }, afnan: { uid: 'u1' }, mustafa: { uid: 'u2' }, uzaib: { uid: 'u11' }, faizan: { uid: 'u4' } };
Object.keys(LOGIN).forEach(k => { LOGIN[k].email = k + '@groovy.op'; LOGIN[k].u = k; });
// who is stamped (the PIN person) -> employee row, as in qc-pin-core ROSTER
const ROS = { haris: ['zCuTdnXxgp0LfQbWZ2d8', 'Haris', 'qc_checker'], basit: ['23emq8kecqo1G7P7eO68', 'Basit', 'packing'], shahmeer: ['qtfh2MUMV0n0L8elTr4f', 'Shahmeer', 'qc_manager'] };
const b64 = o => Buffer.from(J(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const stamp = (who, station) => { const r = ROS[who], now = CLOCK.t; return { employeeId: r[0], stamp: b64({ employeeId: r[0], name: r[1], role: r[2], station, iat: now, exp: now + 300000 }) + '.sig' }; };
const tick = ms => { CLOCK.t += ms || 4000; };
const PO = 'PO-404';

// ── the recorded store ──
const clone = x => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
function newCase() {
  CLOCK.frozen = true; CLOCK.t = Date.now() - 90000;
  const S = makeStore(); seed(S);
  const rec = { on: false, groups: [], reads: [] };
  const orig = S.apply;
  S.apply = function (w) { if (rec.on) rec.groups.push({ g: S.commits, op: w.op, path: w.path, data: clone(w.data) }); return orig(w); };
  const c = { S, rec, snap: null };
  c.dev = (u, mutExtra) => { const d = makeDevice(S, u, u, { extraFiles: EXTRA, mut: ON }); d.app.run('globalThis.serverTimestamp=function(){return {__ts:true,ms:Date.now()};};');
    const g = d.app.ctx.getDocs; d.app.ctx.getDocs = async q => { if (rec.on) rec.reads.push(clone({ path: q.path, wheres: q.wheres, lim: q.lim })); return g(q); }; return d; };
  c.begin = () => { c.snap = clone([...S.docs.entries()]); rec.groups = []; rec.reads = []; rec.on = true; };
  c.end = () => { rec.on = false; return { snap: c.snap, groups: rec.groups, reads: rec.reads }; };
  return c;
}
const rp = (o, fromKey, to) => { const f = LOGIN[fromKey], t = LOGIN[to]; const sw = v => (typeof v === 'string' ? (v === f.u ? t.u : v === f.uid ? t.uid : v === f.email ? t.email : v) : Array.isArray(v) ? v.map(sw) : v && typeof v === 'object' && !v.__ts ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k.split('.').map(p => (p === f.u ? t.u : p)).join('.'), sw(x)])) : v); return sw(o); };

// ── the emulator ──
let env, pass = 0, fail = 0; const table = [];
const fix = v => (Array.isArray(v) ? v.map(fix) : v && typeof v === 'object' ? (v.__ts ? F.serverTimestamp() : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fix(x)]))) : v);
const as = l => env.authenticatedContext(LOGIN[l].uid, { email: LOGIN[l].email }).firestore();
async function seedStore(snap) { await env.clearFirestore(); await env.withSecurityRulesDisabled(async c => { const d = c.firestore(); for (const [p, data] of snap) await F.setDoc(F.doc(d, ...p.split('/')), fix(data)); }); }
async function replay(login, rec, groupsOverride) {
  await seedStore(rec.snap);
  const db = as(login), byG = new Map();
  (groupsOverride || rec.groups).forEach(w => { if (!byG.has(w.g)) byG.set(w.g, []); byG.get(w.g).push(w); });
  let n = 0;
  for (const [, ops] of byG) {
    const b = F.writeBatch(db);
    ops.forEach(w => { const ref = F.doc(db, ...w.path.split('/')); if (w.op === 'set') b.set(ref, fix(w.data)); else if (w.op === 'update') b.update(ref, fix(w.data)); else b.delete(ref); });
    try { await b.commit(); } catch (e) { return { ok: false, why: String(e && e.message || e).split('\n')[0].slice(0, 90), commit: n + 1, of: byG.size, paths: ops.map(o => o.path.replace(/-\d{13}-\w{4}$/, '-…')).join(',').slice(0, 120) }; }
    n++;
  }
  return { ok: true, commits: n };
}
async function replayRead(login, rec) {
  await seedStore(rec.snap);
  const db = as(login);
  if (!rec.reads.length) return { ok: false, why: 'the writer made no read' };
  for (const q of rec.reads) {
    const cons = (q.wheres || []).map(w => F.where(w[0], w[1], w[2])).concat(q.lim ? [F.limit(q.lim)] : []);
    try { await F.getDocs(F.query(F.collection(db, ...q.path.split('/')), ...cons)); } catch (e) { return { ok: false, why: String(e && e.message || e).split('\n')[0].slice(0, 90) }; }
  }
  return { ok: true };
}
// expected: [full, base, repo]  (repo: firestore.rules today has `stock_transfers allow write: if signedIn()`, so Fulfilment is NOT refused there; the v2 candidate tightens it) each 'allowed' | 'refused' | '-' (not judged for that file)
function report(id, login, what, exp, got, note) {
  const e = exp[{ full: 0, base: 1, repo: 2 }[RULESET]], a = got.ok ? 'allowed' : 'refused';
  const okc = e === '-' || e === a;
  if (okc) pass++; else fail++;
  table.push({ id, login, what, exp: e, act: a });
  console.log('  ' + (okc ? 'PASS' : 'FAIL') + '  ' + id.padEnd(4) + login.padEnd(9) + what.padEnd(84) + 'expected ' + String(e).padEnd(8) + 'actual ' + a.padEnd(8) + (got.ok ? '' : ' | ' + (got.why || '') + (got.commit ? ' [commit ' + got.commit + '/' + got.of + ': ' + got.paths + ']' : '')) + (note ? ' | ' + note : ''));
}
async function must(r, label) { if (!r || r.ok !== true) throw new Error('SETUP: the real writer refused in ' + label + ': ' + J(r && (r.msg || r.error || r))); return r; }
const lot = (d, bundles, pin, rev) => { const sz = {}; bundles.forEach(b => { sz[b.size] = (sz[b.size] || 0) + b.qty; }); return d.receive(PO, sz, { bundles, pin, rev }); };
const sortS = (d, buckets, fault, pin) => d.app.run('window.qcRecord(' + J(PO) + ',' + J({ size: 'S', buckets, fault, pin }) + ')');
let opn = 0; const opId = () => 'RWR-' + String(1800000000000 + (++opn)).padStart(13, '0') + '-ab' + String(10 + opn);
const rwk = (d, pin, o) => d.app.run('window.qcResolveRework(' + J(PO) + ',null,' + J(Object.assign({ size: 'S', from: 'rafu', fixed: 5, pin, opId: opId() }, o || {})) + ')');
const B = (id, size, qty) => ({ id, size, qty });

(async () => {
  const rulesFile = process.env.RULES_FILE;
  console.log('rules file: ' + rulesFile + '  (RULESET=' + RULESET + ', ' + fs.statSync(rulesFile).size + ' bytes of source, md5 ' + require('crypto').createHash('md5').update(fs.readFileSync(rulesFile)).digest('hex') + ')');
  env = await initializeTestEnvironment({ projectId: 'demo-qc', firestore: { rules: fs.readFileSync(rulesFile, 'utf8'), host: '127.0.0.1', port: Number((process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':')[1]) } });
  const A = 'allowed', R = 'refused';

  // ═══ QC Team login (qcteam@groovy.op), the person stamped is Haris ═══
  console.log('\nQC Team login');
  { const c = newCase(), q = c.dev('qcteam'); await q.refresh(); const pin = stamp('haris', 'qcteam');
    c.begin(); const r = await must(await lot(q, [B('521', 'S', 20)], pin), 'qcteam start receiving'); const rec = c.end();
    report('Q1', 'qcteam', 'start receiving: the first lot opens the PO reconciliation', [A, A, R], await replay('qcteam', rec), r.msg); }
  { const c = newCase(), q = c.dev('qcteam'); await q.refresh(); const pin = stamp('haris', 'qcteam');
    await must(await lot(q, [B('521', 'S', 20)], pin), 'setup lot 1'); tick(); await q.refresh();
    c.begin(); const r = await must(await lot(q, [B('522', 'S', 20)], stamp('haris', 'qcteam')), 'qcteam count'); const rec = c.end();
    report('Q2', 'qcteam', 'count a bundle: a second lot on the open reconciliation', [A, A, R], await replay('qcteam', rec), r.msg); }
  { const c = newCase(), q = c.dev('qcteam'); await q.refresh();
    await must(await lot(q, [B('521', 'S', 20)], stamp('haris', 'qcteam')), 'setup lot'); tick(); await q.refresh();
    c.begin(); const r = await must(await sortS(q, { passed: 12, rafu: 8 }, 'stitching', stamp('haris', 'qcteam')), 'qcteam sort'); const rec = c.end();
    report('Q3', 'qcteam', 'sort with a fault type (12 passed, 8 rework, stitching)', [A, A, R], await replay('qcteam', rec), J(r).slice(0, 60)); }
  // review 5: ALL SIZES AT ONCE: two entry documents and ONE qcEntryCount + 1 in one commit (each entry rule reads getAfter(pos).qcEntryCount == get(pos).qcEntryCount + 1)
  { const c = newCase(), q = c.dev('qcteam'); await q.refresh();
    await must(await lot(q, [B('521', 'S', 20), B('523', 'M', 20)], stamp('haris', 'qcteam')), 'setup lot'); tick(); await q.refresh();
    c.begin(); const r = await must(await q.app.run('window.qcRecord(' + J(PO) + ',' + J({ sizes: { S: { buckets: { passed: 12, rafu: 8 }, fault: 'stitching' }, M: { buckets: { passed: 20 } } }, pin: stamp('haris', 'qcteam') }) + ')'), 'qcteam sort all sizes'); const rec = c.end();
    const nE = rec.groups.filter(w => /po_qc_entries/.test(w.path)).length;
    if (nE !== 2) throw new Error('SETUP: expected 2 entry documents in the press, got ' + nE);
    report('Q3b', 'qcteam', 'sort ALL sizes in one commit (2 entries, qcEntryCount + 1)', [A, A, R], await replay('qcteam', rec), J(r).slice(0, 60));
    const bad = clone(rec); bad.groups.forEach(w => { if (w.path === 'pos/' + PO && w.data && typeof w.data.qcEntryCount === 'number') w.data.qcEntryCount += 1; });
    report('Q3c', 'qcteam', 'the same press with qcEntryCount + 2 (one per entry): the rule needs +1', [R, R, R], await replay('qcteam', bad), ''); }
  let reworkRec;
  { const c = newCase(), q = c.dev('qcteam'); await q.refresh();
    await must(await lot(q, [B('521', 'S', 20)], stamp('haris', 'qcteam')), 'setup lot'); tick(); await q.refresh();
    await must(await sortS(q, { passed: 10, rafu: 10 }, 'stitching', stamp('haris', 'qcteam')), 'setup sort'); tick(); await q.refresh();
    c.begin(); const r = await must(await rwk(q, stamp('haris', 'qcteam')), 'qcteam rework'); const rec = c.end(); reworkRec = rec;
    report('Q4', 'qcteam', 'rework outcome record: 5 pieces fixed', [A, A, R], await replay('qcteam', rec), J(r).slice(0, 60));
    tick(); await q.refresh(); c.begin(); const r2 = await must(await rwk(q, stamp('haris', 'qcteam'), { fixed: undefined, failed: 2, fault: 'stitching' }), 'qcteam rework failed'); const rec2 = c.end();
    report('Q5', 'qcteam', 'rework outcome record: 2 pieces failed again, with a fault type', [A, A, R], await replay('qcteam', rec2), J(r2).slice(0, 60)); }
  const reworkAsPlain = await (async () => { const g = reworkRec.groups.map(w => ({ g: w.g, op: w.op, path: w.path, data: rp(w.data, 'qcteam', 'uzaib') })); return g; })();
  report('N1', 'uzaib', 'NEGATIVE: a plain worker login (no QC) writes a rework outcome', [R, R, R], await replay('uzaib', reworkRec, reworkAsPlain), 'same commits, login name swapped');
  const reworkAsPacking = reworkRec.groups.map(w => ({ g: w.g, op: w.op, path: w.path, data: rp(w.data, 'qcteam', 'packing') }));
  report('N2', 'packing', 'NEGATIVE: the Packing login writes a rework outcome (writer refuses it: qcfCanReworkOutcome)', [A, A, R], await replay('packing', reworkRec, reworkAsPacking), 'the RULES take any QC-floor login; the code is the guard');

  // ═══ Haris' own login (haris@groovy.op), stamped under the station "haris" ═══
  console.log('\nHaris (personal login)');
  { const c = newCase(), h = c.dev('haris'); await h.refresh();
    c.begin(); const r = await must(await lot(h, [B('521', 'S', 20)], stamp('haris', 'haris')), 'haris count'); const rec = c.end();
    report('H1', 'haris', 'count a bundle (first lot)', [A, A, R], await replay('haris', rec), r.msg); }
  { const c = newCase(), h = c.dev('haris'); await h.refresh();
    await must(await lot(h, [B('521', 'S', 20)], stamp('haris', 'haris')), 'setup lot'); tick(); await h.refresh();
    c.begin(); const r = await must(await sortS(h, { passed: 12, rafu: 8 }, 'stitching', stamp('haris', 'haris')), 'haris sort'); const rec = c.end();
    report('H2', 'haris', 'sort with a fault type', [A, A, R], await replay('haris', rec), J(r).slice(0, 60)); }
  { const c = newCase(), h = c.dev('haris'); await h.refresh();
    await must(await lot(h, [B('521', 'S', 20)], stamp('haris', 'haris')), 'setup lot'); tick(); await h.refresh();
    await must(await sortS(h, { passed: 10, rafu: 10 }, 'stitching', stamp('haris', 'haris')), 'setup sort'); tick(); await h.refresh();
    c.begin(); const r = await must(await rwk(h, stamp('haris', 'haris')), 'haris rework'); const rec = c.end();
    report('H3', 'haris', 'rework outcome record (5 fixed)', [A, A, R], await replay('haris', rec), J(r).slice(0, 60)); }

  // ═══ Shahmeer (QC manager, shahmeer@groovy.op) ═══
  console.log('\nShahmeer (QC manager)');
  let closeRec;
  { const c = newCase(), q = c.dev('qcteam'), m = c.dev('shahmeer'); await q.refresh();
    await must(await lot(q, [B('521', 'S', 20), B('522', 'S', 20)], stamp('haris', 'qcteam')), 'setup lot'); tick(); await q.refresh();
    await must(await sortS(q, { passed: 40 }, undefined, stamp('haris', 'qcteam')), 'setup sort'); tick(); await m.refresh();
    c.begin(); const r = await must(await m.close(PO, { reason: 'M and L were never cut, ten short in the line', cause: 'cutting_miscount', pin: stamp('shahmeer', 'shahmeer') }), 'shahmeer close short'); const rec = c.end(); closeRec = rec;
    report('S1', 'shahmeer', 'close short (phQcClose with a reason and cause: the close_short override)', [A, A, R], await replay('shahmeer', rec), r.msg); }
  { const asH = closeRec.groups.map(w => ({ g: w.g, op: w.op, path: w.path, data: rp(w.data, 'shahmeer', 'haris') }));
    report('N3', 'haris', 'NEGATIVE: a checker closes short (same commits, Haris\' login)', [R, R, R], await replay('haris', closeRec, asH), 'override row close_short needs an ops manager or the QC manager'); }
  { const c = newCase(), m = c.dev('shahmeer'); await m.refresh();
    c.begin(); const r = await must(await m.app.run('window.qcRecordBundleDecision(allPOs.find(function(x){return x.fbKey===' + J(PO) + ';}),["B7"],"hold","held until production answers",' + J(stamp('shahmeer', 'shahmeer')) + ',{})'), 'shahmeer decision'); const rec = c.end();
    report('S2', 'shahmeer', 'record a decision on a missing bundle (hold)', [A, A, R], await replay('shahmeer', rec), J(r).slice(0, 60)); }
  { const c = newCase(), q = c.dev('qcteam'), m = c.dev('shahmeer'); await q.refresh();
    await must(await lot(q, [B('521', 'S', 18)], stamp('haris', 'qcteam')), 'setup lot'); tick(); await m.refresh();
    c.begin(); const r = await must(await m.app.run('qcv1VoidBundle(' + J(PO) + ',"521","counted 18, really 20",' + J({ pin: stamp('shahmeer', 'shahmeer') }) + ')'), 'shahmeer void bundle'); const rec = c.end();
    report('S3', 'shahmeer', 'void the lot that holds one bundle, counted by the QC Team login (qcv1VoidBundle)', [A, R, R], await replay('shahmeer', rec), r.lotId ? 'lot ' + r.lotId.slice(-8) : ''); }
  { const c = newCase(), u = c.dev('umair'), m = c.dev('shahmeer');
    // a booked transfer to count: chain of real writers (counted, sorted, booked by Packing), then Umair counts it
    const q = c.dev('qcteam'), p = c.dev('packing'); await q.refresh();
    await must(await lot(q, [B('521', 'S', 20)], stamp('haris', 'qcteam')), 'setup lot'); tick(); await q.refresh();
    await must(await sortS(q, { passed: 20 }, undefined, stamp('haris', 'qcteam')), 'setup sort'); tick(); await p.refresh();
    await must(await p.transfer(PO, { S: 20 }, { pin: stamp('basit', 'packing') }), 'setup transfer'); tick();
    const stnId = c.S.colKeys('stock_transfers').map(k => k.split('/').pop())[0];
    await must(await u.app.run('qcrwCount(' + J(stnId) + ',{S:20},"",{counter:"Umair"})'), 'setup umair count'); tick(); await m.refresh();
    c.begin(); const r = await m.app.run('qcrwRead(' + J(stnId) + ')'); const rec = c.end();
    const got = await replayRead('shahmeer', rec);
    report('S4', 'shahmeer', 'read the receiving counts of an STN (warehouse_receipts, the +20 B edit)', [A, R, R], got, 'writer says: ' + (r.ok ? 'read' : r.code)); }

  // ═══ Packing login (packing@groovy.op) ═══
  console.log('\nPacking login');
  let stnRec;
  { const c = newCase(), q = c.dev('qcteam'), p = c.dev('packing'); await q.refresh();
    await must(await lot(q, [B('521', 'S', 20)], stamp('haris', 'qcteam')), 'setup lot'); tick(); await q.refresh();
    await must(await sortS(q, { passed: 20 }, undefined, stamp('haris', 'qcteam')), 'setup sort'); tick(); await p.refresh();
    c.begin(); const r = await must(await p.transfer(PO, { S: 20 }, { pin: stamp('basit', 'packing') }), 'packing book transfer'); const rec = c.end(); stnRec = rec;
    report('P1', 'packing', 'book a transfer (STN number, stock_transfers, pos, counters)', [A, A, A], await replay('packing', rec), r.msg); }
  { const c = newCase(), p = c.dev('packing'); await p.refresh();
    c.begin(); const r = await must(await p.legacyReceive('PO-300', { S: 10 }, { pin: stamp('basit', 'packing') }), 'packing pack record'); const rec = c.end();
    report('P2', 'packing', 'pack record on an OLD (no flow) PO: packRecord', [A, A, A], await replay('packing', rec), r.msg); }
  { const asU = stnRec.groups.map(w => ({ g: w.g, op: w.op, path: w.path, data: rp(w.data, 'packing', 'umair') }));
    report('N4', 'umair', 'NEGATIVE: Fulfilment books a transfer (same commits as P1, Umair\'s login)', [R, R, A], await replay('umair', stnRec, asU), 'stock_transfers write = QC ops or manager'); }
  { const asU = stnRec.groups.filter(w => w.path.startsWith('stock_transfers/')).map(w => ({ g: w.g, op: w.op, path: w.path, data: rp(w.data, 'packing', 'umair') }));
    report('N5', 'umair', 'NEGATIVE: Fulfilment writes ONLY the stock_transfers document', [R, R, A], await replay('umair', stnRec, asU), 'the transfer document alone'); }

  // qcteam is in NO rule of the three stock collections (release-package v2, helper isQcStn): a transfer, a box and a carton out are refused, packing's stay allowed
  { const asQ = stnRec.groups.map(w => ({ g: w.g, op: w.op, path: w.path, data: rp(w.data, 'packing', 'qcteam') }));
    report('N6', 'qcteam', 'NEGATIVE: the QC Team login books a transfer (same commits as P1, qcteam login)', [R, A, A], await replay('qcteam', stnRec, asQ), 'stock_transfers: isQcOps() && !isQcStn()'); }
  { const asQ = stnRec.groups.filter(w => w.path.startsWith('stock_transfers/')).map(w => ({ g: w.g, op: w.op, path: w.path, data: rp(w.data, 'packing', 'qcteam') }));
    report('N7', 'qcteam', 'NEGATIVE: the QC Team login writes ONLY the stock_transfers document', [R, A, A], await replay('qcteam', stnRec, asQ), 'the transfer document alone'); }
  { const c = newCase(), q = c.dev('qcteam'), p = c.dev('packing'); await q.refresh();
    await must(await lot(q, [B('522', 'S', 20)], stamp('haris', 'qcteam')), 'setup lot'); tick(); await q.refresh();
    await must(await sortS(q, { passed: 10, bstock: 10 }, 'stitching', stamp('haris', 'qcteam')), 'setup sort'); tick(); await p.refresh();
    c.begin(); const r = await must(await p.box(PO, 'S', 4, '__new__', { pin: stamp('basit', 'packing') }), 'packing box'); const rec = c.end();
    report('B1', 'packing', 'put 4 B-stock pieces into a new carton (bstock_items, bstock_cartons, pos)', [A, A, A], await replay('packing', rec), J(r).slice(0, 60));
    const asQ = rec.groups.map(w => ({ g: w.g, op: w.op, path: w.path, data: rp(w.data, 'packing', 'qcteam') }));
    report('B1q', 'qcteam', 'NEGATIVE: the QC Team login boxes B-stock (same commits as B1, qcteam login)', [R, A, A], await replay('qcteam', rec, asQ), 'bstock_items / bstock_cartons: isQcOps() && !isQcStn()');
    tick(); await p.refresh();
    c.begin(); const r2 = await must(await p.cartonOut(rec.groups.find(w => w.path.startsWith('bstock_cartons/')).path.split('/')[1], { pin: stamp('basit', 'packing') }), 'packing carton out'); const rec2 = c.end();
    report('B2', 'packing', 'carton out (bstock_cartons update)', [A, A, A], await replay('packing', rec2), J(r2).slice(0, 60));
    const asQ2 = rec2.groups.map(w => ({ g: w.g, op: w.op, path: w.path, data: rp(w.data, 'packing', 'qcteam') }));
    report('B2q', 'qcteam', 'NEGATIVE: the QC Team login sends a carton out (same commits as B2, qcteam login)', [R, A, A], await replay('qcteam', rec2, asQ2), 'bstock_cartons update'); }

  // ═══ Fulfilment counts (existing rule) ═══
  console.log('\nFulfilment');
  { const c = newCase(), q = c.dev('qcteam'), p = c.dev('packing'), u = c.dev('umair'); await q.refresh();
    await must(await lot(q, [B('521', 'S', 20)], stamp('haris', 'qcteam')), 'setup lot'); tick(); await q.refresh();
    await must(await sortS(q, { passed: 20 }, undefined, stamp('haris', 'qcteam')), 'setup sort'); tick(); await p.refresh();
    await must(await p.transfer(PO, { S: 20 }, { pin: stamp('basit', 'packing') }), 'setup transfer'); tick();
    const stnId = c.S.colKeys('stock_transfers').map(k => k.split('/').pop())[0];
    c.begin(); const r = await must(await u.app.run('qcrwCount(' + J(stnId) + ',{S:20},"",{counter:"Umair"})'), 'umair count'); const rec = c.end();
    report('U1', 'umair', 'count a received STN (warehouse_receipts, the existing rule)', [A, A, A], await replay('umair', rec), r.msg || ''); }

  console.log('\n' + (fail ? fail + ' FAILED, ' + pass + ' as expected' : 'all ' + pass + ' cases as expected') + '   (RULESET=' + RULESET + ')');
  console.log('\nTABLE (' + RULESET + ')\ncase | login | what | expected | actual');
  table.forEach(t => console.log([t.id, t.login, t.what, t.exp, t.act].join(' | ')));
  await env.cleanup(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('SCRIPT ERROR: ' + (e && e.stack || e)); process.exit(2); });
