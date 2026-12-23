#!/usr/bin/env node
// tools/sim/sessions/owners.cjs: OWNER sessions (Afnan / Ammar) on the simulation rig (emulators only, synthetic data), WITH writes.
//   node tools/sim/sessions/owners.cjs [--n 50] [--conc 4] [--minutes 45] [--seed 20261223] [--portal http://127.0.0.1:4173] [--out owners-results.jsonl] [--only policy-edit,dept-create]
// Flows: policy edit (with the reason dialog; the value is put back by a second edit), the Logins section of Policy Engine, departments (create / rename / remove), employees
// (add, edit, start an exit), hiring requests / candidates, holidays, announcements, payroll (register, payslip dialog, 50% cap override with a reason, mark paid), reports,
// sign-up requests (the Netlify functions are absent in the rig: the screen's own state is recorded), the Overtime / Home / Reports load times at 2000 employees.
// 360x800 touch / 1280x800, light / dark. After every write the emulator is read back (firebase-admin) and the screen reloaded. Output: tools/sim/out/<out>.
const fs = require('fs'), path = require('path')
const L = require('./lib.cjs')
const A = L.parseArgs(process.argv.slice(2))
const N = +A.arg('n', 50), CONC = +A.arg('conc', 4), MINUTES = +A.arg('minutes', 45), SEED = +A.arg('seed', 20261223)
const ONLY = A.arg('only', '').split(',').filter(Boolean)
const JSONL = path.join(L.OUT, A.arg('out', 'owners-results.jsonl'))
const SHOTS = path.join(L.OUT, 'shots', 'owners'); fs.mkdirSync(SHOTS, { recursive: true })
const cfg = { BASE: A.BASE, PORTAL: A.PORTAL, shots: SHOTS, failShots: { n: 0 }, failSig: new Map(), seen: new Set() }
const { logins, db } = L.adminDb()
const R = L.rngFrom(SEED)
const claimed = new Set()
const cnt = (c) => db.collection(c).count().get().then((x) => x.data().count)
const uniq = () => Date.now().toString(36) + Math.floor(R.rnd() * 1e4).toString(36)
const outcome = async (S, r, ms = 15000) => { const t = Date.now(); const o = await L.outcomeAfter(S, L.ERR_SELS, ms); r.feedbackMs = Date.now() - t; r.outcome = o; r.actual = o.kind === 'toast' ? 'done' : o.kind === 'error' ? 'refused: ' + o.text : 'no message'; if (o.kind === 'none') r.issues.push('no confirmation or error message after the click (silent)'); else if (r.feedbackMs > 3000) r.issues.push(`no feedback for ${Math.round(r.feedbackMs / 1000)}s after the click`); return o }
async function waitDoc(coll, id, pred, ms = 6000) { const t0 = Date.now(); let last; while (Date.now() - t0 < ms) { last = (await db.collection(coll).doc(id).get()).data(); if (last && pred(last)) return last; await L.sleep(300) } return null }
async function waitCount(coll, base, ms = 5000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const n = await cnt(coll); if (n > base) return true; await L.sleep(300) } return false }
const rowsOf = async (coll, where, lim = 60) => { let q = db.collection(coll); for (const [k, op, v] of where || []) q = q.where(k, op, v); return (await q.limit(lim).get()).docs }

