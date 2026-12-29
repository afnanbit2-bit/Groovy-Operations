'use strict';
// tools/testcopy/functions-server.cjs: runs the repo's netlify/functions/*.js locally, the way Netlify's runtime does
// (every file ends with `exports.default = modern(exports, handler)`, a (Request, Context) => Response function; this calls it).
// Started by functions.mjs with a scrubbed environment: FIRESTORE/AUTH/DATABASE emulator hosts, a THROWAWAY fake service account,
// and nothing live. Three layers keep it away from live:
//   1. STUBBED names (below) answer 503 {ok:false, error:'disabled in test copy'} without loading the function;
//   2. outbound network is cut: any fetch / http(s) request to a host other than 127.0.0.1 / localhost throws 'disabled in test copy'
//      (one exception: the Google key URL hrm-session reads, answered from a local throwaway key, see below);
//   3. no credential of the real project exists in this process (functions.mjs builds the environment from nothing).
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const REPO = path.resolve(__dirname, '..', '..');
const FN_DIR = path.join(REPO, 'netlify', 'functions');
const PORT = Number(process.env.TESTCOPY_FN_PORT || 8888);
const CERT_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

// Functions that talk to Shopify, the couriers, Instagram/Meta, Pexels, link fetching, the attendance device or Google storage backups.
const STUB = /^(shopify-(catalog|inventory|order|sync)|postex-|instagram-|image-search$|link-preview$|marketing-discounts$|iclock$|rtdb-attendance-backup$|ma-backup$)/;
const disabled = (name, why) => ({ statusCode: 503, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: false, error: 'disabled in test copy', function: name, why: why || 'it calls a live service (Shopify, a courier, Instagram, Pexels, the attendance device or Google storage)' }) });

// ── layer 2: no egress ──────────────────────────────────────────────────────
const LOCAL = h => /^(127\.0\.0\.1|localhost|::1|\[::1\])$/.test(String(h || '').replace(/:\d+$/, ''));
let certs = null; // {kid: pem}, set by hrm-session adapter
const realFetch = globalThis.fetch;
globalThis.fetch = function (input, init) {
  const u = new URL(typeof input === 'string' ? input : (input.url || String(input)));
  if (String(u) === CERT_URL && certs) return Promise.resolve(new Response(JSON.stringify(certs), { status: 200, headers: { 'cache-control': 'max-age=3600', 'content-type': 'application/json' } }));
  if (!LOCAL(u.hostname)) return Promise.reject(new Error('disabled in test copy: outbound request to ' + u.hostname + ' blocked'));
  return realFetch(input, init);
};
for (const m of [http, https]) for (const k of ['request', 'get']) {
  const orig = m[k];
  m[k] = function (a, b, c) {
    let host = '';
    if (typeof a === 'string') { try { host = new URL(a).hostname; } catch (_) { /* below */ } }
    else if (a instanceof URL) host = a.hostname;
    else if (a && typeof a === 'object') host = a.hostname || (a.host || '').replace(/:\d+$/, '');
    if (!LOCAL(host)) throw new Error('disabled in test copy: outbound request to ' + host + ' blocked');
    return orig.call(this, a, b, c);
  };
}

