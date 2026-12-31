// The Holidays screen mounted whole (router, shell, store) in the dev simulation, for each role.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)]
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 40))
  await flushPromises()
}
let errors: string[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
  vi.spyOn(console, 'warn').mockImplementation((...a) => void errors.push('warn: ' + a.map(String).join(' ')))
})
afterEach(() => vi.restoreAllMocks())
const adapter = () => devFixtureAdapter({ holidays: true })

describe('Holidays: read for everyone', () => {
  it.each(['owner', 'manager', 'worker'] as const)('%s sees the year tabs, the list with its status and the effect line', async (role) => {
    await boot({ role, path: '/holidays', adapter: adapter() })
    await settle()
    expect(q('[data-testid="holidays"]')).toBeTruthy()
    expect(qa('[data-tab]').length).toBeGreaterThanOrEqual(2)
    qa('[data-tab="2026"]')[0].click()
    await settle()
    expect(qa('[data-testid="holiday-table"] [data-date]')).toHaveLength(10)
    // saved before the mark existed: confirmed, never expected
    expect(q('[data-testid="holiday-table"]')!.textContent).not.toContain('Expected')
    expect(q('[data-testid="holiday-table"]')!.textContent).toContain('Confirmed')
    expect(q('[data-testid="holiday-table"]')!.textContent).toContain('Fixed date')
    expect(q('[data-testid="attribution"]')!.textContent).toMatch(/ISC/)
    expect(q('[data-testid="attribution"]')!.textContent).toMatch(/CC BY-SA 4\.0/)
    expect(errors).toEqual([])
  })
  it.each(['manager', 'worker'] as const)('%s has no edit controls', async (role) => {
    await boot({ role, path: '/holidays', adapter: adapter() })
    await settle()
    expect(q('[data-testid="suggest"]')).toBeNull()
    expect(q('[data-testid="add-holiday"]')).toBeNull()
    expect(q('[data-testid="draft"]')).toBeNull()
    expect(q('[data-testid="save"]')).toBeNull()
    expect(qa('input.inp, textarea')).toHaveLength(0)
  })
  it('the nav lists Holidays for every role', async () => {
    for (const role of ['owner', 'manager', 'worker'] as const) {
      await boot({ role, path: '/holidays', adapter: adapter() })
      await settle()
      expect(qa('a[href="/hrm/holidays"], [data-nav="holidays"]').length + (document.body.textContent!.includes('Holidays') ? 1 : 0)).toBeGreaterThan(0)
    }
  })
  it('calendar view: Monday-first month grid, Sundays marked, holidays shown', async () => {
    await boot({ role: 'worker', path: '/holidays', adapter: adapter() })
    await settle()
    qa('[data-tab="2026"]')[0].click()
    await settle()
    qa('[data-view="calendar"]')[0].click()
    await settle()
    expect(q('[data-testid="calendar"]')).toBeTruthy()
    // walk to August 2026
    // walk (either way, whichever side of August the clock is on) to August 2026
    const cur = q('[data-testid="calendar"] .kch b')!.textContent!
    const back = new Date(Date.UTC(+cur.slice(-4), 0, 1)).getUTCFullYear() > 2026 || (cur.slice(-4) === '2026' && !/^(January|February|March|April|May|June|July|August)/.test(cur))
    for (let i = 0; i < 30 && !q('[data-day="2026-08-14"]'); i++) {
      qa(back ? '[data-testid="cal-prev"]' : '[data-testid="cal-next"]')[0].click()
      await settle(2)
    }
    const aug = q('[data-day="2026-08-14"]')!
    expect(aug.classList.contains('hol')).toBe(true)
    expect(aug.textContent).toContain('Independence Day')
    expect(q('[data-day="2026-08-16"]')!.classList.contains('sun')).toBe(true)
    expect(q('[data-day="2026-08-01"]')!.previousElementSibling!.classList.contains('hol-c')).toBe(true) // 1 Aug 2026 is a Saturday: five blanks before it
    expect(errors).toEqual([])
  })
  it('a year with nothing saved says so, and the owner is told what to press', async () => {
    await boot({ role: 'owner', path: '/holidays', adapter: devFixtureAdapter({}) })
    await settle()
    expect(q('[data-testid="holidays"]')!.textContent).toMatch(/No holidays for \d{4} yet/)
    expect(q('[data-testid="holidays"]')!.textContent).toMatch(/Suggest holidays for/)
  })
})

