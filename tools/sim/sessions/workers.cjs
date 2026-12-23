#!/usr/bin/env node
// tools/sim/sessions/workers.cjs: MANY real-user WORKER sessions (with writes) against the simulation rig (emulators only, synthetic data).
//   node tools/sim/sessions/workers.cjs [--n 320] [--conc 6] [--minutes 80] [--seed 20261223] [--base http://127.0.0.1:5173]
// Each session = one fresh chromium context (one shared browser) for ONE distinct worker (P1-P5, team leaders, department managers):
//   real sign-in through the rig's sign-in page, then a randomised flow: Home, leave (valid + invalid cases), advance, loan, attendance request,
//   shift request, payslips, notifications, profile edit, My Team. 65% 360x800 touch phone, 35% 1280x800 desktop; light/dark (dark via the portal's
//   own profile-menu "Toggle theme"); 20% of sessions route HRM collections to the hrm-db database (localStorage gv_hrm_db=1).
// After every write: reload, check the screen shows it, and query the emulator (firebase-admin) to check it persisted.
// Output (tools/sim/out/, gitignored): workers-results.jsonl (one line per session, written as it goes), workers-results.json, shots/workers/*.png.
// Safety: loopback only; refuses any non-loopback base or emulator host. Never touches live, rules, or attendance-sync.
const fs = require('fs'), path = require('path')
const { chromium } = require('playwright')

const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d }
const BASE = arg('base', 'http://127.0.0.1:5173')
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) throw new Error('refusing non-loopback base ' + BASE)
const HRMDB_P = +arg('hrmdb', 0.2) // share of sessions routed to hrm-db (0 = default db only, as live today)
const N = +arg('n', 320), CONC = +arg('conc', 6), MINUTES = +arg('minutes', 80), SEED = +arg('seed', 20261223)
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080'
if (!/^(127\.0\.0\.1|localhost|\[?::1\]?):\d+$/.test(FS_HOST)) throw new Error('refusing non-loopback emulator host ' + FS_HOST)
process.env.FIRESTORE_EMULATOR_HOST = FS_HOST
const OUT = path.join(__dirname, '..', 'out'), SHOTS = path.join(OUT, 'shots', 'workers')
fs.mkdirSync(SHOTS, { recursive: true })
// --portal: where the portal itself is served. Default = BASE (the vite DEV server). With a production build (`vite preview`, see vite.sim.preview.mjs) the sign-in
// still happens on BASE (the rig's real sign-in form + Auth emulator), then the saved auth state moves to the portal origin, so the session runs on the prod bundle.
const PORTAL = arg('portal', BASE)
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(PORTAL)) throw new Error('refusing non-loopback portal ' + PORTAL)
const BUILD = PORTAL === BASE ? 'dev' : 'prod'
const JSONL = path.join(OUT, arg('out', 'workers-results.jsonl'))
const SKIP = new Set(argv.includes('--skip') ? fs.readdirSync(OUT).filter((f) => /^workers-results.*\.jsonl$/.test(f) && path.join(OUT, f) !== JSONL).flatMap((f) => fs.readFileSync(path.join(OUT, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).empId)) : [])
fs.writeFileSync(JSONL, '')
const logins = JSON.parse(fs.readFileSync(path.join(OUT, 'logins.json'), 'utf8'))

// ---- emulator (admin) ----
const admin = require('firebase-admin')
const { getFirestore } = require('firebase-admin/firestore')
const app = admin.initializeApp({ projectId: logins.project || 'demo-grvy-sim' })
const DB = { def: getFirestore(app), hrm: getFirestore(app, 'hrm-db') }

// ---- seeded RNG ----
let _s = SEED >>> 0
const rnd = () => { _s = (_s + 0x6d2b79f5) >>> 0; let t = _s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const pick = (a) => a[Math.floor(rnd() * a.length)]
const chance = (p) => rnd() < p
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const todayKhi = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date())
const addD = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const dow = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay()
const monthsBetween = (a, b) => (new Date(b) - new Date(a)) / 2629800000
function futureWorkday(year) { for (let k = 0; k < 400; k++) { const d = year === 2026 ? addD('2026-12-27', Math.floor(rnd() * 4)) : addD('2027-06-01', Math.floor(rnd() * 150)); if ([1, 2, 3, 4].includes(dow(d)) && d !== '2026-12-25') return d } return '2027-07-06' }

const VIEWS = { phone: { viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }, desktop: { viewport: { width: 1280, height: 800 } } }
const PERSON_NAMES = /\b(Afnan|Ammar|Mustafa|Arfat)\b/
const LOAN_LEAK = /\b(limit|maximum|max\.?|cap|ceiling|band|eligib\w*|multiple|times your|salary|grade|policy)\b/i

// ---- plan ----
async function buildPlan() {
  const empSnap = await DB.def.collection('employees').get()
  const emp = new Map(); empSnap.forEach((d) => emp.set(d.id, d.data()))
  const reports = new Map()
  for (const [id, e] of emp) if (e.reportsTo) { (reports.get(e.reportsTo) || reports.set(e.reportsTo, []).get(e.reportsTo)).push(id) }
  const pool = logins.all.filter((x) => !SKIP.has(x.empId)).filter((x) => ['worker', 'teamLeader', 'deptManager'].includes(x.group) && emp.get(x.empId) && emp.get(x.empId).status === 'active')
  const dms = shuffle(pool.filter((x) => x.group === 'deptManager'))
  const tls = shuffle(pool.filter((x) => x.group === 'teamLeader'))
  const ws = shuffle(pool.filter((x) => x.group === 'worker'))
  const newJ = ws.filter((x) => monthsBetween(emp.get(x.empId).joinDate || '2000-01-01', todayKhi) < 12)
  const chosen = new Map()
  const add = (a, k) => { for (const x of a) { if (chosen.size >= N || k <= 0) break; if (!chosen.has(x.empId)) { chosen.set(x.empId, x); k-- } } }
  add(dms, Math.min(12, Math.round(N * 0.04)))
  add(tls, Math.round(N * 0.2))
  add(newJ, Math.round(N * 0.15))
  // fill with workers keeping the real grade mix
  add(ws, N)
  const plan = [...chosen.values()].slice(0, N).map((x, i) => {
    const e = emp.get(x.empId)
    const phone = chance(0.65)
    return { i, ...x, name: e.name, username: e.username, uid: 'sim-' + x.empId, join: e.joinDate, view: phone ? 'phone' : 'desktop', theme: chance(0.5) ? 'dark' : 'light', hrmDb: chance(HRMDB_P), team: (reports.get(x.empId) || []).map((id) => emp.get(id).name), teamIds: reports.get(x.empId) || [] }
  })
  return shuffle(plan)
}

