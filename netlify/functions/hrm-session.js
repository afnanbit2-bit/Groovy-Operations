// HRM portal session: turns a verified Firebase ID token into the signed `hrm_gate` cookie that the edge function
// (netlify/edge-functions/hrm-gate.js) checks on every /hrm request.
//   POST   Authorization: Bearer <Firebase ID token>   -> 200 + Set-Cookie when the role passes HRM_ACCESS
//                                                         403 {error:'not_available'} + NO cookie otherwise
//   DELETE                                              -> clears the cookie (sign-out)
// The token is verified HERE against Google's public keys (no Admin SDK, no service account). The role comes from the
// custom claim `role`, or the generated USER_DEFS table while no claim exists (by the email claim of a password
// sign-in, or, for a passkey / custom-token sign-in with no email, by Firebase accounts:lookup). Unknown = 'unapproved' = no cookie.
// ENV: HRM_COOKIE_SECRET (>= 32 chars; unset or short = nothing is issued, the gate stays closed) and
//      HRM_ACCESS = owner (default) | managers | all.
// Rate limit: in memory, per client IP. It lives in one function instance and resets on a cold start: it slows
// hammering, it is not a hard limit.
// The shared logic is an ES module; this CommonJS function loads it with a dynamic import (esbuild bundles it).
const actas = require('../lib/actas-core.js')
let libPromise = null
function lib() {
  if (!libPromise) libPromise = Promise.all([import('../lib/hrm-gate.mjs'), import('../lib/hrm-userdefs.mjs')]).then(([g, u]) => ({ g, users: u.HRM_USER_ROLES }))
  return libPromise
}

let limiters = null
let keyFetcher = null

function json(status, body, extra) {
  return {
    statusCode: status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', ...(extra || {}) },
    body: JSON.stringify(body),
  }
}

function header(event, name) {
  const h = event.headers || {}
  const want = name.toLowerCase()
  for (const k of Object.keys(h)) if (k.toLowerCase() === want) return h[k]
  return undefined
}

function clientIp(event) {
  return header(event, 'x-nf-client-connection-ip') || String(header(event, 'x-forwarded-for') || '').split(',')[0].trim() || 'unknown'
}

// A browser sends Origin on POST/DELETE. If it is present it must be this site, so another site cannot make a
// signed-in person's browser clear or re-issue the cookie. (POST also needs the bearer token, which a page on
// another origin cannot read.)
function sameSite(event) {
  const origin = header(event, 'origin')
  if (!origin) return true
  try { return new URL(origin).host === header(event, 'host') } catch { return false }
}

// One log line per refusal: a reason code only (no tokens, no emails), so the Netlify function log says why.
function refuse(status, body, code, extra, headers) {
  console.log('[hrm-session] refused: ' + code + (extra ? ' ' + extra : ''))
  return json(status, body, headers)
}

