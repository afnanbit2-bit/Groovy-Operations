// Runs the REAL edge function (netlify/edge-functions/hrm-gate.js) under Deno with fake Requests: the matrix
// HRM_ACCESS (owner|managers|all) x role (owner|manager|worker|unapproved|none).
// Not picked up by tests/run.js (CI has no Deno). Run:   deno run --allow-env --allow-read tests/deno/hrm-gate-edge.deno.js
// (or, with the npm wrapper:  npx -y deno@2 run --allow-env --allow-read tests/deno/hrm-gate-edge.deno.js)
import handler from '../../netlify/edge-functions/hrm-gate.js'
import { signCookie, QA_UID } from '../../netlify/lib/hrm-gate.mjs'

const SECRET = 'd'.repeat(40)
const now = Math.floor(Date.now() / 1000)
let pass = 0, fail = 0
const ok = (label, cond) => { cond ? pass++ : (fail++, console.log('FAIL', label)) }
const ctx = { next: async () => new Response('<html>portal</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }) }

async function call(access, role, { path = '/hrm/leave', nav = true, secret = SECRET, method = 'GET', uidOverride = null } = {}) {
  if (access === undefined) Deno.env.delete('HRM_ACCESS'); else Deno.env.set('HRM_ACCESS', access)
  if (secret === null) Deno.env.delete('HRM_COOKIE_SECRET'); else Deno.env.set('HRM_COOKIE_SECRET', secret)
  const headers = nav ? { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' } : { 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'script' }
  if (role) headers.cookie = 'hrm_gate=' + (await signCookie({ uid: role === 'qa' ? (uidOverride || QA_UID) : 'u', role, now }, SECRET)).value
  return handler(new Request('https://site.test' + path, { method, headers, redirect: 'manual' }), ctx)
}

const allowed = { owner: { owner: 1, qa: 1 }, managers: { owner: 1, manager: 1, qa: 1 }, all: { owner: 1, manager: 1, worker: 1, qa: 1 } }
for (const access of ['owner', 'managers', 'all', undefined, 'garbage']) {
  for (const role of ['owner', 'manager', 'worker', 'qa', 'unapproved', null]) {
    const eff = access === 'owner' || access === 'managers' || access === 'all' ? access : 'owner'
    const want = !!(role && allowed[eff][role])
    const r = await call(access, role)
    ok(`${access} / ${role}: page ${want ? 'served' : 'redirected'}`, want ? r.status === 200 : r.status === 302 && r.headers.get('location').startsWith('/hrm/enter.html'))
    const a = await call(access, role, { path: '/hrm/assets/x.js', nav: false })
    ok(`${access} / ${role}: asset ${want ? 'served' : '403'}`, want ? a.status === 200 : a.status === 403)
  }
}
ok('a qa cookie for another uid is refused', (await call('all', 'qa', { uidOverride: 'someone-else' })).status === 302)
ok('no secret: closed even with a cookie', (await call('all', 'owner', { secret: null })).status === 302)
ok('the bootstrap page is served with no cookie', (await call('owner', null, { path: '/hrm/enter.html' })).status === 200)
const st = await call('owner', 'owner', { path: '/hrm/_session' })
ok('/hrm/_session answers from the edge', st.status === 200 && (await st.json()).ok === true)
ok('/hrm itself is gated', (await call('owner', null, { path: '/hrm' })).status === 302)
ok('/hrm/ itself is gated', (await call('owner', null, { path: '/hrm/' })).status === 302)
ok('responses are not cacheable', (await call('owner', null)).headers.get('cache-control').includes('no-store'))
console.log(`deno ${Deno.version.deno}: ${pass} passed, ${fail} failed`)
Deno.exit(fail ? 1 : 0)
