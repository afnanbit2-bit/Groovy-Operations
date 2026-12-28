// Vue portal (/hrm/ on the test copy, :8000) text for the same pages, for comparison with the React walk. TC_PASSWORD required.
const { chromium } = require('playwright'); const fs = require('fs')
const B = 'http://localhost:8000', PW = process.env.TC_PASSWORD
;(async () => {
  const b = await chromium.launch(), res = {}
  for (const [user, role] of [['afnan', 'owner'], ['mustafa', 'manager']]) {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } }), p = await ctx.newPage(); p.setDefaultTimeout(15000)
    await p.goto(B + '/?env=emulator'); await p.fill('#l-user', user); await p.fill('#l-pass', PW); await p.click('#login-btn'); await p.waitForTimeout(5000)
    for (const path of (process.env.PATHS || '/signup-requests,/advances,/leave,/payroll,/exits,/payslips,/org-setup,/my-team').split(',')) {
      await p.goto(B + '/hrm' + path); await p.waitForSelector('main', { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(2500)
      const t = ((await p.textContent('main').catch(() => '')) || '').replace(/\s+/g, ' ').trim()
      res[role + path] = { url: new URL(p.url()).pathname, chars: t.length, text: t.slice(0, 300) }
      await p.screenshot({ path: `/mnt/project-files/hrm-react/shots/testcopy-vue-${role}-1280-${path.slice(1)}.png` }).catch(() => {})
    }
    await ctx.close()
  }
  await b.close(); fs.writeFileSync('/tmp/vue-walk.json', JSON.stringify(res, null, 1)); for (const [k, v] of Object.entries(res)) console.log(k, v.url, v.chars, '|', v.text.slice(0, 160))
})()