// ---- session ----
const shotSeen = new Set()
let failShots = 0
const failSig = new Map() // at most 2 failure shots per (step, first issue, viewport, theme)
const sampleKey = (s) => `${s.page}|${s.w}|${s.theme}`

async function mkCtx(browser, P, st) {
  const ctx = await browser.newContext({ ...VIEWS[P.view], colorScheme: 'light', locale: 'en-US', ...(st ? { storageState: st } : {}) })
  ctx.setDefaultTimeout(15000)
  await ctx.addInitScript(({ hrm }) => {
    try { if (hrm) localStorage.setItem('gv_hrm_db', '1') } catch {}
    window.__lt = []
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)) }).observe({ entryTypes: ['longtask'] }) } catch {}
  }, { hrm: P.hrmDb })
  return ctx
}
function attach(S, page) {
  page.on('console', (m) => {
    const t = m.text(), ty = m.type()
    if (/\[vite\]|Download the Vue Devtools|DevTools/.test(t)) return
    if (ty === 'error' || (ty === 'warning' && /permission|PERMISSION_DENIED|insufficient/i.test(t))) S.buf.push({ k: 'console', ty, t: t.slice(0, 260), step: S.cur })
  })
  page.on('pageerror', (e) => S.buf.push({ k: 'pageerror', t: String(e.message).slice(0, 260), step: S.cur }))
  page.on('response', (r) => { const u = r.url(); if (r.status() >= 400 && /127\.0\.0\.1|localhost/.test(u)) S.buf.push({ k: 'http', t: r.status() + ' ' + r.request().method() + ' ' + u.replace(/^https?:\/\/[^/]+/, '').slice(0, 110), step: S.cur }) })
}

async function runSession(browser, P) {
  const ctx = await mkCtx(browser, P)
  const page = await ctx.newPage()
  const S = { P, page, ctx, browser, steps: [], buf: [], http: [], cur: 'init', db: P.hrmDb ? DB.hrm : DB.def, w: VIEWS[P.view].viewport.width, theme: 'light', t0: Date.now() }
  const rec = { i: P.i, empId: P.empId, email: P.email, grade: P.grade, group: P.group, dept: P.department, view: P.view, w: S.w, theme: P.theme, hrmDb: P.hrmDb, join: P.join, build: BUILD, steps: [] }
  attach(S, page)
  try {
    await flow(S, rec)
  } catch (e) { rec.fatal = String(e && e.message).slice(0, 300) }
  rec.steps = S.steps
  rec.ms = Date.now() - S.t0
  await S.ctx.close().catch(() => {})
  return rec
}

// One recorded step. fn(r) may set r.* fields; page checks run after unless opts.noCheck.
async function step(S, name, fn, opts = {}) {
  S.cur = name; S.buf.length = 0
  await S.page.evaluate(() => { window.__lt = [] }).catch(() => {})
  const r = { name, ok: true, issues: [] }
  const t0 = Date.now()
  try { await fn(r) } catch (e) { r.ok = false; r.err = String(e && e.message).split('\n')[0].slice(0, 200) }
  r.ms = Date.now() - t0
  if (r.ms > 2000) r.slow = true
  if (!opts.noCheck) await pageChecks(S, r, opts)
  const lt = await S.page.evaluate(() => Math.max(0, ...(window.__lt || []))).catch(() => 0)
  r.maxLongTask = lt
  if (lt > 1000) r.issues.push('freeze:' + lt + 'ms main-thread long task')
  const bad = S.buf.splice(0)
  if (bad.length) {
    r.console = [...new Set(bad.filter((b) => b.k !== 'http').map((b) => b.t))].slice(0, 5)
    r.http = [...new Set(bad.filter((b) => b.k === 'http').map((b) => b.t))].slice(0, 5)
    if (bad.some((b) => /permission|PERMISSION_DENIED|insufficient/i.test(b.t))) { r.denied = true; r.issues.push('permission-denied in console') }
    if (bad.some((b) => b.k === 'pageerror')) r.issues.push('uncaught page error')
  }
  S.steps.push(r)
  // screenshots: failures, plus one sample per page/width/theme
  const failed = !r.ok || r.issues.length || r.mismatch
  try {
    const sig = [name, (r.issues[0] || r.err || 'mismatch').replace(/[0-9]+/g, 'N').slice(0, 60), S.P.view, S.theme].join('|')
    if (failed && failShots < 260 && (failSig.get(sig) || 0) < 2) { failSig.set(sig, (failSig.get(sig) || 0) + 1); failShots++; await S.page.screenshot({ path: path.join(SHOTS, `FAIL-${name}-${S.P.view}-${S.theme}-${S.P.empId}.png`), timeout: 8000 }) }
    else if (r.page && !shotSeen.has(sampleKey({ page: r.page, w: S.w, theme: S.theme }))) { shotSeen.add(sampleKey({ page: r.page, w: S.w, theme: S.theme })); await S.page.screenshot({ path: path.join(SHOTS, `sample-${r.page}-${S.w}-${S.theme}.png`), timeout: 8000 }) }
  } catch {}
  return r
}

async function settle(S, r, max = 15000) {
  const t0 = Date.now()
  await S.page.waitForLoadState('domcontentloaded').catch(() => {})
  let loading = true
  while (Date.now() - t0 < max) {
    loading = await S.page.evaluate(() => /(^|\n)Loading[^\n]{0,30}\s*(\n|$)/.test(document.body.innerText || '') || !document.querySelector('[data-testid=shell]')).catch(() => true)
    if (!loading) break
    await S.page.waitForTimeout(250)
  }
  await S.page.waitForTimeout(350)
  r.settleMs = Date.now() - t0
  if (loading) { r.issues.push('endless spinner (still Loading after ' + max + 'ms)'); r.spinner = true }
}

