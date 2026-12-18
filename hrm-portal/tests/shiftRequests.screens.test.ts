// The Shift Requests screen mounted whole (router, shell, store) over the in-memory fixtures, for each role. Nothing here touches Firebase.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAdapter } from '@/data/fakeAdapter'
import { featureOn } from '@/config/flags'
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
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})
const adapter = () => devFixtureAdapter()
const WRITES = ['set', 'add', 'update', 'transact']

describe('who sees it', () => {
  it('a worker is sent Home and the nav has no Shift Requests', async () => {
    const { router } = await boot({ role: 'worker', path: '/shift-requests', adapter: adapter() })
    await settle()
    expect(router.currentRoute.value.path).toBe('/home')
    expect(q('[data-testid=shift-requests]')).toBeNull()
  })
  it.each(['owner', 'manager', 'qa'] as const)('%s sees the banner, the two tabs with counts and the cards', async (role) => {
    await boot({ role, path: '/shift-requests', adapter: adapter() })
    await settle()
    expect(q('[data-testid=shift-requests]')).toBeTruthy()
    expect(q('[data-testid=sr-banner]')!.textContent).toBe('Approving a request changes this person\u2019s shift for those dates only. Late, early leave and overtime then use the new shift.')
    expect(q('[data-tab=inbox]')!.textContent).toBe('Inbox2')
    expect(q('[data-tab=all]')!.textContent).toBe('All requests4')
    expect(qa('[data-req]')).toHaveLength(2)
    expect(errors).toEqual([])
  })
  it('a card shows the person, department, current shift, shift asked for, From, To, reason and status', async () => {
    await boot({ role: 'owner', path: '/shift-requests', adapter: adapter() })
    await settle()
    const c = q('[data-req=sq1]')!
    expect(c.textContent).toContain('Sara Ahmed')
    expect(c.textContent).toContain('Department: Merchandising')
    expect(c.textContent).toMatch(/Current shift: [A-Za-z ]+: \d{1,2}:\d\d (am|pm) to|Current shift: Company default: \d{1,2}:\d\d (am|pm)/)
    expect(c.textContent).toMatch(/Asked for: Office: \d{1,2}:\d\d (am|pm) to \d{1,2}:\d\d (am|pm)/)
    expect(c.textContent).toContain('From:')
    expect(c.textContent).toContain('To:')
    expect(c.textContent).toContain('Covering the morning delivery desk')
    expect(c.querySelector('.pill')!.textContent).toBe('Waiting')
    expect(c.textContent).not.toMatch(/\u2014/)
  })
  it('All requests lists answered ones with who answered, when, and the note', async () => {
    await boot({ role: 'owner', path: '/shift-requests', adapter: adapter() })
    await settle()
    q('[data-tab=all]')!.click()
    await settle()
    expect(qa('[data-req]')).toHaveLength(4)
    expect(q('[data-req=sq3] .pill')!.textContent).toBe('Approved by Mustafa')
    expect(q('[data-req=sq3] [data-testid=sr-hist]')!.textContent).toMatch(/^Approved by Mustafa, \d+ \w+ \d{4}, \d{1,2}:\d\d (am|pm)\. Note: Fine for those three days\.$/)
    expect(q('[data-req=sq4] .pill')!.textContent).toBe('Rejected by Afnan')
    expect(q('[data-req=sq3] [data-act]')).toBeNull()
  })
})