const flows = {
  async 'home'(S, r) { await L.go(S, r, '/home'); await S.page.waitForSelector('[data-testid=home-greeting]', { timeout: 60000 }); r.homeMs = r.settleMs },
  async 'reports'(S, r) {
    const t0 = Date.now(); await L.go(S, r, '/reports'); const p = S.page
    await p.waitForSelector('[data-testid^=report], .rt, [data-testid=reports]', { timeout: 60000 }).catch(() => {})
    await p.waitForFunction(() => !/Loading/.test((document.querySelector('#content') || document.body).innerText.slice(0, 200)), null, { timeout: 90000 }).catch(() => r.issues.push('Reports still Loading after 90s'))
    r.loadMs = Date.now() - t0; if (r.loadMs > 5000) r.issues.push(`Reports needed ${Math.round(r.loadMs / 1000)}s to show data (2000 employees)`)
    const tabs = await p.$$eval('[role=tab], .chp', (b) => b.map((x) => x.innerText.trim()).filter(Boolean).slice(0, 12)); r.tabs = tabs
    for (const t of tabs.slice(0, 4)) { const b = p.getByRole('tab', { name: t }).first(); if (await b.count()) await L.clickAlive(S, r, b, 'Reports tab ' + t) }
  },
  async 'policy-edit'(S, r) {
    await L.go(S, r, '/policy'); const p = S.page
    await p.waitForSelector('[data-testid=policy]', { timeout: 30000 })
    const key = 'payDayMonthly'
    const cur = await db.collection('hrm_policies').doc('main').get().then((d) => d.data()[key])
    const next = String(cur === 7 ? 8 : 7)
    const setTo = async (v, why) => {
      const inp = p.locator('#p-' + key); await inp.waitFor({ timeout: 8000 }).catch(() => { throw new Error('control missing: input #p-' + key + ' (Monthly pay day)') })
      await inp.fill(v)
      await p.click(`[data-save=${key}]`)
      await p.waitForSelector('#pol-why', { timeout: 8000 }); await p.fill('#pol-why', why)
      await p.click('[data-testid=policy-go]')
      return outcome(S, r, 15000)
    }
    const o1 = await setTo(next, 'Sim owner edit (will be put back)')
    r.first = o1.kind
    if (o1.kind === 'toast') {
      const d = await waitDoc('hrm_policies', 'main', (x) => String(x[key]) === next, 5000); r.persisted = !!d
      const lg = await rowsOf('policy_change_log'); r.logRows = lg.length
      await L.reloadSettle(S, r); r.shownAfterReload = (await p.locator('#p-' + key).inputValue().catch(() => '')) === next
      if (!d || !r.shownAfterReload) { r.mismatch = true; r.issues.push('policy edit not persisted / not shown after reload') }
      const o2 = await setTo(String(cur), 'Sim owner edit put back'); r.back = o2.kind
    }
  },
  async 'logins-section'(S, r) {
    await L.go(S, r, '/policy'); const p = S.page
    await p.waitForSelector('[data-testid=policy]', { timeout: 30000 })
    await p.evaluate(() => document.getElementById('logins')?.scrollIntoView())
    await p.waitForSelector('[data-testid=logins]', { timeout: 15000 }).catch(() => { throw new Error('control missing: Logins section in Policy Engine') })
    await p.waitForTimeout(1500)
    r.loginsText = (await p.locator('[data-testid=logins]').innerText()).replace(/\s+/g, ' ').slice(0, 240)
    r.state = (await p.locator('[data-testid=logins-off]').count()) ? 'off (sign-up backend not deployed)' : (await p.locator('[data-testid=logins-error]').count()) ? 'error' : 'table'
  },
  async 'dept-create'(S, r) {
    await L.go(S, r, '/departments'); const p = S.page
    await p.waitForSelector('[data-testid=departments]', { timeout: 30000 })
    const name = 'SimDept' + uniq().slice(-5)
    await p.click('[data-testid=dept-create]'); await p.waitForSelector('#dc-name', { timeout: 6000 })
    await p.fill('#dc-name', name)
    const opts = await p.$$eval('#dc-shift option', (o) => o.map((x) => x.value).filter(Boolean)); if (opts.length) await p.selectOption('#dc-shift', opts[0])
    await p.click('[data-testid=dc-save]')
    const o = await outcome(S, r, 12000)
    const snap = async () => { const d = await db.collection('settings').doc('hrm_departments').get(); return JSON.stringify(d.data() || {}) }
    if (o.kind === 'toast') { r.persisted = (await snap()).includes(name); await L.reloadSettle(S, r); r.shownAfterReload = (await p.getByText(name).count()) > 0; if (!r.persisted || !r.shownAfterReload) { r.mismatch = true; r.issues.push('department not persisted / not shown after reload') } }
    r.deptName = name
  },
  async 'employee-add'(S, r) {
    await L.go(S, r, '/employees'); const p = S.page
    await p.waitForSelector('[data-testid=employees]', { timeout: 30000 })
    const before = await cnt('employees')
    await p.click('[data-testid=add-employee]'); await p.waitForSelector('#ef-name', { timeout: 8000 })
    const u = 'sim.new' + uniq().slice(-6)
    await p.fill('#ef-name', 'Sim Newjoiner ' + u.slice(-4)); await p.fill('#ef-un', u).catch(() => {})
    await p.fill('#ef-ds', 'Helper').catch(() => {}); await p.fill('#ef-dp', 'Cutting').catch(() => {})
    await p.fill('#ef-bs', '32000').catch(() => {}); await p.fill('#ef-jd', '2026-12-21').catch(() => {})
    await p.fill('#ef-ph', '0300-5559999').catch(() => {}); await p.fill('#ef-cn', '9' + uniq().replace(/\D/g, '').slice(-4).padStart(4, '0') + '-' + String(Math.floor(R.rnd() * 9e6) + 1e6) + '-' + Math.floor(R.rnd() * 9)).catch(() => {})
    await p.waitForTimeout(500)
    await p.click('[data-testid=emp-save]')
    const o = await outcome(S, r, 15000)
    if (o.kind === 'toast') { r.persisted = await waitCount('employees', before, 6000); if (!r.persisted) { r.mismatch = true; r.issues.push('toast said saved but employees count did not grow') } await L.reloadSettle(S, r) }
    else r.errText = o.text
  },
  async 'employee-edit'(S, r) {
    await L.go(S, r, '/employees'); const p = S.page
    await p.waitForSelector('[data-testid=emp-table]', { timeout: 30000 })
    const docs = await rowsOf('employees', [['status', '==', 'active']], 500); const d = R.pick(docs.filter((x) => !claimed.has(x.id) && x.id > 'EMP-0100' && !x.id.startsWith('EMP-PRB'))); claimed.add(d.id)
    const name = d.data().name; r.who = name
    await p.fill('[data-testid=emp-q]', name); await p.waitForTimeout(800)
    const row = p.locator('[data-testid=emp-table] tbody tr').filter({ hasText: name }).first()
    if (!(await row.count())) throw new Error('employee "' + name + '" not found in the table after searching their name')
    await row.click(); await p.waitForSelector('[data-testid=emp-drawer]', { timeout: 10000 })
    await p.click('[data-testid=edit-employee]'); await p.waitForSelector('#ef-ph', { timeout: 6000 })
    const phone = '0300-555' + String(1000 + Math.floor(R.rnd() * 8999)); await p.fill('#ef-ph', phone)
    await p.click('[data-testid=emp-save]'); const o = await outcome(S, r, 15000)
    if (o.kind === 'toast') { const x = await waitDoc('employees', d.id, (e) => e.phone === phone || JSON.stringify(e).includes(phone), 12000); r.persisted = !!x; if (!x) { r.mismatch = true; r.issues.push('edit not persisted') } }
  },
  async 'employee-exit'(S, r) {
    await L.go(S, r, '/exits'); const p = S.page
    await p.waitForSelector('[data-testid=exits]', { timeout: 30000 })
    if (!(await p.locator('[data-testid=start-exit]').count())) { r.actual = 'no Start exit button (exit policy off?)'; return }
    await p.click('[data-testid=start-exit]'); await p.waitForSelector('[data-testid=exit-form]', { timeout: 8000 })
    const emps = await p.$$eval('#ex-emp option', (o) => o.map((x) => ({ v: x.value, t: x.textContent.trim() })).filter((x) => x.v))
    const cand = emps.filter((x) => !/owner|ops manager|advisor|Probe/i.test(x.t) && !claimed.has('exit/' + x.v)); const who = R.pick(cand.slice(0, 400)); claimed.add('exit/' + who.v); r.who = who.t
    await p.selectOption('#ex-emp', who.v)
    const today = new Date().toISOString().slice(0, 10), last = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
    await p.fill('#ex-n', today).catch(() => {}); await p.fill('#ex-l', last).catch(() => {}); await p.fill('#ex-r', 'Resigned: moving city (sim).').catch(() => {})
    const before = await cnt('employee_exits')
    await p.click('[data-testid=exit-go]'); const o = await outcome(S, r, 20000)
    if (o.kind === 'toast') { r.persisted = await waitCount('employee_exits', before, 6000); if (!r.persisted) { r.mismatch = true; r.issues.push('toast said started but no employee_exits doc') } }
    else r.errText = o.text
  },
  async 'opening-new'(S, r) {
    await L.go(S, r, '/openings'); const p = S.page
    await p.waitForSelector('[data-testid=openings]', { timeout: 30000 })
    const before = await cnt('job_openings')
    await p.click('[data-testid=new-opening]'); await p.waitForSelector('#hr-title', { timeout: 8000 })
    await p.fill('#hr-title', 'Sim Stitcher ' + uniq().slice(-4))
    const dopts = await p.$$eval('#hr-dept option', (o) => o.map((x) => x.value).filter(Boolean)); if (dopts.length) await p.selectOption('#hr-dept', R.pick(dopts))
    await p.fill('#hr-vac', '2').catch(() => {})
    const gopts = await p.$$eval('#hr-grade option', (o) => o.map((x) => x.value).filter(Boolean)); if (gopts.length) await p.selectOption('#hr-grade', gopts[0])
    await p.fill('#hr-exp-min', '1').catch(() => {}); await p.fill('#hr-exp-max', '3').catch(() => {})
    await p.fill('#hr-sal-min', '30000').catch(() => {}); await p.fill('#hr-sal-max', '40000').catch(() => {})
    await p.fill('#hr-needed', '2026-12-31').catch(() => {}); await p.fill('#hr-notes', 'Synthetic hiring request').catch(() => {})
    await p.click('[data-testid=hr-save]')
    const o = await L.outcomeAfter(S, ['[data-testid=hr-error]', ...L.ERR_SELS], 15000); r.outcome = o; r.actual = o.kind === 'toast' ? 'done' : o.kind === 'error' ? 'refused: ' + o.text : 'no message'
    if (o.kind === 'toast') { r.persisted = await waitCount('job_openings', before, 5000); if (!r.persisted) { r.mismatch = true; r.issues.push('toast said saved but no job_openings doc') } }
    if (o.kind === 'none') r.issues.push('no message after Save hiring request (silent)')
  },
  async 'candidate-add'(S, r) {
    await L.go(S, r, '/candidates'); const p = S.page
    await p.waitForSelector('[data-testid=candidates]', { timeout: 30000 })
    if (!(await p.locator('[data-testid=add-candidate]').count())) { r.actual = 'no Add Candidate button (no opening to attach to?)'; return }
    const before = await cnt('job_applicants')
    await p.click('[data-testid=add-candidate]'); await p.waitForSelector('#sa-an', { timeout: 8000 })
    await p.fill('#sa-an', 'Sim Candidate ' + uniq().slice(-4)); await p.fill('#sa-ap', '0300-5558888').catch(() => {})
    const op = await p.$$eval('#sa-ao option', (o) => o.map((x) => x.value).filter(Boolean)); if (op.length) await p.selectOption('#sa-ao', op[0])
    await p.click('[data-testid=cand-save]'); const o = await outcome(S, r, 15000)
    if (o.kind === 'toast') { r.persisted = await waitCount('job_applicants', before, 5000); if (!r.persisted) { r.mismatch = true; r.issues.push('toast said saved but no job_applicants doc') } }
  },
  async 'holiday-add'(S, r) {
    await L.go(S, r, '/holidays'); const p = S.page
    await p.waitForSelector('[data-testid=holidays]', { timeout: 30000 })
    r.text2 = (await p.locator('[data-testid=holidays]').innerText()).replace(/\s+/g, ' ').slice(0, 160)
    const add = p.locator('[data-testid=add-holiday]'); if (!(await add.count())) { r.actual = 'no Add holiday button'; return }
    await L.clickAlive(S, r, add, 'Add holiday')
    await p.waitForTimeout(500); r.afterAdd = (await p.locator('[data-testid=draft], [data-testid=dialog]').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)
  },
  async 'announce'(S, r) {
    await L.go(S, r, '/announcements'); const p = S.page
    await p.waitForSelector('[data-testid=announcements]', { timeout: 15000 })
    await p.click('[data-testid=ann-new]'); await p.waitForSelector('#an-t', { timeout: 6000 })
    const title = 'Owner notice ' + uniq(); await p.fill('#an-t', title); await p.fill('#an-b', 'Synthetic announcement from a simulated owner.')
    const before = await cnt('announcements'); await p.click('[data-testid=ann-save]'); const o = await outcome(S, r, 15000)
    if (o.kind === 'toast') { r.persisted = await waitCount('announcements', before, 5000); await L.reloadSettle(S, r); r.shown = (await p.getByText(title).count()) > 0; if (!r.persisted || !r.shown) { r.mismatch = true; r.issues.push('announcement not persisted / not shown') } }
  },
  async 'payroll'(S, r) {
    await L.go(S, r, '/payroll'); const p = S.page
    const t0 = Date.now(); await p.waitForSelector('[data-testid=register]', { timeout: 90000 }).catch(() => r.issues.push('Payroll register not shown after 90s')); r.loadMs = Date.now() - t0
    if (r.loadMs > 5000) r.issues.push(`Payroll register needed ${Math.round(r.loadMs / 1000)}s to show (2000 employees)`)
    r.tabs = await p.$$eval('[role=tab], .chp', (b) => b.map((x) => x.innerText.trim()).filter(Boolean).slice(0, 10))
    for (const t of ['Runs', 'History', 'Period sheet', 'All staff']) { const b = p.getByRole('button', { name: new RegExp('^' + t) }).first(); if (await b.count()) { await L.clickAlive(S, r, b, 'Payroll tab ' + t); await p.waitForTimeout(500) } }
    r.createRun = await p.getByRole('button', { name: /process|create run|start run|new run|run payroll/i }).count()
    if (!r.createRun) r.note = 'no button to create / approve / lock a payroll run: the portal reads runs and pays slips; runs are created by the main app'
  },
  async 'payslip-dialog'(S, r) {
    await L.go(S, r, '/payroll'); const p = S.page
    await p.waitForSelector('[data-testid=register]', { timeout: 90000 }).catch(() => {})
    const open = p.getByRole('button', { name: /^Open$/ }).first()
    if (!(await open.count())) { r.actual = 'no Open button in the register'; return }
    await open.click(); await p.waitForSelector('[data-testid=slip-detail]', { timeout: 60000 })
    r.slip = (await p.locator('[data-testid=dialog]').innerText()).replace(/\s+/g, ' ').slice(0, 700)
    r.buttons = await p.$$eval('[data-testid=dialog] button', (b) => b.map((x) => x.innerText.trim()).filter(Boolean))
    r.capBox = await p.locator('#pf-on').count()
    if (r.capBox) {
      await p.check('#pf-on'); await p.fill('#pf-by', 'Owner decided to pay in full this month (sim).')
      const save = p.getByRole('button', { name: /save draft|recalculate/i }).first()
      if (await save.count()) { await save.click(); const o = await outcome(S, r, 25000) }
    }
  },
  async 'signup-requests'(S, r) {
    await L.go(S, r, '/signup-requests'); const p = S.page
    await p.waitForTimeout(2000)
    r.text2 = (await p.locator('#content').innerText()).replace(/\s+/g, ' ').slice(0, 240)
    r.backend = (await p.locator('[data-testid=signup-error]').count()) ? 'error shown' : 'list'
  },
  async 'shift-timings'(S, r) { await L.go(S, r, '/shift-timings'); await S.page.waitForTimeout(1200) },
  async 'checkins'(S, r) { await L.go(S, r, '/checkins'); await S.page.waitForTimeout(1200) },
  async 'overtime'(S, r) {
    await L.go(S, r, '/overtime'); const t0 = Date.now()
    await S.page.waitForFunction(() => { const e = document.querySelector('[data-testid=overtime]'); return e && !/Loading overtime/.test(e.innerText) && e.innerText.length > 40 }, null, { timeout: 90000 }).catch(() => {})
    r.loadMs = Date.now() - t0; if (r.loadMs > 5000) r.issues.push(`Overtime page needed ${Math.round(r.loadMs / 1000)}s to show anything (2000 employees)`)
  },
}