async function go(S, r, p, expect) {
  r.page = p.replace(/^\//, '').replace(/\//g, '-') || 'home'
  await S.page.goto(PORTAL + '/hrm' + p, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await settle(S, r)
  const u = new URL(S.page.url()).pathname.replace(/^\/hrm/, '')
  r.url = u
  if (expect !== false && u !== p && !(p === '/home' && u === '/')) { r.redirectedTo = u; if (expect !== 'redirect-ok') r.issues.push('unexpected redirect to ' + u) }
}

const PAGE_EVAL = () => {
  const de = document.documentElement, vw = de.clientWidth
  const txt = document.body.innerText || ''
  const out = { vw, theme: de.getAttribute('data-theme'), docOverflow: de.scrollWidth - de.clientWidth, bodyLen: txt.length, text: txt.replace(/\s+/g, ' ').slice(0, 2500) }
  const content = document.querySelector('#content'); out.contentLen = content ? (content.innerText || '').trim().length : 0; out.hasMain = !!(content && content.children.length)
  const mains = [...document.querySelectorAll('.pgw,.fillpage,[data-testid=shell]')]
  out.mainOverflow = mains.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => (e.getAttribute('data-testid') || e.className) + ':' + e.scrollWidth + '>' + e.clientWidth).slice(0, 3)
  const wide = [], clipped = [], trunc = []
  const scope = document.querySelector('.pgw') || document.body
  let n = 0
  const inScroller = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') return true; if (p.classList && (p.classList.contains('orgvp') || p.classList.contains('tw'))) return true } return false }
  for (const e of scope.querySelectorAll('*')) {
    if (++n > 3500) break
    const cs = getComputedStyle(e)
    if (cs.display === 'none' || cs.visibility === 'hidden') continue
    const b = e.getBoundingClientRect()
    if (b.width === 0 || b.height === 0) continue
    const label = (e.getAttribute('data-testid') || e.tagName.toLowerCase() + '.' + String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className).split(' ')[0]) + ' "' + (e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) + '"'
    if (b.right > vw + 1 && !inScroller(e) && wide.length < 4) wide.push(label + ' right=' + Math.round(b.right))
    if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 20 && !e.closest('.orgvp') && (cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis') && (e.textContent || '').trim()) {
      if (cs.textOverflow === 'ellipsis') { if (trunc.length < 4) trunc.push(label) } else if (clipped.length < 4) clipped.push(label + ' ' + e.scrollWidth + '>' + e.clientWidth)
    }
  }
  out.wide = wide; out.clipped = clipped; out.truncated = trunc
  return out
}

async function pageChecks(S, r, opts) {
  const c = await S.page.evaluate(PAGE_EVAL).catch((e) => ({ evalErr: String(e).slice(0, 80) }))
  if (c.evalErr) { r.issues.push('page check could not run: ' + c.evalErr); return }
  r.theme = c.theme
  if (c.theme && c.theme !== S.theme && !opts.themeChanging) r.issues.push(`theme mismatch: wanted ${S.theme}, page ${c.theme}`)
  if (!opts.allowBlank && (c.contentLen < 25 || !c.hasMain)) { r.blank = true; r.issues.push('blank/empty screen (content text ' + c.contentLen + ' chars)') }
  if (c.docOverflow > 1) r.issues.push('horizontal page overflow +' + c.docOverflow + 'px')
  if (c.mainOverflow.length) r.issues.push('container overflow ' + c.mainOverflow.join('; '))
  if (c.wide.length && S.w <= 400) r.issues.push('content past right edge: ' + c.wide.join('; '))
  else if (c.wide.length) r.issues.push('content past right edge (desktop): ' + c.wide.join('; '))
  if (c.clipped.length) r.issues.push('clipped text (overflow hidden, no ellipsis): ' + c.clipped.join('; '))
  if (c.truncated.length) r.truncated = c.truncated
  if (!opts.allowNames && PERSON_NAMES.test(c.text)) r.issues.push('worker screen names a person: ' + (c.text.match(new RegExp('.{0,40}' + PERSON_NAMES.source + '.{0,40}')) || [''])[0])
  r.text = c.text.slice(0, 400)
}

// Wait for any of: toast, or any of the extra selectors. Returns {kind, text}
async function outcomeAfter(S, sels, ms = 9000) {
  const all = ['[data-testid=toast]', ...sels].join(',')
  try {
    const el = await S.page.waitForSelector(all, { timeout: ms })
    const t = (await el.textContent() || '').trim().replace(/\s+/g, ' ').slice(0, 220)
    const isToast = await el.evaluate((e) => e.getAttribute('data-testid') === 'toast')
    return { kind: isToast ? 'toast' : 'error', text: t }
  } catch { return { kind: 'none', text: '' } }
}
const nativeBlocked = (S) => S.page.evaluate(() => [...document.querySelectorAll('#content form')].some((f) => !f.checkValidity())).catch(() => false)
const settledQuiet = async (S) => { await S.page.waitForSelector('[data-testid=toast]', { state: 'detached', timeout: 6000 }).catch(() => {}) }

async function ids(S, coll, empId) { const q = await S.db.collection(coll).where('employeeId', '==', empId).get(); const m = new Map(); q.forEach((d) => m.set(d.id, d.data())); return m }
const newDocs = (before, after) => [...after.entries()].filter(([id]) => !before.has(id))

