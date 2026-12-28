#!/usr/bin/env node
// Deploy-only shrink step: takes the comments and spaces out of the main app's own js/*.js and css/*.css. The repo and a
// local run are not changed: it works in place only on Netlify's own checkout, or on a copy made with --out.
//   Netlify (netlify.toml, after the portal build):  node ../scripts/minify-site.mjs
//   a minified copy of the site, for tests:          node scripts/minify-site.mjs --out /tmp/site
// Uses the esbuild and typescript that hrm-portal already installs. Whitespace only: behaviour and top-level names are
// unchanged, and stack traces keep their function names. A file that does not pass is served as it is, with a warning: this step never
// fails a deploy. Each file gets a <file>.map, which only the browser's developer tools fetch.
import { cpSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export function loadTools() {
  const need = createRequire(join(root, 'hrm-portal/package.json'))
  return { esbuild: need('esbuild'), ts: need('typescript') }
}

// Every name a classic script puts in the scope all the app's scripts share.
export function topLevelNames(ts, code) {
  const names = new Set()
  const add = (n) => (ts.isIdentifier(n) ? names.add(n.text) : n.elements.forEach((e) => e.name && add(e.name)))
  const walk = (node, top) => {
    if (top && (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node))) add(node.name)
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return
    if (ts.isVariableDeclarationList(node) && (top || !(node.flags & ts.NodeFlags.BlockScoped))) node.declarations.forEach((d) => add(d.name))
    ts.forEachChild(node, (c) => walk(c, top && ts.isVariableStatement(node)))
  }
  ts.createSourceFile('x.js', code, ts.ScriptTarget.Latest).statements.forEach((s) => walk(s, true))
  return [...names].sort().join()
}

// -> { code, map }, or throws when the result is not certain to do the same as the original.
export function shrink({ esbuild, ts }, file, code) {
  const css = file.endsWith('.css')
  const out = esbuild.transformSync(code, {
    loader: css ? 'css' : 'js',
    minifyWhitespace: true,
    charset: 'utf8', // Urdu stays as written
    lineLimit: css ? 0 : 500, // error reports carry file:line only, so a line must stay a small place
    sourcemap: 'external',
    sourcefile: 'src/' + basename(file)
  })
  if (css) {
    if (out.warnings.length) throw new Error(out.warnings[0].text)
  } else {
    new vm.Script(out.code)
    if (topLevelNames(ts, out.code) !== topLevelNames(ts, code)) throw new Error('its top-level names changed')
  }
  const link = `# sourceMappingURL=${basename(file)}.map`
  return { code: out.code + (css ? `/*${link} */\n` : `//${link}\n`), map: out.map }
}

export function minifySite(dir, tools) {
  const files = ['js', 'css'].flatMap((d) => readdirSync(join(dir, d)).filter((f) => f.endsWith('.' + d)).map((f) => join(d, f)))
  const kept = []
  let before = 0, after = 0
  for (const f of files) {
    const path = join(dir, f)
    const code = readFileSync(path, 'utf8')
    let size = Buffer.byteLength(code)
    before += size
    try {
      const out = shrink(tools, f, code)
      writeFileSync(path + '.map', out.map)
      writeFileSync(path + '.tmp', out.code)
      renameSync(path + '.tmp', path) // whole or not at all
      size = Buffer.byteLength(out.code)
    } catch (e) {
      kept.push(f)
      console.warn(`\n!!! minify-site: ${f} is served as it is: ${e.message}\n`)
    }
    after += size
  }
  console.log(`minify-site: ${files.length - kept.length} of ${files.length} files, ${before} -> ${after} bytes`)
  return kept
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv[2] === '--out' && process.argv[3]
  if (!out && process.env.NETLIFY !== 'true') {
    console.error('minify-site: rewrites files in place, so only on Netlify. Here: --out <dir>')
    process.exit(1)
  }
  if (out) cpSync(root, out, { recursive: true, filter: (p) => !['.git', '.claude', 'node_modules'].includes(basename(p)) })
  try {
    minifySite(out || root, loadTools())
  } catch (e) {
    console.warn(`\n!!! minify-site did not run, the files are served as they are: ${e.message}\n`)
  }
}
