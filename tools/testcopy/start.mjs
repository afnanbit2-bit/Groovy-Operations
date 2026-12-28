#!/usr/bin/env node
// tools/testcopy/start.mjs: ONE command that starts the whole local test copy of GRVY Ops. Nothing in it can reach live.
//   node tools/testcopy/start.mjs [--no-seed] [--no-web] [--no-functions] [--no-portal] [--hrm-db] [--keep-open]
//   npm run testcopy
// Starts: Firebase emulators (auth, firestore with BOTH databases `(default)` and `hrm-db` under the repo's CURRENT rules,
// realtime database with database.rules.json), the seed, the web server (the app against the emulators) and the functions shim.
// Guide: docs/claude/testcopy.md
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HERE, REPO, PROJECT, HOST, PORTS, TEST_PASSWORD, FIREBASE_BIN, RUN_DIR, refuseIfLive, childEnv, ensureDeps, waitForPort, loadRules, loadRtdbRules, fsRest, ownerHdr } from './lib.mjs';
import { runSeed, userDefs } from './seed.mjs';

export async function startTestCopy(opts = {}) {
  const o = Object.assign({ seed: true, web: true, functions: true, hrmDb: false, portal: true, quiet: false }, opts);
  const log = (...a) => { if (!o.quiet) console.log(...a); };
  refuseIfLive();
  ensureDeps();
  fs.mkdirSync(RUN_DIR, { recursive: true });
  const kids = [];
  const stop = async () => { for (const k of kids.reverse()) { try { k.stop ? await k.stop() : k.kill('SIGINT'); } catch (_) { /* gone */ } } };

  // 1. the emulators. cwd is tools/testcopy so the debug logs land in .run (gitignored), not in the repo root.
  const fb = spawn(FIREBASE_BIN, ['emulators:start', '--only', 'auth,firestore,database', '--project', PROJECT, '--config', path.join(HERE, 'firebase.testcopy.json')],
    { cwd: RUN_DIR, env: childEnv({ FIREBASE_CLI_DISABLE_UPDATE_CHECK: 'true' }), stdio: ['ignore', fs.openSync(path.join(RUN_DIR, 'emulators.log'), 'w'), 'inherit'] });
  kids.push(fb);
  fb.on('exit', code => { if (!o.quiet && code) console.error('testcopy: the emulators stopped (exit ' + code + '), see tools/testcopy/.run/emulators.log'); });
  log('testcopy: starting the Firebase emulators (first run downloads their jars)...');
  try {
    await Promise.all([PORTS.auth, PORTS.firestore, PORTS.database].map(p => waitForPort(p, 240000)));
    // 2. the CURRENT rules, one ruleset per database
    const a = await loadRules('(default)', 'firestore.rules');
    const b = await loadRules('hrm-db', 'firestore.hrm.rules');
    await loadRtdbRules('database.rules.json');
    log(`testcopy: rules loaded: (default) from firestore.rules (${a} chars), hrm-db from firestore.hrm.rules (${b} chars), RTDB from database.rules.json`);
    // 3. the seed
    if (o.seed) await runSeed({ quiet: o.quiet });
    // 4. the web server and the functions
    let web = null, fns = null;
    if (o.functions) { const m = await import('./functions.mjs'); fns = await m.startFunctions({ hrmDb: o.hrmDb, quiet: o.quiet }); kids.push({ stop: fns.stop }); }
    if (o.web) { const m = await import('./web.mjs'); let portalDir = null;
      if (o.portal) { const pm = await import('./portal.mjs'); log('testcopy: HRM portal build (first run installs its dependencies, a few minutes)...'); portalDir = pm.buildPortal(); }
      web = await m.startWeb({ hrmDb: o.hrmDb, functionsPort: fns ? fns.port : null, quiet: o.quiet, portalDir, hrmSecret: fns ? fns.hrmSecret : null, hrmAccess: fns ? fns.hrmAccess : 'all' }); kids.push({ stop: web.stop }); }
    return { stop, web, fns, emulators: fb };
  } catch (e) { await stop(); throw e; }
}

function banner(o) {
  const owners = userDefs().filter(d => ['owner', 'manager', 'worker', 'csr_lead', 'store'].includes(d.role));
  console.log(`
==========  GRVY Ops TEST COPY is running  (project ${PROJECT}, nothing here touches live)  ==========
${o.has('--no-web') ? '' : ` App:          http://localhost:${PORTS.web}/?env=emulator          (a red bar shows on every page)\n`}${o.has('--no-functions') ? '' : ` Functions:    http://localhost:${PORTS.functions}/.netlify/functions/<name>  (also proxied by the app server)\n`}
 Emulators:    auth ${HOST}:${PORTS.auth} | firestore ${HOST}:${PORTS.firestore} (databases (default) and hrm-db) | rtdb ${HOST}:${PORTS.database}
 Sign in:      username + password ${TEST_PASSWORD}   (test copy only)
               ${owners.map(d => d.u + ' (' + d.role + ')').join(', ')}
 More:         docs/claude/testcopy.md      Stop: Ctrl-C`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const f = new Set(process.argv.slice(2));
  startTestCopy({ seed: !f.has('--no-seed'), web: !f.has('--no-web'), functions: !f.has('--no-functions'), hrmDb: f.has('--hrm-db'), portal: !f.has('--no-portal') })
    .then(h => {
      banner(f);
      const bye = async () => { console.log('\ntestcopy: stopping...'); await h.stop(); process.exit(0); };
      process.on('SIGINT', bye); process.on('SIGTERM', bye);
      setInterval(() => {}, 1 << 30);
    })
    .catch(e => { console.error('testcopy: failed to start:', e.message || e); process.exit(1); });
}
