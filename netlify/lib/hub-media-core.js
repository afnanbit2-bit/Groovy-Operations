/* hub-media-core: private photos and files for Hub chat (the logic of netlify/functions/hub-media.js).

   WHY A SERVER, AND WHY CLOUDINARY "authenticated": staff photos (parcels, customers' addresses, faces) are PRIVATE: a link alone must not open one. The app's
   other uploads use an unsigned Cloudinary preset, which gives a public link that opens for anyone who has it, for good. So Hub files go up as Cloudinary type
   "authenticated" (Cloudinary: an authenticated asset "can be accessed only with a signed URL", docs https://cloudinary.com/documentation/control_access_to_media)
   and nobody, not even the sender, holds a permanent link. A person looks at a file by asking THIS function, which checks who they are and that they may see the
   message, and answers with Cloudinary's private download URL that stops working after 10 minutes. The message stores only a reference (`hubmedia:hub/<64 hex>.jpg`).
   The Cloudinary secret never leaves this process; the browser gets a signature, never the key that made it. Same scheme as ma-attach (Master Accounts), reusing
   its signing code and its env var NAMES (CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET). Hub has NO public fallback: without the keys it refuses (503), it never
   falls back to the unsigned preset.

   POST JSON with `Authorization: Bearer <Firebase ID token>`:
     {action:'sign', gid, file:{name,type,size}}   -> member of gid only. Everything the browser needs to POST the file straight to Cloudinary.
     {action:'url',  gid, mid, ref, download?}      -> member of gid only, AND the message gid/mid must carry that exact ref. -> {url, expiresAt}
   Limits: images (JPG, PNG, WebP, HEIC/HEIF) and PDF; at most 10 MB. Anything else is refused. (Word and Excel files would need Cloudinary's "raw" kind; not built.) */
'use strict';
const crypto = require('crypto');
const S = require('./hub-server.js');
const lib = S.lib;

