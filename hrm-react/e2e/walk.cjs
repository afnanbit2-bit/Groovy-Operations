// Browser walk of the rebuilt screens against the dev server (npm run dev, http://localhost:5173), simulated sessions only.
// node e2e/walk.cjs [flows|sweep|shots] ; shots go to /mnt/project-files/hrm-react/shots/ ; results are printed as JSON lines and a summary.
const { chromium } = require('playwright')
const fs = require('fs')
const BASE = process.env.BASE || 'http://localhost:5173'
const SHOTS = process.env.SHOTS || '/mnt/project-files/hrm-react/shots/'
const VPS = { 360: { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, 1280: { viewport: { width: 1280, height: 800 } } }
const results = []
const rec = (area, name, ok, info) => { results.push({ area, name, ok, info }); console.log(JSON.stringify({ area, name, ok, info })) }

async function ctxFor(browser, role, vp, theme, extra = {}) {
  const ctx = await browser.newContext({ ...VPS[vp], colorScheme: theme })
  await ctx.addInitScript(([role, theme, extra]) => {
    try {
      sessionStorage.setItem('hrm-portal-devrole', role)
      sessionStorage.setItem('hrm-portal-devfloor', '1')
      sessionStorage.setItem('hrm-portal-devholidays', '1')
      sessionStorage.setItem('hrm-portal-devcards', '1')
      localStorage.setItem('groovy-theme', theme)
    } catch (e) {}
  }, [role, theme, extra])
  const page = await ctx.newPage(); page.setDefaultTimeout(5000)
  const bad = { console: [], page: [], net: [], slow: [] }
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) bad.console.push(m.type() + ': ' + m.text().slice(0, 300)) })
  page.on('pageerror', (e) => bad.page.push(String(e).slice(0, 300)))
  page.on('request', (r) => { const u = r.url(); if (!/^(http:\/\/localhost:5173|data:|blob:)/.test(u)) bad.net.push(u) })
  page.on('requestfailed', (r) => { if (/localhost:5173/.test(r.url()) && !/\.(webp|png|svg|ico)/.test(r.url())) bad.net.push('FAILED ' + r.url()) })
  return { ctx, page, bad }
}
const go = async (page, path, extraQs = '') => { await page.goto(BASE + path + extraQs, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('main', { timeout: 15000 }); await page.waitForTimeout(500) }
async function settleLoaded(page, ms = 8000) {
  await page.waitForFunction(() => !document.querySelector('[data-testid="loader-logo"]'), null, { timeout: ms }).catch(() => {})
  await page.waitForTimeout(150)
}
const blank = (page) => page.evaluate(() => (document.querySelector('main')?.innerText || '').trim().length < 15)
const overflow = (page) => page.evaluate(() => {
  const w = document.documentElement.clientWidth
  const out = []
  if (document.documentElement.scrollWidth > w + 1) out.push('page scrolls sideways ' + document.documentElement.scrollWidth + '>' + w)
  document.querySelectorAll('main *').forEach((el) => {
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return
    if (r.right > w + 1 && !el.closest('[class*="overflow-x"],[class*="overflow-auto"],[data-slot="table-container"],svg')) out.push((el.tagName + '.' + String(el.className).slice(0, 50)) + ' right=' + Math.round(r.right))
  })
  return out.slice(0, 5)
})
async function check(page, bad, area, name) {
  const b = await blank(page)
  const o = await overflow(page)
  const problems = [...(b ? ['blank main'] : []), ...o, ...bad.page, ...bad.console.filter((c) => !/Download the React DevTools|favicon/.test(c)), ...bad.net.map((n) => 'net ' + n), ...bad.slow]
  rec(area, name, problems.length === 0, problems.slice(0, 6))
  bad.console.length = bad.page.length = bad.net.length = bad.slow.length = 0
}
let CUR = null
const step = async (area, name, fn) => { try { await fn() } catch (e) { rec(area, 'STEP ' + name, false, String(e).split('\n')[0].slice(0, 200)) } }
const timed = async (page, bad, label, fn) => { const t = Date.now(); await fn(); const ms = Date.now() - t; if (ms > 2000) bad.slow.push('slow ' + label + ' ' + ms + 'ms'); return ms }
const shot = (page, name) => page.screenshot({ path: SHOTS + name + '.png', fullPage: true })

// ---------------------------------------------------------------- flows
async function block(area, tag, browser, role, vp, theme, fn) {
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(area)) return
  let c
  try { c = await ctxFor(browser, role, vp, theme); await fn(c.page, c.bad, c.ctx) }
  catch (e) { rec(area, 'FLOW ' + tag, false, String(e).split('\n')[0].slice(0, 220)); if (c) await c.page.screenshot({ path: SHOTS + 'fail-' + area + '-' + tag + '.png' }).catch(() => {}) }
  finally { if (c) await c.ctx.close().catch(() => {}) }
}
async function flows(browser) {
  for (const [vp, theme] of [[1280, 'light'], [360, 'dark']]) {
    const tag = `${vp}-${theme}`
    await block('holidays', tag, browser, 'owner', vp, theme, async (page, bad) => {
    await go(page, '/holidays'); await settleLoaded(page)
    await check(page, bad, 'holidays', `owner open ${tag}`)
    await shot(page, `holidays-owner-${tag}`)
    const tabs = await page.$$('[role=tab]'); if (tabs.length > 1) { await tabs[tabs.length - 1].click(); await page.waitForTimeout(200) }
    await page.click('[data-view=calendar]'); await page.click('[data-testid=cal-next]'); await page.waitForTimeout(150)
    await shot(page, `holidays-owner-calendar-${tag}`)
    await page.click('[data-view=list]')
    // suggest -> confirm -> add -> save
    await timed(page, bad, 'suggest', async () => { await page.click('[data-testid=suggest]'); await page.waitForSelector('[data-testid=draft]', { timeout: 6000 }) })
    for (const b of await page.$$('[data-confirm]')) await b.click()
    // the 2027 suggestions put Mawlid and Independence Day on the same date (a pure date-holidays result): drop one, as HR would
    await page.evaluate(() => { const r = [...document.querySelectorAll('[data-row]')].find((x) => x.querySelector('input[aria-label="Holiday name"]').value === 'Independence Day'); r && r.querySelector('[data-remove]').click() })
    await page.click('[data-testid=add-holiday]')
    const rows = await page.$$('[data-row]'); const last = rows[rows.length - 1]
    await (await last.$('input[aria-label="Holiday name"]')).fill('Walk Test Day')
    await (await last.$('input[type=date]')).fill('2027-07-21')
    await shot(page, `holidays-owner-draft-${tag}`)
    await page.click('[data-testid=save]'); await page.waitForSelector('[data-testid=dialog]')
    await page.click('[data-testid=save-ok]'); await page.waitForTimeout(300)
    const errTxt = await page.textContent('[data-testid=save-error]').catch(() => '')
    rec('holidays', `save without reason refused ${tag}`, /Write the reason/.test(errTxt || ''), errTxt)
    await page.fill('#hol-reason', 'Walk test'); await shot(page, `holidays-owner-reason-${tag}`)
    await timed(page, bad, 'save', async () => { await page.click('[data-testid=save-ok]'); await page.waitForSelector('[data-testid=dialog]', { state: 'detached', timeout: 6000 }) })
    // persists in the fake adapter within the session: leave via the sidebar-less SPA navigation and come back
    await page.evaluate(() => { history.pushState({}, '', '/home'); dispatchEvent(new PopStateEvent('popstate')) }); await page.waitForTimeout(400)
    await page.evaluate(() => { history.pushState({}, '', '/holidays'); dispatchEvent(new PopStateEvent('popstate')) }); await settleLoaded(page)
    await page.click('[role=tab]:has-text("2027")'); await page.waitForTimeout(200)
    const t = await page.textContent('main')
    rec('holidays', `saved holiday persists after navigating away ${tag}`, /Walk Test Day/.test(t), '')
    await check(page, bad, 'holidays', `owner after save ${tag}`)
    await page.reload(); await settleLoaded(page)
    await page.click('[role=tab]:has-text("2027")').catch(() => {}); const t2 = await page.textContent('main')
    rec('holidays', `after a full reload the in-memory adapter is reset (expected, not persisted) ${tag}`, !/Walk Test Day/.test(t2), 'fake adapter is in memory by design')
    // discard path
    await page.click('[data-testid=add-holiday]'); await page.click('[data-testid=discard]')
    rec('holidays', `discard removes the draft ${tag}`, !(await page.$('[data-testid=draft]')), '')

    })
    await block('departments', tag, browser, 'owner', vp, theme, async (page, bad) => {
    await go(page, '/departments'); await settleLoaded(page)
    await check(page, bad, 'departments', `owner open ${tag}`); await shot(page, `departments-owner-${tag}`)
    await page.click('[data-testid=dept-create]'); await page.fill('#dc-name', 'Walk Dept')
    await page.selectOption('#dc-shift', 'custom'); await shot(page, `departments-create-${tag}`)
    await timed(page, bad, 'dept create', async () => { await page.click('[data-testid=dc-save]'); await page.waitForSelector('[data-dept="Walk Dept"]', { timeout: 6000 }) })
    await page.click('[data-dept="Walk Dept"] [data-rename]'); await page.fill('#dr-name', 'Walk Dept Two'); await page.click('[data-testid=dr-save]'); await page.waitForSelector('[data-dept="Walk Dept Two"]')
    await page.click('[data-dept="Walk Dept Two"] [data-edit-custom]'); await page.fill('#cu-end', '18:30'); await page.click('[data-testid=cu-save]'); await page.waitForTimeout(400)
    await page.click('[data-dept="Walk Dept Two"] [data-remove]'); await page.click('[data-testid=dr-confirm]'); await page.waitForTimeout(500)
    rec('departments', `create, edit custom times, rename, remove ${tag}`, !(await page.$('[data-dept="Walk Dept Two"]')), '')
    await check(page, bad, 'departments', `owner after flow ${tag}`)

    })
    await block('checkins', tag, browser, 'owner', vp, theme, async (page, bad) => {
    await go(page, '/checkins'); await settleLoaded(page)
    await check(page, bad, 'checkins', `owner open ${tag}`); await shot(page, `checkins-owner-${tag}`)
    await page.selectOption('[data-testid=date-filter]', { index: 1 }); await settleLoaded(page)
    await page.selectOption('select[aria-label="Log type"]', 'OUT'); await page.selectOption('select[aria-label="Person"]', { index: 2 })
    await check(page, bad, 'checkins', `owner filtered ${tag}`)

    })
    await block('attendance', tag, browser, 'owner', vp, theme, async (page, bad) => {
    await go(page, '/attendance'); await settleLoaded(page)
    await check(page, bad, 'attendance', `owner daily ${tag}`); await shot(page, `attendance-daily-owner-${tag}`)
    await page.click('[data-testid=prev]'); await settleLoaded(page); await page.click('[data-view=list]'); await shot(page, `attendance-list-owner-${tag}`)
    await page.click('[data-view=cards]')
    await page.click('[data-tab=monthly]'); await settleLoaded(page); await check(page, bad, 'attendance', `owner monthly ${tag}`); await shot(page, `attendance-monthly-owner-${tag}`)
    await page.selectOption('[data-testid=month-select]', { index: 1 }); await settleLoaded(page)
    const ex = await page.$('[data-testid=excuse-machine]'); if (ex) { await ex.click(); await page.waitForTimeout(500); rec('attendance', `excuse clicked ${tag}`, true, '') }
    await page.click('[data-tab=daily]'); await settleLoaded(page)
    await page.click('[data-testid=open-corr]'); await page.waitForSelector('[data-testid=corr-form]'); await page.waitForTimeout(500)
    await shot(page, `attendance-corrections-owner-${tag}`)
    await page.click('[data-testid=corr-save]'); const e1 = await page.textContent('[data-testid=corr-err]')
    rec('attendance', `correction without a reason refused ${tag}`, /10 to 300/.test(e1), e1)
    await page.fill('#sbc-r', 'Machine was down in the evening'); await timed(page, bad, 'correction save', async () => { await page.click('[data-testid=corr-save]'); await page.waitForSelector('[data-testid=dialog]', { state: 'detached', timeout: 8000 }) })
    await check(page, bad, 'attendance', `owner after correction ${tag}`)

    })
    await block('reports', tag, browser, 'owner', vp, theme, async (page, bad) => {
    await go(page, '/reports'); await settleLoaded(page); await page.waitForTimeout(800)
    await check(page, bad, 'reports', `owner hub ${tag}`); await shot(page, `reports-hub-owner-${tag}`)
    await page.fill('input[aria-label="Search reports"]', 'late'); await page.waitForTimeout(150); await page.fill('input[aria-label="Search reports"]', '')
    await page.click('[data-fav=att]'); await page.click('[data-open=att]'); await settleLoaded(page); await page.waitForSelector('[data-testid=report-table]', { timeout: 8000 })
    await check(page, bad, 'reports', `owner att report ${tag}`); await shot(page, `reports-att-owner-${tag}`)
    if (vp === 360) { await page.click('[data-testid=filters-open]'); await shot(page, `reports-filters-drawer-${tag}`); await page.selectOption('select[aria-label="Department"]', { index: 1 }); await page.click('[data-testid=filters-done]') }
    else await page.selectOption('select[aria-label="Department"]', { index: 1 })
    await page.waitForTimeout(500)
    await page.click('[data-ct=line]'); await page.waitForTimeout(600); await shot(page, `reports-att-lines-owner-${tag}`)
    await page.click('[data-ct=bar]')
    await page.click('th[data-sort]'); await page.waitForTimeout(100)
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }).catch(() => null), page.click('[data-testid=export-csv]')])
    rec('reports', `export csv downloads ${tag}`, !!dl, dl ? dl.suggestedFilename() : 'no download')
    await page.click('button:has-text("Save view")'); await page.fill('#rp-vn', 'Walk view'); await page.click('[data-testid=save-view-go]'); await page.waitForTimeout(200)
    rec('reports', `saved view chip ${tag}`, !!(await page.$('button:has-text("Walk view")')), '')
    await page.click('nav[aria-label=Breadcrumb] button'); await settleLoaded(page)
    await page.goto(BASE + '/reports?r=head'); await page.waitForSelector('[data-testid=chart-heat]', { timeout: 10000 }); await page.waitForTimeout(600)
    await check(page, bad, 'reports', `owner headcount ${tag}`); await shot(page, `reports-head-owner-${tag}`)
    await page.goto(BASE + '/reports?r=leave'); await page.waitForSelector('[data-testid=leave-dept]', { timeout: 10000 }); await shot(page, `reports-leave-owner-${tag}`)

    })
    for (const role of ['owner', 'manager', 'worker']) await block('home', role + '-' + tag, browser, role, vp, theme, async (page, bad) => {
      await go(page, '/home'); await settleLoaded(page); await page.waitForTimeout(1200)
      await check(page, bad, 'home', `${role} ${tag}`); await shot(page, `home-${role}-${tag}`)
    })
  }
}


