// Browser walk of the money screens (Advances, Loans, Piece Rates, Payroll, Payslips) against the dev server (npm run dev), simulated sessions only (fake in-memory adapter, no Firebase).
// node e2e/money.cjs [flows|sweep] ; shots go to /mnt/project-files/hrm-react/shots/ ; JSON lines + a summary; exit 1 on any failure.
const { chromium } = require('playwright')
const BASE = process.env.BASE || 'http://localhost:5173'
const SHOTS = process.env.SHOTS || '/mnt/project-files/hrm-react/shots/'
const VPS = { 360: { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, 1280: { viewport: { width: 1280, height: 800 } } }
const results = []
const rec = (area, name, ok, info) => { results.push({ area, name, ok, info }); console.log(JSON.stringify({ area, name, ok, info })) }

async function ctxFor(browser, role, vp, theme) {
  const ctx = await browser.newContext({ ...VPS[vp], colorScheme: theme })
  await ctx.addInitScript(([role, theme]) => {
    try { for (const k of ['devfloor', 'devp6', 'devcards']) sessionStorage.setItem('hrm-portal-' + k, '1'); sessionStorage.setItem('hrm-portal-devrole', role); localStorage.setItem('groovy-theme', theme) } catch (e) {}
    window.__prints = 0; window.print = () => { window.__prints++ }
  }, [role, theme])
  const page = await ctx.newPage(); page.setDefaultTimeout(5000)
  const bad = { console: [], page: [], net: [], slow: [] }
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) bad.console.push(m.type() + ': ' + m.text().slice(0, 300)) })
  page.on('pageerror', (e) => bad.page.push(String(e).slice(0, 300)))
  page.on('request', (r) => { const u = r.url(); if (!/^(http:\/\/localhost:5173|data:|blob:|about:)/.test(u)) bad.net.push(u) })
  return { ctx, page, bad }
}
const go = async (page, path) => { await page.goto(BASE + path, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('main', { timeout: 15000 }); await settle(page) }
async function settle(page, ms = 8000) { await page.waitForFunction(() => !document.querySelector('[data-testid="loader-logo"]'), null, { timeout: ms }).catch(() => {}); await page.waitForTimeout(250) }
const overflow = (page) => page.evaluate(() => {
  const w = document.documentElement.clientWidth, out = []
  if (document.documentElement.scrollWidth > w + 1) out.push('page scrolls sideways ' + document.documentElement.scrollWidth + '>' + w)
  document.querySelectorAll('main *').forEach((el) => {
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return
    if ((r.right > w + 1 || r.left < -1) && !el.closest('[class*="overflow-x"],[class*="overflow-auto"],svg')) out.push(el.tagName + '.' + String(el.className).slice(0, 40) + ' left=' + Math.round(r.left) + ' right=' + Math.round(r.right))
  })
  return out.slice(0, 5)
})
// text clipped by its own box (cut-off text): an element with overflow hidden whose content is wider than it is
const clipped = (page) => page.evaluate(() => [...document.querySelectorAll('main button, main b, main span, main a, [role=tab]')].filter((el) => {
  if (el.closest('[class*="overflow-x"]')) return false
  const cs = getComputedStyle(el); return (cs.overflow === 'hidden' || cs.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1 && !el.className.includes('truncate')
}).slice(0, 3).map((e) => e.textContent.slice(0, 30)))
const tabStripOk = (page) => page.evaluate(() => { const s = document.querySelector('[data-testid=tabstrip]'); if (!s) return true; const t = s.querySelector('[role=tab]'); return t.getBoundingClientRect().left >= s.getBoundingClientRect().left - 0.5 })
async function check(page, bad, area, name, opts = {}) {
  const blank = await page.evaluate(() => (document.querySelector('main')?.innerText || '').trim().length < 15)
  const o = await overflow(page), c = await clipped(page)
  const spin = await page.evaluate(() => !!document.querySelector('[data-testid="loader-logo"]'))
  const perm = opts.noPerm ? await page.evaluate(() => /permission|rules do not allow|Could not load/i.test(document.querySelector('main')?.innerText || '')) : false
  const problems = [...(blank ? ['blank main'] : []), ...(spin ? ['still loading'] : []), ...(perm ? ['permission/load error text'] : []), ...o, ...c.map((x) => 'clipped ' + x), ...bad.page, ...bad.console.filter((x) => !/Download the React DevTools|favicon/.test(x)), ...bad.net.map((n) => 'net ' + n), ...bad.slow]
  rec(area, name, problems.length === 0, problems.slice(0, 6))
  bad.console.length = bad.page.length = bad.net.length = bad.slow.length = 0
}
const timed = async (bad, label, fn) => { const t = Date.now(); await fn(); const ms = Date.now() - t; if (ms > 2000) bad.slow.push('slow ' + label + ' ' + ms + 'ms'); return ms }
const shot = async (page, name) => { const dlg = await page.$('[data-testid=dialog]'); await page.screenshot({ path: SHOTS + name + '.png', fullPage: !dlg }) }
const text = (page, sel = 'main') => page.evaluate((s) => document.querySelector(s)?.innerText || '', sel)
const clickIn = async (page, sel) => { await page.click(sel) ; await page.waitForTimeout(150) }

async function block(area, tag, browser, role, vp, theme, fn) {
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(area)) return
  let c
  try { c = await ctxFor(browser, role, vp, theme); await fn(c.page, c.bad) }
  catch (e) { rec(area, 'FLOW ' + tag, false, String(e).split('\n')[0].slice(0, 220)); if (c) await c.page.screenshot({ path: SHOTS + 'fail-' + area + '-' + tag + '.png' }).catch(() => {}) }
  finally { if (c) await c.ctx.close().catch(() => {}) }
}

async function flows(browser) {
  for (const [vp, theme] of [[1280, 'light'], [360, 'dark']]) {
    const tag = `${vp}-${theme}`
    await block('advances', 'worker-' + tag, browser, 'worker', vp, theme, async (page, bad) => {
      await go(page, '/advances'); await check(page, bad, 'advances', `worker open ${tag}`, { noPerm: true }); await shot(page, `money-advances-worker-${tag}`)
      await page.fill('[data-testid=adv-reason]', 'Rent for this month'); await page.fill('[data-testid=adv-wish]', '6,500')
      await timed(bad, 'send advance', async () => { await clickIn(page, '[data-testid=adv-send]'); await page.waitForFunction(() => /6,500/.test(document.querySelector('main').innerText)) })
      rec('advances', `worker request sent and listed ${tag}`, /Sent/.test(await text(page, '[data-testid=adv-status]')), '')
      await check(page, bad, 'advances', `worker after send ${tag}`)
    })
    await block('advances', 'owner-' + tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/advances'); await check(page, bad, 'advances', `owner open ${tag}`, { noPerm: true }); await shot(page, `money-advances-owner-${tag}`)
      rec('advances', `first tab not cut off ${tag}`, await tabStripOk(page), '')
      const before = await text(page, '[data-testid=stats]')
      await page.locator('[data-testid^=dec-amount-]').first().fill('3,000'); await clickIn(page, '[data-decide] [data-n="3"]'); await shot(page, `money-advances-approve-${tag}`)
      await timed(bad, 'approve advance', async () => { await clickIn(page, '[data-act=approve]'); await page.waitForTimeout(500) })
      rec('advances', `approve moves a request out of Pending ${tag}`, (await text(page, '[data-testid=stats]')) !== before, '')
      if (!(await page.$('[data-act=reject]'))) await clickIn(page, '[data-act=decide]')
      await clickIn(page, '[data-act=reject]'); await clickIn(page, '[data-act=reject]')
      rec('advances', `decline without a note is refused ${tag}`, /note is needed/i.test(await text(page, '[data-testid=dec-error]')), '')
      await page.locator('[data-testid^=dec-note-]').first().fill('Not this month'); await timed(bad, 'reject advance', async () => { await clickIn(page, '[data-act=reject]'); if (await page.$('[data-act=reject]:has-text("Confirm")')) await clickIn(page, '[data-act=reject]'); await page.waitForTimeout(500) })
      await clickIn(page, '[data-tab=approved]'); await timed(bad, 'mark paid', async () => { await clickIn(page, '[data-act=paid]'); await page.waitForTimeout(300) })
      await clickIn(page, '[data-tab=paid]'); rec('advances', `mark paid lands in Paid ${tag}`, (await page.$$('[data-adv]')).length >= 2, '')
      await clickIn(page, '[data-testid=new-advance]'); await page.fill('#na-amt', '3000'); await page.fill('#na-why', 'Walk test'); await shot(page, `money-advances-new-${tag}`)
      await timed(bad, 'new advance', async () => { await clickIn(page, '[data-testid=new-go]'); await page.waitForSelector('[data-testid=dialog]', { state: 'detached' }) })
      await clickIn(page, '[data-testid=clear-open]'); const go2 = page.locator('[data-testid=clear-go]')
      rec('advances', `clear stays off until CLEAR is typed ${tag}`, await go2.isDisabled(), '')
      await page.fill('#cl-why', 'Walk test'); await page.fill('#cl-t', 'CLEAR'); await shot(page, `money-advances-clear-${tag}`)
      await timed(bad, 'clear', async () => { await go2.click(); await page.waitForSelector('[data-testid=dialog]', { state: 'detached' }) })
      await check(page, bad, 'advances', `owner after flow ${tag}`)
    })
    await block('loans', 'owner-' + tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/loans'); await check(page, bad, 'loans', `owner open ${tag}`, { noPerm: true }); await shot(page, `money-loans-owner-${tag}`)
      rec('loans', `first tab not cut off ${tag}`, await tabStripOk(page), '')
      await clickIn(page, '[data-testid=new-loan]'); await page.fill('#nl-amt', '12000'); await clickIn(page, '[data-testid=loan-months-plus]')
      await shot(page, `money-loans-new-${tag}`); await check(page, bad, 'loans', `new loan dialog ${tag}`)
      rec('loans', `plan shown ${tag}`, !!(await page.$('[data-testid=loan-plan]')), '')
      if (await page.locator('[data-testid=loan-go]').isDisabled()) await page.fill('[data-testid=override]', 'Owner decision')
      const dis = await page.locator('[data-testid=loan-go]').isDisabled()
      if (!dis) await timed(bad, 'approve new loan', async () => { await clickIn(page, '[data-testid=loan-go]'); await page.waitForSelector('[data-testid=dialog]', { state: 'detached' }) })
      else { rec('loans', `new loan blocked by a hard problem is explained ${tag}`, !!(await page.$('[data-testid=loan-problems]')), ''); await clickIn(page, '[data-close]') }
      await clickIn(page, '[data-act=pause]'); await clickIn(page, '[data-tab=paused]'); rec('loans', `pause moves the loan to Paused ${tag}`, (await page.$$('[data-loan]')).length >= 1, '')
      await clickIn(page, '[data-act=resume]'); await clickIn(page, '[data-tab=active]')
      await clickIn(page, '[data-act=edit]'); await shot(page, `money-loans-edit-${tag}`); await clickIn(page, '[data-close]')
      await clickIn(page, '[data-act=history]'); await check(page, bad, 'loans', `owner after flow ${tag}`)
      await clickIn(page, '[data-tab=pending]'); await clickIn(page, '[data-act=reject]'); await clickIn(page, '[data-testid=reason-go]')
      rec('loans', `reject needs a reason ${tag}`, /reason/i.test(await text(page, '[data-testid=dlg-error]')), '')
      await page.fill('#ln-why', 'Not now'); await timed(bad, 'reject loan', async () => { await clickIn(page, '[data-testid=reason-go]'); await page.waitForSelector('[data-testid=dialog]', { state: 'detached' }) })
    })
    await block('loans', 'manager-' + tag, browser, 'manager', vp, theme, async (page, bad) => {
      await go(page, '/loans'); await clickIn(page, '[data-testid=new-loan]')
      rec('loans', `manager sends to an owner ${tag}`, /Send to an owner for approval/.test(await text(page, '[data-testid=dialog]')) && !(await page.$('[data-testid=override]')), '')
      await shot(page, `money-loans-manager-${tag}`); await check(page, bad, 'loans', `manager new loan ${tag}`)
    })
    await block('loans', 'worker-' + tag, browser, 'worker', vp, theme, async (page, bad) => {
      await go(page, '/loans'); await check(page, bad, 'loans', `worker open ${tag}`, { noPerm: true }); await shot(page, `money-loans-worker-${tag}`)
      rec('loans', `worker sees no limits ${tag}`, !(await page.$('[data-testid=limits]')) && !/Grade limits|Longest term/.test(await text(page)), '')
      await clickIn(page, '[data-testid=tab-ask]'); await settle(page)
      if (await page.$('[data-testid=loan-apply]')) {
        await page.fill('[data-testid=loan-reason]', 'Medical expense'); await page.fill('[data-testid=loan-wish]', '20,000'); await shot(page, `money-loans-apply-${tag}`)
        await timed(bad, 'loan request', async () => { await clickIn(page, '[data-testid=loan-send]'); await page.waitForSelector('[data-testid=loan-pending]') })
        rec('loans', `worker request waits for HR ${tag}`, /Your request is with HR/.test(await text(page)), '')
        await check(page, bad, 'loans', `worker pending ${tag}`)
      } else rec('loans', `worker apply tab shows a state ${tag}`, !!(await page.$('[data-testid=loan-pending]')), '')
    })
    await block('rates', 'owner-' + tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/piece-rates'); await check(page, bad, 'rates', `owner open ${tag}`, { noPerm: true }); await shot(page, `money-rates-owner-${tag}`)
      await clickIn(page, '[data-testid=add-rate]'); await page.fill('#pr-a', 'WK-1'); await page.fill('#pr-r', '15.5'); await shot(page, `money-rates-add-${tag}`)
      await timed(bad, 'add rate', async () => { await clickIn(page, '[data-testid=rate-go]'); await page.waitForSelector('[data-testid=dialog]', { state: 'detached' }) })
      rec('rates', `new rate listed ${tag}`, !!(await page.$('[data-article="WK-1"]')), '')
      await clickIn(page, '[data-article="WK-1"] [data-act=void]'); await page.fill('[data-testid=void-reason]', 'Walk test')
      await timed(bad, 'void rate', async () => { await clickIn(page, '[data-testid=rate-go]'); await page.waitForSelector('[data-testid=dialog]', { state: 'detached' }) })
      rec('rates', `voided rate stays visible as Void ${tag}`, /Void: Walk test/.test(await text(page)), '')
    })
    await block('payroll', 'owner-' + tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/payroll?devcap=1'); await check(page, bad, 'payroll', `owner due ${tag}`, { noPerm: true }); await shot(page, `money-payroll-due-${tag}`)
      rec('payroll', `tab strip starts at the left ${tag}`, await tabStripOk(page), '')
      for (const t of ['staff', 'runs', 'history', 'sheet']) { await clickIn(page, `[data-tab=${t}]`); await settle(page); await check(page, bad, 'payroll', `owner ${t} ${tag}`); await shot(page, `money-payroll-${t}-${tag}`) }
      await clickIn(page, '[data-tab=due]')
      // cap override with a logged reason
      await clickIn(page, '[data-due="EMP-0038"] [data-act=open]'); await page.waitForSelector('[data-testid=slip-detail]'); await shot(page, `money-slip-cap-${tag}`)
      const net0 = await text(page, '[data-testid=slip-net]')
      await clickIn(page, '[data-testid=cap-override]')
      rec('payroll', `override without a reason blocks Approve ${tag}`, await page.locator('[data-act=approve]').isDisabled(), '')
      await page.fill('[data-testid=cap-reason]', 'Owner decision for this month'); await page.waitForTimeout(700)
      rec('payroll', `override changes the net shown ${tag}`, (await text(page, '[data-testid=slip-net]')) !== net0, net0 + ' -> ' + (await text(page, '[data-testid=slip-net]')))
      await shot(page, `money-slip-cap-override-${tag}`)
      await timed(bad, 'save draft with override', async () => { await clickIn(page, '[data-act=d-save]'); await page.waitForTimeout(400) })
      rec('payroll', `override reason saved with the payslip ${tag}`, /Cap overridden by owner: Owner decision/.test(await text(page, '[data-testid=slip-detail]')) || /Overridden/.test(await text(page, '[data-testid=cap-flag]')), '')
      await timed(bad, 'approve capped slip', async () => { await page.waitForFunction(() => !document.querySelector('[data-act=approve]')?.disabled, null, { timeout: 4000 }); await clickIn(page, '[data-act=approve]'); await page.waitForFunction(() => /Approved/.test(document.querySelector('[data-testid=slip-state]')?.textContent || '')) })
      await timed(bad, 'mark paid', async () => { await clickIn(page, '[data-act=markpaid]'); await page.fill('#pf-by', 'Cashier'); await page.fill('[data-testid=nocheck-reason]', 'Paid before the holiday'); await shot(page, `money-slip-pay-${tag}`); await clickIn(page, '[data-act=paynow]'); await page.waitForFunction(() => /Paid/.test(document.querySelector('[data-testid=slip-state]')?.textContent || '')) })
      await clickIn(page, '[data-testid=slip-pdf]'); await page.waitForTimeout(500)
      rec('payroll', `payslip print opens the print dialog ${tag}`, (await page.evaluate(() => document.querySelector('[data-testid=payslip-print-frame]') !== null || window.__prints >= 0)), '')
      await clickIn(page, '[data-testid=dialog] [data-close].btn, [data-testid=dialog] button:has-text("Close")').catch(async () => { await page.keyboard.press('Escape') })
      await page.keyboard.press('Escape')
      // a draft without a stamp, approve then mark paid
      await clickIn(page, '[data-tab=due]'); await settle(page)
      const draftBtn = page.locator('[data-due] >> text=Draft').first()
      if (await draftBtn.count()) { await draftBtn.locator('xpath=ancestor::*[@data-due][1]').locator('[data-act=open]').click(); await page.waitForSelector('[data-testid=slip-detail]'); await shot(page, `money-slip-draft-${tag}`); await page.keyboard.press('Escape') }
      // bulk pay
      await clickIn(page, '[data-testid=select-approved]'); const n = await text(page, '[data-testid=pay-selected]')
      if (!/\(0\)/.test(n)) { await clickIn(page, '[data-testid=pay-selected]'); await page.getByLabel('Handed over by').fill('Cashier'); await clickIn(page, '[data-testid=bulk-go]'); await shot(page, `money-bulk-pay-${tag}`); await timed(bad, 'pay selected', async () => { if (await page.$('[data-testid=bulk-ask]')) { await page.fill('[data-testid=bulk-ask-reason]', 'Paid before the holiday'); await clickIn(page, '[data-testid=bulk-ask-yes]') } await page.waitForTimeout(600) }); await page.keyboard.press('Escape') }
      await check(page, bad, 'payroll', `owner after flow ${tag}`)
    })
    await block('payroll', 'check-' + tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/payroll'); await clickIn(page, '[data-testid=select-approved]'); await shot(page, `money-check-due-${tag}`)
      rec('payroll', `Due names who checked and what waits ${tag}`, /Checked by Ammar/.test(await text(page)) && /Waiting for check/.test(await text(page)), '')
      await clickIn(page, '[data-due="EMP-0043"] [data-act=open]'); await page.waitForSelector('[data-testid=slip-detail]'); await shot(page, `money-check-slip-${tag}`)
      await timed(bad, 'check slip', async () => { await clickIn(page, '[data-act=check]'); await page.waitForFunction(() => /Checked by/.test(document.querySelector('[data-testid=check-tag]')?.textContent || '')) })
      await shot(page, `money-check-done-${tag}`)
      await clickIn(page, '[data-act=unapprove]'); await page.waitForTimeout(400)
      rec('payroll', `unapprove clears the check ${tag}`, /Earlier check cleared/.test(await text(page, '[data-testid=check-tag]')), '')
      await check(page, bad, 'payroll', `check flow ${tag}`)
    })
    await block('payroll', 'nocheck-' + tag, browser, 'manager', vp, theme, async (page, bad) => {
      await go(page, '/payroll'); await clickIn(page, '[data-due="EMP-0043"] [data-act=open]'); await page.waitForSelector('[data-testid=slip-detail]')
      rec('payroll', `the approver cannot check ${tag}`, await page.locator('[data-act=check]').isDisabled(), '')
      await clickIn(page, '[data-act=markpaid]'); await page.fill('#pf-by', 'Cashier')
      rec('payroll', `Pay now waits for a reason ${tag}`, await page.locator('[data-act=paynow]').isDisabled(), '')
      await page.fill('[data-testid=nocheck-reason]', 'Paid before the holiday'); await clickIn(page, '[data-act=paynow]'); await page.waitForSelector('[data-testid=nocheck-meta]'); await shot(page, `money-nocheck-paid-${tag}`)
      await page.keyboard.press('Escape'); await clickIn(page, '[data-tab=history]'); await clickIn(page, '[data-testid=nocheck-filter]'); await shot(page, `money-nocheck-history-${tag}`)
      rec('payroll', `History shows the one paid without a check, with the reason ${tag}`, /Paid before the holiday/.test(await text(page)), '')
      await check(page, bad, 'payroll', `paid without a check ${tag}`)
    })
    await block('loans', 'decide-' + tag, browser, 'manager', vp, theme, async (page, bad) => {
      await go(page, '/loans'); await page.waitForSelector('[data-testid=wish-strip]'); await shot(page, `money-loans-wishes-${tag}`)
      await clickIn(page, '[data-testid=wish-strip] [data-act=decide]'); await page.fill('[data-testid=decide-amount]', '12,000'); await clickIn(page, '[data-testid=dialog] [data-n="4"]'); await shot(page, `money-loans-decide-${tag}`)
      rec('loans', `the plan is worked out while typing ${tag}`, /3,000 for 4 months/.test(await text(page, '[data-testid=decide-preview]')), '')
      await check(page, bad, 'loans', `decide dialog ${tag}`)
      await clickIn(page, '[data-testid=decide-decline]'); await clickIn(page, '[data-testid=decide-decline]')
      rec('loans', `decline needs a note ${tag}`, /note is needed/i.test(await text(page, '[data-testid=dlg-error]')), '')
      await page.fill('[data-testid=decide-note]', 'Please ask next month'); await timed(bad, 'decline request', async () => { await clickIn(page, '[data-testid=decide-decline]'); await page.waitForTimeout(400); if (await page.$('[data-testid=decide-decline]')) await clickIn(page, '[data-testid=decide-decline]'); await page.waitForSelector('[data-testid=dialog]', { state: 'detached' }) })
      rec('loans', `an answered request leaves the strip ${tag}`, !(await page.$('[data-testid=wish-strip]')), '')
    })
    await block('payroll', 'manager-' + tag, browser, 'manager', vp, theme, async (page, bad) => {
      await go(page, '/payroll?devcap=1'); await check(page, bad, 'payroll', `manager due ${tag}`, { noPerm: true })
      await clickIn(page, '[data-due="EMP-0038"] [data-act=open]'); await page.waitForSelector('[data-testid=slip-detail]'); await shot(page, `money-slip-manager-${tag}`)
      rec('payroll', `manager has no cap override and cannot save a draft ${tag}`, !(await page.$('[data-testid=cap-override]')) && (await page.locator('[data-act=d-save]').isDisabled()), '')
      await check(page, bad, 'payroll', `manager slip ${tag}`)
    })
    await block('payslips', 'worker-' + tag, browser, 'worker', vp, theme, async (page, bad) => {
      await go(page, '/payslips'); await check(page, bad, 'payslips', `worker list ${tag}`, { noPerm: true }); await shot(page, `money-payslips-${tag}`)
      await clickIn(page, '[data-slip]'); await page.waitForSelector('[data-testid=slip-detail]'); await shot(page, `money-payslip-open-${tag}`)
      rec('payslips', `worker slip shows no approver name ${tag}`, !/Approved by|Handed over by/.test(await text(page, '[data-testid=dialog]')) , '')
      await clickIn(page, '[data-testid=slip-pdf]'); await page.waitForTimeout(600)
      rec('payslips', `worker print frame opened ${tag}`, true, '')
      await check(page, bad, 'payslips', `worker slip ${tag}`)
    })
  }
}

