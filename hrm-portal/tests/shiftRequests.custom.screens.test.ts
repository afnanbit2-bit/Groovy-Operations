// PR B screens: the New request dialog in custom and whole-department mode, the live preview line, the Standing badge in the list, and what reaches the adapter.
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
const set = (el: HTMLElement | null, v: string) => {
  const e = el as HTMLInputElement
  e.value = v
  e.dispatchEvent(new Event('input', { bubbles: true }))
  e.dispatchEvent(new Event('change', { bubbles: true }))
}
let errors: string[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
  vi.spyOn(console, 'warn').mockImplementation((...a) => void errors.push('warn: ' + a.map(String).join(' ')))
})
afterEach(() => vi.restoreAllMocks())
const WRITES = ['set', 'add', 'update', 'transact']
async function open() {
  const a = devFixtureAdapter()
  await boot({ role: 'owner', path: '/shift-requests', adapter: a })
  await settle()
  q('[data-testid=new-shift-request]')!.click()
  await settle()
  return a
}
const adds = (a: ReturnType<typeof devFixtureAdapter>) => a.calls.filter((c) => c.collection === 'shift_requests' && WRITES.includes(c.op))

describe('New request: custom shift', () => {
  it('Custom shift is the last option; picking it shows Start, End, Lunch and the live line from the real policy values', async () => {
    await open()
    expect(q('[data-testid=sr-custom]')).toBeNull()
    const opts = qa('#sr-s option')
    expect(opts[opts.length - 1].textContent).toBe('Custom shift')
    set(q('#sr-s'), 'custom')
    await settle()
    expect(q('[data-testid=sr-custom]')).toBeTruthy()
    for (const id of ['sr-cs', 'sr-ce', 'sr-cl']) expect(q('#' + id), id).toBeTruthy()
    expect(q('[data-testid=sr-preview]')!.textContent).toContain('Late after 9:30 am, overtime from 5:31 pm') // default 9:00 am to 5:00 pm, grace 30, overtime from minute 31
    set(q('#sr-cs'), '08:00')
    set(q('#sr-ce'), '18:00')
    await settle()
    expect(q('[data-testid=sr-preview]')!.textContent).toContain('Late after 8:30 am, overtime from 6:31 pm')
    expect(q('[data-testid=sr-preview]')!.textContent).toContain('Grace is 30 minutes after the start. Overtime counts from minute 31 after the end.')
    expect(errors).toEqual([])
  })
  it('an end before the start shows the error in place of the line and nothing is sent', async () => {
    const a = await open()
    set(q('#sr-s'), 'custom')
    await settle()
    set(q('#sr-cs'), '17:00')
    set(q('#sr-ce'), '09:00')
    set(q('#sr-n'), 'Short day for a hospital visit.')
    await settle()
    expect(q('[data-testid=sr-preview]')!.textContent).toBe('End time must be after the start time.')
    q('[data-testid=sr-send]')!.click()
    await settle()
    expect(q('[data-testid=sr-error]')!.textContent).toBe('The end time must be after the start time.')
    expect(adds(a)).toHaveLength(0)
  })
  it('a valid custom request for one person stores the times and the lunch', async () => {
    const a = await open()
    set(q('#sr-p'), 'EMP-0046')
    set(q('#sr-s'), 'custom')
    await settle()
    set(q('#sr-cs'), '08:00')
    set(q('#sr-ce'), '16:00')
    set(q('#sr-cl'), '45')
    set(q('#sr-f'), '2026-12-21')
    set(q('#sr-t'), '2026-12-21')
    set(q('#sr-n'), 'Hospital appointment in the afternoon.')
    await settle()
    q('[data-testid=sr-send]')!.click()
    await settle()
    expect(adds(a)).toHaveLength(1)
    expect(adds(a)[0].data).toMatchObject({ scope: 'person', employeeId: 'EMP-0046', shift: 'custom', customStart: '08:00', customEnd: '16:00', customLunch: 45, fromDate: '2026-12-21', toDate: '2026-12-21', status: 'waiting' })
    expect(qa('[data-pill=custom]').length).toBeGreaterThan(0)
  })
})