const LIGHT = ['policy-edit', 'logins-section', 'dept-create', 'employee-add', 'employee-edit', 'employee-exit', 'opening-new', 'candidate-add', 'holiday-add', 'announce', 'signup-requests', 'shift-timings', 'checkins']
// the four pages that need 30 s to 2.5 min at 2000 employees: one of them in about a fifth of the sessions (else a run takes hours)
const HEAVY = ['reports', 'payroll', 'payslip-dialog', 'overtime']

async function runSession(browser, P) {
  const ctx = await L.mkCtx(browser, P); const page = await ctx.newPage()
  const S = L.newSession(browser, P, cfg); S.ctx = ctx; S.page = page; S.w = L.VIEWS[P.view].viewport.width
  const rec = { tag: P.tag, role: P.role, empId: P.empId, email: P.email, view: P.view, w: S.w, theme: P.theme, build: A.BUILD, steps: [] }
  L.attach(S, page)
  try {
    if (await L.signIn(S, rec)) {
      const names = ONLY.length ? ONLY : ['home', ...R.shuffle(LIGHT).slice(0, 5), ...(P.heavy ? [P.heavy] : [])]
      for (const nme of [...new Set(names)]) { const fn = flows[nme]; await L.step(S, nme, (r) => fn(S, r)) }
    }
  } catch (e) { rec.fatal = String(e && e.message).slice(0, 300) }
  rec.steps = S.steps; rec.ms = Date.now() - S.t0
  await S.ctx.close().catch(() => {})
  return rec
}

;(async () => {
  const owners = logins.special.owner
  const plans = Array.from({ length: N }, (_, i) => ({ role: 'owner', ...owners[i % owners.length], tag: 'owner-' + i, heavy: i % 5 === 0 ? HEAVY[(i / 5) % HEAVY.length] : null, view: R.chance(0.5) ? 'phone' : 'desktop', theme: R.chance(0.5) ? 'dark' : 'light' }))
  console.log(`owners.cjs: ${plans.length} sessions, conc ${CONC}, build ${A.BUILD}`)
  const done = await L.runPool({ plans, conc: CONC, jsonl: JSONL, runSession, minutes: MINUTES })
  console.log('done', done, '->', JSONL)
  process.exit(0)
})()
