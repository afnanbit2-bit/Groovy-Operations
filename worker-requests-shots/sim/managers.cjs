#!/usr/bin/env node
// tools/sim/sessions/managers.cjs: department managers, team leaders, Mustafa and Arfat on the simulation rig (emulators only, synthetic data), WITH writes.
//   node tools/sim/sessions/managers.cjs [--n 90] [--conc 4] [--minutes 60] [--seed 20261223] [--base http://127.0.0.1:5173] [--portal http://127.0.0.1:4173] [--out managers-results.jsonl]
// Roles: deptManager / teamLeader (portal role "worker": My Team, no approvals exist for them), Mustafa (manager + HR excuser: decides leave, attendance and shift
// requests, overtime, loans, advances, announcements, attendance corrections, mark paid), Arfat (manager, NOT an excuser: the rules should refuse his decisions).
// 360x800 touch / 1280x800, light / dark, ~60% on a production build when --portal is given (sign-in always on the rig's own sign-in form).
// After every write the emulator is read back (firebase-admin) and the screen is reloaded. Output: tools/sim/out/<out> (jsonl, one session per line).
const fs = require('fs'), path = require('path')
const L = require('./lib.cjs')
const A = L.parseArgs(process.argv.slice(2))
const N = +A.arg('n', 90), CONC = +A.arg('conc', 4), MINUTES = +A.arg('minutes', 60), SEED = +A.arg('seed', 20261223)
const ONLY = A.arg('only', '').split(',').filter(Boolean)
const JSONL = path.join(L.OUT, A.arg('out', 'managers-results.jsonl'))
const SHOTS = path.join(L.OUT, 'shots', 'managers'); fs.mkdirSync(SHOTS, { recursive: true })
const cfg = { BASE: A.BASE, PORTAL: A.PORTAL, shots: SHOTS, failShots: { n: 0 }, failSig: new Map(), seen: new Set() }
const { logins, db } = L.adminDb()
const R = L.rngFrom(SEED)
const claimed = new Set()

async function claim(coll, field, val, filter) {
  const q = await db.collection(coll).where(field, '==', val).limit(80).get()
  const docs = q.docs.filter((d) => !claimed.has(coll + '/' + d.id) && !d.data().simFixture && (!filter || filter(d.data())))
  if (!docs.length) return null
  const d = R.pick(docs); claimed.add(coll + '/' + d.id)
  return { id: d.id, ...d.data() }
}
async function waitDoc(coll, id, pred, ms = 6000) {
  const t0 = Date.now(); let last
  while (Date.now() - t0 < ms) { last = (await db.collection(coll).doc(id).get()).data(); if (last && pred(last)) return last; await L.sleep(300) }
  return null
}