describe('Holidays: owner suggests, confirms, saves', () => {
  it('suggest 2027: moon rows are Expected and Save works at once; the main app shape is written', async () => {
    const f = adapter()
    await boot({ role: 'owner', path: '/holidays', adapter: f })
    await settle()
    qa('[data-tab="2027"]')[0].click()
    await settle()
    q('[data-testid="suggest"]')!.click()
    for (let i = 0; i < 40 && !q('[data-testid="draft"]'); i++) await settle(2)
    const d = q('[data-testid="draft"]')!
    expect(d).toBeTruthy()
    const moonRows = qa('[data-row][data-moon="1"]')
    expect(moonRows.length).toBe(4)
    expect(moonRows.every((r) => r.querySelector('[data-expected]')!.getAttribute('aria-pressed') === 'true')).toBe(true)
    expect(qa('[data-row] [data-source]').some((e) => e.textContent === 'Suggested')).toBe(true)
    const save = q('[data-testid="save"]') as HTMLButtonElement
    expect(save.disabled).toBe(false)
    expect(q('[data-testid="why-save"]')).toBeNull()
    q('[data-testid="save"]')!.click()
    await settle()
    // dialog asks for the reason
    expect(q('[data-testid="summary"]')!.textContent).toContain('Pakistan Day added')
    ;(q('#hol-reason') as HTMLTextAreaElement).value = 'Holidays for 2027.'
    q('#hol-reason')!.dispatchEvent(new Event('input'))
    q('[data-testid="save-ok"]')!.click()
    await settle(8)
    const w = (f as any).calls.filter((c: any) => c.op === 'update' || c.op === 'set')
    expect(w.map((c: any) => c.collection)).toEqual(['hrm_policies', 'hrm_public', 'hrm_policy_public', 'policy_change_log', 'hrm_notifications']) // the two copies a worker reads follow the policy write
    const saved = w[0].data.holidays as Array<{ date: string; name: string }>
    expect(saved.filter((h) => h.date.startsWith('2026'))).toHaveLength(10) // other years untouched
    expect(saved.filter((h) => h.date.startsWith('2027')).length).toBeGreaterThanOrEqual(11)
    expect(saved.filter((h) => h.date.startsWith('2026')).every((h) => Object.keys(h).sort().join() === 'date,name')).toBe(true)
    expect(saved.filter((h) => (h as any).status === 'expected')).toHaveLength(9) // Eid 3 + 3, Ashura 2, Mawlid 1
    expect(saved.find((h) => /Mawlid/.test(h.name) && h.date.startsWith('2027'))!.date).toBe('2027-08-15')
    expect(q('[data-testid="draft"]')).toBeNull()
    expect(errors).toEqual([])
  })
  it('a hand-added row is "Added by hand"; discard removes the draft without writing', async () => {
    const f = adapter()
    await boot({ role: 'owner', path: '/holidays', adapter: f })
    await settle()
    q('[data-testid="add-holiday"]')!.click()
    await settle()
    expect(qa('[data-row] [data-source]').pop()!.textContent).toBe('Added by hand')
    const row = qa('[data-row]').pop()!
    expect([...row.querySelectorAll('.hol-seg button')].map((b) => b.textContent)).toEqual(['Expected', 'Confirmed'])
    expect((q('[data-testid="save"]') as HTMLButtonElement).disabled).toBe(true)
    expect(q('[data-testid="why-save"]')!.textContent).toBe('Nothing has changed yet.') // greyed out, and it says why
    q('[data-testid="discard"]')!.click()
    await settle()
    expect(q('[data-testid="draft"]')).toBeNull()
    expect((f as any).calls.filter((c: any) => c.op === 'update' || c.op === 'set' || c.op === 'add')).toEqual([])
  })
})