// ---------------------------------------------------------------- flows
async function flow(S, rec) {
  const { P } = S
  // 1. sign in through the rig's sign-in page (the real Firebase Auth emulator path)
  await step(S, 'signin', async (r) => {
    r.page = 'signin'
    await S.page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
    await S.page.fill('#email', P.email); await S.page.fill('#password', P.password)
    const t0 = Date.now()
    if (PORTAL === BASE) await Promise.all([S.page.waitForURL('**/hrm/**', { timeout: 30000 }), S.page.click('#go')])
    else {
      // the sign-in form ends with location.assign('/hrm/') on the dev origin: stop that (not measured) and carry the auth state to the portal origin
      await S.page.route((u) => u.pathname.startsWith('/hrm/'), (rt) => rt.abort())
      const nav = S.page.waitForRequest((q) => new URL(q.url()).pathname.startsWith('/hrm/'), { timeout: 30000 })
      await S.page.click('#go'); await nav
      const st = JSON.parse(JSON.stringify(await S.ctx.storageState({ indexedDB: true })).split(BASE).join(PORTAL))
      await S.ctx.close()
      S.ctx = await mkCtx(S.browser, P, st)
      S.page = await S.ctx.newPage(); attach(S, S.page)
    }
    r.signInMs = Date.now() - t0
    if (PORTAL !== BASE) await S.page.goto(PORTAL + '/hrm/home', { waitUntil: 'domcontentloaded', timeout: 30000 })
    await settle(S, r)
    const g = await S.page.textContent('[data-testid=home-greeting]', { timeout: 20000 }).catch(() => null)
    if (!g) { r.ok = false; r.err = 'Home greeting never appeared' }
    r.page = 'home'
  })
  if (!S.steps[0].ok) { rec.fatal = 'signin failed: ' + (S.steps[0].err || ''); return }
  // theme (dark = the portal's own menu path)
  if (P.theme === 'dark') {
    await step(S, 'theme-toggle', async (r) => {
      const page = S.page
      r.page = 'home-menu'
      await page.click('[data-testid=chip]')
      await page.waitForSelector('[data-testid=theme-toggle]', { timeout: 5000 })
      await page.click('[data-testid=theme-toggle]')
      await page.waitForTimeout(300)
      const t = await page.getAttribute('html', 'data-theme')
      if (t !== 'dark') { r.ok = false; r.err = 'toggle did not switch to dark (data-theme=' + t + ')' } else S.theme = 'dark'
      await page.keyboard.press('Escape').catch(() => {})
    }, { themeChanging: true, allowBlank: true })
    if (S.theme !== 'dark') S.theme = 'dark' // keep the intended label so later steps flag the mismatch
  }
  // 2. Home: view + button checks
  await step(S, 'home', async (r) => {
    const page = S.page
    await go(S, r, '/home')
    const txt = await page.evaluate(() => document.body.innerText)
    r.homeCards = { loanDenied: /cannot read loans/i.test(txt), advDenied: /cannot read advances/i.test(txt), annDenied: /Announcements are not switched on/i.test(txt) }
    // buttons that do nothing: Quickies + drawer
    const qs = await page.$$eval('main button, .kcb button', (bs) => bs.filter((b) => b.offsetParent && /Ask for leave|Attendance request|Ask for an advance|My payslips/.test(b.textContent)).map((b) => b.textContent.trim()))
    r.quick = qs.length
    if (qs.length) {
      const label = pick(qs)
      const before = page.url()
      await page.click(`button:has-text("${label}")`).catch(() => {})
      await page.waitForTimeout(900)
      if (page.url() === before) { r.issues.push(`button does nothing: Quickies "${label}"`); r.deadButton = label }
      else await page.goBack().catch(() => {})
      await page.waitForTimeout(500)
    }
    if (P.view === 'phone') {
      await page.click('[data-testid=menu-btn]', { timeout: 4000 }).catch(() => { r.issues.push('phone menu button could not be clicked within 4s') })
      await page.waitForTimeout(500)
      const box = await page.evaluate(() => { const e = document.querySelector('[data-testid=sidebar]'); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, w: b.width } })
      if (!box || box.r <= 10 || box.l >= 360) { r.issues.push('button does nothing: phone menu button did not open the side menu'); r.deadButton = 'menu' } else if (box.r > 361) r.issues.push('side menu wider than the phone screen: ' + Math.round(box.r))
      await page.keyboard.press('Escape').catch(() => {})
      await page.evaluate(() => { const d = document.querySelector('.app.drawer'); if (d) document.querySelector('[data-testid=menu-btn]').dispatchEvent(new MouseEvent('click', { bubbles: true })) }).catch(() => {})
    }
  })
  // 3. random flows
  const plan = []
  const wts = [['leave', 3], ['advance', 1.4], ['loan', 1.4], ['att', 1.6], ['profile', 1.1], ['payslips', 1], ['notifications', 0.8], ['attendance', 1], ['shift', 0.9], ['team', P.group === 'worker' ? 0.7 : 5]]
  const ONLY = arg('flows', '')
  const pool = ONLY ? wts.filter((w) => ONLY.split(',').includes(w[0])) : wts.slice()
  while (plan.length < (ONLY ? ONLY.split(',').length : 5 + Math.floor(rnd() * 3)) && pool.length) {
    const tot = pool.reduce((a, b) => a + b[1], 0); let x = rnd() * tot, k = 0
    while (x > pool[k][1]) { x -= pool[k][1]; k++ }
    plan.push(pool[k][0]); pool.splice(k, 1)
  }
  if (!ONLY && P.group !== 'worker' && !plan.includes('team')) plan.push('team')
  rec.plan = plan
  const F = { leave: fLeave, advance: fAdvance, loan: fLoan, att: fAtt, profile: fProfile, payslips: fPayslips, notifications: fNotif, attendance: fAttendance, shift: fShift, team: fTeam }
  for (const f of plan) { if (Date.now() - S.t0 > 200000) break; await F[f](S, rec).catch((e) => S.steps.push({ name: f + '-crashed', ok: false, err: String(e.message).slice(0, 160), issues: [] })) }
}