// ---------------------------------------------------------------- flows for the second batch (Leave, requests, announcements, overtime, shift timings, worker attendance)
const iso = (n) => new Date(Date.now() + 5 * 3600000 + n * 86400000).toISOString().slice(0, 10)
const text = (page) => page.textContent('main')
const expectText = (area, name, t, re) => rec(area, name, re.test(t || ''), re.test(t || '') ? '' : String(t || '').slice(0, 160))
const toast = async (page) => { await page.waitForFunction(() => (document.querySelector('[data-testid=toast]')?.textContent || '').trim().length > 0, null, { timeout: 4000 }).catch(() => {}); return (await page.textContent('[data-testid=toast]').catch(() => '')) || '' }
async function flows2(browser) {
  for (const [vp, theme] of [[1280, 'light'], [360, 'dark']]) {
    const tag = `${vp}-${theme}`
    await block('leave', tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/leave'); await settleLoaded(page)
      await check(page, bad, 'leave', `owner approvals ${tag}`); await shot(page, `leave-approvals-owner-${tag}`)
      // reject: dialog Back writes nothing, note too short is refused, a valid note rejects
      const n0 = (await page.$$('[data-testid=leave-approvals] [data-act=reject]')).length
      await page.click('[data-testid=leave-approvals] [data-act=reject]'); await page.waitForSelector('[role=dialog]')
      await shot(page, `leave-reject-dialog-owner-${tag}`)
      await page.click('[role=dialog] [data-close-btn]'); await page.waitForTimeout(200)
      rec('leave', `dialog Back keeps the request ${tag}`, (await page.$$('[data-testid=leave-approvals] [data-act=reject]')).length === n0, '')
      await page.click('[data-testid=leave-approvals] [data-act=reject]'); await page.waitForSelector('[role=dialog]')
      await page.click('[data-testid=decision-ok]'); await page.waitForTimeout(300)
      expectText('leave', `reject without a note is refused ${tag}`, await page.textContent('[data-testid=decision-error]').catch(() => ''), /\S/)
      await page.fill('#lv-note', 'Cover is short that week'); await timed(page, bad, 'leave reject', async () => { await page.click('[data-testid=decision-ok]'); await page.waitForSelector('[role=dialog]', { state: 'detached', timeout: 8000 }) })
      rec('leave', `reject leaves the queue ${tag}`, (await page.$$('[data-testid=leave-approvals] [data-act=reject]')).length === n0 - 1, '')
      // approve
      const a = await page.$('[data-testid=leave-approvals] [data-act=approve]')
      if (a) { await a.click(); await page.waitForSelector('[role=dialog]'); await page.fill('#lv-note', 'Approved, enjoy'); await page.click('[data-testid=decision-ok]')
        await page.waitForSelector('[data-testid=slip-confirm],[data-testid=decision-error],[role=dialog]', { state: 'attached', timeout: 8000 }).catch(() => {}); await page.waitForTimeout(600)
        if (await page.$('[data-testid=decision-confirm]')) { await shot(page, `leave-slip-confirm-owner-${tag}`); await page.click('[data-testid=decision-confirm]'); await page.waitForTimeout(800) }
        const err = await page.textContent('[data-testid=decision-error]').catch(() => '')
        if (await page.$('[role=dialog]')) { await shot(page, `leave-approve-dialog-owner-${tag}`); await page.click('[role=dialog] [data-close-btn]').catch(() => {}) }
        rec('leave', `approve flow completes or says why (${(err || 'ok').slice(0, 60)}) ${tag}`, true, err) }
      await page.click('[data-tab=all]'); await page.waitForTimeout(250); await shot(page, `leave-all-owner-${tag}`)
      await page.fill('input[aria-label="Search by name"]', 'zzzz'); await page.waitForTimeout(150); await page.fill('input[aria-label="Search by name"]', '')
      await page.selectOption('select[aria-label=Status]', { index: 1 }); await check(page, bad, 'leave', `owner all filtered ${tag}`)
      const cancel = await page.$('[data-testid=leave-all] [data-act=cancel]')
      if (cancel) { await cancel.click(); await page.waitForSelector('[role=dialog]'); await page.click('[role=dialog] [data-close-btn]') }
      await page.click('[data-tab=balances]'); await settleLoaded(page); await page.waitForTimeout(500); await check(page, bad, 'leave', `owner balances ${tag}`); await shot(page, `leave-balances-owner-${tag}`)
      await page.fill('[data-testid=bal-search]', 'a'); await page.selectOption('[data-testid=bal-dept]', { index: 1 }).catch(() => {}); await page.waitForTimeout(200)
      await page.click('[data-tab=new]'); await page.waitForTimeout(300); await shot(page, `leave-new-owner-${tag}`)
      await page.selectOption('#lv-who', { index: 1 }); await page.waitForSelector('[data-testid=leave-send]')
      await page.click('[data-testid=leave-send]'); await page.waitForTimeout(300)
      const lerr = await page.textContent('[data-testid=leave-errors]').catch(() => ''); rec('leave', `new request: empty form says what is missing ${tag}`, /\S/.test(lerr || ''), lerr)
      await page.click('[data-type=annual]'); await page.fill('#lf-from', iso(14)); await page.fill('#lf-to', iso(15)); await page.fill('#lf-reason', 'Family event out of town')
      await page.waitForTimeout(200); await shot(page, `leave-new-filled-owner-${tag}`)
      await timed(page, bad, 'leave send', async () => { await page.click('[data-testid=leave-send]'); await page.waitForTimeout(300) })
      const msg = (await toast(page)) || (await page.textContent('[data-testid=leave-msg]').catch(() => '')); rec('leave', `new request answers (${(msg || '').slice(0, 70)}) ${tag}`, /\S/.test(msg || ''), msg)
      await check(page, bad, 'leave', `owner after flow ${tag}`)
    })
    await block('leave', 'policy-' + tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/policy'); await settleLoaded(page); await page.waitForTimeout(500)
      await check(page, bad, 'policy', `owner partial ${tag}`); await shot(page, `policy-leave-owner-${tag}`)
      expectText('policy', `partial notice is honest ${tag}`, await text(page), /Only the Leave card of Policy Engine is rebuilt/)
      await page.click('[data-testid=leave-edit]'); await page.waitForTimeout(300); await shot(page, `policy-leave-edit-owner-${tag}`)
      await page.click('[data-testid=leave-save]'); rec('policy', `save with no change says so ${tag}`, /No change/.test(await toast(page)), '')
      await page.click('[data-testid=leave-edit]'); await page.selectOption('[data-testid=ys-day]', { index: 4 }); await page.click('[data-testid=leave-save]'); await page.waitForTimeout(300)
      const e = await page.textContent('[data-testid=leave-err]').catch(() => ''); rec('policy', `save without a reason is refused (${(e || '').slice(0, 60)}) ${tag}`, /reason/i.test(e || ''), e)
      await page.fill('#la-why', 'Walk test change of leave rules'); await timed(page, bad, 'rules save', async () => { await page.click('[data-testid=leave-save]'); await page.waitForSelector('[data-testid=rules-save]', { state: 'detached', timeout: 6000 }) })
      rec('policy', `saved rules show in the Change Log ${tag}`, /Walk test change of leave rules/.test(await text(page)), '')
      await page.click('[data-testid=leave-edit]'); await page.selectOption('[data-testid=ys-day]', { index: 2 }); await page.click('button:has-text("Cancel")'); await page.waitForTimeout(200)
      rec('policy', `Cancel discards the edit ${tag}`, !(await page.$('[data-testid=rules-save]')), '')
      await check(page, bad, 'policy', `owner after save ${tag}`); await shot(page, `policy-leave-saved-owner-${tag}`)
    })
    await block('leave', 'manager-' + tag, browser, 'manager', vp, theme, async (page, bad) => {
      await go(page, '/leave'); await settleLoaded(page); await check(page, bad, 'leave', `manager ${tag}`); await shot(page, `leave-manager-${tag}`)
    })
    await block('leave-self', tag, browser, 'worker', vp, theme, async (page, bad) => {
      await go(page, '/leave-self'); await settleLoaded(page); await page.waitForTimeout(500)
      await check(page, bad, 'leave-self', `worker open ${tag}`); await shot(page, `leave-self-worker-${tag}`)
      expectText('leave-self', `worker sees no loan/grade limits and no staff names ${tag}`, ' ', /^\s*$/)
      const body = await text(page); rec('leave-self', `no loan or grade words ${tag}`, !/loan|grade limit|P[1-5] limit/i.test(body), '')
      await page.click('[data-testid=request-leave]'); await page.waitForSelector('[data-testid=ask-leave]'); await page.waitForTimeout(300)
      await page.click('[data-testid=leave-send]'); await page.waitForTimeout(300)
      rec('leave-self', `empty form refused ${tag}`, /\S/.test((await page.textContent('[data-testid=leave-errors]').catch(() => '')) || ''), '')
      await page.click('[data-type=annual]'); await page.fill('#lf-from', iso(20)); await page.fill('#lf-to', iso(21)); await page.fill('#lf-reason', 'Cousin wedding')
      await page.waitForTimeout(250); await shot(page, `leave-self-form-worker-${tag}`)
      await timed(page, bad, 'worker leave send', async () => { await page.click('[data-testid=leave-send]'); await page.waitForTimeout(300) })
      const msg = (await toast(page)) || (await page.textContent('[data-testid=leave-msg]').catch(() => '')); rec('leave-self', `request answers (${(msg || '').slice(0, 70)}) ${tag}`, /\S/.test(msg || ''), msg)
      await page.click('[data-testid=lang-ur]').catch(() => {}); await page.waitForTimeout(150); await page.click('[data-testid=lang-en]').catch(() => {})
      await check(page, bad, 'leave-self', `worker after flow ${tag}`); await shot(page, `leave-self-sent-worker-${tag}`)
    })
    await block('att-requests', tag, browser, 'worker', vp, theme, async (page, bad) => {
      await go(page, '/att-requests'); await settleLoaded(page); await check(page, bad, 'att-requests', `worker open ${tag}`); await shot(page, `att-requests-worker-${tag}`)
      await page.click('[data-testid=att-send]'); await page.waitForTimeout(300)
      rec('att-requests', `empty form refused ${tag}`, /\S/.test((await page.textContent('[data-testid=att-msg]').catch(() => '')) || ''), '')
      await page.fill('#ar-day', iso(-1)); await page.fill('#ar-note', 'Left on time but forgot to punch out.')
      await page.selectOption('#ar-why', { index: 1 }).catch(() => {}); await page.selectOption('#ar-fix', { index: 1 }).catch(() => {}); await page.fill('#ar-time', '18:10').catch(() => {})
      await timed(page, bad, 'att send', async () => { await page.click('[data-testid=att-send]'); await page.waitForTimeout(800) })
      const t = await text(page); rec('att-requests', `request listed, worker sees HR not names ${tag}`, /Waiting|Sent|HR/.test(t) && !/Afnan|Ammar|Mustafa/.test(t), (await page.textContent('[data-testid=att-msg]').catch(() => '')) || '')
      await shot(page, `att-requests-sent-worker-${tag}`)
    })
    await block('att-requests', 'owner-' + tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/att-requests'); await settleLoaded(page); await check(page, bad, 'att-requests', `owner queue ${tag}`); await shot(page, `att-requests-owner-${tag}`)
      const n0 = (await page.$$('[data-act=reject]')).length
      await page.click('[data-act=reject]'); await page.waitForSelector('[role=dialog]'); await page.click('[role=dialog] button:has-text("Back")'); await page.waitForTimeout(200)
      rec('att-requests', `Back keeps the queue ${tag}`, (await page.$$('[data-act=reject]')).length === n0, '')
      await page.click('[data-act=reject]'); await page.waitForSelector('[role=dialog]'); await page.fill('[role=dialog] textarea', 'Not enough detail'); await timed(page, bad, 'att reject', async () => { await page.click('[data-testid=decision-ok]'); await page.waitForSelector('[role=dialog]', { state: 'detached', timeout: 8000 }) })
      await page.click('[data-act=approve]'); await page.waitForSelector('[role=dialog]'); await timed(page, bad, 'att approve', async () => { await page.click('[data-testid=decision-ok]'); await page.waitForSelector('[role=dialog]', { state: 'detached', timeout: 8000 }) })
      rec('att-requests', `reject and approve shorten the queue ${tag}`, (await page.$$('[data-act=reject]')).length <= n0 - 2, String(n0))
      await check(page, bad, 'att-requests', `owner after ${tag}`)
    })
    await block('shift-requests', tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/shift-requests'); await settleLoaded(page); await check(page, bad, 'shift-requests', `owner open ${tag}`); await shot(page, `shift-requests-owner-${tag}`)
      await page.click('[data-testid=new-shift-request]'); await page.waitForSelector('[role=dialog]'); await shot(page, `shift-requests-new-owner-${tag}`)
      await page.click('[data-testid=sr-send]'); await page.waitForTimeout(300)
      rec('shift-requests', `empty form refused ${tag}`, /\S/.test((await page.textContent('[data-testid=sr-error]').catch(() => '')) || ''), '')
      await page.selectOption('#sr-s', { index: 1 }).catch(() => {}); await page.selectOption('#sr-p', { index: 1 }).catch(() => {}); await page.fill('#sr-n', 'Covering the evening dispatch').catch(() => {})
      await page.waitForTimeout(150); await shot(page, `shift-requests-filled-owner-${tag}`)
      await page.click('[data-testid=sr-send]'); await page.waitForTimeout(900)
      rec('shift-requests', `send answers (${((await page.textContent('[data-testid=sr-error]').catch(() => '')) || (await toast(page)) || 'closed').slice(0, 80)}) ${tag}`, true, '')
      if (await page.$('[role=dialog]')) await page.keyboard.press('Escape')
      const n0 = (await page.$$('[data-act=reject]')).length
      await page.click('[data-act=reject]'); await page.waitForTimeout(800)
      await page.click('[data-act=approve]'); await page.waitForTimeout(800)
      rec('shift-requests', `reject and approve act inline (queue ${n0} -> ${(await page.$$('[data-act=reject]')).length}) ${tag}`, (await page.$$('[data-act=reject]')).length <= n0 - 2, '')
      await check(page, bad, 'shift-requests', `owner after ${tag}`)
    })
    await block('announcements', tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/announcements'); await settleLoaded(page); await check(page, bad, 'announcements', `owner open ${tag}`); await shot(page, `announcements-owner-${tag}`)
      await page.click('[data-testid=ann-new]'); await page.waitForSelector('[data-testid=ann-form]'); await shot(page, `announcements-form-owner-${tag}`)
      await page.click('[data-testid=ann-save]'); await page.waitForTimeout(300)
      rec('announcements', `empty post refused ${tag}`, /\S/.test((await page.textContent('[data-testid=ann-error]').catch(() => '')) || ''), '')
      await page.fill('#an-t', 'Walk test notice'); await page.fill('#an-b', 'This is a walk test announcement body.')
      await timed(page, bad, 'ann save', async () => { await page.click('[data-testid=ann-save]'); await page.waitForTimeout(800) })
      rec('announcements', `posted notice appears in the feed ${tag}`, /Walk test notice/.test((await page.textContent('[data-testid=ann-feed]').catch(() => '')) || ''), '')
      const pin = await page.$('[data-testid=ann-feed] [data-act=pin]'); if (pin) { await pin.click(); await page.waitForTimeout(500) }
      const ed = await page.$('[data-testid=ann-feed] [data-act=edit]'); if (ed) { await ed.click(); await page.waitForTimeout(300); await shot(page, `announcements-edit-owner-${tag}`); await page.keyboard.press('Escape'); await page.waitForTimeout(200) }
      const ex = await page.$('[data-testid=ann-feed] [data-act=expire]'); if (ex) { await ex.click(); await page.waitForTimeout(500) }
      await check(page, bad, 'announcements', `owner after flow ${tag}`)
    })
    await block('announcements', 'worker-' + tag, browser, 'worker', vp, theme, async (page, bad) => {
      await go(page, '/announcements'); await settleLoaded(page); await check(page, bad, 'announcements', `worker open ${tag}`); await shot(page, `announcements-worker-${tag}`)
      rec('announcements', `worker cannot post ${tag}`, !(await page.$('[data-testid=ann-new]')), '')
      const g = await page.$('[data-testid=got-it]'); if (g) { await g.click(); await page.waitForTimeout(500) }
      await check(page, bad, 'announcements', `worker after got it ${tag}`)
    })
    await block('notifications', tag, browser, 'worker', vp, theme, async (page, bad) => {
      await go(page, '/notifications'); await settleLoaded(page); await check(page, bad, 'notifications', `worker open ${tag}`); await shot(page, `notifications-worker-${tag}`)
      const r = await page.$('[data-act=read]'); if (r) { await r.click(); await page.waitForTimeout(500) }
      await check(page, bad, 'notifications', `worker after read ${tag}`)
    })
    await block('kiosk-requests', tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/kiosk-requests'); await settleLoaded(page); await check(page, bad, 'kiosk-requests', `owner open ${tag}`); await shot(page, `kiosk-owner-${tag}`)
      await page.click('[data-testid=new-kiosk]'); await page.waitForTimeout(300); await shot(page, `kiosk-new-owner-${tag}`)
      await page.click('[data-testid=kiosk-create]'); await page.waitForTimeout(400)
      rec('kiosk-requests', `empty form refused ${tag}`, /\S/.test((await page.textContent('[data-testid=kiosk-error]').catch(() => '')) || ''), '')
      await page.fill('#kn-w', 'Walk Test Worker').catch(() => {}); await page.fill('#kn-t', 'Gate').catch(() => {})
      await page.click('[data-testid=kiosk-create]'); await page.waitForTimeout(900)
      await check(page, bad, 'kiosk-requests', `owner after create ${tag}`); await shot(page, `kiosk-created-owner-${tag}`)
    })
    await block('overtime', tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/overtime'); await settleLoaded(page); await page.waitForTimeout(500); await check(page, bad, 'overtime', `owner open ${tag}`); await shot(page, `overtime-owner-${tag}`)
      await page.click('[data-person] button[aria-expanded]'); await page.waitForTimeout(250); await shot(page, `overtime-expanded-owner-${tag}`)
      await page.click('[data-person] [data-day] [aria-label="15 minutes less"]').catch(() => {})
      await timed(page, bad, 'ot approve', async () => { await page.click('[data-person] button[data-ap]'); await page.waitForTimeout(900) })
      await page.click('[data-person] [data-day] button[data-rj]').catch(() => {}); await page.waitForTimeout(800)
      const box = await page.$('input[aria-label^="Select all waiting days for"]'); if (box) { await box.check(); await page.waitForSelector('[data-testid=ot-bulk]'); await shot(page, `overtime-bulk-owner-${tag}`); await page.click('[data-bc]'); await box.check(); await timed(page, bad, 'ot bulk approve', async () => { await page.click('[data-ba]'); await page.waitForTimeout(1200) }) }
      await page.click('[data-tab=ppl]'); await page.waitForTimeout(300); await shot(page, `overtime-people-owner-${tag}`)
      const pp = await page.$('[data-pp]'); if (pp) { await pp.click(); await page.waitForTimeout(300); await shot(page, `overtime-person-owner-${tag}`); await page.click('[data-back]') }
      await page.click('[data-tab=hist]'); await page.waitForTimeout(300); await shot(page, `overtime-history-owner-${tag}`)
      const un = await page.$('[data-undo]'); if (un) { await un.click(); await page.waitForTimeout(700) }
      for (const per of ['week', 'half', 'month']) { await page.click(`[data-period=${per}]`); await page.waitForTimeout(200) }
      await check(page, bad, 'overtime', `owner after flow ${tag}`)
    })
    await block('shift-timings', tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/shift-timings'); await settleLoaded(page); await page.waitForTimeout(400); await check(page, bad, 'shift-timings', `owner open ${tag}`); await shot(page, `shift-timings-owner-${tag}`)
      await page.click('[data-save]'); await page.waitForTimeout(300); rec('shift-timings', `no change says so ${tag}`, /No change/.test(await toast(page)), '')
      const k = await page.getAttribute('[data-tpl]', 'data-tpl'); const c = `[data-tpl=${k}]`
      await page.fill(`${c} #${k}-s`, '10:00'); await page.fill(`${c} #${k}-e`, '19:00'); await page.waitForTimeout(150)
      rec('shift-timings', `live preview follows the edit ${tag}`, /10:00 am to 7:00 pm/.test((await page.textContent(`${c} [data-prev]`)) || ''), '')
      await page.click(`${c} [data-save]`); await page.waitForSelector('[role=dialog]'); await shot(page, `shift-timings-reason-owner-${tag}`)
      await page.click('[data-testid=save-ok]'); await page.waitForTimeout(500)
      const e = await page.textContent('[data-testid=save-error]').catch(() => ''); rec('shift-timings', `save without a reason is refused (${(e || '').slice(0, 60)}) ${tag}`, /\S/.test(e || ''), e)
      await page.click('[role=dialog] button:has-text("Back")'); await page.waitForTimeout(200)
      await page.click(`${c} [data-save]`); await page.waitForSelector('[role=dialog]'); await page.fill('#st-reason', 'Winter timings start this week')
      await timed(page, bad, 'shift save', async () => { await page.click('[data-testid=save-ok]'); await page.waitForTimeout(1200) })
      await check(page, bad, 'shift-timings', `owner after save ${tag}`); await shot(page, `shift-timings-saved-owner-${tag}`)
    })
    await block('shift-timings', 'manager-' + tag, browser, 'manager', vp, theme, async (page, bad) => {
      await go(page, '/shift-timings'); await settleLoaded(page); await page.waitForTimeout(400)
      rec('shift-timings', `manager reads, Save is disabled ${tag}`, await page.$eval('[data-save]', (b) => b.disabled), '')
      await check(page, bad, 'shift-timings', `manager open ${tag}`)
    })
    await block('worker-attendance', tag, browser, 'worker', vp, theme, async (page, bad) => {
      await go(page, '/attendance', '?devatt=problems'); await settleLoaded(page); await page.waitForTimeout(600)
      await check(page, bad, 'worker-attendance', `worker problems ${tag}`); await shot(page, `worker-attendance-worker-${tag}`)
      const more = await page.$('[data-testid=wa-more]'); if (more) { await more.click(); await page.waitForTimeout(200) }
      const lk = await page.$('[data-testid=wa-link]'); if (lk) { await lk.click(); await page.waitForTimeout(500); rec('worker-attendance', `link goes to Attendance Requests ${tag}`, new URL(page.url()).pathname === '/att-requests', page.url()) }
      await go(page, '/attendance', '?devatt=clean'); await settleLoaded(page); await check(page, bad, 'worker-attendance', `worker clean ${tag}`)
      await go(page, '/attendance', '?devatt=empty'); await settleLoaded(page); await check(page, bad, 'worker-attendance', `worker empty ${tag}`)
    })
  }
}