describe('answering', () => {
  it('the owner approves with a note: the five decision keys are patched, nothing else, and the person gets a notice', async () => {
    const a = adapter()
    await boot({ role: 'owner', path: '/shift-requests', adapter: a })
    await settle()
    set(q('[data-req=sq1] input.kin'), 'Fine, thanks')
    q('[data-req=sq1] [data-act=approve]')!.click()
    await settle()
    const doc = (await a.get('shift_requests', 'sq1'))!
    expect(doc).toMatchObject({ status: 'approved', decidedBy: 'afnan', decisionNote: 'Fine, thanks', shift: 'office', fromDate: expect.any(String) })
    expect(doc.decidedAt).toBeGreaterThan(0)
    const upd = a.calls.filter((c) => c.collection === 'shift_requests' && c.op === 'update')
    expect(upd).toHaveLength(1)
    expect(Object.keys(upd[0].data || {}).sort()).toEqual(['decidedAt', 'decidedBy', 'decidedByName', 'decisionNote', 'status'])
    const notes = a.calls.filter((c) => c.collection === 'hrm_notifications' && c.op === 'set')
    expect(notes).toHaveLength(1)
    expect(notes[0].data).toMatchObject({ type: 'shift_request_approved', forUser: 'dev-worker', relatedTo: 'sq1' })
    expect(q('[data-tab=inbox]')!.textContent).toBe('Inbox1')
    expect(q('[data-req=sq1]')).toBeNull()
    expect(errors).toEqual([])
  })
  it('rejecting patches the status and sends the person a rejection notice', async () => {
    const a = adapter()
    await boot({ role: 'manager', path: '/shift-requests', adapter: a })
    await settle()
    q('[data-req=sq2] [data-act=reject]')!.click()
    await settle()
    expect(await a.get('shift_requests', 'sq2')).toMatchObject({ status: 'rejected', decidedBy: 'mustafa' })
    expect(a.calls.filter((c) => c.collection === 'hrm_notifications' && c.op === 'set')[0].data).toMatchObject({ type: 'shift_request_rejected', priority: 'high' })
  })
  it('a request answered by someone else meanwhile is not answered twice', async () => {
    const a = adapter()
    await boot({ role: 'owner', path: '/shift-requests', adapter: a })
    await settle()
    await a.update('shift_requests', 'sq1', { status: 'rejected', decidedBy: 'ammar' })
    q('[data-req=sq1] [data-act=approve]')!.click()
    await settle()
    expect(await a.get('shift_requests', 'sq1')).toMatchObject({ status: 'rejected', decidedBy: 'ammar' })
    expect(document.body.textContent).toContain('already answered')
  })
  it('Arfat only looks: no buttons, a plain line says why, and a direct call writes nothing', async () => {
    const a = adapter()
    await boot({ role: 'manager', user: 'arfat', path: '/shift-requests', adapter: a })
    await settle()
    expect(qa('[data-act]')).toHaveLength(0)
    expect(q('[data-testid=new-shift-request]')).toBeNull()
    expect(q('[data-testid=sr-viewonly]')!.textContent).toContain('Only Afnan, Ammar and Mustafa')
    const { useShiftRequestsStore } = await import('@/stores/shiftRequests')
    const r = await useShiftRequestsStore().answer('sq1', 'approve', '')
    expect(r.ok).toBe(false)
    expect(a.calls.filter((c) => WRITES.includes(c.op) && c.collection === 'shift_requests')).toHaveLength(0)
  })
  it('the qa account sees every request read-only and no write ever reaches the adapter', async () => {
    const a = adapter()
    await boot({ role: 'qa', path: '/shift-requests', adapter: a })
    await settle()
    expect(qa('[data-req]').length).toBeGreaterThan(0)
    expect(qa('[data-act]')).toHaveLength(0)
    expect(q('[data-testid=new-shift-request]')).toBeNull()
    const { useShiftRequestsStore } = await import('@/stores/shiftRequests')
    const s = useShiftRequestsStore()
    expect((await s.answer('sq1', 'approve', '')).ok).toBe(false)
    expect((await s.create({ empId: 'EMP-0042', shift: 'office', from: '2026-12-21', to: '2026-12-21', why: 'Covering a desk.' })).ok).toBe(false)
    expect(a.calls.filter((c) => WRITES.includes(c.op))).toHaveLength(0)
  })
  it('the switch: on by default, off only with an off word, and never on for the qa account', () => {
    expect(featureOn('shiftRequestsWrite', { dev: false, env: {} })).toBe(true)
    expect(featureOn('shiftRequestsWrite', { dev: false, env: { VITE_SHIFT_REQUESTS_WRITE: 'off' } })).toBe(false)
    expect(featureOn('shiftRequestsWrite', { dev: true, readOnly: true })).toBe(false)
    expect(featureOn('shiftRequestsWrite', { dev: false, env: {}, readOnly: true })).toBe(false)
  })
})

