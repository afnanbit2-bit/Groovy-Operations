// Browser walk of the people screens (Openings, Candidates, Interviews, Onboarding, Employees, Exits, MyProfile, MyTeam, PublicProfile, SignupRequests/SignupRequest, Policy, PolicyLog, KioskStation, Org setup)
// against the dev server (npm run dev, http://localhost:5173), simulated sessions only (fake adapter, fake sign-up API, no Firebase, no pay of anyone real).
// node e2e/people.cjs [flows|sweep|all] ; ONLY=<regex> limits areas ; shots go to /mnt/project-files/hrm-react/shots/ ; JSON lines + a summary; exit 1 on any failure.
const { chromium } = require('playwright')
const BASE = process.env.BASE || 'http://localhost:5173'
const SHOTS = process.env.SHOTS || '/mnt/project-files/hrm-react/shots/'
const VPS = { 360: { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, 1280: { viewport: { width: 1280, height: 800 } } }
const results = []
const rec = (area, name, ok, info) => { results.push({ area, name, ok, info }); console.log(JSON.stringify({ area, name, ok, info })) }

async function ctxFor(browser, role, vp, theme) {
  const ctx = await browser.newContext({ ...VPS[vp], colorScheme: theme })
  await ctx.addInitScript(([role, theme]) => {
    try {
      for (const k of ['devfloor', 'devholidays', 'devcards']) sessionStorage.setItem('hrm-portal-' + k, '1')
      sessionStorage.setItem('hrm-portal-devrole', role); sessionStorage.setItem('hrm-portal-devsignup', 'fake'); localStorage.setItem('groovy-theme', theme)
    } catch (e) {}
    window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null }
  }, [role, theme])
  const page = await ctx.newPage(); page.setDefaultTimeout(5000)
  const bad = { console: [], page: [], net: [], slow: [] }
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) bad.console.push(m.type() + ': ' + m.text().slice(0, 300)) })
  page.on('pageerror', (e) => bad.page.push(String(e).slice(0, 300)))
  page.on('request', (r) => { const u = r.url(); if (!/^(http:\/\/localhost:5173|data:|blob:|about:)/.test(u)) bad.net.push(u) })
  return { ctx, page, bad }
}
const go = async (page, path) => { await page.goto(BASE + path, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('main', { timeout: 15000 }); await page.waitForTimeout(400) }
async function settle(page, ms = 8000) { await page.waitForFunction(() => !document.querySelector('[data-testid="loader-logo"]'), null, { timeout: ms }).catch(() => {}); await page.waitForTimeout(150) }
const overflow = (page) => page.evaluate(() => {
  const w = document.documentElement.clientWidth, out = []
  if (document.documentElement.scrollWidth > w + 1) out.push('page scrolls sideways ' + document.documentElement.scrollWidth + '>' + w)
  document.querySelectorAll('main *').forEach((el) => {
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return
    if ((r.right > w + 1 || r.left < -1) && !el.closest('[class*="overflow-x"],[class*="overflow-auto"],[data-slot="table-container"],svg,[data-testid=orgchart]')) out.push(el.tagName + '.' + String(el.className).slice(0, 40) + ' left=' + Math.round(r.left) + ' right=' + Math.round(r.right))
  })
  return out.slice(0, 5)
})
const clipped = (page) => page.evaluate(() => [...document.querySelectorAll('main button, main b, main a, [role=tab]')].filter((el) => {
  if (el.closest('[class*="overflow-x"],[data-testid=orgchart],svg')) return false
  const cs = getComputedStyle(el); return (cs.overflow === 'hidden' || cs.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1 && !String(el.className).includes('truncate')
}).slice(0, 3).map((e) => e.textContent.slice(0, 30)))
async function check(page, bad, area, name, opts = {}) {
  const blank = await page.evaluate(() => (document.querySelector('main')?.innerText || '').trim().length < 15)
  const o = await overflow(page), c = await clipped(page)
  const spin = await page.evaluate(() => !!document.querySelector('[data-testid="loader-logo"]'))
  const dash = await page.evaluate(() => /—/.test(document.querySelector('main')?.innerText || ''))
  const problems = [...(blank ? ['blank main'] : []), ...(spin ? ['still loading'] : []), ...(dash ? ['em dash in copy'] : []), ...o, ...c.map((x) => 'clipped ' + x), ...bad.page, ...bad.console.filter((x) => !/Download the React DevTools|favicon/.test(x)), ...bad.net.map((n) => 'net ' + n), ...bad.slow]
  rec(area, name, problems.length === 0, problems.slice(0, 6))
  bad.console.length = bad.page.length = bad.net.length = bad.slow.length = 0
}
const timed = async (bad, label, fn) => { const t = Date.now(); await fn(); const ms = Date.now() - t; if (ms > 2000) bad.slow.push('slow ' + label + ' ' + ms + 'ms'); return ms }
const shot = async (page, name) => { const dlg = await page.$('[data-testid=dialog]'); await page.screenshot({ path: SHOTS + name + '.png', fullPage: !dlg }) }
const text = (page, sel = 'main') => page.evaluate((s) => document.querySelector(s)?.innerText || '', sel)
const wait = (page, sel, ms = 6000) => page.waitForSelector(sel, { timeout: ms })
async function block(area, tag, browser, role, vp, theme, fn) {
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(area)) return
  let c
  try { c = await ctxFor(browser, role, vp, theme); await fn(c.page, c.bad) }
  catch (e) { rec(area, 'FLOW ' + tag, false, String(e).split('\n')[0].slice(0, 220)); if (c) await c.page.screenshot({ path: SHOTS + 'fail-' + area + '-' + tag + '.png' }).catch(() => {}) }
  finally { if (c) await c.ctx.close().catch(() => {}) }
}
const VIEWS = process.env.ALLVIEWS ? [[1280, 'light'], [1280, 'dark'], [360, 'light'], [360, 'dark']] : [[1280, 'light'], [360, 'dark']]

// ---------------------------------------------------------------- flows (end to end, owner at both sizes, then the role checks)
async function flows(browser) {
  for (const [vp, theme] of VIEWS) {
    const tag = `${vp}-${theme}`
    await block('signup', tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/signup-requests'); await settle(page); await wait(page, '[data-testid=signup-requests]')
      await check(page, bad, 'signup', `owner list ${tag}`); await shot(page, `signup-list-owner-${tag}`)
      await page.click('[data-testid=add-request]'); await page.click('[data-testid=add-confirm]')
      rec('signup', `add with empty form refused ${tag}`, (await text(page, '[data-testid=add-error]')).length > 3, '')
      await page.fill('#se-an', 'Walk Worker'); await page.fill('#se-am', '0999'); await page.fill('#se-ac', '123456'); await page.fill('#se-ap', '0300 0000000')
      await shot(page, `signup-add-owner-${tag}`)
      await timed(bad, 'add', async () => { await page.click('[data-testid=add-confirm]'); await page.waitForSelector('[data-testid=dialog]', { state: 'detached', timeout: 6000 }) })
      rec('signup', `added request shows in the list ${tag}`, /Walk Worker/.test(await text(page)), '')
      await page.click('[data-row]:has-text("Worker B")'); await wait(page, '[data-testid=signup-request]'); await settle(page)
      await check(page, bad, 'signup', `owner detail ${tag}`); await shot(page, `signup-detail-owner-${tag}`)
      await page.click('[data-testid=reject]'); await page.click('[data-testid=reject-confirm]')
      rec('signup', `reject without reason refused ${tag}`, /Write a reason/.test(await text(page, '[data-testid=dialog]')), '')
      await page.fill('#se-rr', 'Walk test reason'); await page.click('[data-testid=reject-confirm]'); await page.waitForTimeout(500)
      await check(page, bad, 'signup', `owner after reject ${tag}`)
    })
    await block('org-setup', tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/org-setup'); await settle(page); await wait(page, '[data-testid=org-setup]')
      rec('org-setup', `no "not wired" banner ${tag}`, !(await page.$('[data-testid=not-wired]')), '')
      await check(page, bad, 'org-setup', `owner open ${tag}`); await shot(page, `org-setup-owner-${tag}`)
      rec('org-setup', `save disabled until a change ${tag}`, await page.isDisabled('[data-testid=osu-save]'), '')
      const sel = await page.$('#lead-' + (await page.$$eval('[data-testid=leads-table] tbody tr td:first-child b', (e) => e[0].textContent.replace(/\W/g, ''))))
      if (sel) await sel.selectOption({ index: 1 })
      rec('org-setup', `change enables save ${tag}`, !(await page.isDisabled('[data-testid=osu-save]')), '')
      await page.click('[data-testid=seat-add]'); await page.click('[data-testid=seat-ok]')
      rec('org-setup', `seat validation ${tag}`, /Enter a title/.test(await text(page, '[data-testid=dialog]')), '')
      await page.fill('#sd-t', 'Walk seat'); await page.selectOption('#sd-s', 'vacant'); await page.selectOption('#sd-d', { index: 1 }); await page.selectOption('#sd-r', { index: 1 }); await page.selectOption('#sd-o', '1')
      await shot(page, `org-setup-seat-owner-${tag}`)
      await page.click('[data-testid=seat-ok]'); await page.waitForSelector('[data-testid=dialog]', { state: 'detached' })
      rec('org-setup', `seat added ${tag}`, /Walk seat/.test(await text(page, '[data-testid=seats-table]')), '')
      await page.click('[data-act=seat-del]'); await page.click('[data-testid=confirm-ok]'); await page.waitForTimeout(200)
      rec('org-setup', `seat removed ${tag}`, !/Walk seat/.test(await text(page, 'main')), '')
      // a loop is flagged and blocks Save (mockup: loops and too-deep chains block, the rest warn)
      const rts = await page.$$('[data-testid=reports-table] select')
      const v0 = await rts[0].getAttribute('id'), v1 = await rts[1].getAttribute('id')
      const idOf = (id) => id.replace(/^rt-/, '')
      await page.selectOption('#' + v0, idOf(v1)); await page.selectOption('#' + v1, idOf(v0))
      rec('org-setup', `loop flagged ${tag}`, /Loop/.test(await text(page, '[data-testid=issues]').catch(() => '')), '')
      await shot(page, `org-setup-loop-owner-${tag}`)
      await page.click('[data-testid=osu-save]'); await page.click('[data-testid=confirm-ok]'); await page.waitForTimeout(300)
      rec('org-setup', `loop blocks save ${tag}`, /Fix the loop/.test(await text(page, '[data-testid=osu-save-error]').catch(() => '')), '')
      await page.selectOption('#' + v0, ''); await page.selectOption('#' + v1, '')
      await page.click('[data-testid=osu-discard]'); await page.click('[data-testid=confirm-ok]'); await page.waitForTimeout(200)
      rec('org-setup', `discard clears the change ${tag}`, await page.isDisabled('[data-testid=osu-save]'), '')
      if (sel) await sel.selectOption({ index: 1 })
      await page.click('[data-testid=osu-save]'); await page.click('[data-testid=confirm-ok]'); await page.waitForTimeout(600)
      rec('org-setup', `save writes (fake adapter) ${tag}`, /Org chart saved/.test(await text(page, '[data-testid=toast]').catch(() => '') + await text(page)) && await page.isDisabled('[data-testid=osu-save]'), '')
      await check(page, bad, 'org-setup', `owner after save ${tag}`)
    })
    await block('candidates', tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/candidates'); await settle(page); await wait(page, '[data-testid=candidates]')
      await check(page, bad, 'candidates', `owner list ${tag}`); await shot(page, `candidates-owner-${tag}`)
      await page.click('[data-testid=add-candidate]'); await page.click('[data-testid=cand-save]')
      rec('candidates', `empty name refused ${tag}`, (await text(page, '[data-testid=cand-error]')).length > 3, '')
      await page.fill('#sa-an', 'Walk Candidate'); await page.fill('#sa-ap', '0300-0000000')
      await shot(page, `candidates-add-owner-${tag}`)
      await timed(bad, 'add candidate', async () => { await page.click('[data-testid=cand-save]'); await page.waitForTimeout(500) })
      await check(page, bad, 'candidates', `owner after add ${tag}`)
    })
    await block('openings', tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/openings'); await settle(page); await wait(page, '[data-testid=openings]')
      await check(page, bad, 'openings', `owner list ${tag}`); await shot(page, `openings-owner-${tag}`)
      const row = await page.$('[data-testid=openings-table] a, [data-testid=openings-table] [role=link], [data-testid=openings-table] button')
      if (row) { await row.click(); await page.waitForTimeout(500); await check(page, bad, 'openings', `owner detail ${tag}`); await shot(page, `openings-detail-owner-${tag}`) }
      await go(page, '/openings'); await settle(page); await page.click('[data-testid=new-opening]'); await wait(page, '[data-testid=hr-approval-hint]'); await shot(page, `openings-form-${tag}`)
      await page.getByLabel('Role title*').fill('Line helper'); await page.getByLabel('Department*').selectOption({ index: 1 }).catch(() => page.getByLabel('Department*').fill('Production')); await page.getByLabel('Openings*').fill('2')
      await page.click('[data-testid=hr-save]'); await wait(page, '[data-testid=hr-approval]'); await page.waitForTimeout(300); await shot(page, `openings-approval-${tag}`)
      rec('openings', `a new request waits for the other owner, the rest is locked ${tag}`, !!(await page.$('[data-testid=hr-locked]')) && !(await page.$('[data-testid=add-channel]')), '')
      await check(page, bad, 'openings', `owner approval ${tag}`)
    })
    await block('policy', tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/policy'); await settle(page)
      await check(page, bad, 'policy', `owner ${tag}`); await shot(page, `policy-owner-${tag}`)
      await go(page, '/policy-log'); await settle(page)
      rec('policy-log', `no raw JSON ${tag}`, !/\{"|\[\{/.test(await text(page)), '')
      await check(page, bad, 'policy-log', `owner ${tag}`); await shot(page, `policy-log-owner-${tag}`)
    })
    await block('kiosk', tag, browser, 'owner', vp, theme, async (page, bad) => {
      await go(page, '/kiosk-station'); await settle(page)
      await check(page, bad, 'kiosk', `owner ${tag}`); await shot(page, `kiosk-owner-${tag}`)
    })
    await block('my-team', tag, browser, 'worker', vp, theme, async (page, bad) => {
      await go(page, '/my-team'); await settle(page)
      await check(page, bad, 'my-team', `worker ${tag}`); await shot(page, `my-team-worker-${tag}`)
      rec('my-team', `worker sees no pay ${tag}`, !/Rs\.? ?\d|PKR/.test(await text(page)), '')
    })
  }
}

