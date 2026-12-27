/* Hub photos and files, PRIVATE (client half; the server half is netlify/functions/hub-media.js, logic in netlify/lib/hub-media-core.js).
   A photo is uploaded straight to Cloudinary as an "authenticated" asset with a signature the server made after checking that the person is in the group.
   The message stores only a reference (`hubmedia:hub/<64 hex>.jpg`), never a link. To show a photo the screen asks for a link that works for 10 minutes
   (hubmediaResolve), for a message it is looking at; a link that someone copies stops working. No secret is in this file: the browser only ever holds
   a signature for one upload and a 10 minute look.

   hubmediaClient(deps) is the whole logic with every outside thing handed in (the tests give fakes; hubmediaForPage gives the real ones):
     deps = { getToken(): Promise<string>, post(url, jsonBody, token): Promise<{status, json}>, upload(url, fields, file): Promise<json>, now(), blobUrl(file), fn }
   upload(file, {gid}) -> {url: <ref>, name, size, type}   resolve({url: ref, gid, mid}, {fresh}) -> {url, expiresAt|null}
   Resolved links are kept per page visit and reused until a minute before they expire; the uploader's own device shows its local copy at once. */
const HUBMEDIA_FN = '/.netlify/functions/hub-media';
const HUBMEDIA_REF = /^hubmedia:hub\/[0-9a-f]{64}\.(jpg|png|webp|heic|heif|pdf)$/;

function hubmediaIsRef(u) { return typeof u === 'string' && u.indexOf('hubmedia:') === 0; }

function hubmediaClient(deps) {
  const cache = new Map();            // ref -> {url, expiresAt|null}
  const pending = new Map();          // ref|mid -> Promise (one question at a time)
  const fnUrl = deps.fn || HUBMEDIA_FN;
  const now = deps.now || (() => Date.now());
  async function ask(body) {
    let token = '';
    try { token = await deps.getToken(); } catch (e) { throw Object.assign(new Error('Sign in again to use photos.'), { code: 'auth' }); }
    let r;
    try { r = await deps.post(fnUrl, body, token); } catch (e) { throw Object.assign(new Error('Could not reach the server. Check the connection and try again.'), { code: 'network' }); }
    const j = r && r.json && typeof r.json === 'object' ? r.json : null;
    if (r && r.status >= 200 && r.status < 300 && j && !j.error) return j;
    const code = (j && j.code) || (r && r.status === 401 ? 'auth' : 'server');
    throw Object.assign(new Error((j && j.error) || 'The photo server did not answer.'), { code, status: r && r.status });
  }
  return {
    async upload(file, opts) {
      const gid = opts && opts.gid;
      if (!file) throw new Error('No file.');
      const s = await ask({ action: 'sign', gid, file: { name: file.name, type: file.type, size: file.size } });
      if (!HUBMEDIA_REF.test(String(s.ref || '')) || !s.fields || !/^https:\/\/api\.cloudinary\.com\//.test(String(s.uploadUrl || ''))) throw new Error('The photo server gave an answer that cannot be used.');
      let res;
      try { res = await deps.upload(s.uploadUrl, s.fields, file); } catch (e) { throw Object.assign(new Error('The photo did not upload. Try again.'), { code: 'upload' }); }
      if (!res || res.public_id !== s.publicId) throw Object.assign(new Error('The photo did not upload. Try again.'), { code: 'upload' });
      if (deps.blobUrl) { try { cache.set(s.ref, { url: deps.blobUrl(file), expiresAt: null, local: true }); } catch (e) { /* no preview copy */ } }
      return { url: s.ref, name: s.name, size: s.bytes, type: s.mime };
    },
    async resolve(att, opts) {
      const ref = att && att.url;
      if (!hubmediaIsRef(ref)) return { url: ref || '', expiresAt: null };
      const hit = cache.get(ref);
      const fresh = opts && opts.fresh;
      if (hit && !fresh && (hit.expiresAt === null || hit.expiresAt - now() > 60000)) return hit;
      if (hit && hit.local && !fresh) return hit;
      const key = ref + '|' + att.gid + '|' + att.mid;
      if (pending.has(key)) return pending.get(key);
      const p = ask({ action: 'url', gid: att.gid, mid: att.mid, ref, download: !!(opts && opts.download) }).then((j) => {
        const v = { url: j.url, expiresAt: Number(j.expiresAt) || null };
        if (!(opts && opts.download)) cache.set(ref, v);
        return v;
      }).finally(() => { pending.delete(key); });
      pending.set(key, p);
      return p;
    },
    forget() { cache.forEach((v) => { if (v.local && typeof URL !== 'undefined' && URL.revokeObjectURL) { try { URL.revokeObjectURL(v.url); } catch (e) { /* gone */ } } }); cache.clear(); },
  };
}

/* The real dependencies, in the page. Cloudinary answers a signed upload with JSON; nothing is added to the form but the signed fields and the file. */
function hubmediaForPage() {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  const getToken = async () => {
    const u = typeof auth !== 'undefined' && auth ? auth.currentUser : null;
    if (!u || typeof u.getIdToken !== 'function') throw new Error('signed out');
    return u.getIdToken();
  };
  return hubmediaClient({
    getToken,
    async post(url, body, token) {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
      let json = null; try { json = await r.json(); } catch (e) { json = null; }
      return { status: r.status, json };
    },
    async upload(url, fields, file) {
      const fd = new FormData();
      Object.keys(fields).forEach((k) => fd.append(k, String(fields[k])));
      fd.append('file', file);
      const r = await fetch(url, { method: 'POST', body: fd });
      if (!r.ok) throw new Error('upload ' + r.status);
      return r.json();
    },
    blobUrl: (f) => URL.createObjectURL(f),
  });
}

let _hubmediaPage = null;
function hubmediaShared() { if (!_hubmediaPage) _hubmediaPage = hubmediaForPage(); return _hubmediaPage; }
/* What js/hub.js hands the screen: the resolver for a message's photo. Null when the page cannot do it. */
function hubmediaResolve(att, opts) { const c = hubmediaShared(); return c ? c.resolve(att, opts) : Promise.reject(new Error('Photos are not available here.')); }

if (typeof module !== 'undefined' && module.exports) module.exports = { hubmediaClient, hubmediaIsRef, HUBMEDIA_REF, HUBMEDIA_FN };
