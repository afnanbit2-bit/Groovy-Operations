/* ------------------------------------------------------------------
   Hub private photos: the server (netlify/lib/hub-media-core.js, with fakes: no Firebase, no Cloudinary) and the client (js/hub-media.js, with fakes).
   Proves: only a signed-in office person who is IN the group can get an upload signed or a look at a photo; a look is tied to a message that carries
   that exact reference; a link lives 10 minutes; the secret is never in an answer; types and size are limited; there is no public fallback.
   Does NOT prove: that Cloudinary accepts the signature or serves the download URL as an image (the sandbox cannot reach it): that is the first real photo.
   ------------------------------------------------------------------ */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { suite, ROOT } = require('./harness');
const { loadFn } = require('./ma-fake-admin');

const SECRET = 'made-up-secret-value-for-tests-only';
const ENV = { CLOUDINARY_API_KEY: 'made-up-key-123', CLOUDINARY_API_SECRET: SECRET };
const UNSIGNED = ['file', 'api_key', 'resource_type', 'cloud_name', 'signature'];
function indep(p, secret) {   // Cloudinary's documented scheme, written again here
  const ks = Object.keys(p).filter((k) => !UNSIGNED.includes(k) && p[k] !== undefined && p[k] !== null && p[k] !== '').sort();
  return crypto.createHash('sha1').update(ks.map((k) => k + '=' + p[k]).join('&') + secret).digest('hex');
}
const TOK = { t_sami: 'sami@groovy.op', t_umair: 'umair@groovy.op', t_out: 'outsider@groovy.op', t_qa: 'claude@groovy.op', t_denim: 'ahmed@baberenterprises.biz', t_upper: 'Sami@groovy.op' };
const HEX = 'ab'.repeat(32);
function mk(over) {
  const messages = { 'ops/m1': { author: 'sami', attachments: [{ name: 'a.jpg', type: 'image/jpeg', size: 10, url: 'hubmedia:hub/' + HEX + '.jpg' }], createdAtMs: 1 }, 'ops/m2': { author: 'sami', attachments: [], createdAtMs: 1 } };
  return Object.assign({
    env: ENV, randomHex: () => HEX,
    verifyToken: async (t) => { if (!TOK[t]) throw new Error('bad token'); return { uid: 'u-' + t, email: TOK[t] }; },
    getGroup: async (g) => (g === 'ops' ? { name: 'Operations', members: ['sami', 'umair'] } : g === 'other' ? { name: 'Other', members: ['umair'] } : null),
    getMessage: async (g, m) => messages[g + '/' + m] || null,
  }, over || {});
}
const ev = (body, token, method) => ({ httpMethod: method || 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body: typeof body === 'string' ? body : JSON.stringify(body) });
const NOW = 1800000000000;
const J = (r) => JSON.parse(r.body);

