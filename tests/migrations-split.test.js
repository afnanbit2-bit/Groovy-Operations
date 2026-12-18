/* tools/migrations/split-employee-private.js (copy | verify | remove-old | rollback) against the in-memory fake and
   the synthetic 596-doc fixture. Nothing here touches Firebase. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { suite } = require('./harness');
const { makeStore, clone } = require('./migrations-fake-store');
const { makeBase, SENTINELS } = require('./fixtures/migrations-employees-synthetic');
const S = require('../tools/migrations/split-employee-private');
const B = require('../tools/migrations/backup');
const { PRIVATE_FIELDS } = require('../tools/migrations/lib/private-fields');
const { stable } = require('../tools/migrations/lib/common');

const T0 = new Date('2026-12-18T10:00:00Z');
const clockAt = (d) => () => d;

module.exports = async function () {
  const s = suite('migrations-split');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-split-'));
  let n = 0;
  const out = () => path.join(root, 'r' + (++n));
  const base = makeBase();
  const run = (store, cmd, o) => S.runSplit(store, cmd, Object.assign({ project: 'demo-test', out: out(), clock: clockAt(T0) }, o || {}));
  const readFiles = (dir) => fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  const emp = (st, id) => st.docs.get('employees/' + id);
  const nonPriv = (d) => { const o = {}; Object.keys(d).forEach((k) => { if (!PRIVATE_FIELDS.includes(k)) o[k] = d[k]; }); return o; };
  const ids = Object.keys(base.seed).filter((k) => /^employees\/[^/]+$/.test(k)).map((k) => k.split('/')[1]);

  s.section('which fields are private');
  s.ok('the list holds salary, CNIC, bank and the loan / advance figures', ['basicSalary', 'cnic', 'bankAccount', 'loanBalance', 'advanceBalance', 'loanMonthlyDeduction'].every((f) => PRIVATE_FIELDS.includes(f)));
  s.ok('name, department, status, k40UserId, username and paygrade stay on employees', ['name', 'department', 'status', 'k40UserId', 'username', 'paygrade', 'phone'].every((f) => !PRIVATE_FIELDS.includes(f)));

  s.section('copy (Phase A): dry run, apply, idempotent');
  const st = makeStore(base.seed);
  const before = JSON.stringify(st.snapshot());
  const dry = await run(st, 'copy');
  s.ok('dry run: no write() call, content unchanged', st.batches === 0 && JSON.stringify(st.snapshot()) === before);
  s.eq('dry run: 596 creates intended', dry.intendedWrites, 596);
  const ap = await run(st, 'copy', { write: true });
  s.eq('apply: 596 private docs written', ap.written, 596);
  s.eq('employee_private has 596 docs', [...st.docs.keys()].filter((k) => k.startsWith('employee_private/')).length, 596);
  const aid = base.activeIds[2];
  const p = st.docs.get('employee_private/' + aid);
  s.ok('private doc carries the private fields, equal to the originals', PRIVATE_FIELDS.filter((f) => f in base.seed['employees/' + aid]).every((f) => JSON.stringify(p[f]) === JSON.stringify(base.seed['employees/' + aid][f])));
  s.ok('private doc carries no public field (no name, department, username)', !('name' in p) && !('department' in p) && !('username' in p));
  s.ok('migration meta recorded', p.migration && p.migration.from === 'employees' && p.migration.schema === 1);
  s.ok('originals are untouched by copy', ids.every((id) => JSON.stringify(emp(st, id)) === JSON.stringify(base.seed['employees/' + id])));
  s.ok('copy never deletes or updates employees', st.committed.every((o) => o.path.startsWith('employee_private/') && o.op === 'set'));
  const b1 = st.batches;
  const again = await run(st, 'copy', { write: true });
  s.ok('copy again: nothing to do, no write()', again.written === 0 && st.batches === b1);
  st.docs.get('employee_private/' + aid).basicSalary = 1;  // drift: someone changed the private doc
  const keep = await run(st, 'copy', { write: true });
  s.ok('a differing private doc is left alone by default and reported', keep.written === 0 && keep.rows.some((r) => r.id === aid && r.action === 'differs-left-alone'));
  await run(st, 'copy', { write: true, refresh: true });
  s.eq('--refresh restores it from employees', st.docs.get('employee_private/' + aid).basicSalary, base.seed['employees/' + aid].basicSalary);

  s.section('verify (Phase C): field by field, hashes only');
  const ok = await run(st, 'verify');
  s.ok('all 596 match, exit code 0', ok.exitCode === 0 && ok.rows.every((r) => r.action === 'match'));
  const bBefore = st.batches;
  await run(st, 'verify');
  s.eq('(no write() call at all)', st.batches, bBefore);
  const bad = makeStore(st.snapshot());
  bad.docs.get('employee_private/' + aid).basicSalary = 99999999;
  delete bad.docs.get('employee_private/' + base.activeIds[3]).cnic;
  bad.docs.get('employees/' + base.activeIds[4]).bankAccount = 'CHANGED-' + SENTINELS.bankPrefix;
  bad.docs.set('employee_private/orphan-x', { basicSalary: 1 });
  const v1 = await run(bad, 'verify', { salt: Buffer.from('a') });
  const v2 = await run(bad, 'verify', { salt: Buffer.from('b') });
  const by = (r, id) => r.rows.find((x) => x.id === id);
  s.ok('a changed value is flagged "differs" with the field named', by(v1, aid).action === 'differs' && by(v1, aid).fields.basicSalary.status === 'differs');
  s.ok('a field missing from the private doc is flagged', by(v1, base.activeIds[3]).fields.cnic.status === 'missing-in-private');
  s.ok('an orphan private doc is flagged', by(v1, 'orphan-x').action === 'orphan-private-doc');
  s.eq('exit code 2 when anything is not a match', v1.exitCode, 2);
  const h1 = by(v1, aid).fields.basicSalary.employeesHash, h2 = by(v2, aid).fields.basicSalary.employeesHash;
  s.ok('hashes are short and differ between runs (random salt), so they cannot be looked up', /^[0-9a-f]{10}$/.test(h1) && h1 !== h2);
  const vtext = readFiles(v1.outDir) + readFiles(v2.outDir);
  s.ok('the verify report holds no salary, bank or CNIC value', !new RegExp(String(SENTINELS.salaryBase).slice(0, 5) + '\\d').test(vtext) && vtext.indexOf(SENTINELS.bankPrefix) < 0 && !/\b9\d{12}\b/.test(vtext) && !/99999999/.test(vtext));

  s.section('remove-old (Phase D): needs the go, a verified fresh backup, and a matching private doc');
  const rm = makeStore(st.snapshot(), { project: 'demo-test' });
  const dryRm = await run(rm, 'remove-old');
  s.ok('dry run: nothing written', rm.batches === 0 && dryRm.intendedWrites === 596);
  const noGo = await run(rm, 'remove-old', { write: true, backupDir: '' });
  s.ok('apply without --confirm-remove-old and a backup is refused', noGo.written === 0 && noGo.problems.length === 2);
  const bdir = path.join(root, 'backup-ok');
  await B.runBackup(rm, { out: bdir, write: true, clock: clockAt(T0) });
  const noConfirm = await run(rm, 'remove-old', { write: true, backupDir: bdir });
  s.ok('a valid backup alone is not enough (needs --confirm-remove-old)', noConfirm.written === 0 && noConfirm.problems.some((x) => /confirm-remove-old/.test(x)));
  const stale = await run(rm, 'remove-old', { write: true, confirmRemoveOld: true, backupDir: bdir, clock: clockAt(new Date('2026-12-21T10:00:00Z')) });
  s.ok('a backup older than 24 h is refused', stale.written === 0 && stale.problems.some((x) => /old/.test(x)));
  const wrongProj = await run(rm, 'remove-old', { write: true, confirmRemoveOld: true, backupDir: bdir, project: 'groovy-other' });
  s.ok('a backup from another project is refused', wrongProj.written === 0 && wrongProj.problems.some((x) => /not "groovy-other"/.test(x)));
  const partialB = path.join(root, 'backup-partial');
  await B.runBackup(rm, { out: partialB, write: true, collections: ['employees'], clock: clockAt(T0) });
  const noPriv = await run(rm, 'remove-old', { write: true, confirmRemoveOld: true, backupDir: partialB });
  s.ok('a backup without employee_private is refused', noPriv.written === 0 && noPriv.problems.some((x) => /employee_private/.test(x)));
  const driftId = base.activeIds[5];
  rm.docs.get('employee_private/' + driftId).loanBalance = 4242;   // a doc that no longer matches
  rm.docs.get('employees/' + driftId).loanBalance = 0;
  const real = await run(rm, 'remove-old', { write: true, confirmRemoveOld: true, backupDir: bdir });
  s.ok('a doc whose private copy differs is BLOCKED and untouched', real.rows.some((r) => r.id === driftId && r.action === 'blocked') && 'basicSalary' in emp(rm, driftId));
  const removed = ids.filter((id) => id !== driftId);
  s.ok('every other doc loses all private fields', removed.every((id) => PRIVATE_FIELDS.every((f) => !(f in emp(rm, id)))));
  s.ok('and keeps every other field exactly', removed.every((id) => JSON.stringify(nonPriv(emp(rm, id))) === JSON.stringify(nonPriv(base.seed['employees/' + id]))));
  s.ok('only update ops on employees were sent', rm.committed.filter((o) => o.path.startsWith('employee_private/')).length === 0 && rm.committed.every((o) => o.op === 'update'));
  const rmAgain = await run(rm, 'remove-old', { write: true, confirmRemoveOld: true, backupDir: bdir });
  s.eq('remove-old again: only the blocked doc is left, no new writes', rmAgain.written, 0);

  s.section('rollback (Phase E)');
  const rb = makeStore(rm.snapshot());
  const dryRb = await run(rb, 'rollback');
  s.ok('dry run: nothing written, plan counts the docs', rb.batches === 0 && dryRb.intendedWrites === 595);
  const rbReal = await run(rb, 'rollback', { write: true });
  s.ok('apply restores the fields from employee_private', removed.every((id) => PRIVATE_FIELDS.filter((f) => f in base.seed['employees/' + id]).every((f) => JSON.stringify(emp(rb, id)[f]) === JSON.stringify(base.seed['employees/' + id][f]))));
  s.ok('a doc that kept its field with a different value is NOT overwritten by default', emp(rb, driftId).loanBalance === 0);
  s.ok('employee_private is kept by default', [...rb.docs.keys()].some((k) => k.startsWith('employee_private/')));
  const rbAgain = await run(rb, 'rollback', { write: true });
  s.eq('rollback again: nothing to do', rbAgain.written, 0);
  await run(rb, 'rollback', { write: true, overwriteDiffering: true });
  s.eq('--overwrite-differing replaces the different value', emp(rb, driftId).loanBalance, 4242);
  const rb2 = makeStore(rm.snapshot());
  await run(rb2, 'rollback', { write: true, dropPrivate: true });
  s.ok('--drop-private deletes the private docs AFTER restoring', [...rb2.docs.keys()].filter((k) => k.startsWith('employee_private/')).length === 0 && removed.every((id) => 'basicSalary' in emp(rb2, id)));
  const first = rb2.committed.findIndex((o) => o.op === 'delete'), lastRestore = rb2.committed.map((o) => o.op).lastIndexOf('update');
  s.ok('order: every restore lands before the first delete', first > lastRestore);
  const rb3 = makeStore(rm.snapshot());
  const fromB = await run(rb3, 'rollback', { write: true, fromBackup: bdir });
  s.ok('--from-backup restores from the backup file instead', removed.every((id) => JSON.stringify(emp(rb3, id).basicSalary) === JSON.stringify(base.seed['employees/' + id].basicSalary)) && fromB.problems.length === 0);
  const noBk = await run(makeStore(rm.snapshot()), 'rollback', { write: true, fromBackup: path.join(root, 'nope') });
  s.ok('--from-backup with a bad folder stops', noBk.problems.length > 0 && noBk.written === 0);

  s.section('round trip and reports');
  const rt = makeStore(base.seed);
  await run(rt, 'copy', { write: true });
  const bd2 = path.join(root, 'backup-rt');
  await B.runBackup(rt, { out: bd2, write: true, clock: clockAt(T0) });
  await run(rt, 'remove-old', { write: true, confirmRemoveOld: true, backupDir: bd2 });
  s.ok('after remove-old no employee doc holds a private field', ids.every((id) => PRIVATE_FIELDS.every((f) => !(f in emp(rt, id)))));
  await run(rt, 'rollback', { write: true });
  s.ok('copy -> remove-old -> rollback gives back every employee doc exactly', ids.every((id) => stable(emp(rt, id)) === stable(base.seed['employees/' + id])));
  const allText = [dry, ap, keep, noGo, real, rbReal, fromB].map((r) => readFiles(r.outDir)).join('\n');
  s.ok('no report or write log holds a salary, bank account, CNIC or phone value', !new RegExp(String(SENTINELS.salaryBase).slice(0, 5) + '\\d').test(allText) && allText.indexOf(SENTINELS.bankPrefix) < 0 && !/\b9\d{12}\b/.test(allText) && !/0399\d{7}/.test(allText));
  const lg = fs.readFileSync(path.join(ap.outDir, 'writes.log.jsonl'), 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  s.ok('write log: an intended and a done line per write, field names only', lg.filter((l) => l.mode === 'intended').length === 596 && lg.filter((l) => l.mode === 'done').length === 596 && Array.isArray(lg[0].fields));
  let threw = ''; try { await run(makeStore({}), 'explode'); } catch (e) { threw = e.message; }
  s.ok('an unknown subcommand is refused', /unknown subcommand/.test(threw));

  fs.rmSync(root, { recursive: true, force: true });
  return s;
};
