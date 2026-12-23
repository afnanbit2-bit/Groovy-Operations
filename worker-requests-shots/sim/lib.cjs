// tools/sim/sessions/lib.cjs: shared harness for managers.cjs and owners.cjs (Playwright sessions against the simulation rig; emulators only, synthetic data).
// Same measurement rules as workers.cjs: every step records ok/fail, duration (>2 s flagged slow), console errors, rule denials, blank / overflow / cut-off text,
// endless spinners, plus a wording lint for developer text on screen. Writes are verified by reading the emulator with firebase-admin (never live).
const fs = require('fs'), path = require('path')
const { chromium } = (() => { try { return require('playwright') } catch { return require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright') } })()

const OUT = path.join(__dirname, '..', 'out')

function parseArgs(argv) {
  const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d }
  const BASE = arg('base', 'http://127.0.0.1:5173')
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) throw new Error('refusing non-loopback base ' + BASE)
  const PORTAL = arg('portal', BASE)
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(PORTAL)) throw new Error('refusing non-loopback portal ' + PORTAL)
  const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080'
  if (!/^(127\.0\.0\.1|localhost|\[?::1\]?):\d+$/.test(FS_HOST)) throw new Error('refusing non-loopback emulator host ' + FS_HOST)
  process.env.FIRESTORE_EMULATOR_HOST = FS_HOST
  return { arg, has: (k) => argv.includes('--' + k), BASE, PORTAL, BUILD: PORTAL === BASE ? 'dev' : 'prod' }
}

function adminDb() {
  const admin = require('firebase-admin')
  const { getFirestore } = require('firebase-admin/firestore')
  const logins = JSON.parse(fs.readFileSync(path.join(OUT, 'logins.json'), 'utf8'))
  const app = admin.initializeApp({ projectId: logins.project || 'demo-grvy-sim' }, 'sessions-' + process.pid)
  return { logins, db: getFirestore(app), hrm: getFirestore(app, 'hrm-db') }
}

function rngFrom(seed) {
  let _s = seed >>> 0
  const rnd = () => { _s = (_s + 0x6d2b79f5) >>> 0; let t = _s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const pick = (a) => a[Math.floor(rnd() * a.length)]
  const chance = (p) => rnd() < p
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }
  return { rnd, pick, chance, shuffle }
}

const VIEWS = { phone: { viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }, desktop: { viewport: { width: 1280, height: 800 } } }
// Developer wording / broken rendering that must never reach a person.
const DEV_TEXT = /(rules? (need|needs|not)\b[^.]{0,30}publish|needs? (a )?rules? update|\bfirestore\b|\bundefined\b|\bNaN\b|\[object |Invalid Date|\bnull\b|VITE_|\bflag\b|TODO|lorem ipsum|permission-denied|Missing or insufficient)/i
const RAW_ID = /\b(EMP-\d{3,5}|sim-EMP|[A-Za-z0-9]{20}\b)(?=[^\w-])/

async function mkCtx(browser, P, st) {
  const ctx = await browser.newContext({ ...VIEWS[P.view], colorScheme: 'light', locale: 'en-US', ...(st ? { storageState: st } : {}) })
  ctx.setDefaultTimeout(15000)
  await ctx.addInitScript(() => {
    window.__lt = []
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)) }).observe({ entryTypes: ['longtask'] }) } catch {}
  })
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

const PAGE_EVAL = () => {
  const de = document.documentElement, vw = de.clientWidth
  const txt = document.body.innerText || ''
  const out = { vw, theme: de.getAttribute('data-theme'), docOverflow: de.scrollWidth - de.clientWidth, text: txt.replace(/\s+/g, ' ').slice(0, 3000) }
  const content = document.querySelector('#content'); out.contentLen = content ? (content.innerText || '').trim().length : 0; out.hasMain = !!(content && content.children.length)
  const mains = [...document.querySelectorAll('.pgw,.fillpage,[data-testid=shell]')]
  out.mainOverflow = mains.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => (e.getAttribute('data-testid') || e.className) + ':' + e.scrollWidth + '>' + e.clientWidth).slice(0, 3)
  const wide = [], clipped = [], trunc = []
  const scope = document.querySelector('.pgw') || document.body
  const inScroller = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') return true; if (p.classList && (p.classList.contains('orgvp') || p.classList.contains('tw'))) return true } return false }
  let n = 0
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
  if (c.wide.length) r.issues.push((S.w <= 400 ? 'content past right edge: ' : 'content past right edge (desktop): ') + c.wide.join('; '))
  if (c.clipped.length) r.issues.push('clipped text (overflow hidden, no ellipsis): ' + c.clipped.join('; '))
  if (c.truncated.length) r.truncated = c.truncated
  const dev = c.text.match(new RegExp('.{0,50}(' + DEV_TEXT.source + ').{0,50}', 'i'))
  if (dev && !opts.allowDevText) r.issues.push('developer/raw wording on screen: ' + dev[0].trim())
  r.text = c.text.slice(0, 400)
}

