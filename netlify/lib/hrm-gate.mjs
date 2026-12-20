// HRM portal gate: the pure logic shared by the Netlify Edge Function (netlify/edge-functions/hrm-gate.js, Deno),
// the hrm-session function (netlify/functions/hrm-session.js, Node 20) and the tests (tests/hrm-gate*.test.js).
//
// No Node-only imports and no Deno-only globals: Web Crypto (globalThis.crypto.subtle), atob/btoa, TextEncoder,
// URL, Map. It runs unchanged on Deno and on Node >= 20. Nothing here reads the environment or the network by
// itself: the secret, the access switch, the clock and the key fetcher are all passed in.
//
// WHAT THIS IS, AND IS NOT (see hrm-portal/README.md, "Server-side gate"):
//   - It decides whether a request for the static portal bundle under /hrm/ may be served, from a signed cookie.
//   - It does NOT protect data. The bundle holds no secret; Firestore rules (owned by the sign-up/rules thread)
//     are the only fence around data.
//
// FAIL CLOSED everywhere: a missing or short secret, an unparseable switch value, a bad cookie, a thrown error,
// an unknown role, all end in "no access". The switch's default and its fallback for an unrecognised value is the
// MOST restrictive mode (owner).

export const PROJECT_ID = 'groovy-gatepass' // = firebase config projectId in index.html (verified by tests/hrm-gate.test.js)
// Public Firebase web API key (client config in index.html, verified by tests/hrm-gate.test.js). Not a secret.
export const WEB_API_KEY = 'AIzaSyAcIrudpSPLbZMmoWMyTM1l8Z7GnxwelFw'
export const GOOGLE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
export const COOKIE_NAME = 'hrm_gate'
export const COOKIE_PATH = '/hrm'
export const COOKIE_TTL_SECONDS = 3600
export const MIN_SECRET_LENGTH = 32
export const ROLES = ['owner', 'manager', 'worker', 'qa']
// The QA test harness (js/auth.js USER_DEFS / QA_ROLE; firestore.rules isQa()). It sees every portal page, READ-ONLY (the portal
// refuses every write for it). It is let through in EVERY access mode, but only as this exact verified identity: the same email AND
// the same Firebase uid that firestore.rules isQa() pins (tests/hrm-gate.test.js checks both against the repo).
export const QA_EMAIL = 'claude@groovy.op'
export const QA_UID = '8TKOO3GKhBb0NSEEK15LFTIAshI2'
// USER_DEFS roles that belong to people OUTSIDE Groovy (js/auth.js: 'denim_partner'). They get no HRM link (js/shared.js _HRM_EXCLUDED_ROLES)
// and are never admitted here from the table. A custom `role` claim still overrides the table (unchanged).
export const EXTERNAL_PARTNER_ROLES = ['denim_partner']
export const ACCESS_MODES = ['owner', 'managers', 'all']
export const ENTER_PATH = '/hrm/enter.html'
export const SESSION_STATUS_PATH = '/hrm/_session'

const enc = new TextEncoder()
const dec = new TextDecoder()

// ---------------------------------------------------------------- base64url
export function b64urlEncode(bytes) {
  let s = ''
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i])
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function b64urlDecode(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]*$/.test(str)) throw new Error('bad base64url')
  const b = str.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

// ------------------------------------------------------------ access switch
/** HRM_ACCESS -> 'owner' | 'managers' | 'all'. Unset, empty or unrecognised = 'owner' (most restrictive). */
export function parseAccessMode(raw) {
  const v = String(raw == null ? '' : raw).trim().toLowerCase()
  return ACCESS_MODES.includes(v) ? v : 'owner'
}
/** Does the switch let this role in? 'qa' passes in every mode (read-only, pinned identity). 'unapproved' (or anything unknown, or null) never passes. */
export function roleAllowed(mode, role) {
  if (!ROLES.includes(role)) return false
  if (role === 'qa') return true // read-only in the portal itself; the identity is pinned in deriveRole
  const m = parseAccessMode(mode)
  if (m === 'all') return true
  if (m === 'managers') return role === 'owner' || role === 'manager'
  return role === 'owner'
}