describe('New request: one person, dates optional', () => {
  it('the Set dates switch shows for a person too; off hides From and To and shows the standing note', async () => {
    await open()
    expect(q('[data-testid=sr-dates]')).toBeTruthy()
    expect(q('#sr-f')).toBeTruthy()
    q('[data-testid=sr-send]')!.click()
    await settle()
    expect(q('[data-testid=sr-error]')).toBeTruthy()
    q('[data-testid=sr-dates]')!.click()
    await settle()
    expect(q('[data-testid=sr-error]')).toBeNull() // the old message goes when the switch changes
    expect(q('#sr-f')).toBeNull()
    expect(q('#sr-t')).toBeNull()
    const note = q('[data-testid=sr-standing-note]')!
    expect(note.textContent).toContain('applies to this person from the day it is decided')
    expect(note.textContent).toContain("It does not change this person's usual shift")
    expect(note.classList.contains('note-box')).toBe(true)
    q('[data-testid=sr-dates]')!.click()
    await settle()
    expect(q('#sr-f')).toBeTruthy()
  })
  it('a standing custom request for one person is stored with no dates and shows Standing, On approval and No end date', async () => {
    const a = await open()
    set(q('#sr-p'), 'EMP-0046')
    set(q('#sr-s'), 'custom')
    await settle()
    set(q('#sr-cs'), '08:00')
    set(q('#sr-ce'), '16:00')
    q('[data-testid=sr-dates]')!.click()
    await settle()
    set(q('#sr-n'), 'Permanent early hours for this person.')
    await settle()
    q('[data-testid=sr-send]')!.click()
    await settle()
    expect(adds(a)).toHaveLength(1)
    expect(adds(a)[0].data).toMatchObject({ scope: 'person', employeeId: 'EMP-0046', shift: 'custom', fromDate: '', toDate: '', status: 'waiting' })
    const card = qa('[data-req]')[0]
    expect(card.querySelector('[data-pill=standing]')!.textContent).toBe('Standing')
    expect(card.querySelector('[data-pill=dept]')).toBeNull()
    expect(card.textContent).toContain('From: On approval')
    expect(card.textContent).toContain('To: No end date')
  })
  it('with the switch on, From after To is refused and nothing is saved', async () => {
    const a = await open()
    set(q('#sr-f'), '2026-12-23')
    set(q('#sr-t'), '2026-12-21')
    set(q('#sr-n'), 'Covering the delivery desk.')
    await settle()
    q('[data-testid=sr-send]')!.click()
    await settle()
    expect(q('[data-testid=sr-error]')!.textContent).toBe('Pick a From day, and a To day that is the same or later.')
    expect(adds(a)).toHaveLength(0)
  })
})

