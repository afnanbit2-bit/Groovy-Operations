#!/usr/bin/env node
// tools/sim/sessions/perf.cjs: worker Home / My Team load profile against the rig, vite DEV server vs a PRODUCTION build (separates dev-server noise from real slowness).
//   1. dev rig up (tools/sim/run-rig.sh up --employees 2000), http://127.0.0.1:5173
//   2. cd hrm-portal && VITE_USE_EMULATOR=1 ./node_modules/.bin/vite build --outDir /tmp/hrm-prod --emptyOutDir
//   3. cd hrm-portal && SIM_PROD_DIR=/tmp/hrm-prod ./node_modules/.bin/vite preview --config ../tools/sim/vite.sim.preview.mjs      (http://127.0.0.1:4173)
//   4. node tools/sim/sessions/perf.cjs [--dev http://127.0.0.1:5173] [--prod http://127.0.0.1:4173] [--users 8]
// Sign-in happens once per user on the dev origin (the rig's sign-in form); the saved auth state (incl. IndexedDB) is moved to the other origin, so both builds are
// measured from the same signed-in state. Each measurement = a NEW context (cold HTTP cache) then a reload in it (warm). Run it with nothing else using the CPU. Sequential.
// Output: tools/sim/out/perf-results.json
const fs = require('fs'), path = require('path')
const { chromium } = require('playwright')
const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d }
const DEV = arg('dev', 'http://127.0.0.1:5173'), PROD = arg('prod', 'http://127.0.0.1:4173'), NUSERS = +arg('users', 8)
for (const u of [DEV, PROD]) if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(u)) throw new Error('refusing non-loopback ' + u)
const OUT = path.join(__dirname, '..', 'out')
const logins = JSON.parse(fs.readFileSync(path.join(OUT, 'logins.json'), 'utf8'))
const users = [...logins.special.worker.slice(0, 3), ...logins.special.teamLeader.slice(0, 3), ...logins.special.deptManager.slice(0, 2)].slice(0, NUSERS)
const phone = { viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }
const desktop = { viewport: { width: 1280, height: 800 } }
const INIT = () => { window.__lt = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)) }).observe({ entryTypes: ['longtask'] }) } catch {} }

async function signInState(browser, L) {
  const ctx = await browser.newContext(phone), p = await ctx.newPage()
  await p.goto(DEV + '/'); await p.fill('#email', L.email); await p.fill('#password', L.password)
  await Promise.all([p.waitForURL('**/hrm/**', { timeout: 30000 }), p.click('#go')])
  await p.waitForSelector('[data-testid=home-greeting]', { timeout: 30000 })
  await p.waitForTimeout(1500)
  const st = await ctx.storageState({ indexedDB: true })
  await ctx.close()
  return st
}
const rebase = (st, to) => JSON.parse(JSON.stringify(st).split(DEV).join(to))

async function measure(browser, base, st, vopts, route, waitSel, warmToo) {
  const ctx = await browser.newContext({ ...vopts, storageState: rebase(st, base) })
  await ctx.addInitScript(INIT)
  const p = await ctx.newPage()
  const out = []
  for (const phase of warmToo ? ['cold', 'warm'] : ['cold']) {
    const t0 = Date.now()
    if (phase === 'cold') await p.goto(base + '/hrm' + route, { waitUntil: 'domcontentloaded', timeout: 60000 })
    else await p.reload({ waitUntil: 'domcontentloaded', timeout: 60000 })
    const r = { phase }
    await p.waitForSelector(waitSel, { timeout: 60000 }).then(() => { r.firstContentMs = Date.now() - t0 }).catch(() => { r.firstContentMs = null })
    while (Date.now() - t0 < 60000) {
      const loading = await p.evaluate(() => /(^|\n)Loading[^\n]{0,30}\s*(\n|$)/.test(document.body.innerText || '')).catch(() => true)
      if (!loading) break
      await p.waitForTimeout(100)
    }
    r.settledMs = Date.now() - t0
    await p.waitForTimeout(1500)
    const m = await p.evaluate(() => {
      const lt = window.__lt || [], res = performance.getEntriesByType('resource')
      const nav = performance.getEntriesByType('navigation')[0]
      return { longTasks: lt.length, longTaskTotalMs: lt.reduce((a, b) => a + b, 0), longTaskMaxMs: Math.max(0, ...lt), requests: res.length, kb: Math.round(res.reduce((a, e) => a + (e.transferSize || 0), 0) / 1024), domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null, nodes: document.querySelectorAll('.onode').length, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null }
    })
    out.push({ ...r, ...m })
    await p.evaluate(() => { window.__lt = [] })
  }
  await ctx.close()
  return out
}

;(async () => {
  const browser = await chromium.launch()
  const results = []
  for (const L of users) {
    const st = await signInState(browser, L)
    for (const [vname, vopts] of [['phone', phone], ['desktop', desktop]]) {
      if (vname === 'desktop' && users.indexOf(L) > 3) continue
      for (const [bname, base] of [['dev', DEV], ['prod', PROD]]) {
        for (const [pname, route, sel] of [['home', '/home', '[data-testid=home-greeting]'], ['my-team', '/my-team', '.onode']]) {
          const m = await measure(browser, base, st, vopts, route, sel, true)
          for (const x of m) results.push({ email: L.email, grade: L.grade, label: L.label, view: vname, build: bname, page: pname, ...x })
          console.log(L.email, vname, bname, pname, JSON.stringify(m.map((x) => [x.phase, x.firstContentMs, x.settledMs, x.longTaskMaxMs, x.nodes])))
        }
      }
    }
  }
  await browser.close()
  fs.writeFileSync(path.join(OUT, 'perf-results.json'), JSON.stringify({ when: new Date().toISOString(), results }, null, 1))
  const med = (a) => { a = a.filter((x) => x != null).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null }
  const rows = {}
  for (const r of results) { const k = [r.build, r.page, r.view, r.phase].join(' '); (rows[k] = rows[k] || []).push(r) }
  console.log('\nbuild page view phase: n | median firstContent / settled / longTaskMax / longTaskTotal / kB / requests')
  for (const [k, a] of Object.entries(rows)) console.log(k + ': n=' + a.length + ' | ' + [med(a.map((x) => x.firstContentMs)), med(a.map((x) => x.settledMs)), med(a.map((x) => x.longTaskMaxMs)), med(a.map((x) => x.longTaskTotalMs)), med(a.map((x) => x.kb)), med(a.map((x) => x.requests))].join(' / '))
  process.exit(0)
})()