// ------------------------------------------------------------ role derivation
/**
 * Role from a VERIFIED ID token's claims (synchronous part; no network).
 *  1. custom claim `role` (auth plan A1): owner | manager | worker. Any other value = 'unapproved'.
 *  2. no claim yet: the generated USER_DEFS table (js/auth.js) by the login email. Only owner / manager / worker
 *     rows count: owner / manager keep their role, the single 'qa' row (claude@groovy.op) also needs the pinned QA uid
 *     (see QA_UID), and EVERY other row (worker, store, viewer, packing, fulfillment, csr_lead, designer ...) is 'worker'
 *     (own records only; DECISIONS.md D6 superseded 19 Dec 2026). An email not in the table is still 'unapproved'.
 *     Only for password sign-ins with an email claim.
 *  3. otherwise 'unapproved'. `reason` says why (a code for the function log: no tokens, no emails). A passkey /
 *     fingerprint sign-in is a Firebase CUSTOM-token sign-in: its ID token carries no email, so it lands here with
 *     reason 'needs_lookup' and resolveRole() below asks Firebase who the account is.
 * @param {Record<string, any>} claims
 * @param {{email: string, role: string}[]} userDefs
 */
export function deriveRole(claims, userDefs) {
  const c = claims || {}
  const email = typeof c.email === 'string' ? c.email.trim().toLowerCase() : ''
  if (typeof c.role === 'string' && c.role.trim()) {
    const r = c.role.trim().toLowerCase()
    // 'qa' is never taken on a role claim alone: the verified token must be the pinned QA identity, email AND uid.
    if (r === 'qa') return email === QA_EMAIL && c.sub === QA_UID ? { role: 'qa', source: 'claims', reason: null } : { role: 'unapproved', source: 'claims', reason: 'claim_qa_unpinned' }
    return ROLES.includes(r) ? { role: r, source: 'claims', reason: null } : { role: 'unapproved', source: 'claims', reason: 'claim_role_invalid' }
  }
  const provider = signInProvider(c)
  if (provider === 'password' && email) return roleFromTable(email, c.sub, userDefs)
  if (provider === 'custom' || provider === 'password') return { role: 'unapproved', source: 'none', reason: 'needs_lookup' }
  return { role: 'unapproved', source: 'none', reason: 'provider_unsupported' }
}

function signInProvider(c) {
  return c.firebase && typeof c.firebase === 'object' ? c.firebase.sign_in_provider : undefined
}

/** The USER_DEFS row for a (verified) email. 'qa' additionally needs the pinned uid. */
function roleFromTable(email, sub, userDefs) {
  const e = String(email || '').trim().toLowerCase()
  const def = (userDefs || []).find((d) => String(d.email).toLowerCase() === e)
  if (!def) return { role: 'unapproved', source: 'userdefs', reason: 'email_not_in_table' }
  if (def.role === 'qa') return e === QA_EMAIL && sub === QA_UID ? { role: 'qa', source: 'userdefs', reason: null } : { role: 'unapproved', source: 'userdefs', reason: 'qa_unpinned' }
  if (def.role === 'owner' || def.role === 'manager') return { role: def.role, source: 'userdefs', reason: null }
  // 19 Dec 2026 (Ammar, supersedes D6): every other USER_DEFS login (worker, store, viewer, packing, fulfillment, csr_lead, designer, ...)
  // is a portal WORKER: own records only. 'qa' is handled above; an email not in the table stays refused.
  // EXCEPT the external partner logins (EXTERNAL_PARTNER_ROLES: Project Denim, outside Groovy, no employee record; Ammar, 19 Dec 2026): refused.
  if (EXTERNAL_PARTNER_ROLES.includes(def.role)) return { role: 'unapproved', source: 'userdefs', reason: 'table_role_not_portal' }
  if (typeof def.role === 'string' && def.role) return { role: 'worker', source: 'userdefs', reason: null }
  return { role: 'unapproved', source: 'userdefs', reason: 'table_role_not_portal' }
}

/**
 * Full role resolution for hrm-session. Same as deriveRole, plus: a verified token with no usable email claim (the
 * passkey / fingerprint custom-token sign-in, or a password token without email) is resolved by asking Firebase
 * (`lookup(idToken)` -> {localId, email}, Identity Toolkit accounts:lookup with the very same ID token). Accepted only
 * when the lookup succeeds, its localId equals the token's `sub`, and the email is a USER_DEFS row with a portal role
 * (the pinned qa row keeps its email AND uid pin). A custom-token email claim is never trusted; the lookup decides.
 * Any failure, timeout or mismatch = 'unapproved' with a reason code. Never throws.
 */