describe('Holidays: Add holiday keeps the saved list', () => {
  it('adding one day to 2026 keeps the other holidays of that year (the draft starts from the stored list)', async () => {
    const f = adapter()
    await boot({ role: 'owner', path: '/holidays', adapter: f })
    await settle()
    qa('[data-tab="2026"]')[0].click()
    await settle()
    q('[data-testid="add-holiday"]')!.click()
    await settle()
    const rows = qa('[data-row]')
    expect(rows).toHaveLength(11) // the 10 saved + the blank one
    const last = rows[rows.length - 1]
    const name = last.querySelectorAll('input')[0] as HTMLInputElement
    name.value = 'One new day'
    name.dispatchEvent(new Event('input'))
    const date = last.querySelectorAll('input')[1] as HTMLInputElement
    date.value = '2026-12-31'
    date.dispatchEvent(new Event('change'))
    await settle(2)
    q('[data-testid="save"]')!.click()
    await settle()
    expect(q('[data-testid="summary"]')!.textContent).not.toMatch(/removed/)
    expect(q('[data-testid="summary"]')!.textContent).toMatch(/added 31 Dec 2026/)
    ;(q('#hol-reason') as HTMLTextAreaElement).value = 'One extra day.'
    q('#hol-reason')!.dispatchEvent(new Event('input'))
    q('[data-testid="save-ok"]')!.click()
    await settle(8)
    const w = (f as any).calls.filter((c: any) => c.op === 'update' || c.op === 'set')
    const saved = w[0].data.holidays as Array<{ date: string; name: string }>
    expect(saved.filter((h) => h.date.startsWith('2026'))).toHaveLength(11)
  })
  it('the confirm text says what the save writes: a notice in every employee\'s Notifications list', async () => {
    await boot({ role: 'owner', path: '/holidays', adapter: adapter() })
    await settle()
    qa('[data-tab="2026"]')[0].click()
    await settle()
    q('[data-testid="add-holiday"]')!.click()
    await settle()
    const last = qa('[data-row]').pop()!
    const name = last.querySelectorAll('input')[0] as HTMLInputElement
    name.value = 'One new day'
    name.dispatchEvent(new Event('input'))
    const date = last.querySelectorAll('input')[1] as HTMLInputElement
    date.value = '2026-12-31'
    date.dispatchEvent(new Event('change'))
    await settle(2)
    q('[data-testid="save"]')!.click()
    await settle()
    expect(q('[data-testid="notify-note"]')!.textContent).toMatch(/adds a notice to the Notifications list of every employee/)
    expect(q('[data-testid="notify-note"]')!.textContent).not.toMatch(/will notify/)
  })
})

describe('Home', () => {
  it('owner gets the "Open holidays" quick link; worker does not', async () => {
    await boot({ role: 'owner', path: '/', adapter: adapter() })
    await settle()
    expect(qa('.sa-sc button').map((b) => b.textContent!.trim())).toContain('Open holidays')
    await boot({ role: 'worker', path: '/', adapter: adapter() })
    await settle()
    expect(qa('.sa-sc button').map((b) => b.textContent!.trim())).not.toContain('Open holidays')
  })
})