// ---- leave
async function page_tile(S, t) {
  return S.page.evaluate((t) => { const e = document.querySelector(`.la-tile[data-card=${t}] .la-num`); if (!e) return null; const m = (e.textContent || '').match(/^\s*(\d+(\.\d+)?)/); return m ? +m[1] : null }, t).catch(() => null)
}
async function fLeave(S, rec) {
  const { P, page } = S
  const kinds = shuffle(['valid', 'valid', 'overlap', 'zero', 'past', 'annual', 'halfTwice', 'valid', 'invalidForm'])
  const n = chance(0.5) ? 2 : 1
  for (let k = 0; k < n; k++) {
    const kind = kinds[k]
    await step(S, 'leave-' + kind, async (r) => {
      r.kind = kind
      // fixtures for the two "second request" cases are written with the admin SDK (synthetic, flagged simFixture), so the CLIENT validation is what gets tested even while the rules refuse a worker's own create
      const fx = {}
      if (kind === 'overlap' || kind === 'halfTwice') {
        const ym = pick(['2027-03', '2027-04', '2027-07', '2027-09'])
        fx.d1 = futureWorkdayIn(ym, 0); fx.d2 = futureWorkdayIn(ym, 1)
        const half = kind === 'halfTwice'
        const e = { employeeId: P.empId, employeeName: P.name, employeeUsername: P.username, type: kind === 'overlap' ? 'sick' : 'casual', from: fx.d1, to: fx.d1, halfDay: half, days: half ? 0.5 : 1, dates: [fx.d1], reason: 'Fixture request (sim).', status: 'pending', requestedBy: P.username, requestedByName: P.name, onBehalf: false, createdAt: Date.now(), decidedBy: '', decidedByName: '', decidedAt: 0, note: '', rev: 1, edits: [], simFixture: true }
        await S.db.collection('leave_requests').add(e)
      }
      await go(S, r, '/leave-self')
      const chips = await page.$$eval('.krow button.chp', (b) => b.map((x) => x.dataset.type))
      r.chips = chips
      const lefts = { casual: await page_tile(S, 'casual'), sick: await page_tile(S, 'sick'), annual: await page_tile(S, 'annual') }
      r.lefts = lefts
      const joinM = monthsBetween(P.join || '2000-01-01', todayKhi)
      if (kind === 'annual') {
        r.joinMonths = Math.round(joinM * 10) / 10
        if (joinM < 12) { r.expect = 'annual hidden'; r.actual = chips.includes('annual') ? 'annual chip shown' : 'annual chip hidden'; if (chips.includes('annual')) { r.mismatch = true; r.issues.push('annual leave offered to a person under 12 months of service') } return }
      }
      const doSend = async (spec) => {
        const before = await ids(S, 'leave_requests', P.empId)
        await settledQuiet(S)
        if (!chips.includes(spec.type)) { return { skipped: 'chip ' + spec.type + ' not offered' } }
        await page.click(`.krow button.chp[data-type=${spec.type}]`)
        const half = !!spec.half
        const cb = page.locator('.kform input[type=checkbox]')
        if (half) await cb.check()
        await page.fill('#lf-from', spec.from)
        if (!half) await page.fill('#lf-to', spec.to || spec.from)
        await page.fill('#lf-reason', spec.reason === undefined ? 'Family function, need the day.' : spec.reason)
        const prev = await page.textContent('[data-testid=leave-preview]', { timeout: 800 }).catch(() => '')
        const t0 = Date.now()
        await page.click('[data-testid=leave-send]')
        const o = await outcomeAfter(S, ['[data-testid=leave-errors]', '[data-testid=leave-msg]'])
        const after = await ids(S, 'leave_requests', P.empId)
        const nd = newDocs(before, after)
        return { o, preview: prev.trim(), nd, ms: Date.now() - t0, before }
      }
      let spec
      if (kind === 'past') spec = { type: pick(['casual', 'sick']), from: addD(todayKhi, -(3 + Math.floor(rnd() * 20))), expectSent: false, why: 'past date' }
      else if (kind === 'invalidForm') spec = { type: pick(['casual', 'sick']), from: futureWorkday(2027), reason: 'ab', expectSent: false, why: 'reason too short' }
      else if (kind === 'zero') {
        const z = ['casual', 'sick'].find((t) => lefts[t] === 0)
        if (!z) { r.skipped = 'nobody-with-zero-balance: casual=' + lefts.casual + ' sick=' + lefts.sick; return }
        spec = { type: z, from: futureWorkday(2026), expectSent: false, why: 'zero balance for ' + z }
      } else if (kind === 'halfTwice') {
        const t = pick(['casual', 'sick'])
        const d1 = fx.d1, d2 = fx.d2
        r.first = { fixture: 'half-day pending on ' + d1 }
        const b = await doSend({ type: t, half: true, from: d2 })
        r.second = { sent: !!(b.nd && b.nd.length), msg: b.o && b.o.text }
        r.expect = 'second half-day in same month refused'
        const sent = b.nd && b.nd.length
        r.actual = sent ? 'second half-day ACCEPTED' : 'refused: ' + (b.o && b.o.text)
        if (sent) { r.mismatch = true; r.issues.push('second half-day in the same month was accepted') }
        if (b.o && b.o.kind === 'none') { r.issues.push('button does nothing: second half-day gave no message'); r.deadButton = 'leave-send' }
        return
      } else if (kind === 'overlap') {
        const t = 'sick'
        const d = fx.d1
        r.first = { fixture: 'pending sick request on ' + d }
        const b = await doSend({ type: t === 'sick' ? 'casual' : 'sick', from: d, to: d })
        r.second = { sent: !!(b.nd && b.nd.length), msg: b.o && b.o.text }
        r.expect = 'overlapping request refused'
        const sent = b.nd && b.nd.length
        r.actual = sent ? 'overlap ACCEPTED' : 'refused: ' + (b.o && b.o.text)
        if (sent) { r.mismatch = true; r.issues.push('overlapping leave request was accepted') }
        if (b.o && b.o.kind === 'none') { r.issues.push('button does nothing: overlapping request gave no message'); r.deadButton = 'leave-send' }
        return
      } else {
        const type = kind === 'annual' ? 'annual' : pick(['casual', 'sick', 'casual', 'sick', 'annual'])
        const yr = chance(0.5) ? 2026 : 2027
        const from = futureWorkday(yr)
        const half = chance(0.25)
        const span = half ? 0 : Math.floor(rnd() * 2)
        const to = addD(from, span)
        const need = half ? 0.5 : span + 1
        const bal = lefts[type]
        let expectSent = true, why = 'valid'
        if (type === 'annual' && joinM < 12) { r.skipped = 'annual not offered (<12 months)'; return }
        if (yr === 2026 && bal != null && bal < need) { expectSent = false; why = `balance ${bal} < ${need}` }
        spec = { type, from, to, half, expectSent, why }
      }
      r.spec = spec
      const a = await doSend(spec)
      if (a.skipped) { r.skipped = a.skipped; return }
      r.preview = a.preview; r.outcome = a.o; r.submitMs = a.ms
      const sent = !!(a.nd && a.nd.length)
      r.expect = spec.expectSent ? 'sent' : 'refused (' + spec.why + ')'
      r.actual = sent ? 'sent' : 'refused: ' + (a.o && a.o.text)
      if (a.o.kind === 'none' && !sent) { if (await nativeBlocked(S)) r.nativeBlocked = true; else { r.issues.push('button does nothing: Send request gave no message and wrote nothing'); r.deadButton = 'leave-send' } }
      if (a.o.kind === 'toast' && !sent) { r.mismatch = true; r.issues.push('UI said done but nothing persisted: ' + a.o.text) }
      if (a.o.kind === 'error' && sent) { r.mismatch = true; r.issues.push('UI showed an error but the request WAS persisted: ' + a.o.text) }
      if (spec.expectSent !== sent) { r.mismatch = true; r.issues.push(`expected ${r.expect}, got ${r.actual}`) }
      if (sent) {
        const [id, d] = a.nd[0]
        if (d.status !== 'pending' || d.employeeId !== P.empId || d.type !== spec.type || d.from !== spec.from) { r.mismatch = true; r.issues.push('persisted doc differs from what was sent: ' + JSON.stringify({ status: d.status, type: d.type, from: d.from })) }
        await page.reload({ waitUntil: 'domcontentloaded' }); await settle(S, r)
        const shown = await page.$(`[data-leave="${id}"]`)
        if (!shown) { r.mismatch = true; r.issues.push('after reload the sent request is not listed on My leave') } else r.persistedOk = true
      }
    })
  }
}
function futureWorkdayIn(ym, k) { let c = 0; for (let day = 1; day < 29; day++) { const d = ym + '-' + String(day).padStart(2, '0'); if ([2, 3].includes(dow(d)) && day > 5) { if (c === k) return d; c++ } } return ym + '-10' }