export async function resolveRole(claims, userDefs, idToken, lookup) {
  const d = deriveRole(claims, userDefs)
  if (d.reason !== 'needs_lookup') return d
  const c = claims || {}
  const refuse = (reason) => ({ role: 'unapproved', source: 'lookup', reason })
  if (typeof lookup !== 'function') return refuse('lookup_unavailable')
  let r
  try { r = await lookup(idToken) } catch { return refuse('lookup_failed') }
  if (!r || typeof r !== 'object') return refuse('lookup_failed')
  if (typeof r.localId !== 'string' || !r.localId || r.localId !== c.sub) return refuse('lookup_uid_mismatch')
  if (typeof r.email !== 'string' || !r.email.trim()) return refuse('lookup_no_email')
  const t = roleFromTable(r.email, c.sub, userDefs)
  return { ...t, source: 'lookup' }
}

/**
 * The production lookup: Identity Toolkit accounts:lookup with the verified ID token and the project's PUBLIC web
 * API key (the same one index.html ships; not a secret, never logged). Rejects on any non-200, malformed reply or
 * timeout (4 s). `referer` is sent so a referrer-restricted browser key accepts the server-side call.
 */
export function createIdentityLookup({ fetchImpl, apiKey = WEB_API_KEY, timeoutMs = 4000, referer } = {}) {
  return async function lookup(idToken) {
    const f = fetchImpl || fetch
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeoutMs)
    try {
      const headers = { 'Content-Type': 'application/json' }
      if (referer) headers.Referer = referer
      const res = await f('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(apiKey), {
        method: 'POST', headers, body: JSON.stringify({ idToken }), signal: ctl.signal,
      })
      if (!res || !res.ok) throw new Error('lookup status')
      const body = await res.json()
      const u = body && Array.isArray(body.users) ? body.users[0] : null
      if (!u || typeof u !== 'object') throw new Error('lookup empty')
      return { localId: u.localId, email: u.email }
    } finally {
      clearTimeout(timer)
    }
  }
}

// ------------------------------------------------------- X.509 -> public key
function readTlv(buf, off) {
  if (off + 2 > buf.length) throw new Error('der: truncated')
  const tag = buf[off]
  let len = buf[off + 1]
  let hdr = 2
  if (len & 0x80) {
    const n = len & 0x7f
    if (n < 1 || n > 4 || off + 2 + n > buf.length) throw new Error('der: bad length')
    len = 0
    for (let i = 0; i < n; i++) len = len * 256 + buf[off + 2 + i]
    hdr = 2 + n
  }
  const start = off + hdr
  const end = start + len
  if (end > buf.length) throw new Error('der: overrun')
  return { tag, hdrStart: off, start, end }
}

/** The SubjectPublicKeyInfo bytes of a PEM X.509 certificate (what Google publishes), for importKey('spki'). */
export function spkiFromCertPem(pem) {
  const m = /-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/.exec(String(pem))
  if (!m) throw new Error('not a PEM certificate')
  const der = Uint8Array.from(atob(m[1].replace(/\s+/g, '')), (ch) => ch.charCodeAt(0))
  const cert = readTlv(der, 0)
  if (cert.tag !== 0x30) throw new Error('der: certificate is not a SEQUENCE')
  const tbs = readTlv(der, cert.start)
  if (tbs.tag !== 0x30) throw new Error('der: tbsCertificate is not a SEQUENCE')
  let p = tbs.start
  let t = readTlv(der, p)
  if (t.tag === 0xa0) { p = t.end; t = readTlv(der, p) } // optional [0] version
  // t is serialNumber; then signature, issuer, validity, subject, then SubjectPublicKeyInfo
  for (let i = 0; i < 5; i++) { p = readTlv(der, p).end }
  const spki = readTlv(der, p)
  if (spki.tag !== 0x30) throw new Error('der: SubjectPublicKeyInfo not found')
  return der.slice(spki.hdrStart, spki.end)
}