const HUB_MAX_BYTES = 10 * 1024 * 1024;     // same as the screen's HUB_FILE_MAX (ui-kit/src/logic/hub-data.js)
const HUB_URL_SECONDS = 600;                 // a look is a link that dies in 10 minutes
const HUB_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'application/pdf': 'pdf' };
const HUB_EXTS = { jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf' };
const HUB_FORMATS = ['jpg', 'png', 'webp', 'heic', 'heif', 'pdf'];
const REF = /^hubmedia:(hub\/[0-9a-f]{64})\.(jpg|png|webp|heic|heif|pdf)$/;

function fileCheck(input) {
  const f = input && typeof input === 'object' ? input : {};
  const name = typeof f.name === 'string' ? f.name.trim() : '';
  if (!name) return { status: 400, code: 'name', message: 'The file has no name.' };
  if (name.length > 200) return { status: 400, code: 'name', message: 'The file name is longer than 200 characters.' };
  if (/[\u0000-\u001f\u007f\\/]/.test(name)) return { status: 400, code: 'name', message: 'The file name has a character that is not allowed.' };
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  if (ext && !HUB_EXTS[ext]) return { status: 415, code: 'type', message: 'Only photos (JPG, PNG, WebP, HEIC) and PDFs can be sent here.' };
  let mime = typeof f.type === 'string' ? f.type.trim().toLowerCase() : '';
  if (mime === 'image/jpg') mime = 'image/jpeg';
  if (!mime && ext) mime = HUB_EXTS[ext];
  if (!HUB_TYPES[mime]) return { status: 415, code: 'type', message: 'Only photos (JPG, PNG, WebP, HEIC) and PDFs can be sent here.' };
  if (ext && (mime === 'application/pdf') !== (ext === 'pdf')) return { status: 415, code: 'type', message: 'The file name and its type do not agree.' };
  const size = f.size;
  if (!Number.isInteger(size) || size < 1) return { status: 400, code: 'size', message: 'The file is empty or its size is missing.' };
  if (size > HUB_MAX_BYTES) return { status: 413, code: 'size', message: 'The file is larger than ' + Math.round(HUB_MAX_BYTES / 1048576) + ' MB.' };
  return { name, mime, bytes: size, format: HUB_TYPES[mime] };
}

async function handle(event, deps, nowMs) {
  if (!event || event.httpMethod !== 'POST') return lib.fail(405, 'method', 'POST only.', { Allow: 'POST' });
  const w = await S.hubUser(event, deps);
  if (w.error) return w.error;
  const rb = lib.readBody(event);
  if (rb.error) return rb.error;
  const body = rb.body;
  const cfg = lib.cloudinaryConfig(deps.env || {});
  // Fail closed: Hub never uses the public (unsigned) route, whatever MA_ALLOW_PUBLIC_ATTACH says.
  if (!cfg.signed) return lib.fail(503, 'not_configured', 'Photos are not set up on the server yet.');
  try {
    if (body.action === 'sign') return await sign(cfg, body, w.user, deps, nowMs);
    if (body.action === 'url') return await url(cfg, body, w.user, deps, nowMs);
    return lib.fail(400, 'action', 'Unknown action.');
  } catch (e) {
    console.error('[hub-media]', body.action, (e && e.stack) || e);
    return lib.fail(500, 'server', 'The photo server failed.');
  }
}

async function sign(cfg, body, user, deps, nowMs) {
  const m = await S.hubMember(body.gid, user, deps);
  if (m.error) return m.error;
  const f = fileCheck(body.file);
  if (f.code) return lib.fail(f.status, f.code, f.message);
  const hex = (deps.randomHex || ((n) => crypto.randomBytes(n).toString('hex')))(32);
  const publicId = 'hub/' + hex;
  const timestamp = Math.floor(nowMs / 1000);
  // type 'authenticated' + overwrite 0 + allowed_formats are INSIDE the signature: Cloudinary refuses the upload if the browser changes any of them.
  const fields = { api_key: cfg.apiKey, timestamp, public_id: publicId, type: 'authenticated', allowed_formats: HUB_FORMATS.join(','), overwrite: 0 };
  fields.signature = lib.cloudinarySignature(fields, cfg.apiSecret);
  return lib.json(200, {
    publicId, ref: 'hubmedia:' + publicId + '.' + f.format, format: f.format, name: f.name, mime: f.mime, bytes: f.bytes, maxBytes: HUB_MAX_BYTES,
    uploadUrl: lib.CLOUDINARY_API + encodeURIComponent(cfg.cloudName) + '/image/upload', fields, type: 'authenticated',
    signatureExpiresAt: (timestamp + lib.SIGN_TTL_SECONDS) * 1000,
  });
}

async function url(cfg, body, user, deps, nowMs) {
  const m = await S.hubMember(body.gid, user, deps);
  if (m.error) return m.error;
  const ref = typeof body.ref === 'string' ? REF.exec(body.ref) : null;
  if (!ref || typeof body.mid !== 'string' || !S.MID.test(body.mid)) return lib.fail(400, 'ref', 'That is not a Hub file.');
  // The look is tied to a MESSAGE in this group that carries this file: a ref alone, or a ref claimed under another group, opens nothing.
  const msg = await deps.getMessage(m.group.id, body.mid);
  const has = msg && Array.isArray(msg.attachments) && msg.attachments.some((a) => a && a.url === body.ref);
  if (!has) return lib.fail(404, 'not_found', 'That file is not in this conversation.');
  const out = lib.privateDownloadUrl(cfg, { publicId: ref[1], format: ref[2], type: 'authenticated', resourceType: 'image' }, nowMs, { ttl: HUB_URL_SECONDS, attachment: body.download === true });
  return lib.json(200, { url: out.url, expiresAt: out.expiresAt });
}

module.exports = { handle, fileCheck, HUB_MAX_BYTES, HUB_URL_SECONDS, HUB_TYPES, HUB_FORMATS, REF };