module.exports = async function () {
  const s = suite('hub-media');
  const Module = require('module');
  for (const f of ['netlify/lib/hub-server.js', 'netlify/lib/hub-media-core.js']) delete require.cache[path.join(ROOT, f)];
  const core = loadFn('netlify/lib/hub-media-core.js', {});
  const run = (e, deps) => core.handle(e, deps || mk(), NOW);
  const file = { name: 'parcel.jpg', type: 'image/jpeg', size: 250000 };

  s.section('1 who may ask');
  { let r = await run(ev({ action: 'sign', gid: 'ops', file }));
    s.eq('no token: 401', r.statusCode, 401);
    r = await run(ev({ action: 'sign', gid: 'ops', file }, 'nope'));
    s.eq('a token that does not verify: 401', r.statusCode, 401);
    r = await run(ev({ action: 'sign', gid: 'ops', file }, 't_qa'));
    s.eq('the QA login: 403', r.statusCode, 403);
    r = await run(ev({ action: 'sign', gid: 'ops', file }, 't_denim'));
    s.eq('an external (Denim) login: 403', r.statusCode, 403);
    r = await run(ev({ action: 'sign', gid: 'ops', file }, 't_upper'));
    s.eq('an email in another case is refused, as the rules do', r.statusCode, 403);
    r = await run(ev({ action: 'sign', gid: 'ops', file }, 't_out'));
    s.eq('an office person who is NOT in the group: 403 not_member', r.statusCode === 403 && J(r).code, 'not_member');
    const missing = await run(ev({ action: 'sign', gid: 'nope', file }, 't_sami'));
    s.ok('a group that does not exist answers exactly like one you are not in (no probing)', missing.statusCode === 403 && J(missing).error === J(r).error);
    r = await run(ev({ action: 'sign', gid: 'ops/../x', file }, 't_sami'));
    s.eq('a malformed group id: 400', r.statusCode, 400);
    r = await run(ev({ action: 'sign', gid: 'ops', file }, 't_sami', 'GET'));
    s.eq('GET: 405', r.statusCode, 405);
    r = await run(ev('{not json', 't_sami'));
    s.eq('a body that is not JSON: 400', r.statusCode, 400);
    r = await run(ev({ action: 'zap', gid: 'ops' }, 't_sami'));
    s.eq('an unknown action: 400', r.statusCode, 400); }

  s.section('2 signing an upload: the good path');
  { const r = await run(ev({ action: 'sign', gid: 'ops', file }, 't_sami'));
    const j = J(r);
    s.eq('200', r.statusCode, 200);
    s.eq('the id is hub/ + 64 hex, minted by the server', j.publicId, 'hub/' + HEX);
    s.eq('the reference the message will carry', j.ref, 'hubmedia:hub/' + HEX + '.jpg');
    s.eq('uploaded as authenticated (private), never public', j.fields.type, 'authenticated');
    s.eq('overwrite is off and signed', String(j.fields.overwrite), '0');
    s.ok('only image formats and pdf are allowed, signed', j.fields.allowed_formats === 'jpg,png,webp,heic,heif,pdf');
    s.ok('the upload goes straight to Cloudinary over https', /^https:\/\/api\.cloudinary\.com\/v1_1\/[A-Za-z0-9_-]+\/image\/upload$/.test(j.uploadUrl));
    const p = Object.assign({}, j.fields); delete p.signature;
    s.eq('the signature is exactly what Cloudinary documents (independent signer)', j.fields.signature, indep(p, SECRET));
    s.eq('api_key is sent but is not part of the signature', j.fields.api_key, ENV.CLOUDINARY_API_KEY);
    s.ok('the secret is NOT anywhere in the answer', r.body.indexOf(SECRET) < 0);
    s.ok('no unsigned preset is offered', r.body.indexOf('upload_preset') < 0 && r.body.indexOf('groovy-ops') < 0);
    s.ok('the answer is never cached', r.headers['Cache-Control'] === 'no-store');
    const pdf = J(await run(ev({ action: 'sign', gid: 'ops', file: { name: 'sheet.pdf', type: 'application/pdf', size: 1000 } }, 't_umair')));
    s.eq('a PDF is allowed, and any member may upload', pdf.ref, 'hubmedia:hub/' + HEX + '.pdf');
    const noType = J(await run(ev({ action: 'sign', gid: 'ops', file: { name: 'IMG_1.HEIC', type: '', size: 1000 } }, 't_sami')));
    s.eq('a file whose browser gave no type uses its extension (Windows .heic)', noType.format, 'heic'); }

  s.section('3 what may be uploaded');
  { const bad = async (f, code, status, why) => { const r = await run(ev({ action: 'sign', gid: 'ops', file: f }, 't_sami')); s.ok(why, r.statusCode === status && J(r).code === code, r.statusCode + ' ' + r.body.slice(0, 80)); };
    await bad({ name: 'a.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 10 }, 'type', 415, 'a Word file is refused');
    await bad({ name: 'a.exe', type: 'application/octet-stream', size: 10 }, 'type', 415, 'an .exe is refused');
    await bad({ name: 'a.svg', type: 'image/svg+xml', size: 10 }, 'type', 415, 'an svg (can carry script) is refused');
    await bad({ name: 'a.gif', type: 'image/gif', size: 10 }, 'type', 415, 'a gif is refused');
    await bad({ name: 'a.jpg', type: 'application/pdf', size: 10 }, 'type', 415, 'a name and a type that disagree are refused');
    await bad({ name: 'a.jpg', type: 'image/jpeg', size: 10 * 1024 * 1024 + 1 }, 'size', 413, 'one byte over 10 MB is refused');
    await bad({ name: 'a.jpg', type: 'image/jpeg', size: 0 }, 'size', 400, 'an empty file is refused');
    await bad({ name: 'a.jpg', type: 'image/jpeg' }, 'size', 400, 'a missing size is refused');
    await bad({ name: 'a.jpg', type: 'image/jpeg', size: 1.5 }, 'size', 400, 'a fractional size is refused');
    await bad({ name: '', type: 'image/jpeg', size: 5 }, 'name', 400, 'no name is refused');
    await bad({ name: '../../x.jpg', type: 'image/jpeg', size: 5 }, 'name', 400, 'a path in the name is refused');
    await bad({ name: 'x'.repeat(201) + '.jpg', type: 'image/jpeg', size: 5 }, 'name', 400, 'a 201 character name is refused');
    const edge = await run(ev({ action: 'sign', gid: 'ops', file: { name: 'a.png', type: 'image/png', size: 10 * 1024 * 1024 } }, 't_sami'));
    s.eq('exactly 10 MB is allowed', edge.statusCode, 200);
    s.eq('the limit is the screen\'s own (10 MB)', core.HUB_MAX_BYTES, 10 * 1024 * 1024); }

  s.section('4 no public fallback: without the keys nothing is signed');
  { for (const env of [{}, { CLOUDINARY_API_KEY: 'k' }, { MA_ALLOW_PUBLIC_ATTACH: '1' }, { CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 'bad secret' }]) {
      const r = await run(ev({ action: 'sign', gid: 'ops', file }, 't_sami'), mk({ env }));
      s.ok('env ' + JSON.stringify(Object.keys(env)) + ': 503 not_configured, no preset', r.statusCode === 503 && J(r).code === 'not_configured' && r.body.indexOf('groovy-ops') < 0 && r.body.indexOf('upload_preset') < 0); } }

  s.section('5 a look at a photo: a 10 minute link, tied to a message');
  { const ask = (b, t, d) => run(ev(Object.assign({ action: 'url', gid: 'ops', mid: 'm1', ref: 'hubmedia:hub/' + HEX + '.jpg' }, b), t || 't_umair'), d);
    let r = await ask({});
    const j = J(r);
    s.eq('a member sees it: 200', r.statusCode, 200);
    const u = new URL(j.url);
    s.eq('the link is Cloudinary\'s download API for this id', u.origin + u.pathname.replace(/\/v1_1\/[^/]+/, '/v1_1/X'), 'https://api.cloudinary.com/v1_1/X/image/download');
    s.eq('the file is asked for as authenticated', u.searchParams.get('type'), 'authenticated');
    s.eq('it names the id and format', u.searchParams.get('public_id') + '.' + u.searchParams.get('format'), 'hub/' + HEX + '.jpg');
    const exp = Number(u.searchParams.get('expires_at'));
    s.eq('it expires in 10 minutes', exp, Math.floor(NOW / 1000) + 600);
    s.eq('and says so (ms)', j.expiresAt, exp * 1000);
    const sp = {}; for (const [k, v] of u.searchParams) if (k !== 'signature') sp[k] = v;
    s.eq('signed exactly as Cloudinary documents', u.searchParams.get('signature'), indep(sp, SECRET));
    s.ok('the secret is not in the link', r.body.indexOf(SECRET) < 0);
    s.ok('no-store', r.headers['Cache-Control'] === 'no-store');
    s.eq('download=true asks for an attachment', new URL(J(await ask({ download: true })).url).searchParams.get('attachment'), 'true');
    r = await ask({}, 't_out');
    s.eq('an office person outside the group: 403', r.statusCode, 403);
    r = await ask({ gid: 'other' }, 't_sami');
    s.eq('Sami claiming a group she is not in: 403', r.statusCode, 403);
    r = await ask({ gid: 'other' }, 't_umair');
    s.eq('Umair is in "other", but the message is not there: 404 (a ref claimed under another group opens nothing)', r.statusCode, 404);
    r = await ask({ mid: 'm2' });
    s.eq('a message that does not carry this file: 404', r.statusCode, 404);
    r = await ask({ mid: 'zzz' });
    s.eq('a message that does not exist: 404', r.statusCode, 404);
    r = await ask({ ref: 'hubmedia:hub/' + 'cd'.repeat(32) + '.jpg' });
    s.eq('a well-formed ref that no message carries: 404', r.statusCode, 404);
    for (const bad of ['https://res.cloudinary.com/x/y.jpg', 'hubmedia:ma/' + HEX + '.jpg', 'hubmedia:hub/short.jpg', 'hubmedia:hub/' + HEX + '.exe', 'hubmedia:hub/' + HEX + '.jpg/../x', 7, null]) {
      r = await ask({ ref: bad });
      s.ok('refused ref ' + JSON.stringify(bad).slice(0, 40), r.statusCode === 400); }
    r = await ask({ mid: '../x' });
    s.eq('a malformed message id: 400', r.statusCode, 400);
    r = await ask({}, 't_qa');
    s.eq('the QA login cannot look: 403', r.statusCode, 403);
    r = await run(ev({ action: 'url', gid: 'ops', mid: 'm1', ref: 'hubmedia:hub/' + HEX + '.jpg' }, 't_umair'), mk({ getMessage: async () => { throw new Error('db down'); } }));
    s.ok('a database failure: 500, nothing leaked', r.statusCode === 500 && r.body.indexOf('db down') < 0); }

  s.section('6 the client (js/hub-media.js) with fakes');
  { const hm = require('../js/hub-media.js');
    let tokenFails = false; const calls = []; let clock = NOW; let sign = null;
    const refOk = 'hubmedia:hub/' + HEX + '.jpg';
    const mkc = (over) => hm.hubmediaClient(Object.assign({
      getToken: async () => { if (tokenFails) throw new Error('signed out'); return 'tok'; },
      post: async (url, body, token) => { calls.push({ url, body, token }); if (body.action === 'sign') return sign || { status: 200, json: { ref: refOk, publicId: 'hub/' + HEX, uploadUrl: 'https://api.cloudinary.com/v1_1/x/image/upload', fields: { a: 1 }, name: 'p.jpg', mime: 'image/jpeg', bytes: 5 } }; return { status: 200, json: { url: 'https://api.cloudinary.com/dl?n=' + calls.length, expiresAt: clock + 600000 } }; },
      upload: async () => ({ public_id: 'hub/' + HEX }), now: () => clock, blobUrl: () => 'blob:local',
    }, over || {}));
    let c = mkc();
    const up = await c.upload({ name: 'p.jpg', type: 'image/jpeg', size: 5 }, { gid: 'ops' });
    s.eq('upload returns a reference, not a link', up.url, refOk);
    s.ok('and name, size, type for the message', up.name === 'p.jpg' && up.size === 5 && up.type === 'image/jpeg');
    s.ok('the sign request carries the group and the file facts, with the person\'s token', calls[0].body.action === 'sign' && calls[0].body.gid === 'ops' && calls[0].body.file.size === 5 && calls[0].token === 'tok');
    s.eq('the sender sees their own photo at once from the local copy (no round trip)', (await c.resolve({ url: refOk, gid: 'ops', mid: 'm9' })).url, 'blob:local');
    s.eq('...and asked the server nothing more', calls.length, 1);
    c = mkc(); calls.length = 0;
    const a1 = await c.resolve({ url: refOk, gid: 'ops', mid: 'm1' });
    const a2 = await c.resolve({ url: refOk, gid: 'ops', mid: 'm1' });
    s.ok('the second look is the first answer (cached for the page visit)', a1.url === a2.url && calls.length === 1);
    clock += 560000;
    const a3 = await c.resolve({ url: refOk, gid: 'ops', mid: 'm1' });
    s.ok('inside the last minute of the link a new one is asked for', a3.url !== a1.url && calls.length === 2);
    const a4 = await c.resolve({ url: refOk, gid: 'ops', mid: 'm1' }, { fresh: true });
    s.ok('fresh: true always asks again', a4.url !== a3.url && calls.length === 3);
    c = mkc(); calls.length = 0;
    await Promise.all([c.resolve({ url: refOk, gid: 'ops', mid: 'm1' }), c.resolve({ url: refOk, gid: 'ops', mid: 'm1' })]);
    s.eq('two photos tiles asking at once ask the server once', calls.length, 1);
    s.eq('an old-style web address passes through untouched', (await c.resolve({ url: 'https://example.org/a.png', gid: 'ops', mid: 'm1' })).url, 'https://example.org/a.png');
    tokenFails = true;
    let e = await c.upload({ name: 'p.jpg', type: 'image/jpeg', size: 5 }, { gid: 'ops' }).catch((x) => x);
    s.eq('signed out: a calm error with code auth', e.code, 'auth'); tokenFails = false;
    sign = { status: 403, json: { error: 'You are not in this group.', code: 'not_member' } };
    e = await mkc().upload({ name: 'p.jpg', type: 'image/jpeg', size: 5 }, { gid: 'x' }).catch((x) => x);
    s.ok('the server\'s refusal reaches the caller with its own words', e.code === 'not_member' && /not in this group/.test(e.message)); sign = null;
    e = await mkc({ upload: async () => ({ public_id: 'hub/other' }) }).upload({ name: 'p.jpg', type: 'image/jpeg', size: 5 }, { gid: 'ops' }).catch((x) => x);
    s.eq('Cloudinary answering with a different id is a failed upload', e.code, 'upload');
    e = await mkc({ upload: async () => { throw new Error('net'); } }).upload({ name: 'p.jpg', type: 'image/jpeg', size: 5 }, { gid: 'ops' }).catch((x) => x);
    s.eq('a failed POST to Cloudinary is a failed upload', e.code, 'upload');
    sign = { status: 200, json: { ref: 'https://evil.example/x.jpg', publicId: 'p', uploadUrl: 'https://evil.example/', fields: {} } };
    e = await mkc().upload({ name: 'p.jpg', type: 'image/jpeg', size: 5 }, { gid: 'ops' }).catch((x) => x);
    s.ok('an answer that points the upload at another host is refused', e instanceof Error && /cannot be used/.test(e.message)); sign = null;
    e = await mkc({ post: async () => { throw new Error('offline'); } }).resolve({ url: refOk, gid: 'ops', mid: 'm1' }).catch((x) => x);
    s.eq('no network: code network', e.code, 'network'); }

  s.section('6b iPhone HEIC photos: converted to JPEG when the browser can decode them');
  { const M = require('../js/hub-media.js');
    s.ok('HEIC is recognised by type or by file name, JPEG is not', M.hubmediaIsHeic({ type: 'image/heic', name: 'a' }) && M.hubmediaIsHeic({ type: 'image/heif', name: 'a' }) && M.hubmediaIsHeic({ type: '', name: 'IMG_1.HEIC' }) && M.hubmediaIsHeic({ type: 'application/octet-stream', name: 'x.heif' }) && !M.hubmediaIsHeic({ type: 'image/jpeg', name: 'a.jpg' }) && !M.hubmediaIsHeic(null));
    s.eq('the name keeps its stem and gets .jpg', M.hubmediaJpegName('IMG_0042.HEIC') + '|' + M.hubmediaJpegName('x.heif') + '|' + M.hubmediaJpegName('noext'), 'IMG_0042.jpg|x.jpg|noext.jpg');
    const calls = [];
    class FakeFile { constructor(parts, name, o) { this.parts = parts; this.name = name; this.type = o.type; this.size = parts.reduce((a, p) => a + (p.size || 0), 0); } }
    const mkEnv = (w, h, over) => Object.assign({
      File: FakeFile,
      createImageBitmap: async (f, o) => { calls.push(['bitmap', o]); return { width: w, height: h, close() { calls.push(['close']); } }; },
      canvas: (cw, ch) => ({ getContext: () => ({ drawImage: (b, x, y, dw, dh) => calls.push(['draw', dw, dh]) }), toBlob: (cb, type, q) => { calls.push(['blob', type, q, cw, ch]); cb({ size: 1234 }); } }),
    }, over || {});
    let f = await M.hubmediaToJpeg({ name: 'IMG_7.HEIC', type: 'image/heic', size: 9e6, lastModified: 5 }, mkEnv(4032, 3024));
    s.ok('a decodable HEIC becomes a JPEG file named IMG_7.jpg', f && f.name === 'IMG_7.jpg' && f.type === 'image/jpeg');
    s.eq('EXIF rotation is asked for (imageOrientation from-image)', JSON.stringify(calls.find((c) => c[0] === 'bitmap')[1]), JSON.stringify({ imageOrientation: 'from-image' }));
    const bl = calls.find((c) => c[0] === 'blob');
    s.ok('JPEG at quality 0.85, longest side scaled to 2560 (4032x3024 -> 2560x1920)', bl[1] === 'image/jpeg' && bl[2] === 0.85 && bl[3] === 2560 && bl[4] === 1920, JSON.stringify(bl));
    s.ok('the bitmap is released', calls.some((c) => c[0] === 'close'));
    calls.length = 0; f = await M.hubmediaToJpeg({ name: 'small.heif', type: 'image/heif' }, mkEnv(800, 600));
    s.ok('a small picture is never scaled up', calls.find((c) => c[0] === 'blob')[3] === 800 && calls.find((c) => c[0] === 'blob')[4] === 600 && f.name === 'small.jpg');
    calls.length = 0; await M.hubmediaToJpeg({ name: 'tall.heic', type: 'image/heic' }, mkEnv(1000, 5120));
    s.ok('a tall picture is scaled on its height (1000x5120 -> 500x2560)', calls.find((c) => c[0] === 'blob')[3] === 500 && calls.find((c) => c[0] === 'blob')[4] === 2560);
    s.eq('a browser that cannot decode: null (no throw)', await M.hubmediaToJpeg({ name: 'a.heic', type: 'image/heic' }, mkEnv(1, 1, { createImageBitmap: async () => { throw new Error('EncodingError'); } })), null);
    s.eq('no createImageBitmap at all: null', await M.hubmediaToJpeg({ name: 'a.heic' }, { canvas: () => ({}) }), null);
    s.eq('an empty blob from the canvas: null', await M.hubmediaToJpeg({ name: 'a.heic' }, mkEnv(10, 10, { canvas: () => ({ getContext: () => ({ drawImage() {} }), toBlob: (cb) => cb(null) }) })), null);
    // through the client: the converted file is what gets signed and uploaded
    let signed = null, uploaded = null;
    const mk2 = (convert) => M.hubmediaClient({ getToken: async () => 'tok', now: () => 1e12, convert,
      post: async (u, b) => { signed = b; return { status: 200, json: { ref: 'hubmedia:hub/' + 'a'.repeat(64) + '.jpg', publicId: 'hub/' + 'a'.repeat(64), uploadUrl: 'https://api.cloudinary.com/v1_1/x/image/upload', fields: { a: 1 }, name: b.file.name, bytes: b.file.size, mime: b.file.type } }; },
      upload: async (u, fi, file) => { uploaded = file; return { public_id: 'hub/' + 'a'.repeat(64) }; } });
    const orig = { name: 'IMG_9.HEIC', type: 'image/heic', size: 5000 };
    await mk2(async () => ({ name: 'IMG_9.jpg', type: 'image/jpeg', size: 900 })).upload(orig, { gid: 'ops' });
    s.ok('the converted JPEG is signed and uploaded, not the HEIC', signed.file.name === 'IMG_9.jpg' && signed.file.type === 'image/jpeg' && uploaded.name === 'IMG_9.jpg');
    await mk2(async () => null).upload(orig, { gid: 'ops' });
    s.ok('when it cannot be decoded the ORIGINAL is uploaded (hub-media accepts HEIC)', signed.file.name === 'IMG_9.HEIC' && uploaded === orig);
    await mk2(async () => { throw new Error('x'); }).upload(orig, { gid: 'ops' }).catch(() => {});
    await mk2(async () => ({ name: 'never.jpg' })).upload({ name: 'p.jpg', type: 'image/jpeg', size: 5 }, { gid: 'ops' });
    s.eq('a JPEG never goes through the converter', signed.file.name, 'p.jpg'); }

  s.section('7 source guards');
  { const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
    const client = read('js/hub-media.js'), fn = read('netlify/functions/hub-media.js'), coreSrc = read('netlify/lib/hub-media-core.js');
    s.ok('the client holds no secret and no unsigned preset', !/API_SECRET|upload_preset|groovy-ops/.test(client.replace(/\/\*[\s\S]*?\*\//g, '')));
    s.ok('the function uses the existing env var names only', /cloudinaryConfig/.test(coreSrc) && !/process\.env\.[A-Z_]*HUB/.test(coreSrc + fn));
    s.ok('hub-media.js ends with the two fn-modern lines and no exports.handler', /exports\.default = modern\(exports, handler\);/.test(fn) && !/exports\.handler\s*=/.test(fn));
    s.ok('the script tag and the precache entry exist', /\/js\/hub-media\.js\?v=/.test(read('index.html')) && /'\/js\/hub-media\.js'/.test(read('sw.js')));
    s.ok('the service worker never caches an api.cloudinary.com link (it is bypassed, not intercepted)', /BYPASS_HOSTS[\s\S]{0,400}cloudinary\.com/.test(read('sw.js')));
    s.ok('hub-db message rules allow the reference in an attachment url (<= 600)', /strM\(m\.get\('url', ''\), 600\)/.test(read('rules-candidates/hub-db/firestore.hub.rules')) && ('hubmedia:hub/' + HEX + '.heif').length < 600); }
  return s.done ? s.done() : s;
};