const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
async function importCertKey(pem) {
  return crypto.subtle.importKey('spki', spkiFromCertPem(pem), RS256, false, ['verify'])
}

// ----------------------------------------------------------- ID token check
/**
 * Verify a Firebase ID token the way Google documents it, with no Admin SDK:
 * RS256 with a key from the securetoken x509 set (by `kid`), then exp, iat, auth_time, aud, iss, sub.
 *
 * @param {string} token
 * @param {{
 *   projectId?: string,
 *   now?: number,                 // seconds since the epoch (tests inject it)
 *   skew?: number,                // seconds of clock skew tolerated for iat / auth_time (never for exp)
 *   fetchKeys: (opts: {force: boolean}) => Promise<Record<string, string>>,   // kid -> PEM certificate
 * }} opts
 * @returns {Promise<{ok: true, claims: Record<string, any>} | {ok: false, reason: string}>}
 */
export async function verifyIdToken(token, opts) {
  const projectId = (opts && opts.projectId) || PROJECT_ID
  const now = opts && typeof opts.now === 'number' ? opts.now : Math.floor(Date.now() / 1000)
  const skew = opts && typeof opts.skew === 'number' ? opts.skew : 60
  try {
    if (typeof token !== 'string' || token.length < 20 || token.length > 8192) return { ok: false, reason: 'malformed' }
    const parts = token.split('.')
    if (parts.length !== 3 || parts.some((x) => !x)) return { ok: false, reason: 'malformed' }
    let header, claims
    try {
      header = JSON.parse(dec.decode(b64urlDecode(parts[0])))
      claims = JSON.parse(dec.decode(b64urlDecode(parts[1])))
    } catch {
      return { ok: false, reason: 'malformed' }
    }
    if (!header || typeof header !== 'object' || !claims || typeof claims !== 'object' || Array.isArray(claims)) return { ok: false, reason: 'malformed' }
    if (header.alg !== 'RS256') return { ok: false, reason: 'bad_alg' }
    if (typeof header.kid !== 'string' || !header.kid) return { ok: false, reason: 'no_kid' }

    let keys
    try { keys = await opts.fetchKeys({ force: false }) } catch { return { ok: false, reason: 'keys_unavailable' } }
    if (!keys || !Object.prototype.hasOwnProperty.call(keys, header.kid)) {
      // Google rotates keys; one forced refresh for an unknown kid, then give up.
      try { keys = await opts.fetchKeys({ force: true }) } catch { return { ok: false, reason: 'keys_unavailable' } }
      if (!keys || !Object.prototype.hasOwnProperty.call(keys, header.kid)) return { ok: false, reason: 'unknown_kid' }
    }
    let key
    try { key = await importCertKey(keys[header.kid]) } catch { return { ok: false, reason: 'keys_unavailable' } }
    let good = false
    try {
      good = await crypto.subtle.verify(RS256, key, b64urlDecode(parts[2]), enc.encode(parts[0] + '.' + parts[1]))
    } catch { good = false }
    if (!good) return { ok: false, reason: 'bad_signature' }

    if (typeof claims.exp !== 'number' || !(claims.exp > now)) return { ok: false, reason: 'expired' }
    if (typeof claims.iat !== 'number' || claims.iat > now + skew) return { ok: false, reason: 'bad_iat' }
    if (typeof claims.auth_time !== 'number' || claims.auth_time > now + skew) return { ok: false, reason: 'bad_auth_time' }
    if (claims.aud !== projectId) return { ok: false, reason: 'bad_aud' }
    if (claims.iss !== 'https://securetoken.google.com/' + projectId) return { ok: false, reason: 'bad_iss' }
    if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 128) return { ok: false, reason: 'bad_sub' }
    return { ok: true, claims }
  } catch {
    return { ok: false, reason: 'error' }
  }
}

/**
 * The production key fetcher, with an in-memory cache honouring Cache-Control max-age (clamped 60 s to 6 h) and at
 * most one forced refresh per minute. `fetchImpl` is injectable. A failed fetch reuses the cached keys if any.
 */