// ---- advance
async function fAdvance(S, rec) {
  const { P, page } = S
  const times = chance(0.35) ? 2 : 1
  for (let k = 0; k < times; k++) {
    const invalid = !k && chance(0.3) ? pick([{ amount: '', reason: 'Medical bill for my mother.' }, { amount: '0', reason: 'Need money' }, { amount: '-500', reason: 'Need money' }, { amount: '8000', reason: '' }, { amount: '99999999', reason: 'House repair, urgent.' }]) : null
    await step(S, 'advance' + (invalid ? '-invalid' : ''), async (r) => {
      await go(S, r, '/advances')
      const denied = await page.$('[data-testid=adv-denied]')
      r.listDenied = !!denied
      const f = invalid || { amount: String(1000 * (1 + Math.floor(rnd() * 15))), reason: pick(['Medical bill for my mother.', 'School fees for the children.', 'House rent due this week.', 'Family wedding expense.']) }
      r.sent = f
      const before = await ids(S, 'advance_requests', P.empId)
      await settledQuiet(S)
      await page.fill('#adv-amt', f.amount); await page.fill('#adv-why', f.reason)
      await page.click('[data-testid=adv-send]')
      const o = await outcomeAfter(S, ['[data-testid=adv-msg]'])
      r.outcome = o
      const nd = newDocs(before, await ids(S, 'advance_requests', P.empId))
      const sent = nd.length > 0
      r.expect = invalid ? 'refused' : 'sent'; r.actual = sent ? 'sent' : 'refused: ' + o.text
      if (o.kind === 'none' && !sent) { if (await nativeBlocked(S)) r.nativeBlocked = true; else { r.issues.push('button does nothing: Send request gave no message and wrote nothing'); r.deadButton = 'adv-send' } }
      if (o.kind === 'toast' && !sent) { r.mismatch = true; r.issues.push('UI said done but nothing persisted: ' + o.text) }
      if (o.kind === 'error' && sent) { r.mismatch = true; r.issues.push('UI showed an error but the advance WAS persisted') }
      if (!invalid && !sent) { r.mismatch = true; r.issues.push('valid advance was refused: ' + o.text) }
      if (invalid && sent) { r.mismatch = true; r.issues.push('invalid advance accepted: ' + JSON.stringify(f)) }
      if (sent) {
        const d = nd[0][1]
        if (d.status !== 'pending' || +d.amount !== +f.amount) { r.mismatch = true; r.issues.push('persisted doc differs: ' + JSON.stringify({ status: d.status, amount: d.amount })) }
        await page.reload({ waitUntil: 'domcontentloaded' }); await settle(S, r)
        const txt = await page.evaluate(() => document.body.innerText)
        const amt = Number(f.amount).toLocaleString('en-US')
        if (!txt.includes(amt)) { r.mismatch = true; r.issues.push('after reload the advance (' + amt + ') is not shown in My requests' + (r.listDenied ? ' (list is "cannot be shown")' : '')) } else r.persistedOk = true
      }
    })
  }
}

// ---- loan
async function fLoan(S, rec) {
  const { P, page } = S
  await step(S, 'loan', async (r) => {
    await go(S, r, '/loans')
    const t1 = await page.evaluate(() => document.body.innerText)
    r.myDenied = /cannot be shown here yet/i.test(t1)
    if (LOAN_LEAK.test((t1.split('My loan').slice(2).join(' ')) || '')) { const m = t1.match(/.{0,50}\b(limit|maximum|max\.?|cap|ceiling|band|eligib\w*|multiple|times your|salary|grade)\b.{0,50}/i); if (m) r.issues.push('loan screen mentions a limit/policy word: ' + m[0].replace(/\s+/g, ' ')) }
    await page.click('[data-testid=tab-apply]')
    await page.waitForTimeout(600)
    await settle(S, r)
    const t2 = await page.evaluate(() => document.body.innerText)
    const m = t2.match(/.{0,60}\b(limit|maximum|max\.?|ceiling|band|eligib\w*|multiple|times your|salary|grade)\b.{0,60}/i)
    if (m) r.issues.push('apply tab mentions a limit/policy word: ' + m[0].replace(/\s+/g, ' '))
    const state = (await page.$('[data-testid=loan-apply]')) ? 'form' : (await page.$('[data-testid=loan-pending]')) ? 'pending' : (await page.$('[data-testid=loan-none]')) ? 'none' : 'unknown'
    r.applyState = state
    if (state === 'unknown') { r.issues.push('apply tab shows neither the form, pending, nor "No loan available"'); return }
    if (state !== 'form') return
    const offer = await page.textContent('[data-testid=loan-offer]')
    r.offer = offer
    const invalid = chance(0.25)
    const reason = invalid ? 'abc' : pick(['Need to fix my house roof.', 'Medical expenses for family.', 'Sister wedding costs.'])
    const chips = await page.$$('[data-testid=loan-months] .ls-chip')
    if (chips.length) await pick(chips).click()
    await page.fill('[data-testid=loan-reason]', reason)
    const dis = await page.$eval('[data-testid=loan-send]', (b) => b.disabled)
    r.sendDisabled = dis
    const lrRef = S.db.collection('loan_requests').doc(P.empId)
    const beforeSnap = await lrRef.get()
    if (invalid) { r.expect = 'send disabled'; r.actual = dis ? 'disabled' : 'ENABLED'; if (!dis) { r.mismatch = true; r.issues.push('Send enabled with a too-short reason') } return }
    if (dis) { r.mismatch = true; r.issues.push('Send is disabled with a valid reason'); return }
    await page.click('[data-testid=loan-send]')
    const o = await outcomeAfter(S, ['[data-testid=loan-err]', '[data-testid=loan-pending]'], 9000)
    r.outcome = o
    const afterSnap = await lrRef.get()
    const sent = afterSnap.exists && afterSnap.data().status === 'pending' && (!beforeSnap.exists || beforeSnap.data().requestedAt !== afterSnap.data().requestedAt || beforeSnap.data().status !== 'pending')
    const nd = sent ? [[P.empId, afterSnap.data()]] : []
    r.actual = sent ? 'sent' : 'not persisted: ' + o.text; r.expect = 'sent'
    if (o.kind === 'none' && !sent) { r.issues.push('button does nothing: loan Send gave no message and wrote nothing'); r.deadButton = 'loan-send' }
    if (!sent) { r.mismatch = true; r.issues.push('valid loan request not persisted: ' + (o.text || 'no message')) } else {
      const d = nd[0][1]
      if (d.status !== 'pending') { r.mismatch = true; r.issues.push('persisted loan status ' + d.status) }
      await page.reload({ waitUntil: 'domcontentloaded' }); await settle(S, r)
      const txt = await page.evaluate(() => document.body.innerText)
      if (!/Waiting for approval|Loan request/i.test(txt)) { r.mismatch = true; r.issues.push('after reload the loan request is not shown on My loan') } else r.persistedOk = true
      if (chance(0.3)) { // cancel it again
        await page.click('[data-testid=tab-apply]').catch(() => {}); await page.waitForTimeout(500)
        const c = await page.$('[data-testid=loan-cancel]')
        if (c) { await c.click(); await page.waitForTimeout(1500); const snap = await lrRef.get(); r.cancelled = snap.exists ? snap.data().status : 'deleted'; if (snap.exists && snap.data().status === 'pending') { r.issues.push('button does nothing: Cancel request left the loan pending'); r.deadButton = 'loan-cancel' } }
      }
    }
  })
}