/** deps: { env, now (seconds), fetchKeys, lookup?, limiter?, failLimiter? } — injected by tests. */
async function handle(event, deps) {
  const { g, users } = await lib()
  const method = String(event.httpMethod || '').toUpperCase()
  if (method !== 'POST' && method !== 'DELETE') return refuse(405, { error: 'method' }, 'method', null, { Allow: 'POST, DELETE' })
  if (!sameSite(event)) return refuse(403, { error: 'origin' }, 'origin')

  const ip = clientIp(event)
  const lim = deps.limiter.hit(ip, deps.now * 1000)
  if (!lim.ok) return refuse(429, { error: 'rate_limited' }, 'rate_limited', null, { 'Retry-After': String(lim.retryAfter) })

  if (method === 'DELETE') return json(200, { ok: true }, { 'Set-Cookie': g.buildClearCookie() })

  const secret = deps.env.HRM_COOKIE_SECRET
  if (!g.secretUsable(secret)) return refuse(503, { error: 'not_available' }, 'secret_unusable') // fail closed: nothing is issued
  const m = /^Bearer\s+(\S+)$/i.exec(String(header(event, 'authorization') || ''))
  if (!m) return refuse(401, { error: 'unauthorized' }, 'no_bearer')

  // Bad tokens are counted separately (10 a minute per IP) so a guessing loop is cut off sooner than a busy office.
  const bad = deps.failLimiter.check(ip, deps.now * 1000)
  if (!bad.ok) return refuse(429, { error: 'rate_limited' }, 'rate_limited_bad', null, { 'Retry-After': String(bad.retryAfter) })
  const v = await g.verifyIdToken(m[1], { now: deps.now, fetchKeys: deps.fetchKeys })
  if (!v.ok) {
    deps.failLimiter.hit(ip, deps.now * 1000)
    return refuse(401, { error: 'unauthorized' }, 'token_' + v.reason)
  }

  // An owner's act-as session ("Sign in as an employee") may open the portal as that employee (Ammar, 20 Dec 2026, DECISIONS D6b), but
  // only for the life of the act-as token: actAsExp must be a number in the future, and the cookie below expires no later than it.
  // Anything else about an acting token (missing / expired / non-numeric expiry, no actAs / actId) is refused as before.
  const acting = actas.isActing(v.claims)
  let actingCap = null
  if (acting) {
    const c = v.claims
    const exp = c.actAsExp
    const okAct = typeof exp === 'number' && Number.isFinite(exp) && exp > deps.now * 1000 &&
      typeof c.actAs === 'string' && c.actAs && typeof c.actId === 'string' && c.actId
    if (!okAct) return refuse(403, { error: 'not_available' }, 'acting', null, { 'Set-Cookie': g.buildClearCookie() })
    actingCap = { id: c.actId, untilSec: Math.floor(exp / 1000) }
  }

  // A passkey / fingerprint sign-in is a custom-token sign-in whose ID token has no email: Firebase is asked who it is.
  const host = header(event, 'host')
  const lookup = deps.lookup || g.createIdentityLookup({ referer: host ? 'https://' + host + '/' : undefined })
  const resolved = await g.resolveRole(v.claims, users, m[1], lookup)
  const role = resolved.role
  const mode = g.parseAccessMode(deps.env.HRM_ACCESS)
  const provider = v.claims.firebase && typeof v.claims.firebase === 'object' ? String(v.claims.firebase.sign_in_provider) : 'none'
  if (!g.roleAllowed(mode, role)) {
    // Not even a cookie. Any cookie the browser still holds is cleared.
    const code = role === 'unapproved' ? 'role_' + (resolved.reason || 'unapproved') : 'mode_denied'
    return refuse(403, { error: 'not_available' }, code, 'provider=' + provider + ' mode=' + mode + (role === 'unapproved' ? '' : ' role=' + role), { 'Set-Cookie': g.buildClearCookie() })
  }
  let signed
  try {
    signed = await g.signCookie({ uid: v.claims.sub, role, now: deps.now, acting: actingCap || undefined }, secret)
  } catch {
    return refuse(403, { error: 'not_available' }, 'acting_ended', null, { 'Set-Cookie': g.buildClearCookie() }) // only an acting session can throw here
  }
  // Max-Age follows exp, so a short acting cookie also leaves the browser when the act-as session ends.
  return json(200, { ok: true, role, exp: signed.payload.exp }, { 'Set-Cookie': g.buildSetCookie(signed.value, signed.payload.exp - signed.payload.iat) })
}

function defaultDeps() {
  return lib().then(({ g }) => {
    if (!limiters) {
      limiters = {
        all: g.createRateLimiter({ windowMs: 60000, max: 30 }),
        bad: g.createRateLimiter({ windowMs: 60000, max: 10 }),
      }
      keyFetcher = g.createGoogleKeyFetcher({})
    }
    return {
      env: process.env,
      now: Math.floor(Date.now() / 1000),
      fetchKeys: keyFetcher,
      limiter: limiters.all,
      failLimiter: limiters.bad,
    }
  })
}

const handler = async (event) => {
  try {
    return await handle(event, await defaultDeps())
  } catch (e) {
    console.error('[hrm-session] failed closed:', e && e.message)
    return json(503, { error: 'not_available' })
  }
}
exports._handle = handle

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