// Decide a row (approve / reject) in a list page: find the row for `name` with a decision button, open the dialog, fill the note, confirm, check the emulator.
async function decide(S, r, o) {
  const { page } = S
  await L.go(S, r, o.path)
  await page.waitForSelector(o.ready, { timeout: 20000 }).catch(() => {})
  if (o.tab) { await page.click(`[data-tab="${o.tab}"]`).catch(() => {}); await page.waitForTimeout(500) }
  if (o.preOpen) await o.preOpen(page)
  const row = page.locator(o.row).filter({ hasText: o.name }).filter({ has: page.locator(`[data-act=${o.act}]`) }).first()
  const n = await page.locator(`[data-act=${o.act}]`).count()
  r.buttons = n
  if (!n) { r.noButtons = true; r.expect = o.expectNoButtons ? 'no decision buttons' : 'decision buttons'; if (!o.expectNoButtons) throw new Error(`no ${o.act} buttons on ${o.path} (${await page.locator(o.ready).first().innerText().then((t) => t.replace(/\s+/g, ' ').slice(0, 90)).catch(() => '')})`); return }
  let btn = row
  if (!(await row.count())) { btn = page.locator(`[data-act=${o.act}]`).first(); r.nameNotShown = true; r.issues.push(`request of "${o.name}" is not on ${o.path} (wrong list or name shown differently); decided the first row instead`); o.id = null }
  try { await btn.locator(`[data-act=${o.act}]`).first().click({ timeout: 6000 }) } catch (e) { r.covered = true; throw new Error(`the ${o.act} button cannot be tapped: ` + (String(e.message).split('\n').find((l) => /intercepts/.test(l)) || String(e.message).split('\n')[0]).trim()) }
  if (o.afterClick) await o.afterClick(page)
  if (!o.noDialog) {
    await page.waitForSelector('[data-testid=dialog]', { timeout: 25000 })
    const ta = page.locator('[data-testid=dialog] textarea').first()
    if (await ta.count()) await ta.fill(o.act === 'approve' ? 'Checked by the simulated manager: fine.' : 'Not possible this week, please ask again later.')
    const ok = page.locator('[data-testid=dialog] [data-testid=decision-ok], [data-testid=dialog] [data-testid=approve-go], [data-testid=dialog] [data-testid=reject-go]').first()
    await ok.click()
  }
  const tFb = Date.now()
  let out = await L.outcomeAfter(S, L.ERR_SELS, 25000)
  if (out.kind === 'error' && (await page.locator('[data-testid=decision-confirm]').count())) { r.confirmed = true; await page.click('[data-testid=decision-confirm]'); out = await L.outcomeAfter(S, L.ERR_SELS, 25000) }
  r.feedbackMs = Date.now() - tFb
  if (out.kind !== 'none' && r.feedbackMs > 3000) r.issues.push(`no feedback for ${Math.round(r.feedbackMs / 1000)}s after the click (screen frozen or silent)`)
  r.outcome = out
  r.actual = out.kind === 'toast' ? 'done' : out.kind === 'error' ? 'refused: ' + out.text : 'no message'
  if (o.id && out.kind === 'error') { const dd = (await db.collection(o.coll).doc(o.id).get()).data() || {}; r.docInfo = JSON.stringify({ type: dd.type, status: dd.status, rev: dd.rev, edits: (dd.edits || []).length, halfDay: dd.halfDay, days: dd.days, from: dd.from, to: dd.to, user: dd.employeeUsername }) }
  if (o.id) {
    const d = await waitDoc(o.coll, o.id, (x) => x.status === o.want, out.kind === 'toast' ? 6000 : 1500)
    r.persisted = !!d
    if (out.kind === 'toast' && !d) { r.mismatch = true; r.issues.push('toast said done but the emulator doc is not ' + o.want) }
    if (out.kind !== 'toast' && d) { r.mismatch = true; r.issues.push('screen refused but the doc changed') }
    if (d && d.decidedBy !== undefined) r.decidedBy = d.decidedBy
  }
  if (out.kind === 'toast' && o.id) { await L.reloadSettle(S, r); if (o.tab) { await page.click(`[data-tab="${o.tab}"]`).catch(() => {}); await page.waitForTimeout(400) } const still = await page.locator(o.row).filter({ hasText: o.name }).filter({ has: page.locator(`[data-act=${o.act}]`) }).count(); r.stillListed = still }
  if (out.kind === 'none') r.issues.push('no confirmation or error message after the decision (silent)')
  if (o.expectRefused && out.kind === 'toast') r.issues.push('expected the rules to refuse this person, but it was done')
}