// ---- attendance request + "workers cannot fix days themselves"
async function fAtt(S, rec) {
  const { P, page } = S
  const kind = pick(['valid', 'valid', 'valid', 'shortNote', 'future', 'noFix'])
  await step(S, 'att-request-' + kind, async (r) => {
    r.kind = kind
    await go(S, r, '/att-requests')
    const day = kind === 'future' ? addD(todayKhi, 3) : addD(todayKhi, -(1 + Math.floor(rnd() * 12)))
    const fix = pick(['IN', 'OUT', 'Whole day'])
    r.fix = fix
    const before = await ids(S, 'attendance_requests', P.empId)
    await settledQuiet(S)
    await page.fill('#ar-day', day)
    await page.selectOption('#ar-why', pick(['Machine fault', 'Forgot to punch', 'On duty outside']))
    if (kind !== 'noFix') await page.selectOption('#ar-fix', fix)
    if (kind !== 'noFix') { if (fix === 'Whole day') { await page.fill('#ar-in', '09:00'); await page.fill('#ar-out', '18:30') } else await page.fill('#ar-time', fix === 'IN' ? '09:05' : '18:40') }
    await page.fill('#ar-note', kind === 'shortNote' ? 'oops' : 'Machine did not register my punch, please correct the day.')
    await page.click('[data-testid=att-send]')
    const o = await outcomeAfter(S, ['[data-testid=att-msg]'])
    r.outcome = o
    const nd = newDocs(before, await ids(S, 'attendance_requests', P.empId))
    const sent = nd.length > 0
    r.expect = kind === 'valid' ? 'sent' : 'refused'; r.actual = sent ? 'sent' : 'refused: ' + o.text
    if (o.kind === 'none' && !sent) { if (await nativeBlocked(S)) r.nativeBlocked = true; else { r.issues.push('button does nothing: Send request gave no message and wrote nothing'); r.deadButton = 'att-send' } }
    if (o.kind === 'toast' && !sent) { r.mismatch = true; r.issues.push('UI said done but nothing persisted: ' + o.text) }
    if (o.kind === 'error' && sent) { r.mismatch = true; r.issues.push('UI showed an error but the request WAS persisted') }
    if ((kind === 'valid') !== sent) { r.mismatch = true; r.issues.push(`expected ${r.expect}, got ${r.actual}`) }
    if (sent) {
      const d = nd[0][1]
      if (d.status !== 'waiting' || d.day !== day) { r.mismatch = true; r.issues.push('persisted doc differs: ' + JSON.stringify({ status: d.status, day: d.day })) }
      await page.reload({ waitUntil: 'domcontentloaded' }); await settle(S, r)
      const txt = await page.evaluate(() => document.body.innerText)
      if (!/Waiting/.test(txt) || /No requests yet/.test(txt)) { r.mismatch = true; r.issues.push('after reload the attendance request is not listed under Your requests') } else r.persistedOk = true
    }
  })
}

async function fAttendance(S, rec) {
  await step(S, 'attendance-view', async (r) => {
    await go(S, r, '/attendance')
    const btns = await S.page.$$eval('main button, .pgw button', (b) => b.filter((x) => x.offsetParent).map((x) => x.textContent.trim()).filter(Boolean))
    r.buttons = btns.slice(0, 12)
    const edit = btns.filter((t) => /correct|excuse|edit day|fix day|approve|reject/i.test(t))
    if (edit.length) r.issues.push('worker can see day-editing controls: ' + edit.join(', '))
  })
}

async function fShift(S, rec) {
  await step(S, 'shift-request', async (r) => {
    await go(S, r, '/shift-requests', 'redirect-ok')
    r.expect = 'workers are redirected (shift change goes through the Kiosk)'
    r.actual = r.redirectedTo ? 'redirected to ' + r.redirectedTo : 'page opened'
    r.info = r.redirectedTo ? 'shift requests are not available to workers in the portal (redirects to Home); no way to submit one' : 'worker can open Shift Requests'
    if (!r.redirectedTo) r.issues.push('worker reached Shift Requests (owner/manager screen)')
    r.page = 'shift-requests'
  })
}