// ---------------------------------------------------------------- halt sweep: every page, every role, both sizes and themes, every tab, then each control once
const PAGES = ['/openings', '/candidates', '/interviews', '/onboarding', '/employees', '/exits', '/my-profile', '/my-team', '/signup-requests', '/policy', '/policy-log', '/kiosk-station', '/org-setup', '/signup-request/SR-001']
async function sweep(browser) {
  for (const role of (process.env.ROLES || 'owner,manager,worker,qa').split(','))
    for (const [vp, theme] of VIEWS) {
      if (process.env.ONLY && !new RegExp(process.env.ONLY).test('sweep')) continue
      let c
      try {
        c = await ctxFor(browser, role, vp, theme)
        for (const path of PAGES) {
          await go(c.page, path); await settle(c.page)
          const home = new URL(c.page.url()).pathname === '/home'
          await check(c.page, c.bad, 'sweep', `${role} ${vp} ${theme} ${path}${home ? ' (sent home)' : ''}`)
          if (home) continue
          for (const t of await c.page.$$eval('[role=tab]', (e) => e.map((x) => x.textContent.trim().slice(0, 30)))) {
            try { await c.page.click(`main [role=tab]:has-text("${t}")`, { timeout: 2000 }); await settle(c.page); await check(c.page, c.bad, 'sweep', `${role} ${vp} ${theme} ${path} tab ${t}`) } catch (e) { rec('sweep', `${role} ${vp} ${theme} ${path} tab ${t}`, false, 'dead tab') }
          }
          if (process.env.CLICKS) {
            const n = Math.min((await c.page.$$('main button:not([disabled])')).length, 12)
            for (let i = 0; i < n; i++) {
              const el = (await c.page.$$('main button:not([disabled])'))[i]; if (!el) break
              const label = (await el.evaluate((e) => (e.getAttribute('aria-label') || e.textContent || '?').trim().slice(0, 40))) || '?'
              try { await timed(c.bad, 'click ' + label, async () => { await el.click({ timeout: 2500 }); await c.page.waitForTimeout(200) }) } catch (e) { c.bad.page.push('dead control "' + label + '"') }
              await c.page.keyboard.press('Escape').catch(() => {}); await c.page.waitForTimeout(60)
              if (new URL(c.page.url()).pathname !== new URL(BASE + path, BASE).pathname) { await go(c.page, path); await settle(c.page) }
              await check(c.page, c.bad, 'sweep', `${role} ${vp} ${theme} ${path} click "${label}"`)
            }
          }
          await shot(c.page, `sweep-${role}-${vp}-${theme}-${path.replace(/\W+/g, '_')}`)
        }
      } catch (e) { rec('sweep', `${role} ${vp} ${theme}`, false, String(e).split('\n')[0].slice(0, 200)) } finally { if (c) await c.ctx.close().catch(() => {}) }
    }
}

;(async () => {
  const mode = process.argv[2] || 'all'
  const browser = await chromium.launch()
  try { if (mode === 'all' || mode === 'flows') await flows(browser); if (mode === 'all' || mode === 'sweep') await sweep(browser) } finally { await browser.close() }
  const fail = results.filter((r) => !r.ok)
  console.log(`SUMMARY ${mode}: ${results.length - fail.length}/${results.length} ok`)
  fail.forEach((f) => console.log('FAIL', f.area, f.name, JSON.stringify(f.info)))
  process.exit(fail.length ? 1 : 0)
})().catch((e) => { console.error('WALK CRASH', e); process.exit(1) })
