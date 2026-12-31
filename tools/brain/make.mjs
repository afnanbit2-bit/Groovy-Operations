#!/usr/bin/env node
// GRVY's Operating Brain: builds the page from a checkout of this repository. See tools/brain/README.md.
//   node tools/brain/make.mjs --repo <checkout> --out <dir>
// Writes <dir>/brain.html and <dir>/brain.meta.json. Exit code 1 = nothing was written that should be used.
// Reads only files git tracks in --repo; never the home folder (restructure.py refuses an untracked file).
// Needs: python3 with tools/brain/requirements.txt installed, and the `graphify` command of that same install.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scan } from './scan.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []))
const repo = resolve(args.repo || '.')
const out = resolve(args.out || join(repo, 'brain-out'))
const py = process.env.BRAIN_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
function run(cmd, a, o = {}) {
  const r = spawnSync(cmd, a, { encoding: 'utf8', maxBuffer: 1 << 28, ...o })
  if (r.status !== 0) { console.error(`brain: ${cmd} ${a.slice(0, 2).join(' ')} failed\n${(r.stderr || '').slice(-1500)}`); process.exit(1) }
  return (r.stdout || '').trim()
}
const git = (...a) => run('git', ['-C', repo, ...a])

// A dirty or non-main checkout still builds, but says so in the build line, so nobody mistakes it for the live map.
const sha = git('rev-parse', 'HEAD')
const when = git('log', '-1', '--format=%cI')
const commitDay = new Date(when).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const dirty = git('status', '--porcelain', '--untracked-files=no') ? ' (local changes)' : ''
const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
const gver = (run('graphify', ['--version']).match(/\d+\.\d+\.\d+/) || ['?'])[0]
const now = new Date()
const stamp = now.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })
const build = `${stamp} UTC from ${branch === 'HEAD' ? 'main' : branch} ${sha.slice(0, 7)}${dirty} (commit dated ${commitDay}), graphify ${gver}`

mkdirSync(out, { recursive: true })
const raw = join(out, 'graph-raw')
run('graphify', ['update', repo], { cwd: repo })
run(py, [join(here, 'restructure.py'), '--repo', repo, '--graph', join(repo, 'graphify-out', 'graph.json'), '--out', raw])
run(py, [join(here, 'build.py'), '--graph', join(raw, 'graph.json'), '--template', join(here, 'template.html'), '--out-file', join(out, 'brain.html'), '--build', build, '--commit', sha, '--built-at', String(Math.floor(now.getTime() / 1000))])

const html = readFileSync(join(out, 'brain.html'), 'utf8')
const bad = scan(html)
if (bad.length) { console.error('brain: the secrets scan found: ' + bad.map((b) => b.kind).join(', ') + '. Nothing is published.'); process.exit(1) }
const drift = JSON.parse(readFileSync(join(raw, 'drift.json'), 'utf8'))
const meta = { commit: sha, commitDate: when, builtAt: now.toISOString(), build, graphify: gver, bytes: statSync(join(out, 'brain.html')).size, departments: Object.keys(drift.groups).length, catchAllFiles: drift.default_group_files.length }
writeFileSync(join(out, 'brain.meta.json'), JSON.stringify(meta, null, 1) + '\n')
console.log('brain: built', JSON.stringify(meta))