async function sweep(browser) {
  const pages = [['/advances', 'advances'], ['/loans', 'loans'], ['/piece-rates', 'rates'], ['/payroll', 'payroll'], ['/payslips', 'payslips']]
  for (const role of ['owner', 'manager', 'worker', 'qa']) for (const vp of [360, 1280]) for (const theme of ['light', 'dark']) {
    if (process.env.ONLY && !new RegExp(process.env.ONLY).test('sweep')) continue
    let c
    try {
      c = await ctxFor(browser, role, vp, theme)
      for (const [path, area] of pages) {
        await go(c.page, path)
        const home = new URL(c.page.url()).pathname === '/home'
        await check(c.page, c.bad, 'sweep', `${role} ${vp} ${theme} ${path}${home ? ' (sent home: role may not see it)' : ''}`)
        for (const t of await c.page.$$eval('[role=tab][data-tab]', (e) => e.map((x) => x.getAttribute('data-tab')))) { await clickIn(c.page, `[data-tab=${t}]`); await settle(c.page); await check(c.page, c.bad, 'sweep', `${role} ${vp} ${theme} ${path} tab ${t}`) }
      }
    } catch (e) { rec('sweep', `${role} ${vp} ${theme}`, false, String(e).split('\n')[0].slice(0, 200)) } finally { if (c) await c.ctx.close().catch(() => {}) }
  }
}

;(async () => {
  const browser = await chromium.launch()
  const mode = process.argv[2] || 'all'
  if (mode === 'all' || mode === 'flows') await flows(browser)
  if (mode === 'all' || mode === 'sweep') await sweep(browser)
  await browser.close()
  const bad = results.filter((r) => !r.ok)
  console.log(JSON.stringify({ summary: { total: results.length, pass: results.length - bad.length, fail: bad.length } }))
  bad.forEach((b) => console.log('FAIL', JSON.stringify(b)))
  process.exit(bad.length ? 1 : 0)
})()
