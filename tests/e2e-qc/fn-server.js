/* tests/e2e-qc/fn-server.js: serves the REAL netlify/functions/qc-pin.js over local HTTP for the QC end-to-end run. Test kit only; nothing here is served to users.
     const fn = await startFnServer({ env: process.env, projectId: 'demo-groovy-ops' })   ->  { url, port, secret, logs, blocked, post(body, headers), close() }
   It runs the function in a CHILD process (node tests/e2e-qc/fn-server.js --serve), so everything the function prints (stdout and stderr) is captured separately in `logs`.
   What is real: the function's default export (the production fn-modern wrapper: Request in, Response out), qc-pin-core, signup-server, actas-core and the real
   firebase-admin SDK, pointed at the Auth and Firestore EMULATORS. What is made up: the service account JSON (a throwaway RSA key generated in the child, in memory,
   never written to disk), the stamp secret (random per run, given to the child as QC_PIN_STAMP_SECRET so the test can craft stamps), the logins (made in the Auth emulator).
   REFUSES to start (throws / exit 1) unless tests/e2e-qc/guard.js passes, in the parent AND in the child: both emulator variables set and on localhost, a demo- project id,
   no GOOGLE_APPLICATION_CREDENTIALS, no real FIREBASE_SERVICE_ACCOUNT. In the child a socket guard makes any connection to a non-local host throw and print BLOCKED.
   firebase-admin is not a repo dependency of the tests: it is found through NODE_PATH (launch.js adds $FBADMIN_NODE_MODULES, default /tmp/fbadmin/node_modules). */
'use strict';
const http = require('http'), net = require('net'), crypto = require('crypto'), path = require('path'), cp = require('child_process');
const G = require('./guard.js');

function problemsFor(env, projectId) {
  const problems = G.checkStart(env, projectId).problems.slice();
  if (env.GOOGLE_APPLICATION_CREDENTIALS) problems.push('GOOGLE_APPLICATION_CREDENTIALS is set: a real credential could be picked up. Unset it.');
  if (env.FIREBASE_SERVICE_ACCOUNT) problems.push('FIREBASE_SERVICE_ACCOUNT is already set in this environment. Refusing: this kit makes its own throwaway one.');
  return problems;
}

// ---- parent side ----
async function startFnServer(opts) {
  const env = (opts && opts.env) || process.env, projectId = opts && opts.projectId;
  const problems = problemsFor(env, projectId);
  if (problems.length) { const e = new Error('fn-server REFUSING TO START: ' + problems.join(' | ')); e.refused = true; throw e; }
  const secret = crypto.randomBytes(24).toString('hex');   // 48 chars (the function takes an override of >= 32)
  const childEnv = Object.assign({}, env, { QC_PIN_STAMP_SECRET: secret, FN_SERVER_PROJECT: projectId, GCLOUD_PROJECT: projectId });
  delete childEnv.SIGNUP_CODE_PEPPER;
  const child = cp.spawn(process.execPath, [__filename, '--serve'], { env: childEnv, stdio: ['pipe', 'pipe', 'pipe'] });   // stdin is the leash: it closes when this process ends, in any way, and the child ends with it
  const logs = [], blocked = [];
  let port = 0, buf = '';
  const ready = new Promise((res, rej) => {
    const take = tag => d => { buf += d; let i; while ((i = buf.indexOf('\n')) > -1) { const line = buf.slice(0, i); buf = buf.slice(i + 1); const m = /^FN_SERVER_READY (\d+)$/.exec(line); if (m) { port = Number(m[1]); res(); } else { logs.push(tag + line); const b = /^FN_SERVER_BLOCKED (.*)$/.exec(line); if (b) blocked.push(b[1]); } } };
    child.stdout.on('data', take('out: ')); child.stderr.on('data', take('err: '));
    child.on('exit', c => { if (!port) rej(new Error('fn-server child exited ' + c + ' before it was ready: ' + logs.slice(-5).join(' | '))); });
    setTimeout(() => rej(new Error('fn-server child not ready in 60 s: ' + logs.slice(-5).join(' | '))), 60000).unref();
  });
  await ready;
  const url = 'http://127.0.0.1:' + port + '/.netlify/functions/qc-pin';
  return {
    url, port, secret, logs, blocked,
    // a direct request to the server. -> {status, body, raw}
    async post(body, headers) {
      const r = await fetch(url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers || (body && body.idToken ? { Authorization: 'Bearer ' + body.idToken } : {})), body: JSON.stringify(body) });
      const raw = await r.text(); let j = null; try { j = JSON.parse(raw); } catch (e) { /* not JSON */ }
      return { status: r.status, body: j, raw };
    },
    kill() { child.kill('SIGKILL'); },   // at once, for an exit handler
    async close() { await new Promise(r => { child.once('exit', r); child.kill('SIGTERM'); setTimeout(r, 3000).unref(); }); }
  };
}

// ---- child side ----
async function serve() {
  const env = process.env, projectId = env.FN_SERVER_PROJECT;
  process.stdin.on('end', () => process.exit(0)).on('error', () => process.exit(0)).resume();
  const problems = problemsFor(env, projectId);
  if (problems.length) { console.error('fn-server child REFUSING TO START: ' + problems.join(' | ')); process.exit(1); }
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ type: 'service_account', project_id: projectId, private_key_id: 'throwaway', private_key: privateKey, client_email: 'throwaway@' + projectId + '.iam.gserviceaccount.com', client_id: '0' });
  const realConnect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...a) {
    const o = a[0];
    const host = o && typeof o === 'object' ? (o.host || (o.path ? 'localhost' : '')) : (typeof a[1] === 'string' ? a[1] : 'localhost');
    if (host && !G.isLocalHost(String(host))) { console.error('FN_SERVER_BLOCKED ' + String(host)); throw new Error('fn-server: blocked a connection to a non-local host'); }
    return realConnect.apply(this, a);
  };
  const mod = require(path.join(__dirname, '..', '..', 'netlify', 'functions', 'qc-pin.js'));
  if (typeof mod.default !== 'function') { console.error('qc-pin.js has no default export'); process.exit(1); }
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', async () => {
      try {
        if (!/^\/\.netlify\/functions\/qc-pin\/?$/.test(req.url.split('?')[0])) { res.writeHead(404); return res.end('not found'); }
        const headers = {}; for (const k of Object.keys(req.headers)) headers[k] = String(req.headers[k]);
        const request = new Request('http://' + (req.headers.host || 'localhost') + req.url, { method: req.method, headers, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks) });
        const response = await mod.default(request, { ip: req.socket.remoteAddress, requestId: 'fn-server' });
        const out = Buffer.from(await response.arrayBuffer());
        const h = {}; response.headers.forEach((v, k) => { h[k] = v; });
        res.writeHead(response.status, h); res.end(out);
      } catch (e) { console.error('fn-server: handler threw ' + (e && e.code ? e.code : 'error')); res.writeHead(502); res.end('handler threw'); }
    });
  });
  server.listen(0, '127.0.0.1', () => console.log('FN_SERVER_READY ' + server.address().port));
}

module.exports = { startFnServer, problemsFor };
if (require.main === module && process.argv.indexOf('--serve') > -1) serve();
