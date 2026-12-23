// tools/sim/part1.cjs: Part 1 flow test for worker-sent advance and loan requests (23 Dec 2026). Real portal in Playwright against the emulators.
//   worker sends an advance and a loan (valid + invalid + empty + already-waiting states), HR decides as Mustafa and as an owner, the worker reloads and sees the answer,
//   every write is read back from the emulator (never live). 360 touch and 1280, light and dark. Shots go to --shots <dir>.
const fs = require('fs'), path = require('path')
const { chromium } = (() => { try { return require('playwright') } catch { return require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright') } })()
const admin = require('firebase-admin')
const { getFirestore } = require('firebase-admin/firestore')
const args = process.argv.slice(2)
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d }
const BASE = 'http://127.0.0.1:5173'
const SHOTS = arg('shots', '/tmp/wrq/shots')
process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080'
const logins = JSON.parse(fs.readFileSync(path.join(__dirname, 'out', 'logins.json'), 'utf8'))
const app = admin.initializeApp({ projectId: 'demo-grvy-sim' })
const db = getFirestore(app)
const results = []
let CUR = ''
const check = (name, ok, detail) => { results.push({ view: CUR, name, ok: !!ok, detail: ok ? undefined : detail }); console.log((ok ? 'PASS ' : 'FAIL ') + CUR + ' | ' + name + (ok ? '' : ' | ' + JSON.stringify(detail).slice(0, 300))) }
const VIEWS = { phone: { viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }, desktop: { viewport: { width: 1280, height: 800 } } }

async function login(browser, view, theme, rec) {
  const ctx = await browser.newContext({ ...VIEWS[view], colorScheme: theme, locale: 'en-US' })
  ctx.setDefaultTimeout(15000)
  const page = await ctx.newPage()
  const S = { ctx, page, errs: [], rec }
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/Failed to load resource|\[vite\]/.test(t)) S.errs.push(t.slice(0, 200)) })
  page.on('pageerror', (e) => S.errs.push('pageerror ' + String(e.message).slice(0, 200)))
  if (theme === 'dark') await ctx.addInitScript(() => { try { localStorage.setItem('groovy-theme', 'dark') } catch (e) {} })
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
  await page.fill('#email', rec.email); await page.fill('#password', rec.password)
  await Promise.all([page.waitForURL('**/hrm/**', { timeout: 30000 }), page.click('#go')])
  await page.waitForSelector('[data-testid=home-greeting]', { timeout: 30000 })
  if (theme === 'dark') {
    await page.waitForTimeout(300)
    check('dark theme on', (await page.getAttribute('html', 'data-theme')) === 'dark', await page.getAttribute('html', 'data-theme'))
  }
  return S
}
const go = async (S, p) => { await S.page.goto(BASE + '/hrm' + p, { waitUntil: 'domcontentloaded' }); await S.page.waitForTimeout(1500) }
const shot = async (S, name) => { await S.page.screenshot({ path: path.join(SHOTS, `${name}-${CUR}.png`), fullPage: true }) }
const text = (S) => S.page.evaluate(() => document.body.innerText)
const overflow = (S) => S.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
const mine = async (coll, empId) => (await db.collection(coll).where('employeeId', '==', empId).get()).docs.map((d) => ({ id: d.id, ...d.data() }))

