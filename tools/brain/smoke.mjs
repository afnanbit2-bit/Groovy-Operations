#!/usr/bin/env node
// Opens a built brain.html in Chrome and checks it: title, build line, no console errors, and a frame rate floor.
//   node tools/brain/smoke.mjs <path to brain.html> [--min-fps 30]
// Needs playwright-core and an installed Chrome (CI runners have one). CI runners have no real GPU, so a pass there
// is a floor, not proof the page is smooth on a person's machine.
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const file = resolve(process.argv[2] || 'brain-out/brain.html')
const minFps = Number((process.argv.indexOf('--min-fps') > 0 && process.argv[process.argv.indexOf('--min-fps') + 1]) || 30)
const browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const errors = []
page.on('pageerror', e => errors.push(String(e.message || e)))
page.on('console', m => { if (m.type() === 'error' && !/version\.json|net::ERR_|Failed to load resource/.test(m.text())) errors.push(m.text()) })
await page.goto(pathToFileURL(file).href, { waitUntil: 'load' })
await page.waitForTimeout(3000)
const r = await page.evaluate(() => new Promise(done => {
  let n = 0
  const t0 = performance.now()
  const tick = t => { n++; if (t - t0 >= 3000) done({ fps: n / ((t - t0) / 1000), title: document.title, built: (document.getElementById('built') || {}).textContent || '', canvas: !!document.querySelector('canvas') }); else requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
}))
await browser.close()
const bad = []
if (r.title !== "GRVY's Operating Brain") bad.push('title is "' + r.title + '"')
if (!/^Built .+ UTC from .+ [0-9a-f]{7}/.test(r.built)) bad.push('build line missing: "' + r.built + '"')
if (!r.canvas) bad.push('no canvas drawn')
if (errors.length) bad.push('console errors: ' + errors.slice(0, 3).join(' | '))
if (r.fps < minFps) bad.push('frame rate ' + r.fps.toFixed(1) + ' is under ' + minFps)
console.log(JSON.stringify({ ...r, errors: errors.length }))
if (bad.length) { console.error('brain smoke FAILED: ' + bad.join('; ')); process.exit(1) }
console.log('brain smoke ok')