export function createGoogleKeyFetcher({ fetchImpl, url = GOOGLE_CERTS_URL, now = () => Date.now() } = {}) {
  let cache = null // { keys, expires }
  let lastForced = 0
  return async function fetchKeys({ force } = {}) {
    const t = now()
    if (cache && t < cache.expires && !(force && t - lastForced > 60000)) return cache.keys
    if (force) lastForced = t
    try {
      const f = fetchImpl || globalThis.fetch
      const res = await f(url)
      if (!res.ok) throw new Error('certs http ' + res.status)
      const keys = await res.json()
      const cc = res.headers && res.headers.get ? res.headers.get('cache-control') || '' : ''
      const m = /max-age=(\d+)/.exec(cc)
      const ttl = Math.min(6 * 3600, Math.max(60, m ? Number(m[1]) : 3600)) * 1000
      cache = { keys, expires: t + ttl }
      return keys
    } catch (e) {
      if (cache) return cache.keys
      throw e
    }
  }
}

// -------------------------------------------------------------- the cookie
async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}
export function secretUsable(secret) {
  return typeof secret === 'string' && secret.length >= MIN_SECRET_LENGTH
}

/**
 * value = base64url(JSON payload) + '.' + base64url(HMAC-SHA256(secret, first part)). Payload: {v,uid,role,iat,exp} (seconds).
 * `acting` ({id, untilSec}) is for an owner's act-as session (20 Dec 2026, DECISIONS D6b): exp is then min(normal TTL, untilSec)
 * and the signed payload carries acting:true + actId. An untilSec that is not in the future throws: no cookie is ever signed past it.
 */
export async function signCookie({ uid, role, now, ttl, acting }, secret) {
  if (!secretUsable(secret)) throw new Error('no usable cookie secret')
  const iat = now
  let exp = iat + (ttl || COOKIE_TTL_SECONDS)
  const payload = { v: 1, uid, role, iat, exp }
  if (acting) {
    if (typeof acting.untilSec !== 'number' || !Number.isFinite(acting.untilSec) || !(acting.untilSec > iat)) throw new Error('acting session already ended')
    if (typeof acting.id !== 'string' || !acting.id) throw new Error('acting session has no id')
    payload.exp = exp = Math.min(exp, Math.floor(acting.untilSec))
    payload.acting = true
    payload.actId = acting.id
  }
  const body = b64urlEncode(enc.encode(JSON.stringify(payload)))
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body))
  return { value: body + '.' + b64urlEncode(sig), payload }
}

/** -> {ok:true, payload} | {ok:false, reason}. Constant-time signature check (WebCrypto verify). */
export async function verifyCookie(value, secret, now) {
  try {
    if (!secretUsable(secret)) return { ok: false, reason: 'no_secret' }
    if (typeof value !== 'string' || value.length > 2048) return { ok: false, reason: 'malformed' }
    const parts = value.split('.')
    if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'malformed' }
    const good = await crypto.subtle.verify('HMAC', await hmacKey(secret), b64urlDecode(parts[1]), enc.encode(parts[0]))
    if (!good) return { ok: false, reason: 'bad_signature' }
    const payload = JSON.parse(dec.decode(b64urlDecode(parts[0])))
    if (!payload || payload.v !== 1 || typeof payload.uid !== 'string' || !payload.uid || typeof payload.role !== 'string' || typeof payload.exp !== 'number') {
      return { ok: false, reason: 'malformed' }
    }
    if (!(payload.exp > now)) return { ok: false, reason: 'expired' }
    return { ok: true, payload }
  } catch {
    return { ok: false, reason: 'error' }
  }
}

export function parseCookies(header) {
  const out = {}
  if (typeof header !== 'string') return out
  for (const part of header.split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    const k = part.slice(0, i).trim()
    if (k && !(k in out)) out[k] = part.slice(i + 1).trim()
  }
  return out
}

/** Set-Cookie header value. HttpOnly, Secure, SameSite=Lax, scoped to /hrm. */
export function buildSetCookie(value, maxAge = COOKIE_TTL_SECONDS) {
  return `${COOKIE_NAME}=${value}; Path=${COOKIE_PATH}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`
}
export function buildClearCookie() {
  return `${COOKIE_NAME}=; Path=${COOKIE_PATH}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax`
}

// ---------------------------------------------------------- edge decision
function isNavigation(get) {
  const mode = (get('sec-fetch-mode') || '').toLowerCase()
  const dest = (get('sec-fetch-dest') || '').toLowerCase()
  if (mode === 'navigate' || dest === 'document' || dest === 'iframe') return true
  if (mode || dest) return false // a modern browser said what it is, and it is not a page load
  return /text\/html/i.test(get('accept') || '')
}

