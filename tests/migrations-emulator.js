/* End-to-end run of the REAL command-line tools (tools/migrations/*.js, firebase-admin adapter) against the Firestore
   EMULATOR, with the synthetic fixture. Not a *.test.js on purpose (firebase-tools, firebase-admin, Java; CI installs
   nothing). Never talks to a real project: it refuses to run without FIRESTORE_EMULATOR_HOST and uses a demo- id.
     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null && npm install firebase-tools@13 firebase-admin@13
     cd <repo> && NODE_PATH=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-migrate "node tests/migrations-emulator.js"                                                    */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error('FIRESTORE_EMULATOR_HOST is not set: refusing to run (emulator only).'); process.exit(2); }
const PROJECT = 'demo-migrate';
const fadmin = require('firebase-admin/app'), fstore = require('firebase-admin/firestore');
fadmin.initializeApp({ projectId: PROJECT });
const db = fstore.getFirestore();
const admin = { firestore: { Timestamp: fstore.Timestamp } };
const { makeBase, addEdgeCases } = require('./fixtures/migrations-employees-synthetic');
const REPO = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-emu-'));
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (d ? '  -> ' + d : '')); } };
const cli = (script, args) => cp.spawnSync('node', [path.join(REPO, 'tools/migrations', script)].concat(args), { encoding: 'utf8', env: Object.assign({}, process.env), cwd: tmp });
const count = async (c) => (await db.collection(c).get()).size;

