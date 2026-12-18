/* tools/migrations/backup.js and restore.js against the in-memory Firestore fake. Nothing touches Firebase. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { suite } = require('./harness');
const { makeStore, clone } = require('./migrations-fake-store');
const { makeBase } = require('./fixtures/migrations-employees-synthetic');
const B = require('../tools/migrations/backup');
const R = require('../tools/migrations/restore');
const C = require('../tools/migrations/lib/common');

const clock = () => new Date('2026-12-18T10:00:00Z');

module.exports = async function () {
  const s = suite('migrations-backup');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-backup-'));
  const base = makeBase();
  const seed = clone(base.seed);
  seed['employees/' + base.activeIds[0] + '/notes/n1'] = { text: 'subcollection doc', at: { __t: 'timestamp', s: 1760000000, n: 5 } };
  seed['hrm_policies/main'] = { workingDaysPerMonth: 30 };
  seed['payroll_runs/r1'] = { month: '2026-10', total: 123 };
  seed['unrelated_collection/x'] = { a: 1 };
  const store = makeStore(seed, { project: 'demo-src' });

  s.section('backup');
  const dry = await B.runBackup(store, { out: path.join(root, 'dry'), write: false, clock });
  s.ok('dry run writes no files', !fs.existsSync(path.join(root, 'dry')));
  s.ok('dry run still counts', dry.totalDocs > 600);
  const out = path.join(root, 'b1');
  const m = await B.runBackup(store, { out, write: true, clock });
  const byName = (n) => m.collections.find((c) => c.name === n);
  s.eq('employees count includes the subcollection doc', byName('employees').docs, 597);
  s.eq('subcollection docs are counted separately', byName('employees').subcollectionDocs, 1);
  s.eq('payslips counted', byName('payslips').docs, Object.keys(seed).filter((k) => k.startsWith('payslips/')).length);
  s.ok('collections that do not exist are listed as missing, not an error', m.missing.includes('signup_requests') && m.missing.includes('user_accounts'));
  s.ok('a collection outside the list is not exported', !byName('unrelated_collection') && !fs.existsSync(path.join(out, 'unrelated_collection.jsonl')));
  s.ok('every file has a sha256 that matches its bytes', m.collections.every((c) => C.sha256File(path.join(out, c.file)) === c.sha256));
  s.ok('manifest.json written', JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')).totalDocs === m.totalDocs);
  s.eq('verify finds no problems', B.verifyBackup(out).problems.length, 0);
  const only = await B.runBackup(store, { out: path.join(root, 'b2'), write: true, collections: ['payroll_runs', 'hrm_policies'], clock });
  s.ok('--collections limits the export', only.collections.length === 2);
  fs.appendFileSync(path.join(out, 'payroll_runs.jsonl'), '{"path":"payroll_runs/zz","data":{}}\n');
  s.ok('a tampered file is caught by verify', B.verifyBackup(out).problems.some((p) => /payroll_runs/.test(p)));
  fs.rmSync(path.join(root, 'b1'), { recursive: true });
  await B.runBackup(store, { out, write: true, clock });

  s.section('restore: dry run by default');
  const target = makeStore({ 'employees/extra-doc': { name: 'Only Here' }, 'payroll_runs/r1': { month: '2026-10', total: 999 }, hrm_policies_x: undefined }, { project: 'demo-src' });
  target.docs.delete('hrm_policies_x');
  const beforeSnap = JSON.stringify(target.snapshot());
  const dryR = await R.runRestore(target, out, { project: 'demo-src', write: false, clock });
  s.eq('no write() call on a dry run', target.batches, 0);
  s.ok('state unchanged', JSON.stringify(target.snapshot()) === beforeSnap);
  s.eq('plan: payroll_runs/r1 differs -> 1 overwrite', dryR.perCollection.payroll_runs.overwrite, 1);
  s.eq('plan: employees create count', dryR.perCollection.employees.create, 597);

  s.section('restore: apply');
  const logFile = path.join(root, 'restore.log.jsonl');
  const real = await R.runRestore(target, out, { project: 'demo-src', write: true, logFile, clock });
  s.eq('overwrote the differing doc', target.docs.get('payroll_runs/r1').total, 123);
  s.ok('restored a subcollection doc', target.docs.has('employees/' + base.activeIds[0] + '/notes/n1'));
  s.ok('NEVER deletes: the extra doc that is not in the backup is still there', target.docs.has('employees/extra-doc'));
  s.ok('no delete op was sent', target.committed.every((o) => o.op === 'set'));
  s.ok('restore log written: an intended and a done line per doc', fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).length === real.ops.length * 2);
  const again = await R.runRestore(target, out, { project: 'demo-src', write: true, clock });
  s.eq('restoring twice is a no-op the second time', again.ops.length, 0);
  const full = Object.keys(seed).filter((k) => !k.startsWith('unrelated_collection/')).every((k) => JSON.stringify(target.docs.get(k)) === JSON.stringify(seed[k]));
  s.ok('every backed-up doc equals the original after restore', full);

  s.section('restore: only the ids a dedupe plan names');
  const t4 = makeStore(seed, { project: 'demo-src' });
  const [a0, a1] = [base.activeIds[0], base.activeIds[1]];
  t4.docs.set('employees/' + a0, Object.assign({}, t4.docs.get('employees/' + a0), { archived: true, mergedInto: 'x' }));
  t4.docs.set('employees/' + a1, Object.assign({}, t4.docs.get('employees/' + a1), { department: 'EDITED AFTER BACKUP' }));
  const sub = await R.runRestore(t4, out, { project: 'demo-src', write: true, collections: ['employees'], onlyPaths: new Set(['employees/' + a0]), clock });
  s.ok('only the named doc is restored; an unrelated later edit is left alone', sub.ops.length === 1 && t4.docs.get('employees/' + a0).archived === undefined && t4.docs.get('employees/' + a1).department === 'EDITED AFTER BACKUP');

  s.section('restore: filters and protections');
  const t2 = makeStore({}, { project: 'demo-src' });
  const one = await R.runRestore(t2, out, { project: 'demo-src', write: true, collections: ['payroll_runs'], clock });
  s.ok('--collection restores only that collection', one.ops.length === 1 && t2.docs.has('payroll_runs/r1') && !t2.docs.has('employees/extra-doc'));
  const bad = await R.runRestore(t2, out, { project: 'demo-src', write: false, collections: ['nope'], clock });
  s.ok('an unknown --collection stops the run', bad.problems.length === 1);
  const t3 = makeStore({ 'payroll_runs/r1': { total: 5 } }, { project: 'demo-src' });
  await R.runRestore(t3, out, { project: 'demo-src', write: true, onlyMissing: true, collections: ['payroll_runs', 'hrm_policies'], clock });
  s.ok('--only-missing never overwrites an existing doc', t3.docs.get('payroll_runs/r1').total === 5 && t3.docs.has('hrm_policies/main'));
  const prod = await R.runRestore(makeStore({}, { project: 'groovy-other' }), out, { project: 'groovy-other', write: false, manifestProjectCheck: true, clock });
  s.ok('a backup from another project is refused for a non-demo project', prod.problems.length === 1 && /not "groovy-other"/.test(prod.problems[0]));
  const ok2 = await R.runRestore(makeStore({}, { project: 'demo-rehearsal' }), out, { project: 'demo-rehearsal', write: false, manifestProjectCheck: true, clock });
  s.ok('but it can be rehearsed into a demo- project', ok2.problems.length === 0);
  fs.appendFileSync(path.join(out, 'payslips.jsonl'), '\n');
  const tamp = await R.runRestore(makeStore({}, { project: 'demo-src' }), out, { project: 'demo-src', write: true, clock });
  s.ok('a backup whose checksum does not match is refused', tamp.problems.length > 0 && tamp.ops.length === 0);

  s.section('tagged types survive the JSON round trip');
  const fake = { toDate() {}, _seconds: 1760000000, _nanoseconds: 7 };
  const enc = C.encodeValue({ t: fake, n: [1, { x: fake }] });
  s.ok('timestamp encoded as a tagged object', enc.t.__t === 'timestamp' && enc.t.s === 1760000000 && enc.n[1].x.n === 7);
  const dec = C.decodeValue(JSON.parse(JSON.stringify(enc)), { timestamp: (v) => 'TS(' + v.s + ')' });
  s.eq('and decoded by the adapter', dec.t, 'TS(1760000000)');

  fs.rmSync(root, { recursive: true, force: true });
  return s;
};
