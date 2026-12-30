// Fails the build when the kit stylesheet could touch the legacy page: any selector outside .grvy-kit, any @layer left,
// or a @keyframes name the legacy css/ folder also defines. Runs after `vite build` (npm run build).
import fs from 'node:fs'
import path from 'node:path'
import postcss from 'postcss'

const out = path.resolve(import.meta.dirname, '../../kit')
const manifest = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'))
const css = fs.readFileSync(path.join(out, manifest.css), 'utf8')
const root = postcss.parse(css)
const bad = []
root.walkAtRules('layer', (a) => bad.push('@layer ' + a.params))
root.walkRules((r) => {
  const p = r.parent
  if (p && p.type === 'atrule' && /keyframes$/i.test(p.name)) return
  r.selectors.forEach((s) => { if (!s.startsWith('.grvy-kit')) bad.push(s) })
})
const kf = []
root.walkAtRules(/keyframes$/i, (a) => kf.push(a.params))
const legacyDir = path.resolve(import.meta.dirname, '../../css')
if (fs.existsSync(legacyDir)) {
  const legacy = fs.readdirSync(legacyDir).filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(path.join(legacyDir, f), 'utf8')).join('\n')
  kf.forEach((n) => { if (new RegExp('@keyframes\\s+' + n + '\\b').test(legacy)) bad.push('@keyframes ' + n + ' also defined by css/') })
}
if (bad.length) {
  console.error('kit CSS is not scoped:\n  ' + bad.slice(0, 20).join('\n  '))
  process.exit(1)
}
console.log('kit CSS scope ok: ' + root.nodes.length + ' top-level nodes, all selectors start with .grvy-kit, keyframes: ' + (kf.join(', ') || 'none'))