(async () => {
  const base = makeBase(); const E = addEdgeCases(base.seed);
  base.seed['hrm_policies/ts'] = { when: admin.firestore.Timestamp.fromMillis(1760000000123), n: 1 };
  let batch = db.batch(), n = 0;
  for (const p of Object.keys(base.seed)) { batch.set(db.doc(p), base.seed[p]); if (++n % 400 === 0) { await batch.commit(); batch = db.batch(); } }
  await batch.commit();
  const empBefore = await count('employees');
  console.log('seeded ' + empBefore + ' employee docs in the emulator');

  console.log('backup');
  let r = cli('backup.js', ['--project', PROJECT, '--out', path.join(tmp, 'bk-dry')]);
  ok('dry run exits 0 and writes no folder', r.status === 0 && !fs.existsSync(path.join(tmp, 'bk-dry')), r.stderr);
  r = cli('backup.js', ['--project', PROJECT, '--apply', '--out', path.join(tmp, 'bk1')]);
  ok('--apply without --confirm-project is refused', r.status === 1 && /confirm-project/.test(r.stderr));
  r = cli('backup.js', ['--project', PROJECT, '--apply', '--confirm-project=' + PROJECT, '--out', path.join(tmp, 'bk1')]);
  const man = fs.existsSync(path.join(tmp, 'bk1/manifest.json')) ? JSON.parse(fs.readFileSync(path.join(tmp, 'bk1/manifest.json'), 'utf8')) : null;
  ok('backup written and verified', r.status === 0 && man && man.collections.find((c) => c.name === 'employees').docs === empBefore, r.stderr);

  console.log('dedupe');
  r = cli('dedupe-employees.js', ['--project', PROJECT, '--out', path.join(tmp, 'dd-dry')]);
  ok('dry run exits 0, Firestore unchanged', r.status === 0 && (await count('employees')) === empBefore && !(await count('employees_archive')), r.stderr);
  ok('dry run report files exist', ['summary.md', 'mapping.csv', 'ambiguous.csv', 'ambiguous.md', 'archive-plan.json', 'writes.log.jsonl'].every((f) => fs.existsSync(path.join(tmp, 'dd-dry', f))));
  r = cli('dedupe-employees.js', ['--project', PROJECT, '--apply', '--confirm-project=other', '--out', path.join(tmp, 'dd-bad')]);
  ok('--apply with a wrong --confirm-project is refused', r.status === 1 && (await count('employees_archive')) === 0);
  r = cli('dedupe-employees.js', ['--project', PROJECT, '--apply', '--confirm-project=' + PROJECT, '--out', path.join(tmp, 'dd1')]);
  const plan = JSON.parse(fs.readFileSync(path.join(tmp, 'dd1/archive-plan.json'), 'utf8'));
  ok('apply archives the planned duplicates', r.status === 0 && (await count('employees_archive')) === plan.archive.length && plan.archive.length >= 557, r.stderr);
  ok('employee_id_map written', (await count('employee_id_map')) === plan.archive.length);
  ok('nothing deleted', (await count('employees')) === empBefore);
  const s0 = await db.doc('employees/' + E.twoActiveB).get();
  ok('two active records left alone', s0.data().archived !== true);
  const arch = await db.doc('employees/' + base.dupIdsByPerson[base.activeIds[0]][0]).get();
  ok('an original is marked archived, mergedInto set', arch.data().archived === true && arch.data().mergedInto === base.activeIds[0]);
  const bn = await count('employees_archive');
  r = cli('dedupe-employees.js', ['--project', PROJECT, '--apply', '--confirm-project=' + PROJECT, '--out', path.join(tmp, 'dd2')]);
  ok('second apply is idempotent', r.status === 0 && (await count('employees_archive')) === bn && /made: 0/.test(r.stdout), r.stdout);

  console.log('split');
  const PF = require('../tools/migrations/lib/private-fields').PRIVATE_FIELDS;
  const withPriv = Object.keys(base.seed).filter((k) => /^employees\/[^/]+$/.test(k) && PF.some((f) => f in base.seed[k])).length;
  const sp = (cmd, a) => cli('split-employee-private.js', [cmd, '--project', PROJECT].concat(a || []));
  r = sp('copy', ['--out', path.join(tmp, 'sp0')]);
  ok('copy dry run writes nothing', r.status === 0 && (await count('employee_private')) === 0, r.stderr);
  r = sp('copy', ['--apply', '--confirm-project=' + PROJECT, '--out', path.join(tmp, 'sp1')]);
  ok('copy apply: one private doc per employee doc with private fields', r.status === 0 && (await count('employee_private')) === withPriv, r.stdout + r.stderr);
  r = sp('verify', ['--out', path.join(tmp, 'sp2')]);
  ok('verify: everything matches (exit 0)', r.status === 0, r.stdout);
  await db.doc('employee_private/' + base.activeIds[0]).update({ basicSalary: 1 });
  r = sp('verify', ['--out', path.join(tmp, 'sp3')]);
  ok('verify: a changed private doc gives exit 2', r.status === 2, r.stdout);
  await db.doc('employee_private/' + base.activeIds[0]).update({ basicSalary: base.seed['employees/' + base.activeIds[0]].basicSalary });
  r = sp('remove-old', ['--apply', '--confirm-project=' + PROJECT, '--out', path.join(tmp, 'sp4')]);
  ok('remove-old without --confirm-remove-old and a backup is refused', r.status === 1 && (await db.doc('employees/' + base.activeIds[0]).get()).data().basicSalary !== undefined);
  r = cli('backup.js', ['--project', PROJECT, '--apply', '--confirm-project=' + PROJECT, '--out', path.join(tmp, 'bk2')]);
  r = sp('remove-old', ['--apply', '--confirm-project=' + PROJECT, '--confirm-remove-old', '--backup-dir', path.join(tmp, 'bk2'), '--out', path.join(tmp, 'sp5')]);
  const after = (await db.doc('employees/' + base.activeIds[0]).get()).data();
  ok('remove-old removed the private fields, kept the rest', r.status === 0 && after.basicSalary === undefined && after.cnic === undefined && after.name === base.seed['employees/' + base.activeIds[0]].name, r.stdout + r.stderr);
  r = sp('rollback', ['--apply', '--confirm-project=' + PROJECT, '--out', path.join(tmp, 'sp6')]);
  const back = (await db.doc('employees/' + base.activeIds[0]).get()).data();
  ok('rollback put them back', r.status === 0 && back.basicSalary === base.seed['employees/' + base.activeIds[0]].basicSalary && back.cnic === base.seed['employees/' + base.activeIds[0]].cnic, r.stdout + r.stderr);

  console.log('restore');
  await db.doc('hrm_policies/ts').delete();
  await db.doc('payroll_runs/none').set({ x: 1 });
  r = cli('restore.js', ['--project', PROJECT, '--from', path.join(tmp, 'bk1'), '--collection', 'hrm_policies']);
  ok('restore dry run changes nothing', r.status === 0 && !(await db.doc('hrm_policies/ts').get()).exists, r.stderr);
  r = cli('restore.js', ['--project', PROJECT, '--from', path.join(tmp, 'bk1'), '--collection', 'hrm_policies', '--apply', '--confirm-project=' + PROJECT]);
  const ts = (await db.doc('hrm_policies/ts').get()).data();
  ok('restore brings back the doc and its Timestamp type', r.status === 0 && ts && ts.when instanceof admin.firestore.Timestamp && ts.when.toMillis() === 1760000000123, r.stderr);
  ok('restore deleted nothing', (await db.doc('payroll_runs/none').get()).exists);

  const victim = base.dupIdsByPerson[base.activeIds[0]][0];
  r = cli('restore.js', ['--project', PROJECT, '--from', path.join(tmp, 'bk1'), '--collection', 'employees', '--only-ids-from', path.join(tmp, 'dd1/archive-plan.json'), '--apply', '--confirm-project=' + PROJECT]);
  const v = (await db.doc('employees/' + victim).get()).data();
  ok('undo of a dedupe: restore --only-ids-from puts the originals back, archive copies stay', r.status === 0 && v.archived === undefined && (await db.doc('employees_archive/' + victim).get()).exists, r.stderr + r.stdout);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