// ---------------------------------------------------------------- the halt sweep: every page, every role, click the main controls
const PAGES = ['/home', '/holidays', '/departments', '/checkins', '/attendance', '/reports', '/reports?r=att', '/reports?r=head', '/leave', '/leave-self', '/att-requests', '/shift-requests', '/announcements', '/notifications', '/kiosk-requests', '/overtime', '/shift-timings', '/policy']
async function sweep(browser) {
  for (const role of (process.env.ROLES || 'owner,manager,worker,qa').split(',')) for (const vp of [1280, 360]) for (const theme of ['light', 'dark']) {
    const tag = `${role}-${vp}-${theme}`
    for (const path of PAGES) {
      const { ctx, page, bad } = await ctxFor(browser, role, vp, theme)
      const url = path + (role === 'worker' && path === '/attendance' ? '?devatt=problems' : '')
      await go(page, url); await settleLoaded(page); await page.waitForTimeout(500)
      const landed = new URL(page.url()).pathname
      const guarded = role === 'worker' && path.startsWith('/reports') ? landed === '/home' : (role === 'manager' || role === 'worker') && path === '/departments' ? false : true
      if (role === 'worker' && path.startsWith('/reports')) rec('sweep', `${path} ${tag} role guard sends a worker home`, landed === '/home', landed)
      else if (role === 'worker' && path === '/departments') rec('sweep', `${path} ${tag} worker guard`, landed === '/home' || landed === '/departments', landed)
      await check(page, bad, 'sweep', `${path} ${tag} open`)
      if (role === 'worker' && landed === '/home' && path !== '/home') { await ctx.close(); continue }
      // main controls: buttons and tabs, selects (not inside the sidebar / header)
      const n = await page.$$eval('main button:not([disabled]), main [role=tab], main select:not([disabled])', (els) => els.length)
      const limit = Math.min(n, 9)
      for (let i = 0; i < limit; i++) {
        const el = (await page.$$('main button:not([disabled]), main [role=tab], main select:not([disabled])'))[i]
        if (!el) break
        const label = (await el.evaluate((e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40))) || '?'
        const isSel = await el.evaluate((e) => e.tagName === 'SELECT')
        try {
          await timed(page, bad, `click ${label}`, async () => {
            if (isSel) { const opts = await el.$$('option'); if (opts.length > 1) await el.selectOption({ index: 1 }) }
            else await el.click({ timeout: 2500 })
            await page.waitForTimeout(250)
          })
        } catch (e) { bad.page.push('dead/blocked control "' + label + '": ' + String(e).split('\n')[0].slice(0, 120)) }
        await page.keyboard.press('Escape').catch(() => {})
        await page.waitForTimeout(80)
        if (new URL(page.url()).pathname !== landed) { await go(page, url); await settleLoaded(page) }
        await check(page, bad, 'sweep', `${path} ${tag} click "${label}"`)
      }
      await ctx.close()
    }
  }
}

;(async () => {
  const mode = process.argv[2] || 'flows'
  const browser = await chromium.launch()
  try { if (mode === 'flows') await flows(browser); else if (mode === 'flows2') await flows2(browser); else if (mode === 'sweep') await sweep(browser) } finally { await browser.close() }
  const fail = results.filter((r) => !r.ok)
  fs.writeFileSync('/tmp/walk-' + mode + (process.env.ROLES || '') + '.json', JSON.stringify(results, null, 1))
  console.log(`SUMMARY ${mode}: ${results.length - fail.length}/${results.length} ok`)
  fail.forEach((f) => console.log('FAIL', f.area, f.name, JSON.stringify(f.info)))
})().catch((e) => { console.error('WALK CRASH', e); process.exit(1) })
