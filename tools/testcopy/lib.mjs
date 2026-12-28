// tools/testcopy/lib.mjs: what start.mjs, seed.mjs, smoke.mjs and the functions shim share.
// Nothing here talks to the network except the local emulators (127.0.0.1).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..', '..');
export const PROJECT = 'demo-groovy-ops'; // demo- prefix: the emulators never contact Google
export const HRM_DB = 'hrm-db';
export const HOST = '127.0.0.1';
export const PORTS = { auth: 9099, firestore: 8080, database: 9000, web: 8000, functions: 8888 };
// Made-up, test-copy-only password. It passes js/auth.js authCheckNewPassword, so sign-in never stops at the weak-password gate.
export const TEST_PASSWORD = 'Walnut-Meadow-4821!';
export const RUN_DIR = path.join(HERE, '.run');

// ── refusing to run next to anything live ────────────────────────────────────
// A live credential in the environment must stop the start, not be silently passed on to the child processes.
const LIVE_NAME = /^(GOOGLE_APPLICATION_CREDENTIALS|FIREBASE_TOKEN|FIREBASE_SERVICE_ACCOUNT\w*|GOOGLE_CLOUD_KEYFILE_JSON|SHOPIFY\w*|POSTEX\w*|DESHI\w*|CLOUDINARY\w*|NETLIFY_AUTH_TOKEN|K40\w*|ATTENDANCE_DEVICE\w*|INSTAGRAM\w*|META_\w*|VAPID\w*)$/i;
const PROJECT_NAME = /^(GCLOUD_PROJECT|GOOGLE_CLOUD_PROJECT|FIREBASE_PROJECT|FIREBASE_PROJECT_ID|GCP_PROJECT|PROJECT_ID)$/i;
export function envProblems(env = process.env) {
  const out = [];
  for (const [k, v] of Object.entries(env)) {
    if (v == null || v === '') continue;
    if (LIVE_NAME.test(k)) out.push(`${k} is set (looks like a live credential)`);
    else if (PROJECT_NAME.test(k) && !/^demo-/.test(v)) out.push(`${k} is set to a project that is not demo-* (${v})`);
    else if (k === 'FIREBASE_CONFIG') {
      let id = ''; try { id = JSON.parse(v).projectId || ''; } catch (_) { id = v; }
      if (!/^demo-/.test(id)) out.push('FIREBASE_CONFIG names a project that is not demo-*');
    } else if (/groovy-gatepass/i.test(v) && /^(FIREBASE|GOOGLE|GCLOUD|NETLIFY|FIRESTORE|HRM)/i.test(k)) out.push(`${k} mentions the live project`);
  }
  return out;
}
export function refuseIfLive(env = process.env) {
  const p = envProblems(env);
  if (p.length) {
    console.error('testcopy: refusing to start. Unset these first (the test copy must never see a live credential):\n  - ' + p.join('\n  - '));
    process.exit(2);
  }
}
// The environment every child process gets: the system basics plus the emulator pointers, nothing else.
export function childEnv(extra = {}) {
  const keep = ['PATH', 'HOME', 'USER', 'LANG', 'TMPDIR', 'TZ', 'JAVA_TOOL_OPTIONS', 'JAVA_HOME', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'CHROME_PATH', 'PLAYWRIGHT_BROWSERS_PATH'];
  const e = {};
  for (const k of keep) if (process.env[k] != null) e[k] = process.env[k];
  return Object.assign(e, emulatorEnv(), extra);
}
export function emulatorEnv() {
  return {
    GCLOUD_PROJECT: PROJECT, GOOGLE_CLOUD_PROJECT: PROJECT, FIREBASE_PROJECT: PROJECT,
    FIRESTORE_EMULATOR_HOST: `${HOST}:${PORTS.firestore}`,
    FIREBASE_AUTH_EMULATOR_HOST: `${HOST}:${PORTS.auth}`,
    FIREBASE_DATABASE_EMULATOR_HOST: `${HOST}:${PORTS.database}`,
    FIREBASE_CONFIG: JSON.stringify({ projectId: PROJECT, databaseURL: `http://${HOST}:${PORTS.database}?ns=${PROJECT}` }),
    TESTCOPY: '1',
    METADATA_SERVER_DETECTION: 'none', // google-auth-library must not look for a cloud metadata server
  };
}

