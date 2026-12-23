#!/usr/bin/env node
// tools/sim/sessions/summarize.cjs: group the issues in tools/sim/out/workers-results.jsonl (from workers.cjs) by normalised message.
//   node tools/sim/sessions/summarize.cjs [--json]
// Prints: sessions, steps, per-step duration percentiles, and every distinct issue with its count, affected sessions by viewport/theme/db, and one example.
const fs = require('fs'), path = require('path')
const OUT = path.join(__dirname, '..', 'out')
const rows = fs.readdirSync(OUT).filter((f) => /^workers-results.*\.jsonl$/.test(f)).flatMap((f) => fs.readFileSync(path.join(OUT, f), 'utf8').split('\n').filter(Boolean).map((l) => ({ build: 'dev', ...JSON.parse(l) })))
const norm = (s) => String(s).replace(/\b[a-z]+\.[a-z]+\d*\b(?= already)/g, '<user>').replace(/\d{4}-\d{2}-\d{2}/g, '<date>').replace(/[0-9]+(\.[0-9]+)?/g, 'N').replace(/"[^"]{0,60}"/g, '"…"').slice(0, 160)
const issues = new Map()
const add = (key, row, st, extra) => { const e = issues.get(key) || { key, n: 0, sessions: new Set(), by: {}, ex: null }; e.n++; e.sessions.add(row.empId); for (const f of [row.view, row.theme, row.hrmDb ? 'hrm-db' : 'default-db', row.group, row.grade]) e.by[f] = (e.by[f] || 0) + 1; e.ex = e.ex || { empId: row.empId, view: row.view, theme: row.theme, hrmDb: row.hrmDb, step: st.name, detail: extra || '' }; issues.set(key, e) }
const dur = {}
let nSteps = 0
for (const r of rows) {
  if (r.fatal) add('SESSION FATAL: ' + norm(r.fatal), r, { name: 'session' })
  for (const s of r.steps) {
    nSteps++
    ;(dur[r.build + ' ' + s.name.replace(/-(valid|zero|past|annual|invalid|invalidForm|overlap|halfTwice|shortNote|future|noFix)$/, '')] ||= []).push(s.ms)
    if (!s.ok) add('STEP FAILED (' + s.name + '): ' + norm(s.err || ''), r, s, s.err)
    for (const i of s.issues || []) add(norm(i), r, s, i)
    if (s.slow && r.build === 'prod') add('slow step >2s (prod build): ' + s.name.replace(/-(valid|zero|past|annual|invalid|invalidForm|overlap|halfTwice|shortNote|future|noFix)$/, ''), r, s, s.ms + 'ms')
    for (const c of s.console || []) add('console: ' + norm(c), r, s, c)
    for (const h of s.http || []) add('http: ' + norm(h), r, s, h)
  }
}
const pct = (a, p) => { a = a.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(a.length * p))] }
const out = { sessions: rows.length, steps: nSteps, durations: Object.fromEntries(Object.entries(dur).map(([k, a]) => [k, { n: a.length, p50: pct(a, 0.5), p95: pct(a, 0.95), over2s: a.filter((x) => x > 2000).length }])), issues: [...issues.values()].map((e) => ({ ...e, sessions: e.sessions.size })).sort((a, b) => b.n - a.n) }
if (process.argv.includes('--json')) console.log(JSON.stringify(out, null, 1))
else {
  console.log(`sessions ${out.sessions}, steps ${out.steps}`)
  for (const [k, v] of Object.entries(out.durations)) console.log(`  ${k.padEnd(22)} n=${v.n} p50=${v.p50}ms p95=${v.p95}ms >2s=${v.over2s}`)
  for (const e of out.issues) console.log(`\n[${e.n}x, ${e.sessions} sessions] ${e.key}\n   by ${JSON.stringify(e.by)}\n   e.g. ${JSON.stringify(e.ex)}`)
}