const REQ = { arfat: false }
const flows = {
  async 'home'(S, r) { await L.go(S, r, '/home'); r.homeText = (await S.page.locator('[data-testid=home-greeting]').innerText().catch(() => '')).slice(0, 60) },
  async 'leave-approve'(S, r) {
    const d = await claim('leave_requests', 'status', 'pending'); if (!d) { r.skipped = 'no pending leave left'; return }
    const arfat = S.P.role === 'arfat'
    Object.assign(r, { requestId: d.id, who: d.employeeName })
    await decide(S, r, { path: '/leave', ready: '[data-testid=leave-approvals]', row: '[data-testid=leave-approvals] > *', name: d.employeeName, act: 'approve', coll: 'leave_requests', id: d.id, want: 'approved', expectNoButtons: arfat })
  },
  async 'leave-reject'(S, r) {
    const d = await claim('leave_requests', 'status', 'pending'); if (!d) { r.skipped = 'no pending leave left'; return }
    Object.assign(r, { requestId: d.id, who: d.employeeName })
    await decide(S, r, { path: '/leave', ready: '[data-testid=leave-approvals]', row: '[data-testid=leave-approvals] > *', name: d.employeeName, act: 'reject', coll: 'leave_requests', id: d.id, want: 'rejected', expectNoButtons: S.P.role === 'arfat' })
  },
  async 'leave-enter'(S, r) {
    await L.go(S, r, '/leave'); const p = S.page
    await p.waitForSelector('[data-testid=leave]', { timeout: 15000 })
    await p.click('[data-tab=new]'); await p.waitForSelector('[data-testid=leave-new]', { timeout: 8000 })
    if (S.P.role === 'arfat') { r.arfatNote = (await p.locator('[data-testid=leave-new]').innerText()).replace(/\s+/g, ' ').slice(0, 120); return }
    const opts = await p.$$eval('#lv-who option', (o) => o.map((x) => x.value).filter(Boolean)); const who = R.pick(opts)
    await p.selectOption('#lv-who', who)
    await p.waitForSelector('#lf-reason', { timeout: 8000 })
    const before = await db.collection('leave_requests').count().get().then((x) => x.data().count)
    await p.click('[data-type=casual], [data-type=sick]').catch(() => {})
    const dd = new Date(Date.now() + (40 + Math.floor(R.rnd() * 200)) * 86400000)
    while (![1, 2, 3, 4].includes(dd.getUTCDay())) dd.setUTCDate(dd.getUTCDate() + 1)
    const iso = dd.toISOString().slice(0, 10)
    await p.fill('#lf-from', iso); await p.fill('#lf-to', iso); await p.fill('#lf-reason', 'Entered for the person by HR (sim).')
    await p.click('[data-testid=leave-send]')
    const tFb = Date.now()
    const out = await L.outcomeAfter(S, ['[data-testid=leave-msg]', '[data-testid=leave-errors]'], 25000)
    r.feedbackMs = Date.now() - tFb; if (out.kind !== 'none' && r.feedbackMs > 3000) r.issues.push(`no feedback for ${Math.round(r.feedbackMs / 1000)}s after Send request`)
    r.outcome = out; r.actual = out.kind === 'toast' ? 'sent' : out.kind === 'error' ? 'refused: ' + out.text : 'no message'
    if (out.kind === 'toast') { await L.sleep(800); const after = await db.collection('leave_requests').count().get().then((x) => x.data().count); r.persisted = after > before; if (!r.persisted) { r.mismatch = true; r.issues.push('toast said sent but no new leave_requests doc') } }
    if (out.kind === 'none') r.issues.push('no message after Send request (silent)')
  },
  async 'att-approve'(S, r) {
    const d = await claim('attendance_requests', 'status', 'waiting'); if (!d) { r.skipped = 'no waiting attendance request'; return }
    Object.assign(r, { requestId: d.id, who: d.employeeName })
    await decide(S, r, { path: '/att-requests', ready: '[data-testid=att-queue]', row: '[data-testid=att-queue] tbody tr', name: d.employeeName, act: 'approve', coll: 'attendance_requests', id: d.id, want: 'approved', expectNoButtons: S.P.role === 'arfat' })
  },
  async 'att-reject'(S, r) {
    const d = await claim('attendance_requests', 'status', 'waiting'); if (!d) { r.skipped = 'no waiting attendance request'; return }
    Object.assign(r, { requestId: d.id, who: d.employeeName })
    await decide(S, r, { path: '/att-requests', ready: '[data-testid=att-queue]', row: '[data-testid=att-queue] tbody tr', name: d.employeeName, act: 'reject', coll: 'attendance_requests', id: d.id, want: 'rejected', expectNoButtons: S.P.role === 'arfat' })
  },
  async 'shift-approve'(S, r) {
    const d = await claim('shift_requests', 'status', 'waiting'); if (!d) { r.skipped = 'no waiting shift request'; return }
    Object.assign(r, { requestId: d.id, who: d.employeeName })
    await decide(S, r, { path: '/shift-requests', ready: '[data-testid=sr-list]', row: '[data-testid=sr-list] > *', name: d.employeeName, act: 'approve', coll: 'shift_requests', id: d.id, want: 'approved', noDialog: true, expectNoButtons: S.P.role === 'arfat' })
  },
  async 'shift-reject'(S, r) {
    const d = await claim('shift_requests', 'status', 'waiting'); if (!d) { r.skipped = 'no waiting shift request'; return }
    Object.assign(r, { requestId: d.id, who: d.employeeName })
    await decide(S, r, { path: '/shift-requests', ready: '[data-testid=sr-list]', row: '[data-testid=sr-list] > *', name: d.employeeName, act: 'reject', coll: 'shift_requests', id: d.id, want: 'rejected', noDialog: true, expectNoButtons: S.P.role === 'arfat' })
  },
  async 'overtime'(S, r) {
    await L.go(S, r, '/overtime'); const p = S.page
    const t0 = Date.now()
    await p.waitForFunction(() => { const e = document.querySelector('[data-testid=overtime]'); return e && !/Loading overtime/.test(e.innerText) && e.innerText.length > 40 }, null, { timeout: 60000 }).catch(() => {})
    r.loadMs = Date.now() - t0
    if (r.loadMs > 5000) r.issues.push(`Overtime page needed ${Math.round(r.loadMs / 1000)}s to show anything (2000 employees)`)
    r.text2 = (await p.locator('[data-testid=overtime]').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)
    const btn = p.locator('[data-testid=overtime] button:has-text("Approve")').first()
    if (await btn.count()) {
      await btn.click().catch(() => {}); await p.waitForTimeout(800)
      const dlgOk = p.locator('[data-testid=dialog] button.pri').last()
      if (await dlgOk.count()) { await dlgOk.click().catch(() => {}); const out = await L.outcomeAfter(S, L.ERR_SELS, 6000); r.outcome = out; r.actual = out.kind === 'toast' ? 'done' : 'refused: ' + out.text }
      else r.actual = 'approved inline'
    } else r.actual = 'no Approve button on the page (nothing waiting, or none for this role)'
  },
  async 'loan-new'(S, r) {
    await L.go(S, r, '/loans'); const p = S.page
    await p.waitForSelector('[data-testid=loans]', { timeout: 15000 })
    if (!(await p.locator('[data-testid=new-loan]').count())) { r.actual = 'no New Loan button'; return }
    await p.click('[data-testid=new-loan]')
    await p.waitForSelector('#nl-emp, [data-testid=loan-form]', { timeout: 8000 })
    const txt = (await p.locator('[data-testid=dialog]').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300)
    r.dialogText = txt
    const sel = p.locator('select#nl-emp')
    if (await sel.count()) { const vals = await p.$$eval('select#nl-emp option', (o) => o.map((x) => x.value).filter(Boolean)); await sel.selectOption(R.pick(vals.slice(0, 200))) }
    else { await p.fill('input#nl-emp', 'a').catch(() => {}); await p.waitForTimeout(400); await p.keyboard.press('ArrowDown').catch(() => {}); await p.keyboard.press('Enter').catch(() => {}) }
    await p.fill('#nl-amt', '20000').catch(() => {}); await p.fill('#nl-why', 'Medical expense (sim)').catch(() => {})
    await p.waitForTimeout(500)
    const before = await db.collection('loans').count().get().then((x) => x.data().count)
    await p.click('[data-testid=loan-go]').catch(() => { throw new Error('control missing: loan-go (Save loan)') })
    const out = await L.outcomeAfter(S, L.ERR_SELS, 8000); r.outcome = out; r.actual = out.kind === 'toast' ? 'saved' : out.kind === 'error' ? 'refused: ' + out.text : 'no message'
    if (out.kind === 'toast') { await L.sleep(800); const after = await db.collection('loans').count().get().then((x) => x.data().count); r.persisted = after > before; if (!r.persisted) { r.mismatch = true; r.issues.push('toast said saved but no new loans doc') } }
  },
  async 'advance-decide'(S, r) {
    const d = await claim('advance_requests', 'status', 'pending'); if (!d) { r.skipped = 'no pending advance'; return }
    const act = R.chance(0.7) ? 'approve' : 'reject'
    Object.assign(r, { requestId: d.id, who: d.employeeName, act })
    await decide(S, r, { path: '/advances', ready: '[data-testid=adv-list]', row: `[data-adv="${d.id}"]`, name: d.employeeName, act, coll: 'advance_requests', id: d.id, want: act === 'approve' ? 'approved' : 'rejected', expectNoButtons: false,
      // the decide panel: a card with no wish starts closed (Decide opens it); Decline first opens the note box, the second tap saves it
      noDialog: true,
      preOpen: async (pg) => { const card = pg.locator(`[data-adv="${d.id}"]`); const dec = card.locator('[data-act=decide]'); if (await card.count() && await dec.count() && (await dec.first().getAttribute('aria-expanded')) !== 'true') await dec.first().click(); await pg.waitForTimeout(300); const amt = pg.locator(`[data-testid="dec-amount-${d.id}"]`); if (await amt.count() && !(await amt.inputValue()).trim() && act === 'approve') await amt.fill('3000') },
      afterClick: async (pg) => { if (act !== 'reject') return; const ta = pg.locator(`[data-adv="${d.id}"] textarea`).first(); await ta.waitFor({ timeout: 5000 }); await ta.fill('Not possible this week, please ask again later.'); await pg.locator(`[data-adv="${d.id}"] [data-act=reject]`).first().click() } })
  },
  async 'advance-new'(S, r) {
    await L.go(S, r, '/advances'); const p = S.page
    await p.waitForSelector('[data-testid=advances-staff]', { timeout: 15000 })
    await p.click('[data-testid=new-advance]')
    await p.waitForSelector('#na-amt', { timeout: 6000 })
    const vals = await p.$$eval('select#na-emp option', (o) => o.map((x) => x.value).filter(Boolean)); if (vals.length) await p.selectOption('#na-emp', R.pick(vals.slice(0, 300)))
    await p.fill('#na-amt', String(3000 + Math.floor(R.rnd() * 8) * 1000)); await p.fill('#na-why', 'Family need (sim)').catch(() => {})
    const before = await db.collection('advance_requests').count().get().then((x) => x.data().count)
    await p.click('[data-testid=new-go]')
    const out = await L.outcomeAfter(S, L.ERR_SELS, 8000); r.outcome = out; r.actual = out.kind === 'toast' ? 'saved' : out.kind === 'error' ? 'refused: ' + out.text : 'no message'
    if (out.kind === 'toast') { await L.sleep(800); const after = await db.collection('advance_requests').count().get().then((x) => x.data().count); r.persisted = after > before; if (!r.persisted) { r.mismatch = true; r.issues.push('toast said saved but no new advance_requests doc') } }
  },
  async 'announce'(S, r) {
    await L.go(S, r, '/announcements'); const p = S.page
    await p.waitForSelector('[data-testid=announcements]', { timeout: 15000 })
    if (!(await p.locator('[data-testid=ann-new]').count())) { r.actual = 'no New announcement button'; return }
    await p.click('[data-testid=ann-new]'); await p.waitForSelector('#an-t', { timeout: 6000 })
    const title = 'Sim notice ' + S.P.tag + ' ' + Date.now().toString(36)
    await p.fill('#an-t', title); await p.fill('#an-b', 'Synthetic announcement written by a simulated manager. Please ignore.')
    const before = await db.collection('announcements').count().get().then((x) => x.data().count)
    await p.click('[data-testid=ann-save]')
    const out = await L.outcomeAfter(S, L.ERR_SELS, 8000); r.outcome = out; r.actual = out.kind === 'toast' ? 'posted' : out.kind === 'error' ? 'refused: ' + out.text : 'no message'
    if (out.kind === 'toast') {
      await L.sleep(600); const after = await db.collection('announcements').count().get().then((x) => x.data().count); r.persisted = after > before
      await L.reloadSettle(S, r); r.shownAfterReload = await p.getByText(title).count() > 0
      if (!r.persisted || !r.shownAfterReload) { r.mismatch = true; r.issues.push('announcement not persisted / not shown after reload') }
    }
  },
  async 'correction'(S, r) {
    await L.go(S, r, '/attendance'); const p = S.page
    await p.waitForSelector('[data-testid=attendance]', { timeout: 20000 })
    await p.click('[data-testid=open-corr]'); await p.waitForSelector('[data-testid=corr-form]', { timeout: 8000 })
    r.text2 = (await p.locator('[data-testid=corr-form]').innerText()).replace(/\s+/g, ' ').slice(0, 200)
    await p.keyboard.press('Escape')
  },
  async 'payroll'(S, r) {
    await L.go(S, r, '/payroll'); const p = S.page
    await p.waitForSelector('[data-testid=payroll]', { timeout: 20000 })
    await p.waitForSelector('[data-testid=register], [data-testid=strip]', { timeout: 30000 }).catch(() => {})
    r.text2 = (await p.locator('[data-testid=payroll]').innerText()).replace(/\s+/g, ' ').slice(0, 220)
    const open = p.getByRole('button', { name: /^Open$/ }).first()
    if (await open.count()) { await open.click(); await p.waitForSelector('[data-testid=slip-detail]', { timeout: 15000 }).catch(() => { r.issues.push('payslip dialog did not open') }); r.slipText = (await p.locator('[data-testid=dialog]').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300); await p.keyboard.press('Escape') }
    await p.click('[data-testid=select-approved]').catch(() => {})
    const pay = p.locator('[data-testid=pay-selected]'); r.payLabel = await pay.innerText().catch(() => '')
  },
  async 'mark-paid'(S, r) {
    // pick an approved (unpaid) payslip through the admin SDK, find it in the register, pay it from its dialog
    const d = await claim('payslips', 'status', 'approved'); if (!d) { r.skipped = 'no approved payslip'; return }
    Object.assign(r, { requestId: d.id, who: d.employeeName })
    await L.go(S, r, '/payroll'); const p = S.page
    await p.waitForSelector('[data-testid=register]', { timeout: 40000 }).catch(() => {})
    const q = p.locator('input[type=search], input[placeholder*="earch"]').first()
    if (await q.count()) { await q.fill(d.employeeName); await p.waitForTimeout(700) }
    const row = p.locator('[data-testid=register] tr, [data-testid=register] > *').filter({ hasText: d.employeeName }).first()
    if (!(await row.count())) { r.actual = 'payslip of "' + d.employeeName + '" not found in the register'; r.issues.push(r.actual); return }
    await row.getByRole('button', { name: /open|pay|view/i }).first().click().catch(async () => { await row.click() })
    await p.waitForSelector('[data-testid=slip-detail]', { timeout: 15000 })
    const paid = p.getByRole('button', { name: /mark.*paid|^pay/i }).first()
    if (!(await paid.count())) { r.actual = 'no Mark paid button in the payslip dialog'; return }
    await paid.click(); await p.waitForTimeout(500)
    const conf = p.locator('[data-testid=dialog] button.pri').last(); if (await conf.count() > 1 || (await conf.count() && !(await paid.count()))) await conf.click().catch(() => {})
    const out = await L.outcomeAfter(S, L.ERR_SELS, 9000); r.outcome = out; r.actual = out.kind === 'toast' ? 'done' : out.kind === 'error' ? 'refused: ' + out.text : 'no message'
    const dd = await waitDoc('payslips', d.id, (x) => x.status === 'paid', out.kind === 'toast' ? 5000 : 800); r.persisted = !!dd
    if (out.kind === 'toast' && !dd) { r.mismatch = true; r.issues.push('toast said paid but the payslip is not paid in the emulator') }
  },
  async 'browse'(S, r) {
    const page = R.pick(['/reports', '/employees', '/exits', '/holidays', '/departments', '/policy', '/shift-timings', '/checkins', '/openings', '/candidates', '/interviews', '/onboarding', '/policy-log', '/signup-requests'])
    await L.go(S, r, page, 'redirect-ok'); r.browsed = page
    await S.page.waitForTimeout(800)
  },
}

