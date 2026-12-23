#!/usr/bin/env node
// Load the repo's Firestore rules, AS THEY ARE, into the running emulator: firestore.rules -> (default), firestore.hrm.rules -> hrm-db.
// (firebase-tools only wires rules for a single database from firebase.json, so the second one goes through the emulator's own REST endpoint.)
// Local only: refuses any host that is not loopback. Prints compile issues and exits 1 if either file does not compile.
import { readFileSync } from 'node:fs'
import { dirname, join, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080'
const PROJECT = 'demo-grvy-sim'
if (!/^(127\.0\.0\.1|localhost):\d+$/.test(HOST)) { console.error('REFUSED: not a loopback emulator host: ' + HOST); process.exit(2) }

async function load(label, url, file) {
  const content = readFileSync(isAbsolute(file) ? file : join(REPO, file), 'utf8')
  const res = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: 'security.rules', content }] } }) })
  const body = await res.json().catch(() => ({}))
  const issues = Array.isArray(body.issues) ? body.issues.filter((i) => /error/i.test(i.severity || '')) : []
  console.log(`${label}: ${file} (${content.length} bytes) -> HTTP ${res.status}${issues.length ? ', ' + issues.length + ' error(s)' : ', compiled'}`)
  for (const i of issues.slice(0, 5)) console.log('  ', JSON.stringify(i).slice(0, 300))
  return res.ok && !issues.length
}
// SIM_RULES_DEFAULT / SIM_RULES_HRM: load another file instead (e.g. tools/sim/out/rules-live-approx/firestore.rules, the newest live text we have)
const a = await load('(default)', `http://${HOST}/emulator/v1/projects/${PROJECT}:securityRules`, process.env.SIM_RULES_DEFAULT || 'firestore.rules')
const b = await load('hrm-db  ', `http://${HOST}/emulator/v1/projects/${PROJECT}/databases/hrm-db:securityRules`, process.env.SIM_RULES_HRM || 'firestore.hrm.rules')
process.exit(a && b ? 0 : 1)