async function fProfile(S, rec) {
  const { P, page } = S
  await step(S, 'profile-edit', async (r) => {
    await go(S, r, '/my-profile')
    const txt = await page.evaluate(() => document.body.innerText)
    if (/Hira Zaman|Reports to\s+(Afnan|Ammar|Mustafa)/.test(txt)) r.note = 'reports-to names a person (legit profile field)'
    await page.click('[data-testid=edit-profile]')
    await page.waitForSelector('[data-testid=edit-drawer]', { timeout: 5000 })
    const about = `Sim about ${P.empId}: ${pick(['I work in ' + P.department + '.', 'Love my team.', 'Ask me about machines.'])}`
    await page.fill('#ed-about', about)
    const uid = P.uid // the seeder's Auth uid scheme (sim-EMP-nnnn)
    await page.click('[data-testid=save-profile]')
    const gone = await page.waitForSelector('[data-testid=edit-drawer]', { state: 'detached', timeout: 9000 }).then(() => true).catch(() => false)
    const err = await page.$eval('.se-err', (e) => e.textContent.trim()).catch(() => '')
    r.drawerClosed = gone; r.err2 = err
    const snap = await DB.def.collection('user_profiles').doc(uid).get()
    const saved = snap.exists && snap.data().about === about
    r.expect = 'saved'; r.actual = saved ? 'saved' : 'not saved' + (err ? ': ' + err : '')
    if (!saved) { r.mismatch = true; r.issues.push('profile edit not persisted' + (err ? ': ' + err : gone ? ' (drawer closed, nothing written)' : ' (drawer stayed open, no message)')) } else {
      if (!gone) r.issues.push('profile saved but the drawer did not close')
      await page.reload({ waitUntil: 'domcontentloaded' }); await settle(S, r)
      const t = await page.evaluate(() => document.body.innerText)
      if (!t.includes(about)) { r.mismatch = true; r.issues.push('after reload the new About text is not shown') } else r.persistedOk = true
    }
  })
}

async function fPayslips(S, rec) {
  await step(S, 'payslips', async (r) => {
    await go(S, r, '/payslips')
    const row = await S.page.$('tr.row[data-slip]')
    if (!row) { r.noRows = true; return }
    await row.click()
    const dlg = await S.page.waitForSelector('[role=dialog], .dlg, [data-testid=payslip-dialog]', { timeout: 3000 }).catch(() => null)
    if (!dlg) { r.issues.push('button does nothing: clicking a payslip row opened nothing'); r.deadButton = 'payslip-row' } else {
      const t = await dlg.evaluate((e) => e.innerText.replace(/\s+/g, ' ').slice(0, 300))
      r.dialog = t
      if (PERSON_NAMES.test(t)) r.issues.push('payslip dialog names a person')
      const w = await dlg.evaluate((e) => { const b = e.getBoundingClientRect(); return { r: b.right, scroll: e.scrollWidth > e.clientWidth + 1 } })
      if (w.r > S.w + 1) r.issues.push('payslip dialog wider than screen ' + Math.round(w.r))
      await S.page.keyboard.press('Escape').catch(() => {})
    }
  })
}
async function fNotif(S) { await step(S, 'notifications', async (r) => { await go(S, r, '/notifications') }) }

async function fTeam(S, rec) {
  const { P, page } = S
  await step(S, 'my-team', async (r) => {
    const t0 = Date.now()
    await go(S, r, '/my-team')
    await page.waitForSelector('.onode', { timeout: 25000 }).catch(() => { r.issues.push('org chart drew no people within 25s') })
    r.firstNodeMs = Date.now() - t0
    const info = await page.evaluate(() => ({ nodes: document.querySelectorAll('.onode').length, me: !!document.querySelector('.onode.me'), labels: [...document.querySelectorAll('.onode')].map((n) => n.getAttribute('aria-label') || '') }))
    r.nodes = info.nodes; r.meFound = info.me; r.expectedTeam = P.team.length
    if (!info.me) r.issues.push('own box not highlighted on My Team')
    await page.waitForTimeout(1200)
    r.meInView = await page.evaluate(() => { const e = document.querySelector('.onode.me'); if (!e) return null; const b = e.getBoundingClientRect(); return b.right > 0 && b.left < innerWidth && b.bottom > 90 && b.top < innerHeight })
    if (r.meInView === false) r.issues.push('My Team opens with the worker\'s own box off screen (chart not centred on them)')
    if (P.team.length) { const missing = P.team.filter((n) => !info.labels.some((l) => l.startsWith(n + ','))); r.missingTeam = missing.length; if (missing.length) r.issues.push(`${missing.length}/${P.team.length} direct reports missing from the chart: ${missing.slice(0, 3).join(', ')}`) }
    r.scope = info.nodes > 500 ? 'whole company' : info.nodes > 40 ? 'wide' : 'own area'
    const node = await page.$('.onode:not(.me)')
    if (node) {
      const u0 = page.url()
      await node.click().catch(() => {})
      await page.waitForTimeout(1200)
      if (page.url() === u0) { r.issues.push('button does nothing: clicking a person on My Team opened nothing'); r.deadButton = 'org-node' } else { const t = await page.evaluate(() => document.body.innerText); r.publicProfile = t.replace(/\s+/g, ' ').slice(0, 200); await page.goBack().catch(() => {}) }
    }
  }, { allowNames: true })
}

// ---------------------------------------------------------------- main
;(async () => {
  const plan = await buildPlan()
  console.log(`planned ${plan.length} sessions: phone ${plan.filter((p) => p.view === 'phone').length}, dark ${plan.filter((p) => p.theme === 'dark').length}, hrm-db ${plan.filter((p) => p.hrmDb).length}, groups ${JSON.stringify(plan.reduce((a, p) => (a[p.group] = (a[p.group] || 0) + 1, a), {}))}`)
  const browser = await chromium.launch()
  const deadline = Date.now() + MINUTES * 60000
  let next = 0, done = 0
  const results = []
  async function worker(id) {
    while (next < plan.length && Date.now() < deadline) {
      const P = plan[next++]
      let rec
      try { rec = await Promise.race([runSession(browser, P), sleep(300000).then(() => ({ i: P.i, empId: P.empId, view: P.view, theme: P.theme, fatal: 'session watchdog 300s', steps: [] }))]) } catch (e) { rec = { i: P.i, empId: P.empId, fatal: String(e.message).slice(0, 200), steps: [] } }
      results.push(rec); done++
      fs.appendFileSync(JSONL, JSON.stringify(rec) + '\n')
      if (done % 10 === 0) console.log(`${done}/${plan.length} sessions, ${Math.round((Date.now() - (deadline - MINUTES * 60000)) / 60000)} min`)
    }
  }
  await Promise.all(Array.from({ length: CONC }, (_, i) => worker(i)))
  await browser.close()
  fs.writeFileSync(path.join(OUT, 'workers-results.json'), JSON.stringify({ when: new Date().toISOString(), n: results.length, conc: CONC, results }, null, 1))
  console.log('done', results.length, 'sessions; results in', path.join(OUT, 'workers-results.json'))
  process.exit(0)
})()
