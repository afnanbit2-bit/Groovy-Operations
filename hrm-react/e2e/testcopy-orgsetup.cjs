// org-setup against the test copy's emulators with the repo's real rules: owner saves, reload shows it saved; manager is refused by the page. TC_PASSWORD required.
const { chromium } = require('playwright')
const B = process.env.BASE || 'http://localhost:5174', SH = '/mnt/project-files/hrm-react/shots/'
const res = []; const rec = (n, ok, i = '') => { res.push(ok); console.log(JSON.stringify({ name: n, ok, info: i })) }
async function login(b, user, vp) { const ctx = await b.newContext(vp === 360 ? { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 800 } }); const p = await ctx.newPage(); p.setDefaultTimeout(10000); p.logs = []
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) p.logs.push(m.text().slice(0, 200)) })
  await p.goto(B + '/home'); await p.fill('#tc-u', user); await p.fill('#tc-p', process.env.TC_PASSWORD); await p.click('button[type=submit]'); await p.waitForSelector('main'); return p }
;(async () => {
  const b = await chromium.launch()
  for (const vp of [1280, 360]) {
    const p = await login(b, 'afnan', vp)
    await p.goto(B + '/org-setup'); await p.waitForSelector('[data-testid=leads-table]')
    await p.screenshot({ path: SH + `testcopy-owner-${vp}-org-setup-before.png`, fullPage: true })
    const dept = await p.$$eval('[data-testid=leads-table] tbody tr td:first-child b', (e) => e[0].textContent)
    const sel = '#lead-' + dept.replace(/\W/g, '')
    const before = await p.$eval(sel, (e) => e.value)
    const opts = await p.$$eval(sel + ' option', (o) => o.map((x) => x.value).filter(Boolean))
    const pick = opts.find((o) => o !== before) || opts[0]
    await p.selectOption(sel, pick)
    const rts = await p.$$('[data-testid=reports-table] select'), rid = await rts[1].getAttribute('id'), rbefore = await rts[1].inputValue()
    const ropts = await rts[1].$$eval('option', (o) => o.map((x) => x.value).filter(Boolean)), rpick = ropts.find((o) => o !== rbefore && 'rt-' + o !== rid)
    await p.selectOption('#' + rid, rpick)
    await p.click('[data-testid=osu-save]'); await p.click('[data-testid=confirm-ok]'); await p.waitForTimeout(2500)
    const err = await p.textContent('[data-testid=osu-save-error]').catch(() => '')
    rec(`owner save accepted by the real rules ${vp}`, !err && await p.isDisabled('[data-testid=osu-save]'), err || p.logs.join(' | ').slice(0, 200))
    await p.reload(); await p.waitForSelector('[data-testid=leads-table]'); await p.waitForTimeout(800)
    rec(`lead persisted after reload ${vp}`, (await p.$eval(sel, (e) => e.value)) === pick, `${dept}: ${before} -> ${pick}`)
    rec(`reports-to persisted after reload ${vp}`, (await p.$eval('#' + rid, (e) => e.value)) === rpick, `${rbefore} -> ${rpick}`)
    await p.screenshot({ path: SH + `testcopy-owner-${vp}-org-setup-after.png`, fullPage: true })
    // put it back
    await p.selectOption(sel, before); await p.selectOption('#' + rid, rbefore); await p.click('[data-testid=osu-save]'); await p.click('[data-testid=confirm-ok]'); await p.waitForTimeout(4000)
    await p.reload(); await p.waitForSelector('[data-testid=leads-table]'); await p.waitForTimeout(800)
    rec(`restored ${vp}`, await p.isDisabled('[data-testid=osu-save]'), (await p.textContent('[data-testid=osu-save-error]').catch(() => '')) + ' lead=' + (await p.$eval(sel, (e) => e.value)))
    const m = await login(b, 'mustafa', vp); await m.goto(B + '/org-setup'); await m.waitForTimeout(2500)
    rec(`manager sees owner-only page ${vp}`, !!(await m.$('[data-testid=orgsetup-denied]')) || new URL(m.url()).pathname === '/home', new URL(m.url()).pathname)
    const w = await login(b, 'abbas', vp); await w.goto(B + '/org-setup'); await w.waitForTimeout(2000)
    rec(`worker cannot open it ${vp}`, new URL(w.url()).pathname === '/home' || !!(await w.$('[data-testid=orgsetup-denied]')), new URL(w.url()).pathname)
  }
  await b.close(); console.log('SUMMARY', res.filter(Boolean).length + '/' + res.length)
})()