// One recorded step. fn(r) sets r.* fields; page checks run after unless opts.noCheck.
async function step(S, name, fn, opts = {}) {
  S.cur = name; S.buf.length = 0
  await S.page.evaluate(() => { window.__lt = [] }).catch(() => {})
  const r = { name, ok: true, issues: [] }
  const t0 = Date.now()
  try { await fn(r) } catch (e) { r.ok = false; r.err = String(e && e.message).split('\n')[0].slice(0, 220) }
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
  try {
    const sig = [name, (r.issues[0] || r.err || 'x').replace(/[0-9]+/g, 'N').slice(0, 60), S.P.view, S.theme].join('|')
    if ((!r.ok || r.issues.length || r.mismatch) && S.cfg.failShots.n < 300 && (S.cfg.failSig.get(sig) || 0) < 2) { S.cfg.failSig.set(sig, (S.cfg.failSig.get(sig) || 0) + 1); S.cfg.failShots.n++; await S.page.screenshot({ path: path.join(S.cfg.shots, `FAIL-${name}-${S.P.view}-${S.theme}-${S.P.tag}.png`), timeout: 8000 }) }
    else if (r.page) { const k = `${r.page}|${S.w}|${S.theme}`; if (!S.cfg.seen.has(k)) { S.cfg.seen.add(k); await S.page.screenshot({ path: path.join(S.cfg.shots, `sample-${S.P.role}-${r.page}-${S.w}-${S.theme}.png`), timeout: 8000 }) } }
  } catch {}
  return r
}

