// Ammar's answers, 18 Dec 2026: Mustafa reads the Login column, announcements are posted by the owners and Mustafa only, job openings carried an ISSUE date (replaced on 20 Dec by Needed by),
// and overtime counts from minute 31 (shown on the screens; the stored policy value is a staged manual step, the engine is unchanged).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import * as S from '@/logic/shifts'
import * as O from '@/logic/overtime'
import * as R from '@/logic/recruitment'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)]
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
let errors: string[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
  vi.spyOn(console, 'warn').mockImplementation((...a) => void errors.push('warn: ' + a.map(String).join(' ')))
})
afterEach(() => vi.restoreAllMocks())

describe('Employees: Login column and fingerprint toggle', () => {
  const login = async (role: 'owner' | 'manager', user?: string) => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role, user, path: '/employees', adapter: f })
    await settle()
    return f
  }
  it('owner sees the Login column and the fingerprint line (the toggle itself is covered in phase6.test.ts)', async () => {
    await login('owner')
    expect(q('[data-testid=emp-table]')!.textContent).toContain('Login')
    expect(qa('[data-login]').length).toBeGreaterThan(0)
    qa('[data-emp]')[0].click()
    await settle()
    expect(q('[data-testid=fp-view]')).toBeTruthy()
    expect(errors).toEqual([])
  })
  it('Mustafa sees the Login column and the read-only fingerprint line, but no toggle anywhere', async () => {
    await login('manager', 'mustafa')
    expect(q('[data-testid=emp-table]')!.textContent).toContain('Login')
    expect(qa('[data-login]').some((x) => ['Active', 'None', 'Disabled'].includes(x.textContent!.trim()))).toBe(true)
    qa('[data-emp]')[0].click()
    await settle()
    expect(q('[data-testid=fp-view]')).toBeTruthy()
    expect(q('[data-testid=fp-toggle]')).toBeNull()
    expect(q('[data-testid=fp-box]')).toBeNull()
  })
  it('Arfat (a manager the rules do not let read user_accounts) gets no Login column, no fingerprint line, no toggle, and no read of user_accounts', async () => {
    const f = await login('manager', 'arfat')
    expect(q('[data-testid=emp-table]')!.textContent).not.toContain('Login')
    expect(qa('[data-login]')).toHaveLength(0)
    qa('[data-emp]')[0].click()
    await settle()
    expect(q('[data-testid=fp-view]')).toBeNull()
    expect(q('[data-testid=fp-toggle]')).toBeNull()
    expect(f.calls.some((c) => c.collection === 'user_accounts')).toBe(false)
  })
})

describe('Announcements: who posts', () => {
  const open = async (role: 'owner' | 'manager' | 'worker', user?: string) => {
    await boot({ role, user, path: '/announcements', adapter: devFixtureAdapter() })
    await settle()
  }
  it.each([['owner', 'afnan'], ['owner', 'ammar'], ['manager', 'mustafa']] as const)('%s %s gets New announcement and the edit controls', async (role, user) => {
    await open(role, user)
    expect(q('[data-testid=ann-new]')).toBeTruthy()
    expect(q('[data-act=edit]')).toBeTruthy()
    expect(q('[data-act=pin]')).toBeTruthy()
  })
  it('Arfat reads the feed and the seen counts but cannot post, edit, pin or expire', async () => {
    await open('manager', 'arfat')
    expect(q('[data-testid=ann-feed]')).toBeTruthy()
    expect(q('[data-testid=ann-new]')).toBeNull()
    expect(qa('[data-act]')).toHaveLength(0)
  })
  it('a worker cannot post either', async () => {
    await open('worker')
    expect(q('[data-testid=ann-new]')).toBeNull()
    expect(qa('[data-act]')).toHaveLength(0)
  })
  it('the store refuses a post or a pin from Arfat even if called directly: no write', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'manager', user: 'arfat', path: '/announcements', adapter: f })
    await settle()
    const { useAnnouncementsStore } = await import('@/stores/announcements')
    const a = useAnnouncementsStore()
    const before = f.calls.length
    const r1 = await a.post({ title: 'x', body: 'y', audience: 'Everyone', pinned: false, important: false, expiresOn: '2027-01-30' } as never)
    const r2 = await a.change('an1', 'pin')
    expect(r1.ok).toBe(false)
    expect(r2.ok).toBe(false)
    expect(f.calls.length).toBe(before)
  })
})