// ── dependencies (firebase-tools, firebase-admin) in tools/testcopy/node_modules ───
export const depsRequire = createRequire(path.join(HERE, 'package.json'));
export function ensureDeps() {
  const bin = path.join(HERE, 'node_modules', '.bin', 'firebase');
  const admin = path.join(HERE, 'node_modules', 'firebase-admin', 'package.json');
  if (fs.existsSync(bin) && fs.existsSync(admin)) return;
  console.log('testcopy: first run, installing firebase-tools and firebase-admin into tools/testcopy/node_modules (about a minute)...');
  const r = spawnSync('npm', ['install', '--no-audit', '--no-fund', '--no-package-lock', '--prefix', HERE], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('testcopy: npm install failed'); process.exit(1); }
}
export const FIREBASE_BIN = path.join(HERE, 'node_modules', '.bin', 'firebase');

// ── small HTTP helpers for the emulators ────────────────────────────────────
export async function waitForPort(port, ms = 120000, host = HOST) {
  const t0 = Date.now();
  for (;;) {
    try { const r = await fetch(`http://${host}:${port}/`, { signal: AbortSignal.timeout(1500) }); await r.arrayBuffer(); return; } catch (_) { /* not up yet */ }
    if (Date.now() - t0 > ms) throw new Error(`port ${port} did not come up in ${ms} ms`);
    await new Promise(r => setTimeout(r, 400));
  }
}
// One security ruleset per DATABASE. The Firestore emulator takes the rules of the default database at
// /emulator/v1/projects/<p>:securityRules and those of a named database at .../databases/<db>:securityRules.
export const md5 = text => crypto.createHash('md5').update(text).digest('hex');
// Which rules text a database gets. 'live' (default) = the reconstructed LIVE text kept in tools/testcopy/rules-live/ (verified
// against its MANIFEST.json md5, which is the md5 the publish workflow wrote to the live ledger); 'repo' = the files in the repo.
export function rulesSource(database, mode = 'live') {
  const repoFile = database === '(default)' ? 'firestore.rules' : 'firestore.hrm.rules';
  if (mode === 'repo') return { file: repoFile, abs: path.join(REPO, repoFile), mode: 'repo' };
  const man = JSON.parse(fs.readFileSync(path.join(HERE, 'rules-live', 'MANIFEST.json'), 'utf8'))[database];
  const abs = path.join(HERE, 'rules-live', man.file);
  const got = md5(fs.readFileSync(abs, 'utf8'));
  if (got !== man.md5) throw new Error(`rules-live/${man.file} has md5 ${got}, MANIFEST.json says ${man.md5}: refresh it (node tools/testcopy/refresh-rules.mjs)`);
  return { file: 'tools/testcopy/rules-live/' + man.file, abs, mode: 'live', md5: man.md5, request: man.request };
}
export async function loadRules(database, src) {
  const file = typeof src === 'string' ? { abs: path.join(REPO, src), file: src } : src;
  const url = `http://${HOST}:${PORTS.firestore}/emulator/v1/projects/${PROJECT}` + (database === '(default)' ? '' : `/databases/${database}`) + ':securityRules';
  const content = fs.readFileSync(file.abs, 'utf8');
  const r = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ rules: { files: [{ name: 'security.rules', content }] } }) });
  const body = await r.text();
  let issues = [];
  try { issues = (JSON.parse(body).issues || []).filter(i => i.severity === 'ERROR'); } catch (_) { /* empty body = no issues */ }
  if (!r.ok || issues.length) throw new Error(`rules for ${database} (${file.file}) were refused: ${r.status} ${body.slice(0, 400)}`);
  return { chars: content.length, md5: md5(content), file: file.file };
}
// The Realtime Database emulator takes its rules over HTTP too: PUT /.settings/rules.json?ns=<project> with the admin bypass.
export async function loadRtdbRules(file) {
  const content = fs.readFileSync(path.join(REPO, file), 'utf8');
  const r = await fetch(`http://${HOST}:${PORTS.database}/.settings/rules.json?ns=${PROJECT}`, { method: 'PUT', headers: ownerHdr, body: content });
  if (!r.ok) throw new Error(`rtdb rules (${file}) were refused: ${r.status} ${(await r.text()).slice(0, 300)}`);
  return content.length;
}
export function fsRest(database, p) { return `http://${HOST}:${PORTS.firestore}/v1/projects/${PROJECT}/databases/${database}/documents/${p}`; }
export const ownerHdr = { Authorization: 'Bearer owner' }; // the emulator's admin bypass, only ever against 127.0.0.1