async function settle(S, r, max = 20000) {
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
  await S.page.goto(S.cfg.PORTAL + '/hrm' + p, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await settle(S, r)
  const u = new URL(S.page.url()).pathname.replace(/^\/hrm/, '')
  r.url = u
  if (expect !== false && u !== p && !(p === '/home' && u === '/')) { r.redirectedTo = u; if (expect !== 'redirect-ok') r.issues.push('unexpected redirect to ' + u) }
}

async function signIn(S, rec) {
  const { P } = S
  await step(S, 'signin', async (r) => {
    r.page = 'signin'
    await S.page.goto(S.cfg.BASE + '/', { waitUntil: 'domcontentloaded' })
    await S.page.fill('#email', P.email); await S.page.fill('#password', P.password)
    const t0 = Date.now()
    if (S.cfg.PORTAL === S.cfg.BASE) await Promise.all([S.page.waitForURL('**/hrm/**', { timeout: 30000 }), S.page.click('#go')])
    else {
      await S.page.route((u) => u.pathname.startsWith('/hrm/'), (rt) => rt.abort())
      const nav = S.page.waitForRequest((q) => new URL(q.url()).pathname.startsWith('/hrm/'), { timeout: 30000 })
      await S.page.click('#go'); await nav
      const st = JSON.parse(JSON.stringify(await S.ctx.storageState({ indexedDB: true })).split(S.cfg.BASE).join(S.cfg.PORTAL))
      await S.ctx.close()
      S.ctx = await mkCtx(S.browser, P, st)
      S.page = await S.ctx.newPage(); attach(S, S.page)
    }
    r.signInMs = Date.now() - t0
    if (S.cfg.PORTAL !== S.cfg.BASE) await S.page.goto(S.cfg.PORTAL + '/hrm/home', { waitUntil: 'domcontentloaded', timeout: 30000 })
    await settle(S, r)
    const g = await S.page.textContent('[data-testid=home-greeting]', { timeout: 20000 }).catch(() => null)
    if (!g) { r.ok = false; r.err = 'Home greeting never appeared' }
    r.page = 'home'
  }, { allowBlank: true })
  if (!S.steps[0].ok) { rec.fatal = 'signin failed: ' + (S.steps[0].err || ''); return false }
  if (P.theme === 'dark') {
    await step(S, 'theme-toggle', async (r) => {
      r.page = 'home-menu'
      await S.page.click('[data-testid=chip]')
      await S.page.waitForSelector('[data-testid=theme-toggle]', { timeout: 5000 })
      await S.page.click('[data-testid=theme-toggle]')
      await S.page.waitForTimeout(300)
      const t = await S.page.getAttribute('html', 'data-theme')
      if (t !== 'dark') { r.ok = false; r.err = 'toggle did not switch to dark (data-theme=' + t + ')' } else S.theme = 'dark'
      await S.page.keyboard.press('Escape').catch(() => {})
    }, { themeChanging: true, allowBlank: true })
    if (S.theme !== 'dark') S.theme = 'dark'
  }
  return true
}

// Wait for a toast or one of the extra selectors; returns { kind: 'toast'|'error'|'none', text }.
async function outcomeAfter(S, sels, ms = 9000) {
  const all = ['[data-testid=toast]', ...sels].join(',')
  try {
    const el = await S.page.waitForSelector(all, { timeout: ms })
    const t = ((await el.textContent()) || '').trim().replace(/\s+/g, ' ').slice(0, 240)
    const isToast = await el.evaluate((e) => e.getAttribute('data-testid') === 'toast')
    return { kind: isToast ? 'toast' : 'error', text: t }
  } catch { return { kind: 'none', text: '' } }
}
const ERR_SELS = ['[data-testid=dec-error]', '[data-testid=decision-error]', '[data-testid=dlg-error]', '[data-testid=ann-error]', '[data-testid=add-error]', '[data-testid=approve-error]', '[data-testid=emp-error]', '[data-testid=sr-error]', '[data-testid=draft-error]', '[data-testid=save-error]', '[data-testid=slip-error]', '[data-testid=dc-err]', '[data-testid=cu-err]', '[data-testid=dr-err]', '[data-testid=rm-err]', '[data-testid=dialog] .se-err', '[data-testid=dialog] [role=alert]']

// Click a button by (partial, case-insensitive) visible text. Missing control -> throws "control missing: ..." (the step fails and the finding says which label was expected).
async function clickText(S, text, opts = {}) {
  const loc = (opts.within ? S.page.locator(opts.within) : S.page).getByRole(opts.role || 'button', { name: new RegExp(text, 'i') }).first()
  try { await loc.waitFor({ state: 'visible', timeout: opts.timeout || 4000 }) } catch { throw new Error('control missing: ' + (opts.role || 'button') + ' "' + text + '"') }
  await loc.click({ timeout: 6000 })
}
// A button that must do something: after the click, the DOM text, URL or dialog count changes. Reported (not thrown) as a dead button.
async function clickAlive(S, r, loc, label) {
  const before = await S.page.evaluate(() => document.body.innerText.length + '|' + location.pathname + '|' + document.querySelectorAll('[role=dialog],dialog,.dlg').length)
  await loc.click({ timeout: 5000 }).catch(() => {})
  await S.page.waitForTimeout(700)
  const after = await S.page.evaluate(() => document.body.innerText.length + '|' + location.pathname + '|' + document.querySelectorAll('[role=dialog],dialog,.dlg').length)
  if (before === after) { r.issues.push('button does nothing: "' + label + '"'); (r.dead ||= []).push(label); return false }
  return true
}
async function count(db, coll, where) {
  let q = db.collection(coll); if (where) for (const [k, op, v] of where) q = q.where(k, op, v)
  return (await q.count().get()).data().count
}
async function reloadSettle(S, r) { await S.page.reload({ waitUntil: 'domcontentloaded' }); await settle(S, r) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Run `plans` through `conc` workers; each plan -> runSession(browser, P) -> rec appended to jsonl as it finishes.
async function runPool({ plans, conc, jsonl, runSession, minutes }) {
  fs.writeFileSync(jsonl, '')
  const browser = await chromium.launch()
  const deadline = Date.now() + minutes * 60000
  const q = plans.slice(); let done = 0
  const t0 = Date.now()
  const worker = async () => {
    while (q.length && Date.now() < deadline) {
      const P = q.shift()
      let rec
      try { rec = await runSession(browser, P) } catch (e) { rec = { tag: P.tag, role: P.role, fatal: 'runner: ' + String(e && e.message).slice(0, 200), steps: [] } }
      fs.appendFileSync(jsonl, JSON.stringify(rec) + '\n')
      done++
      if (done % 5 === 0 || !q.length) console.log(`${done}/${plans.length} sessions, ${Math.round((Date.now() - t0) / 60000)} min`)
    }
  }
  await Promise.all(Array.from({ length: conc }, worker))
  await browser.close()
  return done
}

function newSession(browser, P, cfg) {
  return { P, browser, cfg, steps: [], buf: [], cur: 'init', w: VIEWS[P.view].viewport.width, theme: 'light', t0: Date.now() }
}

module.exports = { OUT, parseArgs, adminDb, rngFrom, VIEWS, DEV_TEXT, RAW_ID, mkCtx, attach, step, settle, go, signIn, outcomeAfter, ERR_SELS, clickText, clickAlive, count, reloadSettle, sleep, runPool, newSession, chromium, pageChecks }
