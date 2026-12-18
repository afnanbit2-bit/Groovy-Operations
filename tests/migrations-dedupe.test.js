/* tools/migrations/dedupe-employees.js against an in-memory Firestore fake (tests/migrations-fake-store.js) and a
   synthetic 596-doc fixture (tests/fixtures/migrations-employees-synthetic.js). Nothing here touches Firebase. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { suite } = require('./harness');
const { makeStore, clone } = require('./migrations-fake-store');
const { makeBase, addEdgeCases, SENTINELS } = require('./fixtures/migrations-employees-synthetic');
const D = require('../tools/migrations/dedupe-employees');
const C = require('../tools/migrations/lib/common');

const clock = () => new Date('2026-12-18T10:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mig-dedupe-'));
const readAll = (dir) => fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');

module.exports = async function () {
  const s = suite('migrations-dedupe');
  const dirs = [];
  const out = () => { const d = tmp(); dirs.push(d); return d; };
  const run = (store, o) => D.runDedupe(store, Object.assign({ project: 'demo-test', out: out(), clock }, o || {}));
  const empDocs = (store) => Object.keys(store.snapshot()).filter((k) => /^employees\/[^/]+$/.test(k));

  s.section('guard (--apply needs --confirm-project equal to --project)');
  const thrown = (f) => { try { f(); return ''; } catch (e) { return e.message; } };
  s.ok('no --project is refused', /--project/.test(thrown(() => C.guard({}))));
  s.ok('default is a dry run', C.guard({ project: 'demo-x' }).dryRun === true && C.guard({ project: 'demo-x' }).apply === false);
  s.ok('--apply without --confirm-project is refused', /confirm-project/.test(thrown(() => C.guard({ project: 'demo-x', apply: true }))));
  s.ok('--apply with a different --confirm-project is refused', /confirm-project/.test(thrown(() => C.guard({ project: 'demo-x', apply: true, 'confirm-project': 'demo-y' }))));
  s.ok('--apply with the matching --confirm-project passes', C.guard({ project: 'demo-x', apply: true, 'confirm-project': 'demo-x' }).apply === true);
  s.ok('--apply with --dry-run is refused', /cannot be used together/.test(thrown(() => C.guard({ project: 'demo-x', apply: true, 'dry-run': true, 'confirm-project': 'demo-x' }))));

  s.section('normalisers');
  s.eq('name: case, spaces, punctuation', D.normName('  BARIN   keldal. '), 'barin keldal');
  s.eq('phone +92 form equals 03 form', D.normPhone('+92 399 1234567'), D.normPhone('0399-1234567'));
  s.eq('cnic dashed equals 13 digits', D.normCnic('90000-0000011-1'), D.normCnic('9000000000111'));
  s.eq('a short cnic is ignored', D.normCnic('123456'), '');
  s.eq('machine id trimmed, "0" means none', D.normMachine(' 42 ') + '|' + D.normMachine('0'), '42|');

  s.section('grouping the 596-doc shape');
  const base = makeBase();
  const store = makeStore(base.seed);
  const docs = (await store.listDocs('employees')).map((d) => Object.assign({}, d.data, { _id: d.id }));
  const hist = await D.loadHistory(store);
  const plan = D.buildPlan(docs, hist, {});
  s.eq('596 employee docs read', plan.stats.totalDocs, 596);
  s.eq('39 people', plan.stats.people, 39);
  s.eq('557 duplicates to archive', plan.stats.duplicatesToArchive, 557);
  s.eq('no ambiguous group in the clean shape', plan.stats.ambiguousGroups, 0);
  s.eq('every active person is kept', plan.stats.activeKept, 39);
  const allMapped = base.activeIds.every((a) => base.dupIdsByPerson[a].every((d) => plan.idMap[d] === a));
  s.ok('every duplicate maps to ITS person\'s active record', allMapped);
  s.ok('no active record is ever archived', base.activeIds.every((a) => !plan.idMap[a]));
  s.ok('confidence is high for every row at the default floor', plan.archive.every((x) => x.confidence === 'high'));

  s.section('ambiguity and "never merge two actives"');
  const edgeSeed = clone(base.seed); const E = addEdgeCases(edgeSeed);
  const es = makeStore(edgeSeed);
  const eDocs = (await es.listDocs('employees')).map((d) => Object.assign({}, d.data, { _id: d.id }));
  const ePlan = D.buildPlan(eDocs, await D.loadHistory(es), {});
  const arch = new Set(ePlan.archive.map((x) => x.oldId));
  const ambOf = (id) => ePlan.ambiguous.find((a) => a.members.some((m) => m.id === id));
  s.ok('two active records of one person: group is ambiguous', !!ambOf(E.twoActiveA) && ambOf(E.twoActiveA) === ambOf(E.twoActiveB));
  s.ok('two actives: neither is archived, nor is the old inactive copy in that group', ![E.twoActiveA, E.twoActiveB, E.twoActiveOld].some((i) => arch.has(i)));
  s.ok('two actives: reason says so', /ACTIVE/.test(ambOf(E.twoActiveA).reasons.join(' ')));
  s.ok('same name but different machine ids and CNICs: ambiguous, nothing archived', !!ambOf(E.sameNameA) && !arch.has(E.sameNameA) && !arch.has(E.sameNameB));
  s.ok('name-only duplicate is held at the default floor', !arch.has(E.nameOnlyDup) && !!ambOf(E.nameOnlyDup));
  const medPlan = D.buildPlan(eDocs, await D.loadHistory(es), { minConfidence: 'medium' });
  const medRow = medPlan.archive.find((x) => x.oldId === E.nameOnlyDup);
  s.ok('name-only duplicate is archived at --min-confidence medium, marked medium', !!medRow && medRow.confidence === 'medium' && medRow.newId === E.nameOnlyKeep);
  s.ok('medium never overrides the two-actives hold', !medPlan.archive.some((x) => x.oldId === E.twoActiveB));
  const ph = ePlan.ambiguous.find((a) => a.kind === 'phone-only');
  s.ok('shared phone on two different people is reported, not merged', !!ph && ph.members.length === 2 && !arch.has(E.phoneA) && !arch.has(E.phoneB));
  s.ok('no active record: the one with the most history is kept', ePlan.idMap[E.noActiveOld] === E.noActiveBusy && !ePlan.idMap[E.noActiveBusy]);

  s.section('dry run writes nothing');
  const st1 = makeStore(base.seed);
  const before = JSON.stringify(st1.snapshot());
  const dry = await run(st1);
  s.eq('zero write() calls', st1.batches, 0);
  s.ok('Firestore content is byte-identical afterwards', JSON.stringify(st1.snapshot()) === before);
  s.eq('intended writes counted: 3 per duplicate', dry.intendedWrites, 557 * 3);
  s.eq('nothing "made"', dry.written, 0);
  ['summary.md', 'mapping.csv', 'ambiguous.csv', 'ambiguous.md', 'archive-plan.json', 'writes.log.jsonl'].forEach((f) => s.ok('report file exists: ' + f, fs.existsSync(path.join(dry.outDir, f))));
  const dryLog = fs.readFileSync(path.join(dry.outDir, 'writes.log.jsonl'), 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  s.ok('write log has one intended line per write and no "done" line', dryLog.length === 557 * 3 && dryLog.every((l) => l.mode === 'intended'));

  s.section('apply archives, deletes nothing');
  const st2 = makeStore(base.seed);
  const ap = await run(st2, { write: true });
  const snap = st2.snapshot();
  s.eq('writes made equals writes intended', ap.written, ap.intendedWrites);
  s.ok('no delete op was ever sent', st2.committed.every((o) => o.op !== 'delete'));
  s.eq('596 employee docs still exist', empDocs(st2).length, 596);
  const aid = base.activeIds[3], did = base.dupIdsByPerson[aid][4];
  const a1 = snap['employees_archive/' + did];
  s.ok('archive copy has the original fields plus archivedAt, archivedBy, mergedInto, reason', a1 && a1.name === base.seed['employees/' + did].name && a1.mergedInto === aid && a1.archivedAt === '2026-12-18T10:00:00.000Z' && a1.archivedBy && a1.reason && a1.originalId === did);
  s.ok('employee_id_map/{old} = {newId}', snap['employee_id_map/' + did].newId === aid);
  const o1 = snap['employees/' + did];
  s.ok('original marked archived:true, mergedInto, active:false, status inactive', o1.archived === true && o1.mergedInto === aid && o1.active === false && o1.status === 'inactive');
  s.ok('original keeps its other fields (name, username, salary untouched)', o1.name === base.seed['employees/' + did].name && o1.basicSalary === base.seed['employees/' + did].basicSalary && o1.username === base.seed['employees/' + did].username);
  s.ok('the kept active record is not modified', JSON.stringify(snap['employees/' + aid]) === JSON.stringify(base.seed['employees/' + aid]));
  s.eq('557 archive docs', Object.keys(snap).filter((k) => k.startsWith('employees_archive/')).length, 557);
  s.eq('557 id-map docs', Object.keys(snap).filter((k) => k.startsWith('employee_id_map/')).length, 557);
  s.ok('history docs are NOT rewritten by default', Object.keys(base.seed).filter((k) => k.startsWith('payslips/')).every((k) => JSON.stringify(snap[k]) === JSON.stringify(base.seed[k])));
  const apLog = fs.readFileSync(path.join(ap.outDir, 'writes.log.jsonl'), 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  s.ok('write log has an intended and a done line for each write', apLog.filter((l) => l.mode === 'intended').length === 557 * 3 && apLog.filter((l) => l.mode === 'done').length === 557 * 3);

  s.section('idempotent and resumable');
  const batchesBefore = st2.batches, snapBefore = JSON.stringify(st2.snapshot());
  const again = await run(st2, { write: true });
  s.eq('second apply: nothing left to archive', again.plan.stats.duplicatesToArchive, 0);
  s.eq('second apply: no write() call', st2.batches, batchesBefore);
  s.ok('second apply: Firestore content unchanged', JSON.stringify(st2.snapshot()) === snapBefore);
  const st3 = makeStore(base.seed, { failBatchNumber: 3 });
  let failed = false; try { await run(st3, { write: true }); } catch (e) { failed = /simulated/.test(e.message); }
  const partial = Object.keys(st3.snapshot()).filter((k) => k.startsWith('employees_archive/')).length;
  s.ok('a failed batch stops the run part-way, with whole duplicates only', failed && partial > 0 && partial < 557);
  const origArchived = Object.keys(st3.snapshot()).filter((k) => /^employees\/[^/]+$/.test(k) && st3.snapshot()[k].archived === true).length;
  s.eq('each half-done duplicate is all-or-nothing (archive copies == archived originals)', origArchived, partial);
  st3.failBatchNumber = 0;
  await run(st3, { write: true });
  s.ok('re-running finishes the job to the same end state as a clean run', JSON.stringify(st3.snapshot()) === JSON.stringify(st2.snapshot()));

  s.section('crash between copy and mark: re-run repairs without losing archivedAt');
  const st4 = makeStore(base.seed);
  const dup0 = base.dupIdsByPerson[base.activeIds[0]][0];
  st4.docs.set('employees_archive/' + dup0, Object.assign({}, st4.docs.get('employees/' + dup0), { archivedAt: 'EARLIER', archivedBy: 'x', mergedInto: base.activeIds[0], reason: 'r', originalId: dup0 }));
  await run(st4, { write: true });
  s.eq('existing archive copy keeps its original archivedAt', st4.docs.get('employees_archive/' + dup0).archivedAt, 'EARLIER');
  s.ok('and the original is now marked', st4.docs.get('employees/' + dup0).archived === true);

  s.section('--repoint (off by default), id-keyed history never rewritten');
  const rs = clone(base.seed); const RE = addEdgeCases(rs);
  const stR = makeStore(rs);
  const noFlag = await run(stR, { write: true });
  s.eq('(counts are still reported)', noFlag.plan.repoint.payslips.docs > 0, true);
  const oldSlip = Object.keys(rs).find((k) => k.startsWith('payslips/ps-') && k.endsWith('-old'));
  s.eq('a duplicate\'s payslip still names the OLD id', stR.docs.get(oldSlip).employeeId, rs[oldSlip].employeeId);
  const rep = await run(stR, { write: true, repoint: true });
  const slip = stR.docs.get(oldSlip);
  s.ok('with --repoint the payslip points at the kept id, old id kept as employeeIdWas', slip.employeeId === stR.docs.get('employee_id_map/' + rs[oldSlip].employeeId).newId && slip.employeeIdWas === rs[oldSlip].employeeId && !!slip.repointedAt);
  s.ok('doc ids are unchanged by repoint', stR.docs.has(oldSlip));
  s.eq('attendance_corrections (id embeds employee id) not rewritten', stR.docs.get('attendance_corrections/edge-noActiveOld_2026-01-02').employeeId, 'edge-noActiveOld');
  s.eq('employee_exits (id is employee id) not rewritten', stR.docs.get('employee_exits/edge-noActiveOld').employeeId, 'edge-noActiveOld');
  s.ok('they are counted in the report as not handled', rep.plan.repoint.attendance_corrections && rep.plan.repoint.attendance_corrections.idKeyed === true);
  const rep2 = await run(stR, { write: true, repoint: true });
  s.eq('repoint is idempotent', rep2.written, 0);
  const rlog = fs.readFileSync(path.join(rep.outDir, 'writes.log.jsonl'), 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  s.ok('repoint is logged per doc (path + field names)', rlog.some((l) => l.path === oldSlip && l.fields.includes('employeeId')));

  s.section('--delete-originals and --release-username (both off by default)');
  const stD = makeStore(base.seed);
  await run(stD, { write: true, deleteOriginals: true });
  s.eq('originals deleted only with the flag: 39 employee docs remain', empDocs(stD).length, 39);
  s.eq('and every deleted original has its archive copy', Object.keys(stD.snapshot()).filter((k) => k.startsWith('employees_archive/')).length, 557);
  const stU = makeStore(base.seed);
  await run(stU, { write: true, releaseUsername: true });
  const u1 = stU.docs.get('employees/' + base.dupIdsByPerson[base.activeIds[1]][1]);
  s.ok('--release-username blanks the archived copy\'s username and keeps usernameWas', u1.username === '' && u1.usernameWas === base.people[1].username);
  s.eq('the kept record keeps its username', stU.docs.get('employees/' + base.activeIds[1]).username, base.people[1].username);

  s.section('mapping and reports');
  const mapCsv = fs.readFileSync(path.join(dry.outDir, 'mapping.csv'), 'utf8').trim().split('\n');
  s.eq('mapping.csv header', mapCsv[0], 'oldId,newId,reason,confidence');
  s.eq('mapping.csv has one row per duplicate', mapCsv.length - 1, 557);
  const eOut = await run(makeStore(edgeSeed));
  const ambCsv = fs.readFileSync(path.join(eOut.outDir, 'ambiguous.csv'), 'utf8');
  s.ok('ambiguous.csv names the groups and the docs', /G001/.test(ambCsv) && ambCsv.includes(E.twoActiveA));
  s.ok('summary.md has the counts', /duplicate docs to ARCHIVE \| \d+/.test(fs.readFileSync(path.join(eOut.outDir, 'summary.md'), 'utf8')));

  s.section('no sensitive values in any report or log');
  const text = readAll(dry.outDir) + readAll(eOut.outDir) + readAll(ap.outDir) + readAll(rep.outDir);
  s.ok('no salary value', !new RegExp(String(SENTINELS.salaryBase).slice(0, 5) + '\\d').test(text));
  s.ok('no bank account value', text.indexOf(SENTINELS.bankPrefix) < 0);
  s.ok('no full 13-digit CNIC (plain or dashed)', !/\b9\d{12}\b/.test(text) && !/\b9\d{4}-\d{7}-\d\b/.test(text));
  s.ok('no full phone number', !/0399\d{7}/.test(text) && !/\+92 399/.test(text));
  s.ok('last-4 masking is used (ambiguous report shows ****nnnn)', /\*\*\*\*\d{4}/.test(readAll(eOut.outDir)));

  dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
  return s;
};