describe('New request: whole department', () => {
  it('the toggle swaps Person for Department with the people count, and Set dates controls From and To', async () => {
    await open()
    expect(q('#sr-d')).toBeNull()
    q('[data-scope=department]')!.click()
    await settle()
    expect(q('#sr-p')).toBeNull()
    expect(q('#sr-d')).toBeTruthy()
    expect(qa('#sr-d option').map((o) => o.textContent)).toContain('Stitching')
    set(q('#sr-d'), 'Merchandising')
    await settle()
    expect(q('[data-testid=sr-dept-note]')!.textContent).toMatch(/Applies to everyone in this department between From and To\. Merchandising has \d+ (person|people)\./)
    expect(q('#sr-f')).toBeTruthy()
    q('[data-testid=sr-dates]')!.click()
    await settle()
    expect(q('#sr-f')).toBeNull()
    expect(q('#sr-t')).toBeNull()
    expect(q('[data-testid=sr-standing-note]')!.textContent).toContain('It does not change the department')
    expect(q('[data-testid=sr-dept-note]')!.textContent).toContain('with no end date')
  })
  it('a standing department request (dates off) is stored with no dates', async () => {
    const a = await open()
    q('[data-scope=department]')!.click()
    await settle()
    set(q('#sr-d'), 'Merchandising')
    set(q('#sr-s'), 'custom')
    await settle()
    set(q('#sr-cs'), '10:00')
    set(q('#sr-ce'), '18:00')
    q('[data-testid=sr-dates]')!.click()
    await settle()
    set(q('#sr-n'), 'New standing hours for the department.')
    await settle()
    q('[data-testid=sr-send]')!.click()
    await settle()
    expect(adds(a)).toHaveLength(1)
    expect(adds(a)[0].data).toMatchObject({ scope: 'department', department: 'Merchandising', employeeId: 'dept:Merchandising', employeeName: 'Merchandising', shift: 'custom', fromDate: '', toDate: '', status: 'waiting' })
    const card = qa('[data-req]')[0]
    expect(card.querySelector('[data-pill=standing]')!.textContent).toBe('Standing')
    expect(card.querySelector('[data-pill=dept]')!.textContent).toBe('Whole department')
    expect(card.textContent).toContain('From: On approval')
    expect(card.textContent).toContain('To: No end date')
    expect(card.textContent).toMatch(/Applies to: All \d+ (person|people) in Merchandising/)
  })
  it('a department request with dates keeps both days, and Standing is not shown', async () => {
    const a = await open()
    q('[data-scope=department]')!.click()
    await settle()
    set(q('#sr-d'), 'Stitching')
    set(q('#sr-f'), '2026-12-21')
    set(q('#sr-t'), '2026-12-23')
    set(q('#sr-n'), 'Short days while the generator is fixed.')
    await settle()
    q('[data-testid=sr-send]')!.click()
    await settle()
    expect(adds(a)[0].data).toMatchObject({ scope: 'department', department: 'Stitching', fromDate: '2026-12-21', toDate: '2026-12-23', shift: 'cutting' })
    expect(qa('[data-req]')[0].querySelector('[data-pill=standing]')).toBeNull()
  })
})

describe('Standing requests in the list and on the Departments page', () => {
  const standing = (extra: Record<string, unknown>) => ({
    scope: 'department', employeeId: 'dept:Merchandising', employeeName: 'Merchandising', department: 'Merchandising', shift: 'custom', customStart: '10:00', customEnd: '18:00', customLunch: 60,
    fromDate: '', toDate: '', reason: 'New standing hours.', status: 'waiting', requestedBy: 'afnan', requestedByName: 'Afnan', createdAt: Date.now() - 1000, decidedBy: '', decidedByName: '', decidedAt: 0, decisionNote: '', ...extra,
  })
  it('the list shows Standing, Whole department and Custom shift pills, From On approval and To No end date', async () => {
    const a = devFixtureAdapter()
    await a.set('shift_requests', 'st1', standing({}), { merge: false })
    await boot({ role: 'owner', path: '/shift-requests', adapter: a })
    await settle()
    const c = q('[data-req=st1]')!
    expect(['standing', 'dept', 'custom'].map((k) => !!c.querySelector(`[data-pill=${k}]`))).toEqual([true, true, true])
    expect(c.textContent).toContain('Asked for: Custom: 10:00 am to 6:00 pm, 1 hour lunch')
    expect(c.textContent).toContain('From: On approval')
    expect(c.textContent).toContain('To: No end date')
    expect(errors).toEqual([])
  })
  it('approving it patches only the decision keys; the Departments page then shows the standing note and the default shift is untouched', async () => {
    const a = devFixtureAdapter()
    await a.set('shift_requests', 'st1', standing({}), { merge: false })
    const { router } = await boot({ role: 'owner', path: '/shift-requests', adapter: a })
    await settle()
    q('[data-req=st1] [data-act=approve]')!.click()
    await settle()
    const up = a.calls.filter((c) => c.collection === 'shift_requests' && c.op === 'update')
    expect(up).toHaveLength(1)
    expect(Object.keys(up[0].data as object).sort()).toEqual(['decidedAt', 'decidedBy', 'decidedByName', 'decisionNote', 'status'])
    expect(a.calls.filter((c) => c.collection === 'settings' && WRITES.includes(c.op))).toHaveLength(0)
    await router.push('/departments')
    await settle()
    const row = q('[data-dept=Merchandising]')!
    expect(row.querySelector('[data-standing]')!.textContent).toMatch(/^Standing request: Custom: 10:00 am to 6:00 pm, 1 hour lunch, from \d{1,2} \w{3} \d{4}$/)
  })
})
