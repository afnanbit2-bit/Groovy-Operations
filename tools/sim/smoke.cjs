#!/usr/bin/env node
// tools/sim/smoke.cjs: sign in as a worker, a department manager, Mustafa and an owner through the rig's sign-in page (real Firebase Auth
// emulator), load the portal Home, take a screenshot at 360x800 touch and 1280x800, and report console errors / permission-denied.
//   node tools/sim/smoke.cjs [--second-db] [--base http://127.0.0.1:5173] [--roles worker,deptManager,manager,owner]
// Needs Playwright (global or local). Output: tools/sim/out/shots/*.png and a JSON summary on stdout.
const fs = require('fs'), path = require('path')
let chromium
try { ({ chromium } = require('playwright')) } catch { ({ chromium } = require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright')) }

const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d }
const BASE = arg('base', 'http://127.0.0.1:5173')
const SECOND = argv.includes('--second-db')
const ROLES = arg('roles', 'worker,deptManager,manager,owner').split(',')
const OUT = path.join(__dirname, 'out'), SHOTS = path.join(OUT, 'shots' + (SECOND ? '-hrmdb' : ''))
fs.mkdirSync(SHOTS, { recursive: true })
const logins = JSON.parse(fs.readFileSync(path.join(OUT, 'logins.json'), 'utf8'))
const who = { worker: logins.special.worker[2], deptManager: logins.special.deptManager[0], manager: logins.special.manager[0], owner: logins.special.owner[0] }
const VIEWS = { phone: { viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, desktop: { viewport: { width: 1280, height: 800 } } }

;(async () => {
  const browser = await chromium.launch()
  const results = []
  for (const role of ROLES) {
    const L = who[role]
    for (const [vname, vopts] of Object.entries(VIEWS)) {
      const ctx = await browser.newContext(vopts)
      if (SECOND) await ctx.addInitScript(() => { try { localStorage.setItem('gv_hrm_db', '1') } catch {} })
      const page = await ctx.newPage()
      const errors = [], denied = [], failed = []
      let hrmReq = 0, defReq = 0
      page.on('request', (r) => { const u = r.url(); if (/:8080\//.test(u)) { if (/databases%2Fhrm-db|databases\/hrm-db/.test(u)) hrmReq++; else defReq++ } })
      page.on('console', (m) => { const t = m.text(); if (m.type() === 'error') errors.push(t.slice(0, 300)); if (/permission-denied|Missing or insufficient permissions/i.test(t)) denied.push(t.slice(0, 300)) })
      page.on('pageerror', (e) => errors.push('pageerror: ' + String(e.message).slice(0, 300)))
      page.on('requestfailed', (r) => /firestore.v1.Firestore\/(Listen|Write)\/channel/.test(r.url()) || failed.push(r.method() + ' ' + r.url().slice(0, 120) + ' ' + (r.failure() || {}).errorText))
      const rec = { role, view: vname, email: L.email, grade: L.grade }
      try {
        await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
        await page.fill('#email', L.email)
        await page.fill('#password', L.password)
        await Promise.all([page.waitForURL('**/hrm/**', { timeout: 20000 }), page.click('#go')])
        await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {})
        await page.waitForTimeout(2000)
        rec.url = page.url()
        rec.title = await page.title()
        rec.text = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 160)
        for (let k = 0; k < 3; k++) { try { await page.screenshot({ path: path.join(SHOTS, `${role}-${vname}.png`), fullPage: false, timeout: 15000 }); break } catch (e) { if (k === 2) throw e } }
      } catch (e) { rec.fatal = String(e.message).slice(0, 300) }
      rec.firestoreRequests = { 'hrm-db': hrmReq, default: defReq }
      rec.errors = [...new Set(errors)]; rec.permissionDenied = [...new Set(denied)]; rec.requestFailed = [...new Set(failed)].slice(0, 6)
      results.push(rec)
      await ctx.close()
    }
  }
  await browser.close()
  console.log(JSON.stringify(results, null, 1))
  const bad = results.filter((r) => r.fatal || r.permissionDenied.length)
  process.exit(bad.length ? 1 : 0)
})()
