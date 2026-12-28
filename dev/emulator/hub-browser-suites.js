#!/usr/bin/env node
/* dev/emulator/hub-browser-suites.js: ONE command for the two Hub BROWSER suites with the hub rules ENFORCED (see dev/emulator/hub-enforce.js for how).
   Each suite runs on its own fresh Auth + Firestore emulator (firebase-tools 13 from EMU_DEPS or /tmp/emu, Java needed; config dev/emulator/firebase.hub.json, project
   demo-groovy-ops, the id js/env.js gives the page). Needs the kit built: (cd ui-kit && npm ci && npm run build) and Playwright (see isolation.js). Nothing live is contacted.
     node dev/emulator/hub-browser-suites.js                       # hub-live.js, hub-screen.js and hub-orders.js, all their configurations
     node dev/emulator/hub-browser-suites.js --only 1280x800-light,360x740-dark [--shots DIR]   # passed on to both suites
   (hub-screen.js also runs 1280x720 by default; --only narrows both suites.) */
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const REPO = path.join(__dirname, '..', '..');
const DEPS = process.env.EMU_DEPS || '/tmp/emu/node_modules';
const BIN = path.join(DEPS, '.bin', 'firebase');
if (!fs.existsSync(BIN)) { console.error('firebase-tools not found at ' + BIN + ' (see hub-suites.js for the one-time install)'); process.exit(2); }
const pass = process.argv.slice(2);
let failed = 0;
for (const file of ['dev/emulator/hub-live.js', 'dev/emulator/hub-screen.js', 'dev/emulator/hub-orders.js']) {
  spawnSync('sleep', ['6']);   // let the previous emulator release its ports
  console.log('\n=== ' + file + ' on a fresh emulator, hub rules ENFORCED');
  const r = spawnSync(BIN, ['emulators:exec', '--only', 'auth,firestore', '--project', 'demo-groovy-ops', '--config', 'dev/emulator/firebase.hub.json', ['node', file].concat(pass.map((a) => JSON.stringify(a))).join(' ')], { cwd: REPO, stdio: 'inherit', env: process.env });
  if (r.status !== 0) { failed++; console.log('=== FAILED: ' + file); }
}
console.log('\n' + (failed ? failed + ' browser suite(s) FAILED' : 'all three hub browser suites passed with the rules enforced'));
process.exit(failed ? 1 : 0);
