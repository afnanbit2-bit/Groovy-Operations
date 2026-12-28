// Browser walk of the rebuilt screens against the dev server (npm run dev, http://localhost:5173), simulated sessions only.
// node e2e/walk.cjs [flows|sweep|shots] ; shots go to /mnt/project-files/hrm-react/shots/ ; results are printed as JSON lines and a summary.
const { chromium } = require('playwright')
const fs = require('fs')
const BASE = process.env.BASE || 'http://localhost:5173'
const SHOTS = '/mnt/project-files/hrm-react/shots/'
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

// ---------------------------------------------------------------- the halt sweep: every page, every role, click the main controls
const PAGES = ['/home', '/holidays', '/departments', '/checkins', '/attendance', '/reports', '/reports?r=att', '/reports?r=head']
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
  try { if (mode === 'flows') await flows(browser); else if (mode === 'sweep') await sweep(browser) } finally { await browser.close() }
  const fail = results.filter((r) => !r.ok)
  fs.writeFileSync('/tmp/walk-' + mode + (process.env.ROLES || '') + '.json', JSON.stringify(results, null, 1))
  console.log(`SUMMARY ${mode}: ${results.length - fail.length}/${results.length} ok`)
  fail.forEach((f) => console.log('FAIL', f.area, f.name, JSON.stringify(f.info)))
})().catch((e) => { console.error('WALK CRASH', e); process.exit(1) })
