#!/usr/bin/env node
// Sends <dir>/brain.html to the brain-upload function, which stores it behind the owners' sign-in.
//   BRAIN_UPLOAD_TOKEN=... [BRAIN_UPLOAD_URL=...] node tools/brain/upload.mjs <dir>
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const dir = process.argv[2] || 'brain-out'
const token = process.env.BRAIN_UPLOAD_TOKEN
const url = process.env.BRAIN_UPLOAD_URL || 'https://groovyoperations.netlify.app/.netlify/functions/brain-upload'
if (!token) { console.error('brain upload: BRAIN_UPLOAD_TOKEN is not set'); process.exit(1) }
const meta = JSON.parse(readFileSync(join(dir, 'brain.meta.json'), 'utf8'))
const gz = gzipSync(readFileSync(join(dir, 'brain.html')), { level: 9 })
const body = JSON.stringify({ gz: gz.toString('base64'), commit: meta.commit, builtAt: meta.builtAt, build: meta.build })
let last = ''
for (let i = 1; i <= 4; i++) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body })
    const t = await r.text()
    if (r.ok) { console.log('brain upload ok', t.slice(0, 200)); process.exit(0) }
    last = r.status + ' ' + t.slice(0, 200)
    if (r.status < 500) break
  } catch (e) { last = String(e && e.message || e) }
  await new Promise(res => setTimeout(res, 2000 * i))
}
console.error('brain upload FAILED: ' + last)
process.exit(1)
