#!/usr/bin/env node
/* dev/emulator/hub-suites.js: runs ALL hub emulator suites, one after the other, each on its OWN fresh local emulator and in its OWN demo- project, so they cannot
   see, wipe or slow each other (two suites back to back on ONE emulator once failed, then passed: that is why). Starts the emulator itself (firebase-tools 13 from EMU_DEPS or /tmp/emu, Java needed) with dev/emulator/firebase.hub.json
   (single-object form: it names NO rules file on purpose, firebase-tools 13 refuses a rules path outside dev/emulator; every suite loads rules/hub-db/firestore.hub.rules itself, by PUT or by the rules testing library, and proves refusals), and stops it when done. Nothing live is contacted.
     (once) mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null && npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     node dev/emulator/hub-suites.js            # from the repo root
   Browser suites with the rules enforced: node dev/emulator/hub-browser-suites.js.
   Suites (project id each): tests/rules-emulator-hub-db.js (demo-hubrules), tests/hub-data-emulator.js (demo-hubdb), tests/hub-notify-emulator.js (demo-hubnotify), tests/rules-emulator-order-summary.js (demo-ordersum: the real firestore.rules + the order_lookup_summary candidate block, in memory). */
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const REPO = path.join(__dirname, '..', '..');
const DEPS = process.env.EMU_DEPS || '/tmp/emu/node_modules';
const BIN = path.join(DEPS, '.bin', 'firebase');
if (!fs.existsSync(BIN)) { console.error('firebase-tools not found at ' + BIN + ' (see the header of this file)'); process.exit(2); }
const SUITES = [
  ['tests/rules-emulator-hub-db.js', 'demo-hubrules'],
  ['tests/hub-data-emulator.js', 'demo-hubdb'],
  ['tests/hub-notify-emulator.js', 'demo-hubnotify'],
  ['tests/rules-emulator-order-summary.js', 'demo-ordersum'],
].filter((s) => fs.existsSync(path.join(REPO, s[0])));
let failed = 0;
const pause = (ms) => spawnSync('sleep', [String(ms / 1000)]);
for (const [file, project] of SUITES) {
  pause(6000);   // let the previous emulator's Java process release its ports and CPU before the next one starts
  console.log('\n=== ' + file + ' (' + project + ') on a fresh emulator');
  const r = spawnSync(BIN, ['emulators:exec', '--only', 'auth,firestore', '--project', project, '--config', 'dev/emulator/firebase.hub.json', 'node ' + file], { cwd: REPO, stdio: 'inherit', env: Object.assign({}, process.env, { EMU_DEPS: DEPS, EMU_PROJECT: project }) });
  if (r.status !== 0) { failed++; console.log('=== FAILED: ' + file); }
}
console.log('\n' + (failed ? failed + ' suite(s) FAILED' : 'all hub emulator suites passed'));
process.exit(failed ? 1 : 0);
