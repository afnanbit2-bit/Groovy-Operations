#!/usr/bin/env node
// Writes ./version.json = {"build":"<id>","min":"<id|number>"}, the marker open tabs poll to notice a new deploy
// (js/shared.js "Silent version swap", hrm-portal/src/versionWatch.ts). First step of the netlify.toml build command,
// BEFORE the portal build, which embeds the same id. The file is generated, never committed (.gitignore).
//   build = <epoch seconds>-<short COMMIT_REF>  (just the seconds when there is no commit, e.g. a local run)
//   min   = first non-comment line of min-version.txt (blank or 0 = never force). Compared against the leading
//           number of a running tab's build, so min = an epoch-seconds value forces every tab older than that.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

export function makeVersion(env, minText, nowMs) {
  const sec = Math.floor(nowMs / 1000)
  const sha = String(env.COMMIT_REF || '').trim().slice(0, 7).replace(/[^0-9a-zA-Z]/g, '')
  const min = String(minText || '').split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#')) || '0'
  return { build: sha ? `${sec}-${sha}` : String(sec), min: /^[\w.-]{1,64}$/.test(min) ? min : '0' }
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const minFile = join(root, 'min-version.txt')
  const v = makeVersion(process.env, existsSync(minFile) ? readFileSync(minFile, 'utf8') : '', Date.now())
  writeFileSync(join(root, 'version.json'), JSON.stringify(v) + '\n')
  console.log('version.json', JSON.stringify(v))
}
