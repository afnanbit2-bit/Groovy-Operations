// tools/testcopy/functions.mjs: starts functions-server.cjs (the repo's netlify/functions run locally) against the emulators.
// Its environment is built from nothing (NOT from yours): emulator hosts, a throwaway fake service account, a throwaway cookie secret.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { HERE, HOST, PORTS, PROJECT, RUN_DIR, childEnv, waitForPort } from './lib.mjs';

// A syntactically valid service account that belongs to nobody: made fresh every start, never written to disk, project demo-*.
// firebase-admin only parses it; with the emulator hosts set it never signs or sends anything to Google.
function fakeServiceAccount() {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  return JSON.stringify({
    type: 'service_account', project_id: PROJECT, private_key_id: 'testcopy',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    client_email: `testcopy@${PROJECT}.iam.gserviceaccount.com`, client_id: '0',
  });
}

export async function startFunctions({ hrmDb = false, quiet = false, port = PORTS.functions } = {}) {
  fs.mkdirSync(RUN_DIR, { recursive: true });
  const secret = crypto.randomBytes(32).toString('hex');
  const env = childEnv({
    TESTCOPY_FN_PORT: String(port),
    NODE_PATH: path.join(HERE, 'node_modules'),
    FIREBASE_SERVICE_ACCOUNT: fakeServiceAccount(),
    HRM_COOKIE_SECRET: secret,
    HRM_ACCESS: 'all',                    // the portal is open to every role in the test copy (live default: owner)
    SIGNUP_ENABLED: '1',                  // sign-up open, so the login's sign-up links show
    SIGNUP_CODE_PEPPER: 'testcopy-pepper-not-a-secret',
    ...(hrmDb ? { HRM_DB: '1' } : {}),
  });
  const child = spawn(process.execPath, [path.join(HERE, 'functions-server.cjs')], { cwd: REPO_CWD(), env, stdio: ['ignore', fs.openSync(path.join(RUN_DIR, 'functions.log'), 'w'), fs.openSync(path.join(RUN_DIR, 'functions.log'), 'a')] });
  await waitForPort(port, 30000);
  if (!quiet) console.log(`testcopy: functions at http://${HOST}:${port}/.netlify/functions/<name> (shopify, couriers, instagram, device, backups are stubbed)`);
  return { port, hrmSecret: secret, hrmAccess: 'all', stop: async () => { child.kill('SIGINT'); } };
}
function REPO_CWD() { return path.resolve(HERE, '..', '..'); }
