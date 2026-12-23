/* tools/signup-test/live-test.js --self-test, as a suite (Dec 2026).
   Tier 1 (always): the real signup-request / signup-admin / signup-activate handlers on tests/signup-stub.js, plus a
   small fake of the Google REST endpoints. It proves the script's own logic, NOT the rules.
   Tier 2 (only when the Auth and Firestore emulators are running AND firebase-admin resolves): real firebase-admin,
   the REAL firestore.rules, the cleanup subcommand. Run it by hand with:
     EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only auth,firestore \
       --project demo-live-test "node tests/run.js signup-live-test"
   (needs the repo firebase.json, which already names both emulators). Without them tier 2 is skipped and says so.
   NOT run against live Firebase or Netlify, ever. */
'use strict';
const { suite } = require('./harness');

const hrmDbLegacySuite = async function () {
  const s = suite('signup-live-test');
  const LT = require('../tools/signup-test/live-test.js');
  const r = await LT.selfTest();
  let last = '';
  r.checks.forEach(c => {
    if (c.tier !== last) { s.section('self-test tier: ' + c.tier); last = c.tier; }
    s.ok(c.name + (c.ok ? '' : ' :: ' + c.detail), c.ok);
  });
  s.ok('tier 1 (stub) ran', r.tiers.stub === true);
  console.log('    emulator tier: ' + (r.tiers.emulator === true ? 'ran' : r.tiers.emulator));
  return s;
};

// These suites stub ONE in-memory database (the pre-cutover shape). HRM_DB='0' is the kill switch that routes the HRM collections
// back to the default database; the default (ON) and the 'hrm-db' routing are proved in tests/hrm-db-netlify.test.js.
module.exports = async function () {
  const prev = process.env.HRM_DB;
  process.env.HRM_DB = '0';
  try { return await hrmDbLegacySuite(); }
  finally { if (prev === undefined) delete process.env.HRM_DB; else process.env.HRM_DB = prev; }
};