/** Where a refused page load goes: the bootstrap page, which finds the person's token and asks hrm-session. */
export function enterLocation(pathname, search) {
  const next = String(pathname || '') + String(search || '')
  if (!/^\/hrm(\/|$)/.test(next) || next.length > 1000 || next.startsWith(ENTER_PATH)) return ENTER_PATH
  return ENTER_PATH + '?next=' + encodeURIComponent(next)
}

/**
 * The whole edge decision, pure. Returns one of
 *   { action:'next' }                                  serve the file
 *   { action:'redirect', status:302, location }        refused page load -> bootstrap
 *   { action:'forbid', status:403, reason }            refused asset / other request
 *   { action:'json', status:200|405, body }            the /hrm/_session status endpoint
 * `reason` is for logs and tests only; it is never put in a response body.
 *
 * @param {{url: string, method: string, get: (name: string) => string|null, secret: string|undefined,
 *          access: string|undefined, now: number}} req
 */
export async function gateDecision(req) {
  const url = new URL(req.url)
  const path = url.pathname
  const method = String(req.method || 'GET').toUpperCase()
  const read = method === 'GET' || method === 'HEAD'
  const get = (n) => req.get(n)

  if (!(path === '/hrm' || path.startsWith('/hrm/'))) return { action: 'forbid', status: 403, reason: 'outside_scope' }

  // The bootstrap page is the only thing served without a cookie: it holds no data and no secret.
  if (path === ENTER_PATH) return read ? { action: 'next', reason: 'enter_page' } : { action: 'forbid', status: 405, reason: 'method' }

  const mode = parseAccessMode(req.access)
  const cookie = parseCookies(get('cookie') || '')[COOKIE_NAME]
  const v = cookie ? await verifyCookie(cookie, req.secret, req.now) : { ok: false, reason: cookie === undefined ? 'no_cookie' : 'malformed' }
  // A 'qa' cookie is honoured only for the pinned QA uid (belt and braces: only hrm-session signs cookies, and it checked this already).
  const allowed = v.ok && roleAllowed(mode, v.payload.role) && (v.payload.role !== 'qa' || v.payload.uid === QA_UID)

  if (path === SESSION_STATUS_PATH) {
    if (!read) return { action: 'json', status: 405, body: { ok: false } }
    return { action: 'json', status: 200, body: allowed ? { ok: true, role: v.payload.role, exp: v.payload.exp } : { ok: false } }
  }

  if (allowed) return { action: 'next', reason: 'allowed' }

  const reason = !secretUsable(req.secret) ? 'no_secret' : v.ok ? 'role_not_allowed' : v.reason
  if (read && isNavigation(get)) return { action: 'redirect', status: 302, location: enterLocation(path, url.search), reason }
  return { action: 'forbid', status: 403, reason }
}

// ------------------------------------------------------------ rate limiter
/**
 * Fixed-window counter per key, in memory. LIMITS: it lives in one function instance; Netlify may run several and
 * recycles them, so it slows a casual hammering and nothing more. A hard limit needs a shared store.
 */
export function createRateLimiter({ windowMs = 60000, max = 20, maxKeys = 5000 } = {}) {
  const hits = new Map()
  return {
    /** Is this key over the limit right now? Does not count. */
    check(key, now = Date.now()) {
      const e = hits.get(key)
      return !e || now - e.start >= windowMs || e.n < max ? { ok: true } : { ok: false, retryAfter: Math.max(1, Math.ceil((e.start + windowMs - now) / 1000)) }
    },
    hit(key, now = Date.now()) {
      if (hits.size > maxKeys) {
        for (const [k, v] of hits) if (now - v.start >= windowMs) hits.delete(k)
        if (hits.size > maxKeys) hits.clear()
      }
      let e = hits.get(key)
      if (!e || now - e.start >= windowMs) { e = { start: now, n: 0 }; hits.set(key, e) }
      e.n++
      return e.n <= max ? { ok: true } : { ok: false, retryAfter: Math.max(1, Math.ceil((e.start + windowMs - now) / 1000)) }
    },
  }
}
