#!/usr/bin/env node
/* tests/e2e-qc/launch.js: starts the Firebase Auth + Firestore EMULATORS (project demo-groovy-ops, candidate rules loaded) and runs tests/e2e-qc/run.js inside them.
     node tests/e2e-qc/launch.js [--rules <file>] [--firebase <path to firebase cli>] [-- <args for run.js>]
   Rules default: /mnt/project-files/qc-rules/v2/candidate.stripped.rules (copied next to a temp firebase.json; the emulator resolves rule paths relative to it).
   Firebase CLI default: $FIREBASE_BIN, else /tmp/emu/node_modules/.bin/firebase, else `firebase` on PATH. Needs Java (the Firestore emulator). Needs Playwright + Chromium for run.js.
   Nothing here can reach groovy-gatepass: the project id is demo-, the only hosts are the emulators on 127.0.0.1, and run.js refuses to start without them (tests/e2e-qc/guard.js). */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const G = require('./guard.js');
const PROJECT = 'demo-groovy-ops';   // js/env.js EMU_PROJECT: the id the app itself uses in emulator mode
const arg = n => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : ''; };
const rules = arg('--rules') || '/mnt/project-files/qc-rules/v2/candidate.stripped.rules';
const bin = arg('--firebase') || process.env.FIREBASE_BIN || (fs.existsSync('/tmp/emu/node_modules/.bin/firebase') ? '/tmp/emu/node_modules/.bin/firebase' : 'firebase');
if (!G.isDemoProject(PROJECT)) { console.error('REFUSING: project id is not demo-'); process.exit(1); }
if (!fs.existsSync(rules)) { console.error('REFUSING: rules file not found: ' + rules); process.exit(1); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-e2e-'));
fs.copyFileSync(rules, path.join(dir, 'candidate.rules'));
fs.writeFileSync(path.join(dir, 'firebase.json'), JSON.stringify({ emulators: { auth: { port: 9099 }, firestore: { port: 8080 }, ui: { enabled: false } }, firestore: { rules: 'candidate.rules' } }));
const rest = process.argv.indexOf('--') > -1 ? process.argv.slice(process.argv.indexOf('--') + 1) : [];
const cmd = 'node ' + JSON.stringify(path.join(__dirname, 'run.js')) + ' ' + rest.map(a => JSON.stringify(a)).join(' ');
console.log('emulators: auth 9099 + firestore 8080, project ' + PROJECT + ', rules ' + rules + ' (md5 ' + require('crypto').createHash('md5').update(fs.readFileSync(rules)).digest('hex') + ')');
const adminDir = process.env.FBADMIN_NODE_MODULES || '/tmp/fbadmin/node_modules';   // firebase-admin for the PIN function server (not a repo dependency of the tests)
const nodePath = [process.env.NODE_PATH, fs.existsSync(adminDir) ? adminDir : ''].filter(Boolean).join(path.delimiter);
const r = cp.spawnSync(bin, ['emulators:exec', '--only', 'auth,firestore', '--project', PROJECT, '--config', path.join(dir, 'firebase.json'), cmd], { stdio: 'inherit', cwd: dir, env: Object.assign({}, process.env, { QC_E2E_PROJECT: PROJECT, QC_E2E_RULES: rules, NODE_PATH: nodePath }) });
process.exit(r.status === null ? 1 : r.status);