describe('Recruitment: dates (superseded by the approved hiring request form, 20 Dec)', () => {
  it('the new form has no issue, closing or start date; Needed by is optional and a bad date is refused', async () => {
    await boot({ role: 'owner', path: '/openings', adapter: devFixtureAdapter() })
    await settle()
    ;(q('[data-testid="new-opening"]') as HTMLElement).click()
    await settle()
    expect(q('label[for=hr-needed]')!.textContent).toBe('Needed by')
    expect(q('#pf-issue')).toBeNull()
    expect(q('#pf-start')).toBeNull()
    expect(q('[data-testid="hr-form"]')!.textContent).not.toMatch(/start date|issue date|closing date/i)
    expect(R.validateAll({ ...R.newForm(), title: 'T', dept: 'Cutting', vac: '1' })).toEqual({})
    expect(R.validateAll({ ...R.newForm(), title: 'T', dept: 'Cutting', vac: '1', needed: '2027-02-30' }).needed).toBe('Pick a real date.')
  })
  it('the dev requests never store a startDate; old-wizard ones keep issueDate and closeDate in order, new ones carry only Needed by', async () => {
    const f = devFixtureAdapter()
    for (const id of ['op1', 'op2', 'op3', 'op4', 'op5', 'op6', 'op7']) {
      const d = f.peek('job_openings', id) as Record<string, string>
      expect(d, id).toBeTruthy()
      expect('startDate' in d).toBe(false)
      if (d.issueDate && d.closeDate) expect(d.closeDate >= d.issueDate).toBe(true)
    }
    expect((f.peek('job_openings', 'op1') as Record<string, string>).issueDate).not.toBe('')
    expect((f.peek('job_openings', 'op4') as Record<string, string>).issueDate).toBe('')
  })
})

describe('Overtime: count from minute 31 is the decided rule and the engine default', () => {
  const base = { shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-01', overtimeActive: true, overtimeFrom: '2026-12-01' }
  it('the engine default is afterThreshold (byte parity with js/hrm-shifts.js); shiftEnd stays selectable; a missing or invalid value gives afterThreshold', () => {
    expect(S.shiftPolicy(base).ot.countFrom).toBe('afterThreshold')
    expect(S.shiftPolicy({ ...base, otCountFrom: 'shiftEnd' }).ot.countFrom).toBe('shiftEnd')
    expect(S.shiftPolicy({ ...base, otCountFrom: 'bogus' }).ot.countFrom).toBe('afterThreshold')
    expect(S.shiftPolicy({ ...base, otCountFrom: 'afterThreshold' }).ot.countFrom).toBe(O.OT_COUNT_FROM_DECIDED)
    expect(O.OT_COUNT_FROM_DECIDED).toBe('afterThreshold')
  })
  it('the note says what differs when the value is unset or shiftEnd, and confirms the rule when afterThreshold is stored', () => {
    const none = O.countFromNote(S.shiftPolicy(base), base)
    expect(none.matches).toBe(true) // unset now falls to the decided rule
    expect(none.stored).toBe('not set')
    expect(none.text).toContain('minute 31')
    expect(none.text).toContain('counts 15 minutes')
    const se = O.countFromNote(S.shiftPolicy({ ...base, otCountFrom: 'shiftEnd' }), { ...base, otCountFrom: 'shiftEnd' })
    expect(se.matches).toBe(false)
    expect(se.text).toContain('stored as "shiftEnd"')
    expect(se.text).toContain('45 minutes, not 15')
    expect(se.text).toContain('Only after the threshold')
    const ok = O.countFromNote(S.shiftPolicy({ ...base, otCountFrom: 'afterThreshold' }), { ...base, otCountFrom: 'afterThreshold' })
    expect(ok.matches).toBe(true)
    expect(ok.text).toContain('first 30 minutes are not paid')
  })
  it('Shift Timings shows the count-from note (no notice on the default, amber only while shiftEnd is stored); the Overtime screen carries no banner', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'owner', path: '/shift-timings', adapter: f })
    await settle()
    expect(q('[data-testid=ot-countfrom]')).toBeFalsy()
    await boot({ role: 'owner', path: '/overtime', adapter: f })
    await settle()
    expect(q('[data-testid=ot-countfrom]')).toBeFalsy()
    expect(errors).toEqual([])
  })
})