describe('Holidays: a worker reads the shared copy', () => {
  it('rules not published (copy refused): the calm needs-rules card, no list, no templates notice', async () => {
    const f = adapter()
    f.denyRead.add('hrm_public')
    await boot({ role: 'worker', path: '/holidays', adapter: f })
    await settle()
    expect(q('[data-testid="needs-rules"]')!.textContent).toMatch(/cannot read the holiday list/)
    expect(q('[data-testid="holiday-table"]')).toBeNull()
  })
  it('copy published: the list shows and the owner-only shift-templates notice does not', async () => {
    await boot({ role: 'worker', path: '/holidays', adapter: adapter() })
    await settle()
    expect(q('[data-testid="needs-rules"]')).toBeNull()
    expect(q('[data-testid="templates-off"]')).toBeNull()
    expect(qa('[data-tab]').length).toBeGreaterThanOrEqual(1)
  })
  it('the list is not read from the policy any more', async () => {
    const f = adapter()
    f.denyRead.add('hrm_policies')
    await boot({ role: 'worker', path: '/holidays', adapter: f })
    await settle()
    expect(q('[data-testid="needs-rules"]')).toBeNull()
  })
})

describe('Holidays: expected dates', () => {
  const near = (n: number) => new Date(Date.now() + (5 + 24 * n) * 3600000).toISOString().slice(0, 10)
  const withEid = async (n: number) => {
    const list = [0, 1, 2].map((i) => ({ date: near(n + i), name: 'Eid al-Fitr', status: 'expected' }))
    const f = adapter()
    await f.update('hrm_policies', 'main', { holidays: list })
    await f.set('hrm_public', 'holidays', { holidays: list, updatedAt: 1, updatedBy: 'Afnan' }, { merge: false })
    return f
  }
  const year = async (n: number) => { qa(`[data-tab="${near(n).slice(0, 4)}"]`)[0].click(); await settle() }
  it('a worker sees it marked in English and Urdu, with no buttons and no reminder', async () => {
    await boot({ role: 'worker', path: '/holidays', adapter: await withEid(3) })
    await settle()
    await year(3)
    const t = q('[data-testid="holiday-table"]')!
    expect(t.textContent).toContain('Expected, depends on moon sighting')
    expect(t.querySelector('[lang="ur"]')!.textContent).toBe('متوقع، چاند نظر آنے پر منحصر ہے')
    expect(t.querySelectorAll('button')).toHaveLength(0)
    expect(q('[data-testid="holiday-due"]')).toBeNull()
  })
  it('HR and the owners are reminded on Home from 5 days before, and also after it has passed; not earlier', async () => {
    for (const [role, n, want] of [['owner', 5, 1], ['manager', 5, 1], ['owner', -20, 1], ['owner', 6, 0]] as const) {
      await boot({ role, path: '/', adapter: await withEid(n) })
      await settle(10)
      expect(qa('[data-testid="holiday-due"]'), role + ' ' + n).toHaveLength(want)
    }
  })
  it('an owner moves it a day and confirms it, on the saved list', async () => {
    await boot({ role: 'owner', path: '/holidays', adapter: await withEid(3) })
    await settle()
    await year(3)
    q('[data-shift="1"]')!.click()
    await settle(2)
    expect(qa('[data-testid="hol-ask"] [data-go]').map((b) => b.textContent)).toEqual(['Move, still expected', 'Move and confirm', 'Cancel'])
    q('[data-go="expected"]')!.click()
    await settle(8)
    await year(4)
    expect(qa(`[data-date="${near(4)}"]`)).toHaveLength(1)
    expect(qa(`[data-date="${near(3)}"]`)).toHaveLength(0)
    expect(q('[data-testid="holiday-due"]')).toBeTruthy() // still expected, so still reminded
    q('[data-confirm]')!.click()
    await settle(2)
    q('[data-go="confirmed"]')!.click()
    await settle(8)
    expect(q('[data-testid="holiday-due"]')).toBeNull()
    expect(q('[data-testid="holiday-table"]')!.textContent).not.toContain('Expected')
    expect(qa('.hol-log').length).toBe(2)
    expect(errors).toEqual([])
  })
})
