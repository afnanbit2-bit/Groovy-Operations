#!/usr/bin/env node
// tools/sim/sessions/perf-owner.cjs: OWNER Home / Reports / Payroll / Employees at 2000 employees on a PRODUCTION build, with a V8 CPU profile per page.
//   Build WITH sourcemaps:  cd hrm-portal && VITE_USE_EMULATOR=1 ./node_modules/.bin/vite build --sourcemap --outDir /tmp/hrm-prod-map --emptyOutDir
//   Preview:                SIM_PROD_DIR=/tmp/hrm-prod-map ./node_modules/.bin/vite preview --config ../tools/sim/vite.sim.preview.mjs --port 4174
//   Run (nothing else on the CPU):  node tools/sim/sessions/perf-owner.cjs [--dev http://127.0.0.1:5173] [--prod http://127.0.0.1:4174] [--dir /tmp/hrm-prod-map]
// Per page: time to settled, long tasks, top self-time functions mapped back to source (.ts/.vue line) through the sourcemap. Output: tools/sim/out/perf-owner.json
const fs = require('fs'), path = require('path')
const { chromium } = require('playwright')
const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d }
const DEV = arg('dev', 'http://127.0.0.1:5173'), PROD = arg('prod', 'http://127.0.0.1:4174'), DIR = arg('dir', '/tmp/hrm-prod-map')
for (const u of [DEV, PROD]) if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(u)) throw new Error('refusing non-loopback ' + u)
const OUT = path.join(__dirname, '..', 'out')
const logins = JSON.parse(fs.readFileSync(path.join(OUT, 'logins.json'), 'utf8'))
const owner = logins.special.owner ? [].concat(logins.special.owner)[0] : null
if (!owner) throw new Error('no owner login in logins.json')
let SMC = null
try { SMC = require(path.join(__dirname, '..', '..', '..', 'hrm-portal', 'node_modules', 'source-map-js')).SourceMapConsumer } catch {}
const maps = new Map()
function mapOf(url) {
  if (!SMC) return null
  const f = path.join(DIR, new URL(url).pathname.replace(/^\/hrm/, '') + '.map')
  if (!maps.has(url)) maps.set(url, fs.existsSync(f) ? new SMC(JSON.parse(fs.readFileSync(f, 'utf8'))) : null)
  return maps.get(url)
}
function srcOf(cf) {
  try {
    const m = mapOf(cf.url)
    if (!m) return null
    const o = m.originalPositionFor({ line: cf.lineNumber + 1, column: cf.columnNumber })
    return o && o.source ? o.source.replace(/^(\.\.\/)+/, '') + ':' + o.line : null
  } catch { return null }
}
const PAGES = [['home', '/home', '[data-testid=home-greeting]'], ['reports', '/reports', 'body'], ['payroll', '/payroll', 'body'], ['employees', '/employees', 'body']]
const INIT = () => { window.__lt = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)) }).observe({ entryTypes: ['longtask'] }) } catch {} }

;(async () => {
  const browser = await chromium.launch()
  const v = { viewport: { width: 1280, height: 800 } }
  let ctx = await browser.newContext(v), p = await ctx.newPage()
  await p.goto(DEV + '/'); await p.fill('#email', owner.email); await p.fill('#password', owner.password)
  await Promise.all([p.waitForURL('**/hrm/**', { timeout: 60000 }), p.click('#go')])
  await p.waitForSelector('[data-testid=home-greeting]', { timeout: 60000 }); await p.waitForTimeout(1500)
  const st = JSON.parse(JSON.stringify(await ctx.storageState({ indexedDB: true })).split(DEV).join(PROD))
  await ctx.close()
  const results = []
  for (const [name, route, sel] of PAGES) {
    ctx = await browser.newContext({ ...v, storageState: st }); await ctx.addInitScript(INIT)
    p = await ctx.newPage()
    const cdp = await ctx.newCDPSession(p)
    await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 1000 })
    await cdp.send('Profiler.start')
    const t0 = Date.now()
    await p.goto(PROD + '/hrm' + route, { waitUntil: 'domcontentloaded', timeout: 60000 })
    let firstMs = null
    await p.waitForSelector(sel, { timeout: 60000 }).then(() => { firstMs = Date.now() - t0 }).catch(() => {})
    // settled = no "Loading" text, or the page's main content present; cap 240 s
    while (Date.now() - t0 < 240000) {
      const loading = await Promise.race([p.evaluate(() => /(^|\n)(Loading|Calculating|Working)[^\n]{0,40}(\n|$)/i.test(document.body.innerText || '') || !!document.querySelector('[data-testid=spinner],.se-spin,.spinner')), new Promise((r) => setTimeout(() => r('busy'), 5000))]).catch(() => true)
      if (loading === false) break
      await p.waitForTimeout(300)
    }
    const settledMs = Date.now() - t0
    await p.waitForTimeout(1500)
    const prof = (await cdp.send('Profiler.stop')).profile
    const lt = await p.evaluate(() => window.__lt || []).catch(() => [])
    // self time per node, aggregated per source location
    const byId = new Map(prof.nodes.map((n) => [n.id, n]))
    const self = new Map(); const dt = prof.timeDeltas
    prof.samples.forEach((id, i) => { self.set(id, (self.get(id) || 0) + (dt[i] || 0)) })
    const agg = new Map()
    for (const [id, us] of self) {
      const n = byId.get(id), cf = n.callFrame
      if (cf.functionName === '(idle)' || cf.functionName === '(program)' || cf.functionName === '(garbage collector)' && false) { if (cf.functionName !== '(garbage collector)') continue }
      const key = (cf.functionName || '(anon)') + ' @ ' + (srcOf(cf) || (cf.url ? cf.url.split('/').pop() + ':' + (cf.lineNumber + 1) : '(native)'))
      agg.set(key, (agg.get(key) || 0) + us)
    }
    const top = [...agg].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, us]) => ({ fn: k, selfMs: Math.round(us / 1000) }))
    const total = [...agg].reduce((a, [, us]) => a + us, 0)
    const text = await p.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 160)).catch(() => '')
    const r = { page: name, firstContentMs: firstMs, settledMs, settledCapped: settledMs >= 239000, longTasks: lt.length, longTaskMaxMs: Math.max(0, ...lt), longTaskTotalMs: lt.reduce((a, b) => a + b, 0), cpuMs: Math.round(total / 1000), top, text }
    results.push(r)
    console.log(name, 'first', firstMs, 'settled', settledMs, 'longMax', r.longTaskMaxMs, 'cpu', r.cpuMs); for (const t of top.slice(0, 6)) console.log('   ', t.selfMs, 'ms', t.fn)
    await ctx.close()
  }
  fs.writeFileSync(path.join(OUT, 'perf-owner.json'), JSON.stringify({ build: 'prod+sourcemap', employees: 2000, results }, null, 1))
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
