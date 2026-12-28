#!/usr/bin/env node
// tools/testcopy/portal.mjs: builds the HRM portal (hrm-portal/, Vue + Vite) so that it talks to the EMULATORS, into
// tools/testcopy/.run/portal-dist (gitignored), which web.mjs serves at /hrm/ behind the same cookie gate as Netlify's edge function.
// hrm-portal/ itself is NOT changed: the source is copied to .run/portal-src and three small text patches are applied to the COPY
// (they fail loudly when the code they patch has moved): firebase config -> demo project + Auth emulator, Firestore adapter -> the
// Firestore emulator (both databases), attendance source -> the Realtime Database emulator.
//   node tools/testcopy/portal.mjs            (needs network once, for `npm ci` of the portal's own dependencies; a few minutes)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HERE, REPO, RUN_DIR, PROJECT, HOST, PORTS } from './lib.mjs';

export const PORTAL_DIST = path.join(RUN_DIR, 'portal-dist');
const SRC = path.join(RUN_DIR, 'portal-src');

function patch(file, edits) {
  let s = fs.readFileSync(file, 'utf8');
  for (const [from, to] of edits) {
    if (!(from instanceof RegExp ? from.test(s) : s.includes(from))) throw new Error(`portal patch: anchor not found in ${path.relative(SRC, file)}: ${String(from).slice(0, 70)}`);
    s = s.replace(from, to);
  }
  fs.writeFileSync(file, s);
}

export function buildPortal({ force = false } = {}) {
  if (!force && fs.existsSync(path.join(PORTAL_DIST, 'index.html'))) return PORTAL_DIST;
  fs.mkdirSync(RUN_DIR, { recursive: true });
  const keepNm = fs.existsSync(path.join(SRC, 'node_modules'));
  const tmp = keepNm ? path.join(RUN_DIR, 'portal-nm') : null;
  if (keepNm) fs.renameSync(path.join(SRC, 'node_modules'), tmp);
  fs.rmSync(SRC, { recursive: true, force: true });
  fs.cpSync(path.join(REPO, 'hrm-portal'), SRC, { recursive: true, filter: p => !/[\\/](node_modules|dist)([\\/]|$)/.test(p) });
  if (keepNm) fs.renameSync(tmp, path.join(SRC, 'node_modules'));

  patch(path.join(SRC, 'src/auth/firebase.ts'), [
    ["import { getAuth, type Auth } from 'firebase/auth'", "import { getAuth, connectAuthEmulator, type Auth } from 'firebase/auth'"],
    [/apiKey: '[^']+'/, "apiKey: 'demo-emulator-key'"],
    [/authDomain: '[^']+'/, "authDomain: 'localhost'"],
    [/projectId: '[^']+'/, `projectId: '${PROJECT}'`],
    [/databaseURL: '[^']+'/, `databaseURL: 'http://${HOST}:${PORTS.database}?ns=${PROJECT}'`],
    ['  return getAuth(getFirebaseApp())', `  const a = getAuth(getFirebaseApp())\n  if (!(a as any).__tc) { connectAuthEmulator(a, 'http://${HOST}:${PORTS.auth}', { disableWarnings: true }); (a as any).__tc = 1 }\n  return a`],
  ]);
  patch(path.join(SRC, 'src/data/firestoreAdapter.ts'), [
    ['import { initializeFirestore,', 'import { connectFirestoreEmulator, initializeFirestore,'],
    [/(db = initializeFirestore\(app, \{ localCache: persistentLocalCache\(\{ tabManager: persistentMultipleTabManager\(\) \}\) \}\))/, `db = initializeFirestore(app, {}); connectFirestoreEmulator(db, '${HOST}', ${PORTS.firestore})`],
    [/(hrmDb = initializeFirestore\(app, \{ localCache: persistentLocalCache\(\{ tabManager: persistentMultipleTabManager\(\) \}\) \}, HRM_DB_ID\))/, `hrmDb = initializeFirestore(app, {}, HRM_DB_ID); connectFirestoreEmulator(hrmDb, '${HOST}', ${PORTS.firestore})`],
  ]);
  patch(path.join(SRC, 'src/data/attendanceSource.ts'), [
    ["import { getDatabase, ref, get,", "import { getDatabase, connectDatabaseEmulator, ref, get,"],
    ['  return (db = getDatabase(app))', `  db = getDatabase(app)\n  connectDatabaseEmulator(db, '${HOST}', ${PORTS.database})\n  return db`],
  ]);

  // the cookie-less bootstrap page: SDK from the vendored copy (no gstatic), demo config, Auth emulator
  patch(path.join(SRC, 'public/enter.html'), [
    ["import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js'", "import { initializeApp, getApps, getApp } from '/assets/vendor/firebase-app-10.12.2.js'"],
    ["import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js'", "import { getAuth, connectAuthEmulator, onAuthStateChanged } from '/assets/vendor/firebase-auth-10.12.2.js'"],
    [/apiKey: '[^']+'/, "apiKey: 'demo-emulator-key'"],
    [/authDomain: '[^']+'/, "authDomain: 'localhost'"],
    [/projectId: '[^']+'/, `projectId: '${PROJECT}'`],
    ['onAuthStateChanged(getAuth(app), (user) => {', `const tcAuth = getAuth(app); connectAuthEmulator(tcAuth, 'http://${HOST}:${PORTS.auth}', { disableWarnings: true })\nonAuthStateChanged(tcAuth, (user) => {`],
  ]);
  // every portal switch ON in the test copy (all but Piece Rates are on by default; that one is OFF unless VITE_PIECE_RATES says so)
  const FLAGS_ON = Object.fromEntries(['VITE_PIECE_RATES', 'VITE_SIGNUP_BACKEND', 'VITE_SELF_SERVICE', 'VITE_KIOSK_REQUESTS', 'VITE_ANNOUNCEMENTS', 'VITE_SHIFT_SETTINGS_WRITE', 'VITE_HOLIDAYS_WRITE', 'VITE_OVERTIME_WRITE', 'VITE_CORRECTIONS_WRITE',
    'VITE_SHIFT_REQUESTS_WRITE', 'VITE_RECRUITMENT_WRITE', 'VITE_EMPLOYEES_WRITE', 'VITE_EXITS_WRITE', 'VITE_ADVANCES_WRITE', 'VITE_LOANS_WRITE', 'VITE_POLICY_WRITE', 'VITE_PAYROLL_WRITE'].map(k => [k, 'on']));
  const run = (cmd, args) => { const r = spawnSync(cmd, args, { cwd: SRC, stdio: 'inherit', env: Object.assign({}, process.env, FLAGS_ON) }); if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (${r.status})`); };
  if (!fs.existsSync(path.join(SRC, 'node_modules', '.bin', 'vite'))) run('npm', ['ci', '--no-audit', '--no-fund']);
  fs.rmSync(PORTAL_DIST, { recursive: true, force: true });
  run('npx', ['vite', 'build', '--outDir', PORTAL_DIST, '--emptyOutDir']);
  return PORTAL_DIST;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try { console.log('portal built into', buildPortal({ force: true })); } catch (e) { console.error('portal: ' + (e.message || e)); process.exit(1); }
}
