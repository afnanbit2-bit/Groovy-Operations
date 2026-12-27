#!/usr/bin/env node
/* dev/emulator/start.js: starts the Auth + Firestore emulators for a LOCAL, isolated run.
   Project id demo-groovy-ops (a demo- id can never reach a real project). Ports match js/env.js (8080, 9099).
   firebase-tools is fetched by npx at a pinned version; it is NOT a dependency of the repo. Needs Java 11+.
   Usage: node dev/emulator/start.js        (stays in the foreground; Ctrl-C stops it) */
'use strict';
const cp = require('child_process');
const path = require('path');
const VERSION = '13.35.1';
const cfg = path.join(__dirname, 'firebase.json');
const args = ['--yes', 'firebase-tools@' + VERSION, 'emulators:start', '--only', 'auth,firestore', '--project', 'demo-groovy-ops', '--config', cfg];
const p = cp.spawn('npx', args, { stdio: 'inherit', cwd: path.join(__dirname, '..', '..') });
p.on('exit', c => process.exit(c || 0));
