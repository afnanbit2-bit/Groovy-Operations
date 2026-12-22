/* tests/rules-emulator-hrm-db.js: the existing HRM rules suites, re-run against firestore.hrm.rules (the rules of the
   NAMED database `hrm`) instead of firestore.rules.

   Every suite listed below already honours RULES_FILE, so this runner only points them at the new file. Two modes:
     emulator  (needs Java 21 + firebase-tools; the real thing)
         firebase emulators:exec --only firestore --project demo-hrmdb "node tests/rules-emulator-hrm-db.js"
     api       (no Java): each single-document operation is judged by the Firebase Rules TEST API (projects/<p>:test: compiles
               and evaluates, releases NOTHING). Needs a Firebase access token: FB_TOKEN_FILE=<file with the token>, else
               ~/.config/configstore/firebase-tools.json. Queries, batches and transactions are skipped (see the shim header);
               the count of skipped operations is printed per suite.
         node tests/rules-emulator-hrm-db.js --api
   Options: SUITES=<regex on file names>; RULES_FILE overrides the ruleset under test. Exit 1 if any suite fails.
   Reading the result: a suite's failures that name a case of a collection that is NOT in firestore.hrm.rules belong to a
   suite that mixes HRM with other collections; the known list is in KNOWN below. */
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..');
const RULES = process.env.RULES_FILE || path.join(REPO, 'firestore.hrm.rules');
const SUITES = ['rules-emulator-hrm.js', 'rules-emulator-hrm-corrections.js', 'rules-emulator-hrm-excuse.js', 'rules-emulator-hrm-exit.js', 'rules-emulator-hrm-leave.js', 'rules-emulator-hrm-ot.js',
  'rules-emulator-employees.js', 'rules-emulator-employees-hardening.js', 'rules-emulator-leave-v2.js', 'rules-emulator-leave-mirror.js']
  .filter(f => !process.env.SUITES || new RegExp(process.env.SUITES).test(f));
const api = process.argv.includes('--api');
let dir = null;
if (api) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hrmdb-shim-'));
  const shim = path.join(__dirname, 'rules-emulator-hrm-db-api-shim.js');
  for (const [pkg, key] of [['@firebase/rules-unit-testing', 'RUT'], ['firebase/firestore', 'FS']]) {
    const d = path.join(dir, 'node_modules', pkg); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: pkg, main: 'index.js' }));
    fs.writeFileSync(path.join(d, 'index.js'), 'module.exports = require(' + JSON.stringify(shim) + ').' + key + ';\n');
  }
}
let bad = 0;
for (const f of SUITES) {
  const env = Object.assign({}, process.env, { RULES_FILE: RULES });
  if (api) env.EMU_DEPS = dir;
  console.log('\n=== ' + f + (api ? ' (Rules test API)' : ' (emulator)') + ' on ' + path.relative(REPO, RULES));
  const r = cp.spawnSync(process.execPath, [path.join(__dirname, f)], { env, encoding: 'utf8', maxBuffer: 1 << 26 });
  const out = (r.stdout || '') + (r.stderr || '');
  const lines = out.split('\n');
  const summary = lines.filter(l => /^\s*(FAIL|API-SHIM)|passed|failed|FAILED/i.test(l) && !/^\s+ok\b/.test(l));
  console.log(summary.slice(0, 60).join('\n'));
  if (r.status !== 0) { bad++; console.log('  -> exit ' + r.status); }
}
console.log('\n' + (bad ? bad + ' suite(s) with failures' : 'all suites passed'));
process.exit(bad ? 1 : 0);
