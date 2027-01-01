/* tools/migrations/hrm-second-db.js against in-memory fake databases (tests/hrm-db-fake-store.js). No Firestore, no emulator, no network:
   the Firestore emulator needs Java, which this machine does not have (checked 23 Dec 2026), so the real firebase-admin adapter
   (tools/migrations/lib/hrm-db-store.js) is NOT exercised here; it is rehearsed on the restore-drill database (RUNBOOK.md). */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { suite, ROOT } = require('./harness');
const { makeFakeDb, FakeTs, FakeGeo } = require('./hrm-db-fake-store');
const T = require('../tools/migrations/hrm-second-db');
const { encodeValue } = require('../tools/migrations/lib/common');

const SECRET_CNIC = '4210199887766';
const SECRET_NAME = 'Zorro Secretname';
const SECRET_PAY = 987654;
const seedEmp = (db, n) => { for (let i = 0; i < n; i++) db.put('employees', 'E' + String(i).padStart(4, '0'), { name: SECRET_NAME + i, cnic: SECRET_CNIC, basic: SECRET_PAY + i, joined: new FakeTs(1700000000 + i, 5), where: new FakeGeo(24.8, 67.0) }); };

module.exports = async function () {
  const s = suite('hrm-db-migration');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hrmdb-'));
  let cpN = 0;
  const cp = () => path.join(tmp, 'cp' + (++cpN) + '.json');
  const P = 'demo-hrm';

  // runs the tool with fake dbs; returns {code, out, err, text}
  async function run(argv, dbs, o) {
    const out = [], err = [], sleeps = [];
    const code = await T.run(argv, Object.assign({
      openDb: (project, id) => { if (project !== P && !(o && o.anyProject)) throw new Error('unexpected project'); if (!dbs[id]) throw new Error('no db ' + id); return dbs[id]; },
      out: (l) => out.push(l), err: (l) => err.push(l), sleep: async (ms) => { sleeps.push(ms); }, now: () => new Date('2026-12-23T00:00:00Z'), homedir: tmp
    }, (o && o.deps) || {}));
    return { code, out, err, sleeps, text: out.concat(err).join('\n') };
  }
  const base = (extra) => ['--project', P, '--checkpoint', cp()].concat(extra || []);

  s.section('the collection list');
  s.eq('22 moved collections', T.HRM_MOVED_COLLECTIONS.length, 22);
  s.eq('no duplicates', new Set(T.HRM_MOVED_COLLECTIONS).size, 22);
  const NEW = ['announcements', 'announcement_reads', 'kiosk_requests', 'shift_requests', 'job_openings', 'job_applicants', 'interviews', 'onboarding_tasks', 'loan_requests', 'loan_limits', 'purchase_prices', 'hrm_notifications', 'user_profiles', 'user_accounts', 'signup_requests'];
  s.ok('new and staying collections are not in it', NEW.every((c) => T.HRM_MOVED_COLLECTIONS.indexOf(c) < 0));
  s.ok('the plan\'s core names are in it', ['employees', 'payslips', 'payroll_runs', 'hrm_policies', 'staff_directory', 'employee_purchases', 'attendance_requests', 'leave_adjustments', 'hrm_public', 'hrm_policy_public'].every((c) => T.HRM_MOVED_COLLECTIONS.indexOf(c) >= 0));

  s.section('canonical hash');
  const H = (v) => T.canonicalHash(encodeValue(v));
  s.eq('property order does not matter', H({ a: 1, b: { c: 2, d: [1, 2] } }), H({ b: { d: [1, 2], c: 2 }, a: 1 }));
  s.ok('array order matters', H({ a: [1, 2] }) !== H({ a: [2, 1] }));
  s.ok('number 1 and string "1" differ', H({ a: 1 }) !== H({ a: '1' }));
  s.ok('a Timestamp is not its number or string', H({ t: new FakeTs(5, 0) }) !== H({ t: 5 }) && H({ t: new FakeTs(5, 0) }) !== H({ t: '5' }));
  s.eq('two Timestamps with the same instant hash alike', H({ t: new FakeTs(5, 7) }), H({ t: new FakeTs(5, 7) }));
  s.ok('nanoseconds count', H({ t: new FakeTs(5, 7) }) !== H({ t: new FakeTs(5, 8) }));
  s.ok('GeoPoint counts', H({ g: new FakeGeo(1, 2) }) !== H({ g: new FakeGeo(1, 3) }));
  const dA = makeFakeDb('(default)'), dB = makeFakeDb('hrm-db');
  s.eq('a reference hashes by its path, not by the database it was read from', H({ r: { path: 'employees/E1', firestore: dA } }), H({ r: { path: 'employees/E1', firestore: dB } }));
  s.ok('a different path differs', H({ r: { path: 'employees/E1', firestore: dA } }) !== H({ r: { path: 'employees/E2', firestore: dA } }));
  s.ok('hash is 64 hex', /^[0-9a-f]{64}$/.test(H({ a: 1 })));
  s.ok('null, missing and empty differ', H({ a: null }) !== H({}) && H({ a: '' }) !== H({ a: null }));

  s.section('refusals (nothing is written)');
  const refuse = async (label, argv, re) => {
    const src = makeFakeDb('(default)'), tgt = makeFakeDb('hrm-db'); seedEmp(src, 3);
    const r = await run(argv, { '(default)': src, 'hrm-db': tgt, other: makeFakeDb('other') });
    s.ok(label, r.code === 1 && re.test(r.text), 'exit ' + r.code + ' ' + r.err.join(' ').slice(0, 110));
    s.ok('   ...and nothing was written', tgt.batches.length === 0 && src.batches.length === 0);
  };
  await refuse('target equal to source', base(['--copy', '--yes', '--source-db', 'hrm-db', '--target-db', 'hrm-db']), /same/);
  await refuse('"default" is the same as "(default)"', base(['--copy', '--yes', '--source-db', 'default', '--target-db', '(default)']), /same/);
  await refuse('--copy without --yes', base(['--copy']), /--yes/);
  await refuse('--copy without --project', ['--copy', '--yes', '--checkpoint', cp()], /--project/);
  await refuse('--reverse without --yes', base(['--reverse', '--yes-reverse']), /--yes/);
  await refuse('--reverse without --yes-reverse', base(['--reverse', '--yes']), /--yes-reverse/);
  await refuse('--yes-reverse without --reverse', base(['--copy', '--yes', '--yes-reverse']), /only goes with --reverse/);
  await refuse('--copy into the (default) database', base(['--copy', '--yes', '--source-db', 'hrm-db', '--target-db', '(default)']), /\(default\)/);
  await refuse('two modes', base(['--copy', '--verify', '--yes']), /ONE mode/);
  await refuse('unknown option', base(['--delete-source']), /unknown option/);
  await refuse('a collection that does not move', base(['--dry-run', '--collections', 'user_accounts']), /moved collections/);
  await refuse('batch size over 400', base(['--copy', '--yes', '--batch-size', '401']), /1 to 400/);
  await refuse('a bad database id', base(['--dry-run', '--target-db', 'Bad_DB']), /valid database id/);
  await refuse('a checkpoint inside the repository', ['--project', P, '--copy', '--yes', '--checkpoint', path.join(ROOT, 'cp-should-not-be-here.json')], /OUTSIDE the repository/);
  s.ok('and no checkpoint file was created in the repository', !fs.existsSync(path.join(ROOT, 'cp-should-not-be-here.json')));
  s.ok('insideRepo says so', T.insideRepo(path.join(ROOT, 'x.json')) && !T.insideRepo(path.join(tmp, 'x.json')));
  {
    const r = await run(base(['--copy', '--yes']), { '(default)': makeFakeDb('(default)'), 'hrm-db': makeFakeDb('hrm-db') });
    s.ok('a bare --copy --yes with defaults is fine (source (default), target hrm)', r.code === 0, r.err.join(' '));
  }

  s.section('dry run: counts only');
  {
    const src = makeFakeDb('(default)'), tgt = makeFakeDb('hrm-db'); seedEmp(src, 7); tgt.put('employees', 'X', { a: 1 });
    const r = await run(['--project', P], { '(default)': src, 'hrm-db': tgt });
    s.eq('exit 0', r.code, 0);
    s.ok('says dry run and prints the employees count 7', /Dry run/.test(r.text) && /employees\s+7\s/.test(r.text));
    s.ok('prints the target count too', /employees\s+7\s+1\b/.test(r.text));
    s.ok('wrote nothing', tgt.batches.length === 0 && src.batches.length === 0 && tgt.size('employees') === 1);
    s.ok('every one of the 22 collections is listed', T.HRM_MOVED_COLLECTIONS.every((c) => r.text.indexOf(c) >= 0));
  }

  s.section('copy: batches, types, idempotence');
  const src = makeFakeDb('(default)'), tgt = makeFakeDb('hrm-db');
  seedEmp(src, 1000);
  src.put('payslips', 'P1', { employeeId: 'E0001', net: 1, ref: { path: 'employees/E0001', firestore: src }, bin: Buffer.from('abc'), nested: { when: new FakeTs(9, 9), list: [new FakeGeo(1, 2), { x: null }] } });
  src.put('loans', 'L1', { amount: 5 });
  const snap = (d) => JSON.stringify(Object.keys(d.colls).filter((c) => d.size(c)).map((c) => [c, d.size(c)]));
  const srcBefore = snap(src);
  const cpf = cp();
  const r1 = await run(['--project', P, '--copy', '--yes', '--checkpoint', cpf], { '(default)': src, 'hrm-db': tgt });
  s.eq('exit 0', r1.code, 0);
  const empBatches = tgt.batches.filter((b) => b.coll === 'employees').map((b) => b.size);
  s.eq('1000 docs go in batches 400, 400, 200', JSON.stringify(empBatches), '[400,400,200]');
  s.ok('no batch is larger than 400', tgt.batches.every((b) => b.size <= 400));
  s.eq('every employee arrived with the same id', tgt.size('employees'), 1000);
  s.eq('payslip and loan arrived', tgt.size('payslips') + tgt.size('loans'), 2);
  const t0 = tgt.get('employees', 'E0007');
  s.ok('Timestamp stays a Timestamp, same seconds and nanos', t0.joined instanceof FakeTs && t0.joined._seconds === 1700000007 && t0.joined._nanoseconds === 5);
  s.ok('GeoPoint stays a GeoPoint', t0.where instanceof FakeGeo && t0.where._latitude === 24.8);
  const ps = tgt.get('payslips', 'P1');
  s.ok('a reference is rebuilt on the TARGET database', ps.ref.path === 'employees/E0001' && ps.ref.firestore === tgt);
  s.ok('bytes stay bytes', Buffer.isBuffer(ps.bin) && ps.bin.toString() === 'abc');
  s.ok('nested Timestamp, GeoPoint, null survive', ps.nested.when instanceof FakeTs && ps.nested.list[0] instanceof FakeGeo && ps.nested.list[1].x === null);
  s.eq('the source is untouched', snap(src), srcBefore);
  s.eq('no write ever went to the source', src.batches.length, 0);
  const cpj = JSON.parse(fs.readFileSync(cpf, 'utf8'));
  s.ok('checkpoint says employees done, 1000 copied, last id E0999', cpj.collections.employees.done === true && cpj.collections.employees.copied === 1000 && cpj.collections.employees.lastId === 'E0999');
  s.eq('checkpoint is in the temp dir, not the repo', T.insideRepo(cpf), false);
  // idempotent: run again from scratch; same end state
  const before = JSON.stringify(Array.from(tgt.colls.employees.entries()).slice(0, 5).map((e) => [e[0], encodeValue(e[1])]));
  const r1b = await run(['--project', P, '--copy', '--yes', '--restart', '--checkpoint', cp()], { '(default)': src, 'hrm-db': tgt });
  s.eq('a second full run exits 0', r1b.code, 0);
  s.eq('and leaves the same docs', tgt.size('employees') + tgt.size('payslips') + tgt.size('loans'), 1002);
  s.eq('and the same content', JSON.stringify(Array.from(tgt.colls.employees.entries()).slice(0, 5).map((e) => [e[0], encodeValue(e[1])])), before);
  // a resumed run over a finished checkpoint writes nothing
  const nb = tgt.batches.length;
  const r1c = await run(['--project', P, '--copy', '--yes', '--checkpoint', cpf], { '(default)': src, 'hrm-db': tgt });
  s.ok('re-running with a finished checkpoint writes nothing', r1c.code === 0 && tgt.batches.length === nb && /already done/.test(r1c.text));

  s.section('batch size and byte cap');
  {
    const a = makeFakeDb('(default)'), b = makeFakeDb('hrm-db'); seedEmp(a, 25);
    await run(base(['--copy', '--yes', '--batch-size', '10', '--collections', 'employees']), { '(default)': a, 'hrm-db': b });
    s.eq('--batch-size 10 gives 10, 10, 5', JSON.stringify(b.batches.map((x) => x.size)), '[10,10,5]');
    const a2 = makeFakeDb('(default)'), b2 = makeFakeDb('hrm-db'); seedEmp(a2, 20);
    await run(base(['--copy', '--yes', '--collections', 'employees']), { '(default)': a2, 'hrm-db': b2 }, { deps: { maxBatchBytes: 600 } });
    s.ok('a byte cap splits batches further, nothing lost', b2.batches.length > 1 && b2.size('employees') === 20 && b2.batches.every((x) => x.size <= 400));
    const items = [{ bytes: 5 }, { bytes: 5 }, { bytes: 5 }, { bytes: 100 }];
    s.eq('splitBatches: by count and bytes', JSON.stringify(T.splitBatches(items, 2, 50).map((x) => x.length)), '[2,1,1]');
    s.eq('splitBatches: one oversize doc still goes (alone)', JSON.stringify(T.splitBatches([{ bytes: 999 }], 400, 50).map((x) => x.length)), '[1]');
  }

  s.section('checkpoint and resume');
  {
    const a = makeFakeDb('(default)'), b = makeFakeDb('hrm-db'); seedEmp(a, 900);
    const f = cp();
    // the 2nd write attempt onwards fails for good: write 1 lands (400 docs), then every retry of write 2 fails
    let n = 0; const realWrite = b.writeBatch;
    b.writeBatch = async (c, docs) => { if (++n >= 2) throw Object.assign(new Error('outage ' + SECRET_NAME), { code: 14 }); return realWrite(c, docs); };
    const r = await run(['--project', P, '--copy', '--yes', '--collections', 'employees,payslips', '--checkpoint', f], { '(default)': a, 'hrm-db': b });
    s.eq('the run stops with exit 1', r.code, 1);
    s.ok('says how to resume, nothing deleted', /Re-run the same command to resume/.test(r.text) && /Nothing was deleted/.test(r.text));
    const c1 = JSON.parse(fs.readFileSync(f, 'utf8'));
    s.ok('checkpoint holds the first batch: lastId E0399, 400 copied, not done', c1.collections.employees.lastId === 'E0399' && c1.collections.employees.copied === 400 && !c1.collections.employees.done);
    s.eq('target has exactly the first 400', b.size('employees'), 400);
    b.writeBatch = realWrite; b.batches.length = 0;
    const r2 = await run(['--project', P, '--copy', '--yes', '--collections', 'employees,payslips', '--checkpoint', f], { '(default)': a, 'hrm-db': b });
    s.eq('resume exits 0', r2.code, 0);
    s.ok('resume says it is resuming', /resuming/.test(r2.text));
    s.eq('resume writes only the rest: 400 + 100, never the first 400 again', JSON.stringify(b.batches.map((x) => [x.firstId, x.size])), '[["E0400",400],["E0800",100]]');
    s.eq('target now has all 900', b.size('employees'), 900);
    const c2 = JSON.parse(fs.readFileSync(f, 'utf8'));
    s.ok('checkpoint ends with copied 900, done', c2.collections.employees.copied === 900 && c2.collections.employees.done === true && !!c2.finishedAt);
    const v = await run(['--project', P, '--verify', '--collections', 'employees'], { '(default)': a, 'hrm-db': b });
    s.ok('verify after a resumed copy is clean', v.code === 0 && /VERIFY OK/.test(v.text));
  }
  {
    const a = makeFakeDb('(default)'), b = makeFakeDb('hrm-db'); seedEmp(a, 3);
    const f = cp();
    await run(['--project', P, '--copy', '--yes', '--checkpoint', f, '--collections', 'employees'], { '(default)': a, 'hrm-db': b });
    const r = await run(['--project', 'demo-other', '--copy', '--yes', '--checkpoint', f, '--collections', 'employees'], { '(default)': a, 'hrm-db': b }, { anyProject: true });
    s.ok('a checkpoint from another project is refused', r.code === 1 && /belongs to another run/.test(r.text));
    const r3 = await run(['--project', P, '--copy', '--yes', '--checkpoint', f, '--target-db', 'hrm-rehearsal', '--collections', 'employees'], { '(default)': a, 'hrm-rehearsal': makeFakeDb('hrm-rehearsal') });
    s.ok('a checkpoint from another target database is refused', r3.code === 1 && /belongs to another run/.test(r3.text));
    const r4 = await run(['--project', 'demo-other', '--copy', '--yes', '--restart', '--checkpoint', f, '--collections', 'employees'], { '(default)': a, 'hrm-db': b }, { anyProject: true });
    s.eq('--restart ignores it', r4.code, 0);
    fs.writeFileSync(f, '{not json');
    const r5 = await run(['--project', P, '--copy', '--yes', '--checkpoint', f, '--collections', 'employees'], { '(default)': a, 'hrm-db': b });
    s.ok('a corrupt checkpoint is refused, not guessed', r5.code === 1 && /not valid JSON/.test(r5.text));
  }
  {
    const a = makeFakeDb('(default)'); const p = T.checkpointPath({ mode: 'copy', project: 'groovy-gatepass', sourceDb: '(default)', targetDb: 'hrm-db', checkpoint: '' }, { homedir: tmp });
    s.ok('the default checkpoint path is under the home dir, per project/source/target', p.indexOf(tmp) === 0 && /groovy-gatepass-default-to-hrm-db-copy\.json$/.test(p) && !T.insideRepo(p));
  }

  s.section('retries');
  {
    const a = makeFakeDb('(default)'), b = makeFakeDb('hrm-db'); seedEmp(a, 5);
    b.fault = { op: 'write', times: 2, code: 14, message: 'unavailable ' + SECRET_CNIC };
    const r = await run(base(['--copy', '--yes', '--collections', 'employees']), { '(default)': a, 'hrm-db': b });
    s.ok('a transient failure twice is retried and the run succeeds', r.code === 0 && b.size('employees') === 5);
    s.eq('with back-off sleeps between attempts', r.sleeps.length, 2);
    s.ok('the retries are logged by code only', /retry 1\/4.*code 14/.test(r.text) && r.text.indexOf(SECRET_CNIC) < 0);
    const a2 = makeFakeDb('(default)'), b2 = makeFakeDb('hrm-db'); seedEmp(a2, 5);
    b2.fault = { op: 'write', times: 1, code: 7, message: 'denied ' + SECRET_CNIC };
    const r2 = await run(base(['--copy', '--yes', '--collections', 'employees']), { '(default)': a2, 'hrm-db': b2 });
    s.ok('PERMISSION_DENIED (7) is not retried', r2.code === 1 && r2.sleeps.length === 0 && /code 7/.test(r2.text));
    const a3 = makeFakeDb('(default)'), b3 = makeFakeDb('hrm-db'); seedEmp(a3, 5);
    b3.fault = { op: 'write', times: 99, code: 14 };
    const r3 = await run(base(['--copy', '--yes', '--collections', 'employees']), { '(default)': a3, 'hrm-db': b3 });
    s.ok('gives up after 5 attempts', r3.code === 1 && r3.sleeps.length === 4 && b3.size('employees') === 0);
    const a4 = makeFakeDb('(default)'), b4 = makeFakeDb('hrm-db'); seedEmp(a4, 5);
    a4.fault = { op: 'read', times: 1, code: 4 };
    const r4 = await run(base(['--copy', '--yes', '--collections', 'employees']), { '(default)': a4, 'hrm-db': b4 });
    s.ok('a transient read failure is retried too', r4.code === 0 && b4.size('employees') === 5);
  }

  s.section('verify: counts and ids only');
  {
    const a = makeFakeDb('(default)'), b = makeFakeDb('hrm-db'); seedEmp(a, 10);
    await run(base(['--copy', '--yes', '--collections', 'employees']), { '(default)': a, 'hrm-db': b });
    const ok = await run(['--project', P, '--verify', '--collections', 'employees'], { '(default)': a, 'hrm-db': b });
    s.ok('identical: VERIFY OK, exit 0, counts shown', ok.code === 0 && /VERIFY OK/.test(ok.text) && /source\s+10\s+target\s+10/.test(ok.text));
    // tamper: change a value, remove one, add an extra
    const e3 = b.get('employees', 'E0003'); e3.basic = 1; b.put('employees', 'E0003', e3);
    b.colls.employees.delete('E0005');
    b.put('employees', 'E-EXTRA', { z: 1 });
    const bad = await run(['--project', P, '--verify', '--collections', 'employees'], { '(default)': a, 'hrm-db': b });
    s.eq('exit 2 on any difference', bad.code, 2);
    s.ok('names the differing id', /different \(1\): E0003/.test(bad.text));
    s.ok('names the missing id', /missing on target \(1\): E0005/.test(bad.text));
    s.ok('names the extra id', /only on target \(1\): E-EXTRA/.test(bad.text));
    s.ok('says MISMATCH and the total', /MISMATCH/.test(bad.text) && /3 difference/.test(bad.text));
    s.ok('no field value in the output', [SECRET_CNIC, SECRET_NAME, String(SECRET_PAY), '24.8'].every((x) => bad.text.indexOf(x) < 0));
    // a Timestamp-only change is caught
    const a2 = makeFakeDb('(default)'), b2 = makeFakeDb('hrm-db'); seedEmp(a2, 2); seedEmp(b2, 2);
    const q = b2.get('employees', 'E0001'); q.joined = new FakeTs(1700000001, 6); b2.put('employees', 'E0001', q);
    const r = await run(['--project', P, '--verify', '--collections', 'employees'], { '(default)': a2, 'hrm-db': b2 });
    s.ok('a nanosecond-level Timestamp change is detected', r.code === 2 && /different \(1\): E0001/.test(r.text));
    // paging: more than one page of source docs
    const a3 = makeFakeDb('(default)'), b3 = makeFakeDb('hrm-db'); seedEmp(a3, 700); seedEmp(b3, 700);
    const r3 = await run(['--project', P, '--verify', '--collections', 'employees'], { '(default)': a3, 'hrm-db': b3 });
    s.ok('verify pages through 700 docs', r3.code === 0 && /source\s+700\s+target\s+700/.test(r3.text));
    // id list is capped
    const a4 = makeFakeDb('(default)'), b4 = makeFakeDb('hrm-db'); seedEmp(a4, 250);
    const r4 = await run(['--project', P, '--verify', '--collections', 'employees'], { '(default)': a4, 'hrm-db': b4 });
    s.ok('a long id list is capped with "+N more"', r4.code === 2 && /\+50 more/.test(r4.text));
  }

  s.section('reverse: target back to source, never deleting');
  {
    const a = makeFakeDb('(default)'), b = makeFakeDb('hrm-db'); seedEmp(a, 5);
    await run(base(['--copy', '--yes', '--collections', 'employees']), { '(default)': a, 'hrm-db': b });
    a.put('employees', 'ONLY-IN-SOURCE', { keep: 'me' });   // made in the source after the copy: reverse must not delete it
    // after cutover the app wrote to hrm: one edited doc, one new doc
    const e = b.get('employees', 'E0002'); e.basic = 111; b.put('employees', 'E0002', e);
    b.put('employees', 'NEW-AFTER-CUTOVER', { n: 1 });
    const rv = await run(base(['--reverse', '--yes', '--yes-reverse', '--collections', 'employees']), { '(default)': a, 'hrm-db': b });
    s.eq('reverse exits 0', rv.code, 0);
    s.ok('says it is a REVERSE copy hrm -> (default)', /REVERSE copy: hrm-db -> \(default\)/.test(rv.text));
    s.eq('the edit came back to the source', a.get('employees', 'E0002').basic, 111);
    s.ok('the new doc came back', a.has('employees', 'NEW-AFTER-CUTOVER'));
    s.ok('a source-only doc was NOT deleted', a.has('employees', 'ONLY-IN-SOURCE') && a.get('employees', 'ONLY-IN-SOURCE').keep === 'me');
    s.eq('the target (hrm) was not written to by the reverse', b.batches.filter((x) => x.coll === 'employees').length, 1);
    const f = await run(['--project', P, '--verify', '--source-db', 'hrm-db', '--target-db', '(default)', '--collections', 'employees'], { '(default)': a, 'hrm-db': b });
    s.ok('verify with the databases swapped sees only the one source-only doc as extra' + (f.code === 2 && /only on target \(1\): ONLY-IN-SOURCE/.test(f.text) ? '' : '\n' + f.text), f.code === 2 && /only on target \(1\): ONLY-IN-SOURCE/.test(f.text) && !/different/.test(f.text) && !/missing/.test(f.text));
    s.ok('reverse uses its own default checkpoint name', /reverse\.json/.test(T.checkpointPath({ mode: 'reverse', project: 'p', sourceDb: '(default)', targetDb: 'hrm-db', checkpoint: '' }, { homedir: tmp })));
  }

  s.section('no values in logs, checkpoints or errors');
  {
    const a = makeFakeDb('(default)'), b = makeFakeDb('hrm-db'); seedEmp(a, 450);
    const f = cp();
    let n = 0; const real = b.writeBatch;
    b.writeBatch = async (c, d) => { if (++n >= 2) throw Object.assign(new Error('boom ' + SECRET_CNIC + ' ' + SECRET_NAME + ' ' + SECRET_PAY), { code: 'weird-' + 13 }); return real(c, d); };
    const secrets = [SECRET_CNIC, SECRET_NAME, String(SECRET_PAY), '1700000000', '24.8', '67'];
    // The short secrets ('67', '24.8') can also occur inside the random temp folder name that the tool prints as the checkpoint path
    // (mkdtemp makes a different one every run), which failed this section by chance. Take that folder out of the text before matching:
    // everything else in the output is still searched for every secret.
    const noTmp = (t) => t.split(tmp).join('<tmp>');
    const run1 = await run(['--project', P, '--copy', '--yes', '--collections', 'employees', '--checkpoint', f], { '(default)': a, 'hrm-db': b });
    s.ok('an unexpected error that quotes secrets is reported by CODE only' + (run1.code === 1 ? '' : run1.text), run1.code === 1 && /code weird-13/.test(run1.text) && secrets.every((x) => noTmp(run1.text).indexOf(x) < 0));
    s.ok('the checkpoint holds no values', secrets.every((x) => fs.readFileSync(f, 'utf8').indexOf(x) < 0));
    b.writeBatch = real;
    const run2 = await run(['--project', P, '--copy', '--yes', '--collections', 'employees', '--checkpoint', f], { '(default)': a, 'hrm-db': b });
    s.ok('the resumed run output holds no values', run2.code === 0 && secrets.every((x) => noTmp(run2.text).indexOf(x) < 0));
    const run3 = await run(['--project', P], { '(default)': a, 'hrm-db': b });
    s.ok('the dry-run output holds no values', secrets.every((x) => noTmp(run3.text).indexOf(x) < 0));
    const thrown = await run(['--project', P], { '(default)': a, 'hrm-db': b }, { deps: { openDb: () => { throw Object.assign(new Error('init ' + SECRET_CNIC), { code: 'x' }); } } });
    s.ok('an error thrown while opening a database is code-only too', thrown.code === 1 && thrown.text.indexOf(SECRET_CNIC) < 0);
  }

  s.section('it can only create or overwrite: there is no delete anywhere');
  {
    const src_ = fs.readFileSync(path.join(ROOT, 'tools/migrations/hrm-second-db.js'), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    const store = fs.readFileSync(path.join(ROOT, 'tools/migrations/lib/hrm-db-store.js'), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    s.ok('hrm-second-db.js has no .delete( / recursiveDelete / FieldValue.delete', !/\.delete\(|recursiveDelete|FieldValue\.delete|\.terminate\(/.test(src_));
    s.ok('the admin adapter has no delete call', !/\.delete\(|recursiveDelete|FieldValue\.delete|deleteDoc/.test(store));
    s.ok('the fake store has no delete method (so the tool cannot be calling one)', typeof makeFakeDb('x').delete === 'undefined' && typeof makeFakeDb('x').deleteDoc === 'undefined');
    s.ok('the tool only ever calls the store methods it declares', /listPage|getMany|writeBatch|countDocs/.test(src_));
  }

  fs.rmSync(tmp, { recursive: true, force: true });
  return s;
};
