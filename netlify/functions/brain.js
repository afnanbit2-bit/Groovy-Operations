// GRVY's Operating Brain: serve the page to a signed-in owner (docs: tools/brain/README.md).
//   GET /.netlify/functions/brain      Authorization: Bearer <Firebase ID token>
// The page itself (the map of how this app is built) is NOT in the public repo and NOT in the public site. The
// build workflow stores it in the private Firestore collection `brain_pages` (Admin SDK only; client access is
// closed by the default-deny rule), and this function hands it to the two owners and the look-only test login, nobody else. Without a
// valid owner token the answer is 401 or 403 and no byte of the page.
'use strict';
const zlib = require('zlib');
const lib = require('../lib/ma-server.js');
// The look-only test account (email AND uid pinned, the same pin bridge-core uses). This function only ever reads.
const { QA_EMAIL, QA_UID } = require('../lib/bridge-core.js');

const COLLECTION = 'brain_pages';
const SAFE = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff'
};

async function who(event, app) {
  const token = lib.bearer(event);
  if (!token) return { error: lib.fail(401, 'auth', 'Sign in first.', SAFE) };
  let decoded;
  try { decoded = await app.auth().verifyIdToken(token, true); }
  catch (e) { return { error: lib.fail(401, 'auth', 'Could not verify who you are. Sign in again.', SAFE) }; }
  const email = decoded && typeof decoded.email === 'string' ? decoded.email : '';
  const qa = email === QA_EMAIL && decoded.uid === QA_UID;
  if (!qa && lib.MA_OWNER_EMAILS.indexOf(email) < 0) return { error: lib.fail(403, 'forbidden', 'This page is for the owners, and the look-only test login.', SAFE) };
  return { email };
}

async function handle(event) {
  if (!event || event.httpMethod !== 'GET') return lib.fail(405, 'method', 'GET only.', Object.assign({ Allow: 'GET' }, SAFE));
  const started = lib.startAdmin('brain');
  if (started.error) return started.error;
  const app = started.app;
  const caller = await who(event, app);
  if (caller.error) return caller.error;
  const db = app.firestore();
  const cur = await db.collection(COLLECTION).doc('current').get();
  const c = cur.exists ? cur.data() : null;
  if (!c || !Number.isInteger(c.parts) || c.parts < 1 || c.parts > 20 || typeof c.gen !== 'string') {
    return lib.fail(404, 'none', 'No map has been uploaded yet.', SAFE);
  }
  const parts = [];
  for (let i = 0; i < c.parts; i++) {
    const d = await db.collection(COLLECTION).doc(c.gen + '_' + i).get();
    const v = d.exists ? d.data() : null;
    if (!v || typeof v.b64 !== 'string') return lib.fail(503, 'incomplete', 'The stored map is incomplete. A rebuild will fix it.', SAFE);
    parts.push(v.b64);
  }
  let html;
  try { html = zlib.gunzipSync(Buffer.from(parts.join(''), 'base64')); }
  catch (e) { return lib.fail(503, 'corrupt', 'The stored map could not be read. A rebuild will fix it.', SAFE); }
  return {
    statusCode: 200,
    headers: Object.assign({ 'Content-Type': 'text/html; charset=utf-8', 'X-Brain-Commit': String(c.commit || ''), 'X-Brain-Built': String(c.builtAt || '') }, SAFE),
    body: html.toString('utf8')
  };
}

const handler = async function (event) { return handle(event); };
exports._handle = handle;
exports._test = { COLLECTION };

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