// ---- worker-role (department manager / team leader): what can they do for their team? ----
const leaderFlows = {
  async 'home'(S, r) { await L.go(S, r, '/home') },
  async 'my-team'(S, r) {
    await L.go(S, r, '/my-team'); const p = S.page
    await p.waitForSelector('.onode, [data-testid=org-chart], .orgvp', { timeout: 15000 }).catch(() => {})
    r.nodes = await p.locator('.onode').count()
    r.teamActions = await p.$$eval('main button, [data-testid=dialog] button', (b) => b.map((x) => x.innerText.trim()).filter(Boolean).slice(0, 12)).catch(() => [])
    const me = p.locator('.onode.me').first(); r.meVisible = (await me.count()) ? await me.evaluate((e) => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight }) : null
    if (r.meVisible === false) r.issues.push('My Team opens with the leader\'s own box off screen')
  },
  async 'team-profile'(S, r) {
    await L.go(S, r, '/my-team'); const p = S.page
    await p.waitForSelector('.onode', { timeout: 15000 }).catch(() => {})
    const node = p.locator('.onode:not(.me)').first()
    if (!(await node.count())) { r.actual = 'no other person on My Team'; return }
    await node.click().catch(() => {}); await p.waitForTimeout(800)
    r.url2 = new URL(p.url()).pathname
    r.profileText = (await p.locator('#content').innerText()).replace(/\s+/g, ' ').slice(0, 200)
  },
  async 'approvals-probe'(S, r) {
    // typed URLs of every approval screen: a leader should be sent Home or shown a plain "owners and managers only" page, never a decision button
    const hits = []
    for (const u of ['/leave', '/overtime', '/shift-requests', '/kiosk-requests', '/payroll', '/policy', '/employees', '/loans']) {
      await S.page.goto(cfg.PORTAL + '/hrm' + u, { waitUntil: 'domcontentloaded' }); await L.settle(S, r)
      const path2 = new URL(S.page.url()).pathname.replace(/^\/hrm/, '')
      const dec = await S.page.locator('[data-act=approve],[data-act=reject]').count()
      hits.push(`${u}->${path2 || '/'}${dec ? ' DECISION BUTTONS ' + dec : ''}`)
      if (dec) r.issues.push('decision buttons visible to a worker-role leader on ' + u)
    }
    r.probe = hits; r.page = 'approvals-probe'
  },
  async 'leave-self'(S, r) { await L.go(S, r, '/leave-self'); r.text2 = (await S.page.locator('#content').innerText()).replace(/\s+/g, ' ').slice(0, 220) },
  async 'att-requests'(S, r) {
    await L.go(S, r, '/att-requests')
    r.hasQueue = await S.page.locator('[data-testid=att-queue]').count(); r.hasForm = await S.page.locator('#ar-day').count()
    if (r.hasQueue) r.issues.push('leader sees the HR approval queue')
  },
  async 'attendance'(S, r) { await L.go(S, r, '/attendance'); r.text2 = (await S.page.locator('#content').innerText()).replace(/\s+/g, ' ').slice(0, 200) },
  async 'announcements'(S, r) { await L.go(S, r, '/announcements'); r.canPost = await S.page.locator('[data-testid=ann-new]').count() },
  async 'notifications'(S, r) { await L.go(S, r, '/notifications') },
  async 'payslips'(S, r) { await L.go(S, r, '/payslips') },
}

