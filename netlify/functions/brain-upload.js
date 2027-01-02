// GRVY's Operating Brain: the build workflow stores a fresh page here (docs: tools/brain/README.md).
//   POST /.netlify/functions/brain-upload   Authorization: Bearer <BRAIN_UPLOAD_TOKEN>
//   body: JSON {gz: <base64 of the gzipped page>, commit, builtAt, build}
// Not a person's door: the caller is the GitHub workflow, which holds the shared secret. FAILS CLOSED: with
// BRAIN_UPLOAD_TOKEN unset, every call is 503. The page is checked (it must be the Operating Brain, and the
// secrets scan runs again here) before it is stored in the private collection `brain_pages`, in chunks under
// Firestore's 1 MiB document limit, with a `current` pointer written last so a reader never sees half a page.
'use strict';
const zlib = require('zlib');
const crypto = require('crypto');
const lib = require('../lib/ma-server.js');
const { scan } = require('../lib/brain-scan.js');

const COLLECTION = 'brain_pages';
const CHUNK = 400000;               // base64 characters per document
const MAX_PARTS = 20;
const MAX_HTML = 12 * 1024 * 1024;
const SAFE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const COMMIT_RE = /^[0-9a-f]{7,40}$/;

function tokenOk(event) {
  const want = (process.env.BRAIN_UPLOAD_TOKEN || '').trim();   // a stray space or line break from pasting must not lock the build out
  if (want.length < 24) return null;                       // not set up (or too short to trust)
  const got = lib.bearer(event);
  const a = crypto.createHash('sha256').update(got).digest();
  const b = crypto.createHash('sha256').update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

async function handle(event, nowMs) {
  if (!event || event.httpMethod !== 'POST') return lib.fail(405, 'method', 'POST only.', Object.assign({ Allow: 'POST' }, SAFE));
  const ok = tokenOk(event);
  if (ok === null) return lib.fail(503, 'not_configured', 'Uploads are not set up on this server.', SAFE);
  if (!ok) return lib.fail(401, 'auth', 'Not allowed.', SAFE);
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : event.body;
  let b;
  try { b = JSON.parse(raw || ''); } catch (e) { return lib.fail(400, 'json', 'The body is not JSON.', SAFE); }
  if (!b || typeof b.gz !== 'string' || !COMMIT_RE.test(String(b.commit || ''))) return lib.fail(400, 'shape', 'Need gz and a commit.', SAFE);
  let html;
  try { html = zlib.gunzipSync(Buffer.from(b.gz, 'base64'), { maxOutputLength: MAX_HTML }).toString('utf8'); }
  catch (e) { return lib.fail(400, 'gzip', 'gz is not a gzip file, or it is too large.', SAFE); }
  if (html.indexOf("<title>GRVY's Operating Brain</title>") < 0 || html.indexOf('const D=') < 0) return lib.fail(422, 'not_brain', 'That is not the Operating Brain page.', SAFE);
  const hits = scan(html);
  if (hits.length) return lib.fail(422, 'secrets', 'The secrets scan found ' + hits.length + ' hit(s); nothing was stored.', SAFE);

  const started = lib.startAdmin('brain-upload');
  if (started.error) return started.error;
  const db = started.app.firestore();
  const gz = Buffer.from(b.gz, 'base64');
  const sha256 = crypto.createHash('sha256').update(gz).digest('hex');
  const b64 = gz.toString('base64');
  const n = Math.ceil(b64.length / CHUNK);
  if (n > MAX_PARTS) return lib.fail(413, 'too_large', 'The page is too large to store.', SAFE);
  const gen = String(nowMs) + '-' + String(b.commit).slice(0, 7);
  for (let i = 0; i < n; i++) await db.collection(COLLECTION).doc(gen + '_' + i).set({ b64: b64.slice(i * CHUNK, (i + 1) * CHUNK), gen, i });
  const prev = await db.collection(COLLECTION).doc('current').get();
  const old = prev.exists ? prev.data() : null;
  await db.collection(COLLECTION).doc('current').set({
    gen, parts: n, commit: String(b.commit), builtAt: String(b.builtAt || ''), build: String(b.build || '').slice(0, 300),
    bytes: html.length, sha256, storedAt: nowMs
  });
  if (old && typeof old.gen === 'string' && old.gen !== gen && Number.isInteger(old.parts)) {
    for (let i = 0; i < Math.min(old.parts, MAX_PARTS); i++) await db.collection(COLLECTION).doc(old.gen + '_' + i).delete();
  }
  return lib.json(200, { ok: true, gen, parts: n, bytes: html.length, sha256 }, SAFE);
}

const handler = async function (event) { return handle(event, Date.now()); };
exports._handle = handle;
exports._test = { COLLECTION, CHUNK };

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
