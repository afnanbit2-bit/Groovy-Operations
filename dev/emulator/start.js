#!/usr/bin/env node
/* dev/emulator/start.js: starts the Auth + Firestore emulators for a LOCAL, isolated run.
   Project id demo-groovy-ops (a demo- id can never reach a real project). Default ports match js/env.js (8080, 9099).
   The config (firebase.json beside this file) is ONE Firestore object that points at the repo's real firestore.rules (this script copies the rules next to a temp config, because firebase-tools refuses a path outside the config's directory): firebase-tools 13.35.1
   ignores the rules of a database ARRAY ("does not support multiple databases yet") and then allows everything, so do not turn it back into an array.
   The emulator reads firestore.rules; it never writes it. The second database (hrm-db, HR portal) is not emulated.
   Other ports: EMU_FS_PORT / EMU_AUTH_PORT (also read by the test scripts; serve.js then re-points js/env.js in what it SERVES, the file is not edited).
   firebase-tools is fetched by npx at a pinned version; it is NOT a dependency of the repo. Needs Java 11+.
   Usage: node dev/emulator/start.js        (stays in the foreground; Ctrl-C stops it) */
'use strict';
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const VERSION = '13.35.1';
const root = path.join(__dirname, '..', '..');
const fsPort = Number(process.env.EMU_FS_PORT) || 8080, authPort = Number(process.env.EMU_AUTH_PORT) || 9099;
// firebase-tools refuses a rules path outside the config's own directory, so a TEMP directory gets a COPY of the repo's firestore.rules and
// firestore.indexes.json (read only; the repo files are never written) plus the config from firebase.json beside this file. The md5 is printed.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grvy-emu-'));
for (const f of ['firestore.rules', 'firestore.indexes.json']) fs.copyFileSync(path.join(root, f), path.join(dir, f));
const c = JSON.parse(fs.readFileSync(path.join(__dirname, 'firebase.json'), 'utf8'));
c.emulators.firestore.port = fsPort; c.emulators.auth.port = authPort;
c.emulators.hub = { host: '127.0.0.1', port: Number(process.env.EMU_HUB_PORT) || fsPort + 6000 };
c.emulators.logging = { host: '127.0.0.1', port: Number(process.env.EMU_LOG_PORT) || fsPort + 6100 };
const cfg = path.join(dir, 'firebase.json');
fs.writeFileSync(cfg, JSON.stringify(c, null, 2));
console.log('[emulator] enforcing firestore.rules md5 ' + require('crypto').createHash('md5').update(fs.readFileSync(path.join(dir, 'firestore.rules'))).digest('hex') + ' (a copy of the repo file); Auth :' + authPort + ', Firestore :' + fsPort);
const args = ['--yes', 'firebase-tools@' + VERSION, 'emulators:start', '--only', 'auth,firestore', '--project', 'demo-groovy-ops', '--config', cfg];
const p = cp.spawn('npx', args, { stdio: 'inherit', cwd: root });
p.on('exit', c => process.exit(c || 0));
