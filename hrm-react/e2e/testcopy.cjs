// Walk every rebuilt page against the LOCAL TEST COPY emulators (real sign-in, real rules): node e2e/testcopy.cjs
// Needs: the test copy running (npm run testcopy in a worktree of claude/project-thread-u3oyus) and hrm-react's dev server started with HRM_REACT_TESTCOPY=1 on :5174 (see README "Test copy").
// Records, per role x size x page: console errors/warnings, permission-denied text, error cards, blank pages, "Not rebuilt". Shots: SHOTS (default /mnt/project-files/hrm-react/shots/testcopy-*).
const { chromium } = require('playwright')
const fs = require('fs')
const BASE = process.env.BASE || 'http://localhost:5174'
const SHOTS = process.env.SHOTS || '/mnt/project-files/hrm-react/shots/'
const PW = process.env.TC_PASSWORD
if (!PW) { console.error('set TC_PASSWORD to the test password the test copy prints at start'); process.exit(2) }
const ROLES = (process.env.ROLES || 'afnan:owner,mustafa:manager,abbas:worker').split(',').map((x) => x.split(':'))
const SIZES = { 360: { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }, 1280: { viewport: { width: 1280, height: 800 } } }
const PATHS = (process.env.PATHS || fs.readFileSync(__dirname + '/../src/routes.ts', 'utf8').match(/path: '(\/[a-z0-9-]+)(?:\/:[a-z]+)?'/g).map((m) => m.match(/'(\/[^'/]+)/)[1]).filter((v, i, a) => a.indexOf(v) === i).join(',')).split(',')
const out = []
const BAD = /permission|insufficient|denied|could not load|something went wrong|try again|not rebuilt|not wired|unexpected|\bundefined\b|\bNaN\b/i
;(async () => {
  const browser = await chromium.launch()
  for (const [user, role] of ROLES) for (const vp of Object.keys(SIZES)) {
    const ctx = await browser.newContext({ ...SIZES[vp], colorScheme: 'light' })
    const page = await ctx.newPage(); page.setDefaultTimeout(8000)
    let logs = []
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(m.type() + ': ' + m.text().slice(0, 260)) })
    page.on('pageerror', (e) => logs.push('pageerror: ' + String(e).slice(0, 260)))
    page.on('request', (r) => { const u = r.url(); if (!/^(http:\/\/(localhost|127\.0\.0\.1)[:/]|data:|blob:|about:|ws:\/\/localhost)/.test(u)) logs.push('NONLOCAL REQUEST: ' + u.slice(0, 120)) })
    await page.goto(BASE + '/home', { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#tc-u', { timeout: 15000 })
    await page.fill('#tc-u', user); await page.fill('#tc-p', PW); await page.click('button[type=submit]')
    const ok = await page.waitForSelector('main', { timeout: 15000 }).then(() => true).catch(() => false)
    if (!ok) { out.push({ role, user, vp, path: '(sign-in)', verdict: 'FAIL', notes: [await page.textContent('body').then((t) => t.slice(0, 200))] }); await ctx.close(); continue }
    for (const path of PATHS) {
      logs = []
      await page.goto(BASE + path, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('main', { timeout: 15000 }).catch(() => {})
      await page.waitForFunction(() => !document.querySelector('[data-testid="loader-logo"]'), null, { timeout: 12000 }).catch(() => {})
      await page.waitForTimeout(900)
      const at = new URL(page.url()).pathname
      const txt = (await page.textContent('main').catch(() => '')) || ''
      const notes = []
      if (at !== path) notes.push('redirected to ' + at)
      if (txt.trim().length < 40) notes.push('blank/near-empty (' + txt.trim().length + ' chars)')
      const m = txt.match(BAD); if (m) notes.push('text: "' + txt.slice(Math.max(0, m.index - 40), m.index + 80).replace(/\s+/g, ' ') + '"')
      const L = [...new Set(logs)].filter((x) => !/Download the React DevTools|\[vite\]/.test(x))
      if (L.length) notes.push(...L.slice(0, 4))
      const name = `testcopy-${role}-${vp}-${path.slice(1) || 'root'}`
      await page.screenshot({ path: SHOTS + name + '.png', fullPage: false }).catch(() => {})
      const r = { role, user, vp, path, verdict: notes.length ? 'CHECK' : 'ok', notes, chars: txt.trim().length }
      out.push(r); console.log(JSON.stringify(r))
    }
    await ctx.close()
  }
  await browser.close()
  fs.writeFileSync('/tmp/testcopy-walk.json', JSON.stringify(out, null, 1))
  console.log('SUMMARY', out.filter((o) => o.verdict === 'ok').length + '/' + out.length + ' ok; wrote /tmp/testcopy-walk.json')
})()
