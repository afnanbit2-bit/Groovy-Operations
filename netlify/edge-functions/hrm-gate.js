// Netlify Edge Function (Deno) in front of /hrm and /hrm/*. THIN on purpose: every decision is in
// netlify/lib/hrm-gate.mjs (pure, unit-tested). This file only reads the environment, calls it and builds a Response.
// FAILS CLOSED: any error, a missing secret or an unknown switch value ends in a refusal, never in serving the file.
// What it protects and what it does not: hrm-portal/README.md, "Server-side gate".
import { gateDecision } from '../lib/hrm-gate.mjs'

function env(name) {
  try {
    if (typeof Netlify !== 'undefined' && Netlify.env) return Netlify.env.get(name)
  } catch { /* fall through */ }
  try { return Deno.env.get(name) } catch { return undefined }
}

const NO_STORE = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }

function refuse() {
  return new Response('Not available', { status: 403, headers: { ...NO_STORE, 'Content-Type': 'text/plain; charset=utf-8' } })
}

export default async function handler(request, context) {
  try {
    const d = await gateDecision({
      url: request.url,
      method: request.method,
      get: (n) => request.headers.get(n),
      secret: env('HRM_COOKIE_SECRET'),
      access: env('HRM_ACCESS'),
      now: Math.floor(Date.now() / 1000),
    })
    if (d.action === 'next') {
      const res = await context.next()
      const out = new Response(res.body, res)
      out.headers.set('Vary', 'Cookie')
      return out
    }
    if (d.action === 'redirect') return new Response(null, { status: d.status, headers: { Location: d.location, ...NO_STORE } })
    if (d.action === 'json') {
      return new Response(JSON.stringify(d.body), { status: d.status, headers: { ...NO_STORE, 'Content-Type': 'application/json' } })
    }
    return new Response('Not available', { status: d.status, headers: { ...NO_STORE, 'Content-Type': 'text/plain; charset=utf-8' } })
  } catch {
    return refuse()
  }
}