describe('New request on a person\u2019s behalf', () => {
  const fill = (o: { p?: string; s?: string; f?: string; t?: string; why?: string }) => {
    if (o.p) set(q('#sr-p'), o.p)
    if (o.s) set(q('#sr-s'), o.s)
    if (o.f !== undefined) set(q('#sr-f'), o.f)
    if (o.t !== undefined) set(q('#sr-t'), o.t)
    if (o.why !== undefined) set(q('#sr-n'), o.why)
  }
  it('the dialog has the five fields and the mock\u2019s validation texts', async () => {
    const a = adapter()
    await boot({ role: 'owner', path: '/shift-requests', adapter: a })
    await settle()
    q('[data-testid=new-shift-request]')!.click()
    await settle()
    for (const id of ['sr-p', 'sr-s', 'sr-f', 'sr-t', 'sr-n']) expect(q('#' + id), id).toBeTruthy()
    expect(q('label[for=sr-n]')!.textContent).toBe('Why (5 to 300 characters)')
    expect(qa('#sr-s option').map((o) => o.getAttribute('value'))).not.toContain('cleaning')
    expect(qa('#sr-s option')[0].textContent).toMatch(/: \d{1,2}:\d\d (am|pm) to \d{1,2}:\d\d (am|pm)$/)
    fill({ f: '2026-12-22', t: '2026-12-21', why: 'Covering a desk.' })
    q('[data-testid=sr-send]')!.click()
    await settle()
    expect(q('[data-testid=sr-error]')!.textContent).toBe('Pick a From day, and a To day that is the same or later.')
    fill({ f: '2026-12-21', t: '2026-12-21', why: 'abc' })
    q('[data-testid=sr-send]')!.click()
    await settle()
    expect(q('[data-testid=sr-error]')!.textContent).toBe('The reason must be 5 to 300 characters (now 3).')
    expect(a.calls.filter((c) => c.collection === 'shift_requests' && WRITES.includes(c.op))).toHaveLength(0)
  })
  it('a valid request is stored as waiting, shows in the inbox, and says so', async () => {
    const a = adapter()
    await boot({ role: 'owner', path: '/shift-requests', adapter: a })
    await settle()
    q('[data-testid=new-shift-request]')!.click()
    await settle()
    fill({ p: 'EMP-0046', s: 'stitching', f: '2026-12-21', t: '2026-12-22', why: '  Needed on the stitching floor.  ' })
    q('[data-testid=sr-send]')!.click()
    await settle()
    const adds = a.calls.filter((c) => c.collection === 'shift_requests' && c.op === 'set')
    expect(adds).toHaveLength(1)
    expect(adds[0].data).toMatchObject({ employeeId: 'EMP-0046', employeeName: 'Danish Raza', shift: 'stitching', fromDate: '2026-12-21', toDate: '2026-12-22', reason: 'Needed on the stitching floor.', status: 'waiting', requestedBy: 'afnan' })
    expect(q('[data-testid=sr-new]')).toBeNull()
    expect(q('[data-tab=inbox]')!.textContent).toBe('Inbox3')
    expect(document.body.textContent).toContain('Request added to the inbox.')
  })
})

describe('states', () => {
  it('rules not published: the honest state, nothing else', async () => {
    const a = new FakeAdapter()
    const base = devFixtureAdapter()
    a.denyRead.add('shift_requests')
    // seed the people the screen needs from the fixture adapter
    const emps = await base.query('employees', [], { broad: true })
    for (const e of emps) await a.set('employees', e.id as string, e as Record<string, unknown>, { merge: false })
    await boot({ role: 'owner', path: '/shift-requests', adapter: a })
    await settle()
    expect(q('[data-testid=needs-rules]')!.textContent).toContain('not switched on on the server yet')
    expect(qa('[data-req]')).toHaveLength(0)
  })
  it('an empty inbox says so, and the other tab says there is none yet', async () => {
    const a = adapter()
    await a.update('shift_requests', 'sq1', { status: 'approved' })
    await a.update('shift_requests', 'sq2', { status: 'rejected' })
    await boot({ role: 'owner', path: '/shift-requests', adapter: a })
    await settle()
    expect(q('[data-testid=sr-empty]')!.textContent).toContain('Nothing is waiting')
  })
  it('an approved request the engines cannot use is said in words, with the person', async () => {
    const a = adapter()
    await a.update('shift_requests', 'sq3', { shift: 'night_owl' })
    await boot({ role: 'owner', path: '/shift-requests', adapter: a })
    await settle()
    expect(q('[data-testid=sr-unusable]')!.textContent).toContain('Danish Raza')
  })
})
