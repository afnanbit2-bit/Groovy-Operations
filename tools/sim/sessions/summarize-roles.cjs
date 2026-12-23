#!/usr/bin/env node
// tools/sim/sessions/summarize-roles.cjs: group what managers.cjs / owners.cjs recorded (tools/sim/out/<file>.jsonl) by normalised message.
//   node tools/sim/sessions/summarize-roles.cjs managers-results.jsonl [owners-results.jsonl ...] [--json]
// Prints sessions/steps, per-step duration percentiles (build + role), every distinct issue with count, role/viewport/theme split and one example.
const fs = require('fs'), path = require('path')
const OUT = path.join(__dirname, '..', 'out')
const files = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const rows = files.flatMap((f) => fs.readFileSync(path.join(OUT, f), 'utf8').split('\n').filter(Boolean).map(JSON.parse))
const norm = (s) => String(s).replace(/\d{4}-\d{2}-\d{2}/g, '<date>').replace(/[A-Z]{3}-\d+/g, '<id>').replace(/"[^"]{0,60}"/g, '"..."').replace(/[0-9]+(\.[0-9]+)?/g, 'N').slice(0, 170)
const issues = new Map(), dur = {}
let nSteps = 0
const add = (key, r, st, extra) => { const e = issues.get(key) || { key, n: 0, sessions: new Set(), by: {}, ex: null }; e.n++; e.sessions.add(r.tag); for (const f of [r.role, r.view, r.theme]) e.by[f] = (e.by[f] || 0) + 1; e.ex = e.ex || { tag: r.tag, view: r.view, theme: r.theme, step: st.name, detail: String(extra || '').slice(0, 200) }; issues.set(key, e) }
for (const r of rows) {
  if (r.fatal) add('SESSION FATAL: ' + norm(r.fatal), r, { name: 'session' })
  for (const s of r.steps) {
    nSteps++
    ;(dur[r.role + ' ' + s.name] ||= []).push(s.ms)
    if (!s.ok) add('STEP FAILED (' + s.name + '): ' + norm(s.err || ''), r, s, s.err)
    for (const i of s.issues || []) add(s.name + ' | ' + norm(i), r, s, i)
    for (const h of s.http || []) if (!/version\.json/.test(h)) add('http: ' + norm(h), r, s, h)
    for (const c of s.console || []) if (!/Failed to load resource: the server responded with a status of (404|403)/.test(c)) add('console: ' + norm(c), r, s, c)
    if (/refused/.test(s.actual || '')) add(s.name + ' REFUSED: ' + norm(s.actual), r, s, s.actual)
  }
}
const pct = (a, p) => { a = a.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(a.length * p))] }
const out = { sessions: rows.length, steps: nSteps, durations: Object.fromEntries(Object.entries(dur).map(([k, a]) => [k, { n: a.length, p50: pct(a, 0.5), p95: pct(a, 0.95), over2s: a.filter((x) => x > 2000).length }])), issues: [...issues.values()].map((e) => ({ ...e, sessions: e.sessions.size })).sort((a, b) => b.n - a.n) }
if (process.argv.includes('--json')) console.log(JSON.stringify(out, null, 1))
else {
  console.log(`sessions ${out.sessions}, steps ${out.steps}`)
  for (const [k, v] of Object.entries(out.durations)) console.log(`  ${k.padEnd(32)} n=${String(v.n).padStart(3)} p50=${v.p50}ms p95=${v.p95}ms >2s=${v.over2s}`)
  for (const e of out.issues) console.log(`\n[${e.n}x, ${e.sessions} sessions] ${e.key}\n   by ${JSON.stringify(e.by)}\n   e.g. ${JSON.stringify(e.ex)}`)
}