// ── hrm-session adapter ─────────────────────────────────────────────────────
// hrm-session accepts ONLY an RS256 token of project groovy-gatepass verified against Google's published keys (hrm-gate.mjs, by
// design). The emulator issues unsigned tokens of demo-groovy-ops. So, in the test copy only: verify the emulator token with the
// Admin SDK (emulator mode), re-issue the same claims as an RS256 token signed by a throwaway key, and serve that key at the
// Google certs URL (above). The function's own role decision, rate limits and cookie signing run unchanged on top of it.
let keypair = null;
function throwawayKey() {
  if (keypair) return keypair;
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tc-key-'));
  const key = path.join(dir, 'k.pem'), crt = path.join(dir, 'c.pem');
  require('node:child_process').execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', crt, '-days', '2', '-subj', '/CN=testcopy'], { stdio: 'ignore' });
  keypair = { kid: 'testcopy-kid', privateKey: crypto.createPrivateKey(fs.readFileSync(key)), pem: fs.readFileSync(crt, 'utf8') };
  fs.rmSync(dir, { recursive: true, force: true });
  certs = { [keypair.kid]: keypair.pem };
  return keypair;
}
const b64u = b => Buffer.from(b).toString('base64url');
async function adaptHrmSessionToken(authz, adminApp) {
  const m = /^Bearer\s+(\S+)$/i.exec(authz || '');
  if (!m) return authz;
  let claims;
  try { claims = await adminApp.auth().verifyIdToken(m[1]); } catch (_) { return authz; } // not a good emulator token: let the function refuse it itself
  const k = throwawayKey();
  const payload = Object.assign({}, claims, { iss: 'https://securetoken.google.com/groovy-gatepass', aud: 'groovy-gatepass' });
  const head = b64u(JSON.stringify({ alg: 'RS256', kid: k.kid, typ: 'JWT' })), body = b64u(JSON.stringify(payload));
  const sig = crypto.sign('RSA-SHA256', Buffer.from(head + '.' + body), k.privateKey).toString('base64url');
  return 'Bearer ' + head + '.' + body + '.' + sig;
}

// ── the server ──────────────────────────────────────────────────────────────
let adminApp = null;
function admin() { if (!adminApp) { const a = require('firebase-admin'); adminApp = a.apps.length ? a : (a.initializeApp({ projectId: process.env.GCLOUD_PROJECT }), a); } return adminApp; }

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1:' + PORT);
  const send = r => { res.writeHead(r.statusCode, r.headers || {}); res.end(r.body || ''); };
  if (u.pathname === '/__health') return send({ statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: '{"ok":true}' });
  const m = /^\/\.netlify\/functions\/([a-z0-9-]+)(\/.*)?$/.exec(u.pathname);
  if (!m) return send({ statusCode: 404, body: 'not a function path' });
  const name = m[1], file = path.join(FN_DIR, name + '.js');
  if (!fs.existsSync(file)) return send({ statusCode: 404, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: false, error: 'no such function', function: name }) });
  if (STUB.test(name)) return send(disabled(name));
  try {
    const chunks = []; for await (const c of req) chunks.push(c);
    const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) if (v != null && !['host', 'connection', 'content-length'].includes(k)) headers.set(k, [].concat(v).join(', '));
    // the browser's own address is what Netlify would give as the origin (hrm-session checks same-site)
    if (!headers.has('origin') && !headers.has('referer') && req.method === 'POST') { /* the function decides */ }
    if (name === 'hrm-session' && req.method === 'POST') headers.set('authorization', await adaptHrmSessionToken(headers.get('authorization'), admin()));
    const hostHdr = req.headers['x-forwarded-host'] || req.headers.host || ('127.0.0.1:' + PORT);
    const request = new Request('http://' + hostHdr + req.url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) || !chunks.length ? undefined : Buffer.concat(chunks) });
    const mod = require(file);
    const background = /-background$/.test(name);
    const run = mod.default(request, { ip: '127.0.0.1', requestId: 'testcopy' });
    if (background) { run.catch(e => console.error('[' + name + '] background run failed:', e && e.message)); return send({ statusCode: 202, body: '' }); }
    const r = await run;
    const out = Buffer.from(await r.arrayBuffer());
    const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
    const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
    if (sc.length) h['set-cookie'] = sc;
    res.writeHead(r.status, h); res.end(out);
  } catch (e) {
    console.error('[' + name + '] failed:', e && e.message);
    send({ statusCode: 500, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: false, error: 'function failed in test copy', function: name, message: String(e && e.message || e).slice(0, 300) }) });
  }
});
server.listen(PORT, '127.0.0.1', () => console.log('testcopy functions on http://127.0.0.1:' + PORT));