const STAFF_MUSTAFA = ['leave-approve', 'leave-reject', 'leave-enter', 'att-approve', 'att-reject', 'shift-approve', 'shift-reject', 'overtime', 'loan-new', 'advance-decide', 'advance-new', 'announce', 'correction', 'payroll', 'mark-paid', 'browse', 'browse']
const STAFF_ARFAT = ['leave-approve', 'leave-enter', 'att-approve', 'shift-approve', 'overtime', 'loan-new', 'advance-decide', 'announce', 'payroll', 'browse', 'browse']

async function runSession(browser, P) {
  const ctx = await L.mkCtx(browser, P)
  const page = await ctx.newPage()
  const S = L.newSession(browser, P, cfg); S.ctx = ctx; S.page = page; S.w = L.VIEWS[P.view].viewport.width
  const rec = { tag: P.tag, role: P.role, empId: P.empId, email: P.email, view: P.view, w: S.w, theme: P.theme, build: A.BUILD, steps: [] }
  L.attach(S, page)
  try {
    if (await L.signIn(S, rec)) {
      const leader = P.role === 'deptManager' || P.role === 'teamLeader'
      const table = leader ? leaderFlows : flows
      const pool = leader ? Object.keys(leaderFlows) : P.role === 'arfat' ? STAFF_ARFAT : STAFF_MUSTAFA
      const k = leader ? 5 : P.role === 'arfat' ? 3 : 4
      const names = ONLY.length ? ONLY : ['home', ...R.shuffle(pool).slice(0, k)]
      for (const nme of [...new Set(names)]) { const fn = table[nme]; await L.step(S, nme, (r) => fn(S, r), { allowDevText: false }) }
    }
  } catch (e) { rec.fatal = String(e && e.message).slice(0, 300) }
  rec.steps = S.steps; rec.ms = Date.now() - S.t0
  await S.ctx.close().catch(() => {})
  return rec
}

