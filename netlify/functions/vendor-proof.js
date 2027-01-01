// ── Vendor accounts: the proof of a payment ───────────────────────────────
// A picture or a PDF of a payment (js/vendor-accounts-core.js, collection vendor_book). It is a private Cloudinary file: this function gives the
// browser of Afnan, Ammar or Mustafa a signed upload, and later a link that dies in 5 minutes. The Cloudinary secret never leaves it.
//
// POST JSON {action, …} with `Authorization: Bearer <Firebase ID token>`:
//   sign  {file:{name,type,size}}   → the upload address and its signed fields. The name (ma/<64 hex>) is minted here. The file goes up BEFORE the
//                                     payment is saved, so a payment that needs proof is never without it. If the payment is then not saved, the file
//                                     stays private and on no payment, so `url` never opens it, for anyone.
//   url   {payment:'VP-…', file:{publicId,format,type}, book?, download?} → a link, only for a file that is on that payment, now or in its history.
//         book: 'vendor_book' (the default), or 'fabric_book' (js/fabric-suppliers.js), which is for Afnan and Ammar only: Mustafa is refused.
// Private or nothing: without the two Cloudinary keys it refuses, whatever MA_ALLOW_PUBLIC_ATTACH says.
'use strict';
const lib = require('../lib/ma-server.js');

const PEOPLE = lib.MA_OWNER_EMAILS.concat('mustafa@groovy.op');   // vbWho() in the rules, ACCT_OUTSIDE_USERS in js/store-accounts.js: tests/vendor-proof.test.js holds the three equal
const MAX = 10 * 1024 * 1024;                                      // VAC_PROOF_MAX in js/vendor-accounts-core.js

async function handle(event, nowMs) {
  if (!event || event.httpMethod !== 'POST') return lib.fail(405, 'method', 'POST only.', { Allow: 'POST' });
  const boot = lib.startAdmin('vendor-proof');
  if (boot.error) return boot.error;
  let who;
  try { who = await boot.app.auth().verifyIdToken(lib.bearer(event), true); }
  catch (e) { return lib.fail(401, 'auth', 'Sign in again: the server could not check who you are.'); }
  if (PEOPLE.indexOf(who.email) < 0) return lib.fail(403, 'forbidden', 'Vendor accounts are for Afnan, Ammar and Mustafa only.');
  const { body, error } = lib.readBody(event);
  if (error) return error;
  const cfg = lib.cloudinaryConfig(process.env);
  if (!cfg.signed) return lib.fail(503, 'not_configured', 'Proof cannot be stored yet: the file storage keys are not set in Netlify. Tell Afnan or Ammar.');
  try {
    if (body.action === 'sign') return sign(cfg, body, nowMs);
    if (body.action === 'url') return await url(boot.app, cfg, body, nowMs, who.email);
    return lib.fail(400, 'action', 'Unknown action.');
  } catch (e) {
    console.error('[vendor-proof]', body.action, (e && e.stack) || e);
    return lib.fail(500, 'server', 'The file server failed. Try again.');
  }
}

// The same signed upload as ma-attach: images and PDFs only, and a name that is taken is never overwritten.
function sign(cfg, body, nowMs) {
  const f = lib.fileCheck(body.file);
  if (f.code) return lib.fail(f.status, f.code, f.message);
  if (f.bytes > MAX) return lib.fail(413, 'size', 'The file is larger than 10 MB.');
  const publicId = lib.newPublicId();
  const fields = { api_key: cfg.apiKey, timestamp: Math.floor(nowMs / 1000), public_id: publicId, type: 'authenticated', allowed_formats: lib.MA_FORMATS.join(','), overwrite: 0 };
  fields.signature = lib.cloudinarySignature(fields, cfg.apiSecret);
  return lib.json(200, { publicId, type: 'authenticated', name: f.name, mime: f.mime, bytes: f.bytes, fields, uploadUrl: lib.CLOUDINARY_API + encodeURIComponent(cfg.cloudName) + '/image/upload' });
}

async function url(app, cfg, body, nowMs, email) {
  const book = body.book === undefined ? 'vendor_book' : body.book;
  if (['vendor_book', 'fabric_book'].indexOf(book) < 0) return lib.fail(400, 'book', 'Unknown accounts.');
  if (book === 'fabric_book' && lib.MA_OWNER_EMAILS.indexOf(email) < 0) return lib.fail(403, 'forbidden', 'Fabric accounts are for Afnan and Ammar only.');
  const id = String(body.payment || ''), a = lib.assetRef(body.file);
  if (a.code || !/^VP-[0-9]{6}-[0-9A-Z]{6}$/.test(id)) return lib.fail(400, 'file', 'Name the payment and its file.');
  const snap = await app.firestore().collection(book).doc(id).get(), p = snap.exists ? snap.data() : {};
  const own = [p.proof].concat((p.edits || []).map(e => e.before && e.before.proof)).some(f => f && f.publicId === a.ref.publicId && f.format === a.ref.format);
  if (p.kind !== 'payment' || !own) return lib.fail(403, 'forbidden', 'That file is not on this payment.');
  const out = lib.deliveryUrl(cfg, Object.assign(a.ref, { type: 'authenticated' }), nowMs, { attachment: body.download === true });
  return lib.json(200, { url: out.url, expiresAt: out.expiresAt });
}

const handler = event => handle(event, Date.now());
exports._handle = handle;

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