async function pickWorkers() {
  const advHave = new Set((await db.collection('advance_requests').get()).docs.map((d) => d.data().employeeId))
  const loanHave = new Set((await db.collection('loan_requests').get()).docs.map((d) => d.data().employeeId))
  const loansHave = new Set((await db.collection('loans').get()).docs.map((d) => d.data().employeeId))
  const ws = logins.all.filter((x) => x.group === 'worker' && !advHave.has(x.empId) && !loanHave.has(x.empId) && !loansHave.has(x.empId))
  return ws
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true })
  const browser = await chromium.launch()
  const pool = await pickWorkers()
  const mustafa = logins.all.find((x) => x.email === 'mustafa@groovy.op')
  const owner = logins.all.find((x) => x.email === 'afnan@groovy.op')
  const combos = [['phone', 'light'], ['phone', 'dark'], ['desktop', 'light'], ['desktop', 'dark']]
  let wi = 0
  for (const [view, theme] of combos) {
    CUR = `${view}-${theme}`
    const A = pool[wi++], B = pool[wi++] // A: advance approved + loan approved by owner; B: advance declined + loan declined by Mustafa
    // ---------- worker A: advances
    let W = await login(browser, view, theme, A)
    await go(W, '/advances')
    let t = await text(W)
    check('advances: empty state + three steps + 2 to 3 working days', /Nothing sent yet/.test(t) && /HR decides the amount/.test(t) && /2 to 3 working days/.test(t), t.slice(0, 300))
    check('advances: no limit/names/rules wording', !/limit|Mustafa|Afnan|Ammar|rules update|new rules|\u2014/i.test(t), t.match(/.{0,40}(limit|Mustafa|Afnan|Ammar|rules update|new rules|\u2014).{0,40}/i))
    await shot(W, '01-adv-empty')
    await W.page.fill('#adv-why', 'abc'); await W.page.fill('#adv-amt', '5k'); await W.page.click('[data-testid=adv-send]'); await W.page.waitForTimeout(600)
    t = await text(W)
    check('advances: invalid form shows reason error and writes nothing', /at least 5 characters/.test(t) && (await mine('advance_requests', A.empId)).length === 0, t.slice(0, 200))
    await W.page.fill('#adv-why', 'School fees this month'); await W.page.click('[data-testid=adv-send]'); await W.page.waitForTimeout(600)
    check('advances: bad wish told in place', /Use whole rupees/.test(await text(W)))
    await shot(W, '02-adv-invalid')
    await W.page.fill('#adv-amt', '5,000')
    const t0 = Date.now(); await W.page.click('[data-testid=adv-send]'); await W.page.waitForSelector('[data-testid=adv-sent]'); const ms = Date.now() - t0
    check('advances: send under 2 s', ms < 2000, ms)
    let docs = await mine('advance_requests', A.empId)
    check('advances: one pending doc, exactly the 9 keys, amount 0, plan 1, wish 5000', docs.length === 1 && docs[0].status === 'pending' && docs[0].amount === 0 && docs[0].monthDeductionPlan === 1 && docs[0].wishAmount === 5000 && Object.keys(docs[0]).length === 10 /* id + 9 */, docs)
    t = await text(W)
    check('advances: Sent card shown', /Asked for Rs 5,000/.test(t) && /Sent just now/.test(t) && /Request sent to HR/.test(t), t.slice(-400))
    await shot(W, '03-adv-sent')
    await W.page.reload({ waitUntil: 'domcontentloaded' }); await W.page.waitForTimeout(1500)
    t = await text(W)
    check('advances: after reload With HR', /With HR/.test(t) && /HR has not answered yet/.test(t), t.slice(-300))
    await shot(W, '04-adv-withhr')
    await W.page.fill('#adv-why', 'Medicine for my mother'); await W.page.click('[data-testid=adv-send]'); await W.page.waitForSelector('[data-testid=adv-sent]')
    await W.page.reload({ waitUntil: 'domcontentloaded' }); await W.page.waitForTimeout(1500)
    t = await text(W)
    check('advances: second request with no wish = No amount given; already-waiting line', /No amount given/.test(t) && /already have a request with HR/.test(t))
    await shot(W, '05-adv-two')
    check('advances: no overflow', !(await overflow(W)))
    // ---------- worker A: loans
    await go(W, '/loans')
    await W.page.click('[data-testid=tab-ask]'); await W.page.waitForTimeout(500)
    t = await text(W)
    check('loans: ask tab form, steps, no limit/offer words', !!(await W.page.$('[data-testid=loan-apply]')) && /HR decides the amount and the number of months/.test(t) && !/You can ask for|Pay it back over|grade|limit|eligib/i.test(t), t.slice(0, 300))
    await shot(W, '06-loan-ask')
    await W.page.fill('#ls-why', 'Roof repair at home'); await W.page.fill('#ls-amt', '40,000')
    await W.page.click('[data-testid=loan-send]'); await W.page.waitForSelector('[data-testid=loan-pending]')
    docs = await mine('loan_requests', A.empId)
    check('loans: one pending doc, exactly 7 keys, id = emp_requestedAt', docs.length === 1 && docs[0].id === `${A.empId}_${docs[0].requestedAt}` && docs[0].wishAmount === 40000 && docs[0].status === 'pending' && Object.keys(docs[0]).length === 8, docs)
    check('loans: nothing landed in loans', (await mine('loans', A.empId)).length === 0)
    await shot(W, '07-loan-sent')
    await W.page.reload({ waitUntil: 'domcontentloaded' }); await W.page.waitForTimeout(1500)
    await W.page.click('[data-testid=tab-ask]'); await W.page.waitForTimeout(400)
    t = await text(W)
    check('loans: after reload form closed, With HR', !!(await W.page.$('[data-testid=loan-pending]')) && /With HR/.test(t) && /Asked for Rs 40,000/.test(t))
    await shot(W, '08-loan-pending')
    check('loans: no overflow', !(await overflow(W)))
    check('worker: no console errors', W.errs.length === 0, W.errs)
    await W.ctx.close()
    // ---------- worker B: advance + loan to be declined by Mustafa
    W = await login(browser, view, theme, B)
    await go(W, '/advances'); await W.page.fill('#adv-why', 'Wedding in the family'); await W.page.fill('#adv-amt', '8000'); await W.page.click('[data-testid=adv-send]'); await W.page.waitForSelector('[data-testid=adv-sent]')
    await go(W, '/loans'); await W.page.click('[data-testid=tab-ask]'); await W.page.fill('#ls-why', 'Medical costs'); await W.page.fill('#ls-amt', '20000'); await W.page.click('[data-testid=loan-send]'); await W.page.waitForSelector('[data-testid=loan-pending]')
    await W.ctx.close()

    // ---------- Mustafa: advance decisions
    let M = await login(browser, view, theme, mustafa)
    await go(M, '/advances')
    const aDoc = (await mine('advance_requests', A.empId)).find((d) => d.wishAmount === 5000)
    const bDoc = (await mine('advance_requests', B.empId))[0]
    const cardA = `[data-adv="${aDoc.id}"]`, cardB = `[data-adv="${bDoc.id}"]`
    t = await M.page.innerText(cardA)
    check('HR advances: pending card shows the wish', /Asked for \(a wish\)/.test(t) && /Rs 5,000/.test(t), t)
    check('HR advances: amount prefilled with the wish', (await M.page.inputValue(`[data-testid=dec-amount-${aDoc.id}]`)) === '5000')
    await shot(M, '09-hr-advance-queue')
    await M.page.fill(`[data-testid=dec-amount-${aDoc.id}]`, '4,000'); await M.page.click(`${cardA} [data-plan="2"]`)
    check('HR advances: each month preview', /Rs 2,000 for 2 months/.test(await M.page.innerText(`${cardA} [data-testid=dec-preview]`)))
    await M.page.fill(`[data-testid=dec-note-${aDoc.id}]`, 'Approved a little less.')
    await shot(M, '10-hr-advance-decide')
    const empBefore = (await db.collection('employees').doc(A.empId).get()).data().advanceBalance || 0
    await M.page.click(`${cardA} [data-act=approve]`); await M.page.waitForTimeout(1800)
    let d1 = (await db.collection('advance_requests').doc(aDoc.id).get()).data()
    check('HR advances: approved doc has amount 4000, remaining 4000, plan 2, note, wish kept', d1.status === 'approved' && d1.amount === 4000 && d1.remainingBalance === 4000 && d1.monthDeductionPlan === 2 && d1.hrNote === 'Approved a little less.' && d1.wishAmount === 5000, d1)
    check('HR advances: employee advanceBalance moved by the decided amount', ((await db.collection('employees').doc(A.empId).get()).data().advanceBalance || 0) === empBefore + 4000)
    // decline B: needs a note
    await M.page.click(`${cardB} [data-act=reject]`); await M.page.waitForTimeout(300)
    await M.page.click(`${cardB} [data-act=reject]`); await M.page.waitForTimeout(400)
    check('HR advances: decline without a note is refused', /note is needed/i.test(await M.page.innerText(cardB)) && (await db.collection('advance_requests').doc(bDoc.id).get()).data().status === 'pending')
    await shot(M, '11-hr-advance-decline-needs-note')
    await M.page.fill(`[data-testid=dec-note-${bDoc.id}]`, 'Please ask again after the 5th.'); await M.page.click(`${cardB} [data-act=reject]`); await M.page.waitForTimeout(1800)
    d1 = (await db.collection('advance_requests').doc(bDoc.id).get()).data()
    check('HR advances: declined with the note', d1.status === 'rejected' && d1.rejectionReason === 'Please ask again after the 5th.', d1)
    // Mustafa: loans, decline B
    await go(M, '/loans')
    t = await M.page.innerText('[data-testid=wish-strip]').catch(() => '')
    check('HR loans: Requests from workers strip with both wishes', /Requests from workers/.test(t) && /Rs 40,000/.test(t) && /Rs 20,000/.test(t), t)
    await shot(M, '12-hr-loans-strip')
    const lB = (await mine('loan_requests', B.empId))[0], lA = (await mine('loan_requests', A.empId))[0]
    await M.page.click(`[data-wish="${lB.id}"] [data-act=decide]`); await M.page.waitForSelector('[data-testid=decide-form]')
    await shot(M, '13-hr-loan-decide-dialog')
    await M.page.click('[data-testid=decide-decline]'); await M.page.waitForTimeout(300)
    await M.page.click('[data-testid=decide-decline]'); await M.page.waitForTimeout(400)
    check('HR loans: decline without a note is refused', /note is needed/i.test(await M.page.innerText('[data-testid=dlg-error]').catch(() => '')) && (await db.collection('loan_requests').doc(lB.id).get()).data().status === 'pending')
    await shot(M, '14-hr-loan-decline-needs-note')
    await M.page.fill('[data-testid=decide-note]', 'Please ask again after your current loan is cleared.'); await M.page.click('[data-testid=decide-decline]'); await M.page.waitForTimeout(1800)
    let l1 = (await db.collection('loan_requests').doc(lB.id).get()).data()
    check('HR loans: declined by Mustafa with the note, only decision keys added', l1.status === 'declined' && l1.decidedBy === 'mustafa' && l1.decisionNote.startsWith('Please ask again') && !('approvedAmount' in l1), l1)
    check('HR: no console errors (Mustafa)', M.errs.length === 0, M.errs)
    check('HR: no overflow', !(await overflow(M)))
    await M.ctx.close()
    // ---------- owner approves A's loan
    const O = await login(browser, view, theme, owner)
    await go(O, '/loans')
    await O.page.click(`[data-wish="${lA.id}"] [data-act=decide]`); await O.page.waitForSelector('[data-testid=decide-form]')
    await O.page.fill('[data-testid=decide-amount]', '25000'); await O.page.click('[data-m="6"]'); await O.page.waitForTimeout(500)
    const ov = await O.page.$('[data-testid=decide-override]')
    if (ov) await ov.fill('Owner agreed in person')
    await O.page.fill('[data-testid=decide-note]', 'Approved for 6 months. The first cut is in January.')
    check('HR loans: staff-only grade line shown to HR', /Staff only: grade/.test(await O.page.innerText('[data-testid=decide-preview]').catch(() => '')))
    await shot(O, '15-hr-loan-decide-filled')
    const loansBefore = (await db.collection('loans').where('employeeId', '==', A.empId).get()).size
    await O.page.click('[data-testid=decide-go]'); await O.page.waitForTimeout(2500)
    l1 = (await db.collection('loan_requests').doc(lA.id).get()).data()
    check('HR loans: owner approval marks the request with amount and months', l1.status === 'approved' && l1.approvedAmount === 25000 && l1.approvedMonths === 6 && l1.decidedBy === 'afnan', l1)
    const loansAfter = (await db.collection('loans').where('employeeId', '==', A.empId).get())
    check('HR loans: the loan itself was made (active, 25000)', loansAfter.size === loansBefore + 1 && loansAfter.docs.some((d) => d.data().principal === 25000 && d.data().status === 'active'), loansAfter.docs.map((d) => d.data().status))
    check('owner: no console errors', O.errs.length === 0, O.errs)
    await O.ctx.close()
    // ---------- workers see the answers after a reload
    W = await login(browser, view, theme, A)
    await go(W, '/advances'); t = await text(W)
    check('worker A advances: Approved Rs 4,000, Rs 2,000 a month for 2 months, note from HR', /Rs 4,000 approved/.test(t) && /Rs 2,000 a month for 2 months/.test(t) && /Approved a little less\./.test(t), t.slice(-500))
    await shot(W, '16-adv-approved')
    await go(W, '/loans'); t = await text(W)
    check('worker A loans: Rs 25,000 approved', /Rs 25,000 approved/.test(t) || /Loan running/.test(t), t.slice(0, 500))
    await shot(W, '17-loan-approved')
    await W.page.click('[data-testid=tab-ask]'); await W.page.waitForTimeout(500)
    t = await text(W)
    check('worker A loans: running loan line, form still open', /You have a loan running/.test(t) && !!(await W.page.$('[data-testid=loan-apply]')), t.slice(0, 300))
    await shot(W, '18-loan-running-ask')
    await W.ctx.close()
    W = await login(browser, view, theme, B)
    await go(W, '/advances'); t = await text(W)
    check('worker B advances: Not approved with the note', /Not approved/.test(t) && /Please ask again after the 5th\./.test(t))
    await shot(W, '19-adv-declined')
    await go(W, '/loans'); await W.page.click('[data-testid=tab-ask]'); await W.page.waitForTimeout(500); t = await text(W)
    check('worker B loans: Not approved with the note, form open again', /Not approved/.test(t) && /current loan is cleared/.test(t) && !!(await W.page.$('[data-testid=loan-apply]')))
    await shot(W, '20-loan-declined')
    check('worker B: no console errors', W.errs.length === 0, W.errs)
    await W.ctx.close()
  }
  await browser.close()
  const fails = results.filter((r) => !r.ok)
  fs.writeFileSync(path.join(__dirname, 'out', 'part1-results.json'), JSON.stringify({ total: results.length, failed: fails.length, results }, null, 1))
  console.log(`\nPART 1: ${results.length - fails.length}/${results.length} passed`)
  process.exit(0)
})().catch((e) => { console.error('FATAL', e); process.exit(1) })