;(async () => {
  const by = (g) => R.shuffle(logins.all.filter((x) => x.group === g))
  const plans = []
  const dm = by('deptManager'), tl = by('teamLeader')
  const mus = logins.special.manager[0], arf = logins.special.manager[1]
  const nLead = Math.round(N * 0.42), nMus = Math.round(N * 0.42), nArf = N - nLead - nMus
  for (let i = 0; i < nLead; i++) { const x = (i % 4 === 0 && dm.length ? dm : tl)[Math.floor(i / 2) % (i % 4 === 0 && dm.length ? dm : tl).length]; plans.push({ role: x.group, ...x }) }
  for (let i = 0; i < nMus; i++) plans.push({ role: 'mustafa', ...mus })
  for (let i = 0; i < nArf; i++) plans.push({ role: 'arfat', ...arf })
  const ROLES = A.arg('roles', '').split(',').filter(Boolean)
  const planned = R.shuffle(ROLES.length ? plans.filter((p) => ROLES.includes(p.role)) : plans).map((p, i) => ({ ...p, tag: p.role + '-' + i, view: R.chance(0.6) ? 'phone' : 'desktop', theme: R.chance(0.5) ? 'dark' : 'light' }))
  console.log(`managers.cjs: ${planned.length} sessions (${nLead} leaders, ${nMus} Mustafa, ${nArf} Arfat), conc ${CONC}, build ${A.BUILD}`)
  const done = await L.runPool({ plans: planned, conc: CONC, jsonl: JSONL, runSession, minutes: MINUTES })
  console.log('done', done, '->', JSONL)
  process.exit(0)
})()
