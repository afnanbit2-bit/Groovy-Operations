// Fails the build when the BUILT kit does not expose exactly the screens the group files register (src/screens/<group>/register.ts).
// Runs the finished script in a bare vm (no page needed: it only defines GRVYKit) and compares GRVYKit.screens with the source. After `vite build`.
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { MessageChannel } from 'node:worker_threads'

const out = path.resolve(import.meta.dirname, '../../kit')
const manifest = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'))
const screensDir = path.resolve(import.meta.dirname, '../src/screens')
const want = []
for (const d of fs.readdirSync(screensDir, { withFileTypes: true }).filter((e) => e.isDirectory())) {
  const f = path.join(screensDir, d.name, 'register.ts')
  if (!fs.existsSync(f)) { console.error('kit registry: screens/' + d.name + ' has no register.ts'); process.exit(1) }
  const m = fs.readFileSync(f, 'utf8').match(/screens:\s*\{([^}]*)\}/)
  if (!m) { console.error('kit registry: no screens: { ... } in ' + f); process.exit(1) }
  // an EMPTY screens object is fine (a group may land its register.ts before its first screen); a missing one is not
  m[1].split(',').map((x) => x.trim().split(':')[0].trim()).filter(Boolean).forEach((n) => want.push(n))
}
const sb = { console, setTimeout, clearTimeout, queueMicrotask, MessageChannel, navigator: { userAgent: 'node' }, document: { createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }), documentElement: { style: {} }, head: { appendChild() {} }, addEventListener() {} }, addEventListener() {} }
sb.window = sb; sb.self = sb; sb.globalThis = sb
vm.createContext(sb)
try { vm.runInContext(fs.readFileSync(path.join(out, manifest.js), 'utf8'), sb) } catch (e) { console.error('kit registry: the built script threw while loading: ' + String(e && e.message).slice(0, 300)); process.exit(1) }
const got = sb.GRVYKit && sb.GRVYKit.screens
if (!Array.isArray(got)) { console.error('kit registry: the built script exposes no GRVYKit.screens'); process.exit(1) }
const missing = want.filter((n) => got.indexOf(n) < 0), extra = got.filter((n) => want.indexOf(n) < 0)
if (missing.length || extra.length || want.length !== new Set(want).size) {
  console.error('kit registry mismatch. missing from build: ' + missing.join(',') + ' | not in any register.ts: ' + extra.join(',') + ' | duplicates in sources: ' + (want.length !== new Set(want).size))
  process.exit(1)
}
console.log('kit registry ok: ' + got.length + ' screens built = ' + got.length + ' registered (' + got.join(', ') + ')')
process.exit(0)   // React's scheduler keeps a MessageChannel port open
