// The worker's own Attendance: the day tags, the month counters, the mirror of the shift rules and the screen. The judgement is the staff engine's own, so the cross-check below
// compares the worker's counters with computeRange / the staff Daily row for the same punches.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import { workerMonth, correctionsFromRequests, type WorkerInput } from '@/logic/workerAttendance'
import { SHIFT_MIRROR_KEYS, shiftMirrorOf, shiftMirrorRead, shiftMirrorSame, touchesShiftMirror } from '@/logic/shiftMirror'
import * as A from '@/logic/attendance'
import type { DayData } from '@/data/attendanceSource'
import { devFixtureAdapter } from '@/data/devFixtures'
import { __setAttendanceSourceForTest } from '@/data/provider'
import { devAttendanceSource } from '@/data/devAttendance'
import { boot, flushPromises } from './helpers'

const TODAY = '2026-12-22' // a Tuesday
const POL = { shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-01', attendanceCountsFrom: '2026-12-01', defaultShiftStart: '09:00', defaultShiftEnd: '18:00', lateGraceMinutes: 30, lateCountBeforeAbsent: 3, earlyLeaveCountBeforeAbsent: 3, missingOutCountBeforeAbsent: 3, earlyLeaveDeductFrom: '2027-01-05', holidays: [{ date: '2026-12-25', name: 'Quaid-e-Azam Day' }] }
const ME = { _id: 'EMP-1', name: 'Sara', k40UserId: '17', department: '', joinDate: '2020-01-01', status: 'active' }
const P = (date: string, t: string, type = 'in') => ({ date, time: t, type, timestamp: date + ' ' + t + ':00' })
const day = (date: string, a: string, b?: string) => [P(date, a), ...(b ? [P(date, b, 'out')] : [])]
const input = (punches: WorkerInput['punches'], policy: Record<string, unknown> | null = POL, extra: Partial<WorkerInput> = {}): WorkerInput => ({ me: ME, policy, punches, today: TODAY, ...extra })
const row = (m: ReturnType<typeof workerMonth>, d: string) => m.days.find((x) => x.date === d)!

describe('workerMonth day states', () => {
  const punches = {
    [TODAY]: day(TODAY, '09:01'),
    '2026-12-21': day('2026-12-21', '09:02', '18:04'),
    '2026-12-19': day('2026-12-19', '09:44', '18:03'), // late by 14 (grace 30)
    '2026-12-17': day('2026-12-17', '09:03'), // In, no Out
    '2026-12-15': day('2026-12-15', '09:00', '17:10'), // left 50 early
  }
  const m = workerMonth(input(punches))
  it('a normal day is one quiet line with no bar and no tag', () => {
    const d = row(m, '2026-12-21')
    expect(d).toMatchObject({ kind: 'normal', bar: '', tags: [], line: '9:02 am to 6:04 pm', hours: '9 h 2 min' })
  })
  it('a working day with no punch at all is red with No punch', () => {
    const d = row(m, '2026-12-16')
    expect(d).toMatchObject({ kind: 'nopunch', bar: 'red', problem: true })
    expect(d.tags).toEqual([{ text: 'No punch', tone: 'red' }])
  })
  it('In with no Out is red with No punch-out, and the banner names the day', () => {
    const d = row(m, '2026-12-17')
    expect(d).toMatchObject({ kind: 'noout', bar: 'red', line: 'In 9:03 am, Out --' })
    expect(d.tags[0]).toEqual({ text: 'No punch-out', tone: 'red' })
    expect(m.banner).toBe("You didn't punch out on 17 Dec.")
    expect(m.missingOutDays).toEqual(['2026-12-17'])
  })
  it('late and early leave days get the softer orange tag, with the minutes', () => {
    expect(row(m, '2026-12-19')).toMatchObject({ kind: 'late', bar: 'amber', tags: [{ text: 'Late by 14 min', tone: 'amber' }] })
    expect(row(m, '2026-12-15')).toMatchObject({ kind: 'early', bar: 'amber', tags: [{ text: 'Left 50 min early', tone: 'amber' }] })
  })
  it('today with an In and no Out is still at work, never red, never in the banner', () => {
    expect(row(m, TODAY)).toMatchObject({ kind: 'pending', bar: '', line: 'In 9:01 am, still at work' })
    expect(m.missingOutDays).not.toContain(TODAY)
  })
  it('Sundays and holidays are muted with no bar; a day with no punch today is not red', () => {
    expect(row(m, '2026-12-20')).toMatchObject({ kind: 'off', bar: '', line: 'Day off', problem: false })
    const h = workerMonth(input({ ...punches }, { ...POL }, { today: '2026-12-26' }))
    expect(row(h, '2026-12-25')).toMatchObject({ kind: 'off', bar: '', line: 'Holiday' })
    const n = workerMonth(input({}, POL))
    expect(row(n, TODAY)).toMatchObject({ kind: 'pending', bar: '' })
    expect(n.hasAnyPunch).toBe(false)
  })
  it('a month with punches and no problem day is clean', () => {
    const ok = workerMonth(input({ '2026-12-21': day('2026-12-21', '09:00', '18:01'), '2026-12-18': day('2026-12-18', '09:00', '18:01') }))
    expect(ok.clean).toBe(false) // the other working days have no punch: red, so not clean
    const all: WorkerInput['punches'] = {}
    for (let d = 1; d <= 22; d++) {
      const iso = `2026-12-${String(d).padStart(2, '0')}`
      if (![6, 13, 20].includes(d)) all[iso] = day(iso, '09:00', '18:01')
    }
    all['2026-12-25'] = []
    const c = workerMonth(input(all))
    expect(c.clean).toBe(true)
    expect(c.banner).toBe('')
  })
})

describe('workerMonth counters', () => {
  const punches = { '2026-12-19': day('2026-12-19', '09:44', '18:03'), '2026-12-17': day('2026-12-17', '09:03'), '2026-12-15': day('2026-12-15', '09:00', '17:10'), '2026-12-14': day('2026-12-14', '09:40', '18:01') }
  it('late counts now; early leave and no punch-out wait for the deduct-from date and never claim a deduction before it', () => {
    const m = workerMonth(input(punches))
    const [l, e, o] = m.counters
    expect([l.n, l.live, l.sub]).toEqual([2, true, 'Counts now'])
    expect([e.n, e.live, e.sub]).toEqual([1, false, 'From 5 Jan 2027'])
    expect([o.n, o.live, o.sub]).toEqual([1, false, 'From 5 Jan 2027'])
    expect(m.rule).toContain('from 5 Jan 2027, 3 of these cost a day')
    expect(m.hint).toBe("One more late day and 1 day's pay is cut.")
    const text = JSON.stringify(m.days.filter((d) => d.kind === 'early' || d.kind === 'noout').map((d) => d.cost))
    expect(text).toContain('from 5 Jan 2027')
    expect(text).not.toContain('cost a day')
  })
  it('after the date, early leave and no punch-out count now, and only the days from that date count', () => {
    const pol = { ...POL, earlyLeaveDeductFrom: '2026-12-16' }
    const m = workerMonth(input(punches, pol))
    const [, e, o] = m.counters
    expect([e.n, e.live, e.sub]).toEqual([0, true, 'Counts now']) // the 15th is before the date
    expect([o.n, o.live]).toEqual([1, true])
    expect(row(m, '2026-12-17').cost).toBe('Counts as no punch-out. 3 cost a day.')
    expect(row(m, '2026-12-15').cost).toBe('Counts toward 3 from 5 Jan 2027.'.replace('5 Jan 2027', '16 Dec 2026'))
  })
  it('no deduct-from date: honest wording, no date invented', () => {
    const m = workerMonth(input(punches, { ...POL, earlyLeaveDeductFrom: '' }))
    expect(m.counters[1].sub).toBe('Not counted for pay yet')
    expect(m.rule).toContain('not counted for pay yet')
  })
  it('the same numbers as the staff engine (computeRange) and the staff Daily rows', () => {
    const data: Record<string, DayData | null> = {}
    Object.entries(punches).forEach(([d, l]) => (data[d] = { '17': Object.fromEntries(l.map((p, i) => ['p' + i, p])) }))
    const r = A.computeRange({ employees: [ME], policies: POL, data, startDay: '2026-12-01', endDay: TODAY, today: TODAY })
    const t = r.byEmp['EMP-1']
    const m = workerMonth(input(punches))
    expect(m.counters[0].n).toBe(t.late)
    expect(m.counters[1].n).toBe(t.early)
    expect(m.counters[2].n).toBe(t.missingOut)
    for (const d of Object.keys(punches)) {
      const s = A.dailyRows({ employees: [ME], policies: POL, date: d, day: data[d], today: TODAY })[0]
      const w = row(m, d)
      expect(w.tags.some((x) => x.text.startsWith('Late'))).toBe(s.status === 'late')
      expect(w.kind === 'noout').toBe(s.noOut)
      expect(w.tags.some((x) => x.text.startsWith('Left'))).toBe(s.early)
    }
  })
  it('an approved Attendance Request clears the day the way HR approval did', () => {
    const req = { _id: 'r', employeeId: 'EMP-1', employeeName: 'Sara', employeeUsername: 'sara', day: '2026-12-17', reason: 'Forgot to punch', fix: 'OUT', time: '18:00', note: 'Forgot to punch out', status: 'approved', createdAt: 1, decidedBy: 'mustafa', decidedByName: 'Mustafa', decidedAt: 2, decisionNote: '' } as never
    const m = workerMonth(input(punches, POL, { corrMap: correctionsFromRequests(ME, [req]) }))
    expect(row(m, '2026-12-17').kind).toBe('normal')
    expect(m.counters[2].n).toBe(0)
    expect(m.banner).toBe('')
  })
})

describe('workerMonth when the shift cannot be resolved', () => {
  it('shows hours only: no tags, no bars, no counters', () => {
    const m = workerMonth(input({ '2026-12-19': day('2026-12-19', '09:44', '18:03'), '2026-12-17': day('2026-12-17', '09:03') }, null))
    expect(m.judged).toBe(false)
    expect(m.counters).toEqual([])
    expect(m.days.every((d) => d.bar === '' && d.tags.length === 0)).toBe(true)
    expect(row(m, '2026-12-19').line).toBe('In 9:44 am to 6:03 pm')
    expect(m.banner).toBe('')
  })
})

describe('the shift rules mirror (hrm_public/shifts)', () => {
  it('carries exactly the keys the engine needs, and says when it is stale', () => {
    const pol = { ...POL, hrmSecret: 'x', lastUpdatedAt: 5 }
    const c = shiftMirrorOf(pol, 9, 'Afnan')
    expect(Object.keys(c).sort()).toEqual([...Object.keys(POL).filter((k) => k !== 'holidays'), 'updatedAt', 'updatedBy'].sort())
    expect(shiftMirrorSame(c, pol)).toBe(true)
    expect(shiftMirrorSame(c, { ...pol, lateGraceMinutes: 10 })).toBe(false)
    expect(shiftMirrorSame(null, pol)).toBe(false)
    expect(shiftMirrorRead(c)!.lateGraceMinutes).toBe(30)
    expect(touchesShiftMirror('lateGraceMinutes')).toBe(true)
    expect(touchesShiftMirror('paygrades')).toBe(false)
  })
  it('the main app writes the same keys (js/hrm-shifts.js hshiftMirror)', () => {
    const src = readFileSync(resolve(__dirname, '../../js/hrm-shifts.js'), 'utf8')
    const keys = /const HSHIFT_MIRROR_KEYS=(\[[^\]]*\]);/.exec(src)![1]
    expect(runInNewContext(keys)).toEqual([...SHIFT_MIRROR_KEYS])
    const hm = /function hshiftMirror\(p,now,by\)\{[\s\S]*?\n\}/.exec(src)![0]
    const out = runInNewContext(`const HSHIFT_MIRROR_KEYS=${keys};${hm};JSON.stringify(hshiftMirror({lateGraceMinutes:30,paygrades:1},7,'A'))`)
    expect(JSON.parse(out)).toEqual({ lateGraceMinutes: 30, updatedAt: 7, updatedBy: 'A' })
    expect(readFileSync(resolve(__dirname, '../../js/hrm.js'), 'utf8')).toContain("doc(db,'hrm_public','shifts')")
  })
})

afterEach(() => {
  history.replaceState({}, '', '/')
  __setAttendanceSourceForTest(null)
})
/** the dev feed is built once per page from the address, so a test sets the address first and then hands the screen a fresh one */
const feed = () => __setAttendanceSourceForTest(devAttendanceSource())
async function settle(n = 8) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 40))
  await flushPromises()
}
const q = (s: string) => document.querySelector<HTMLElement>(s)

describe('the worker screen', () => {
  // pinned to a Thursday (Date only): the fake month skips Sundays, so on a Friday its "In, no Out" day (5 days back) disappears
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T07:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  it('shows the banner with a link to Attendance Requests, the three counters and read-only days (no Fix button)', async () => {
    history.replaceState({}, '', '/?devatt=problems&devdeduct=later')
    feed()
    await boot({ role: 'worker', path: '/attendance', adapter: devFixtureAdapter({ floor: true }) })
    await settle()
    expect(q('[data-testid="wa-banner"]')!.textContent).toContain("You didn't punch out on")
    const a = q('[data-testid="wa-link"]') as HTMLAnchorElement
    expect(a.textContent).toBe('Attendance Requests')
    expect(a.getAttribute('href')).toMatch(/att-requests$/)
    expect(document.querySelectorAll('[data-counter]')).toHaveLength(3)
    expect(document.querySelectorAll('[data-kind="nopunch"]').length).toBeGreaterThan(0)
    expect(document.querySelectorAll('[data-testid="own-days"] button').length).toBe(1) // only "Show earlier days"
    expect(document.body.textContent).not.toMatch(/\bFix\b/)
    expect(document.body.textContent).not.toContain('Punched')
    expect(document.body.textContent).not.toContain('—')
  })
  it('no shift copy: hours only and a plain note', async () => {
    history.replaceState({}, '', '/?devatt=problems&devmirror=off')
    feed()
    await boot({ role: 'worker', path: '/attendance', adapter: devFixtureAdapter({ floor: true }) })
    await settle()
    expect(q('[data-testid="wa-unjudged"]')).toBeTruthy()
    expect(q('[data-testid="wa-strip"]')).toBeNull()
    expect(q('[data-testid="wa-banner"]')).toBeNull()
  })
  it('empty: No days yet', async () => {
    history.replaceState({}, '', '/?devatt=empty')
    feed()
    await boot({ role: 'worker', path: '/attendance', adapter: devFixtureAdapter({ floor: true }) })
    await settle()
    expect(q('[data-testid="wa-empty"]')!.textContent).toContain('No days yet')
    expect(q('[data-testid="wa-banner"]')).toBeNull()
  })
  it('a month with no problem days says so and has no banner', async () => {
    history.replaceState({}, '', '/?devatt=clean')
    feed()
    await boot({ role: 'worker', path: '/attendance', adapter: devFixtureAdapter({ floor: true }) })
    await settle()
    expect(q('[data-testid="wa-clean"]')!.textContent).toContain('No problems this month')
    expect(q('[data-testid="wa-banner"]')).toBeNull()
  })
})

describe('who writes hrm_public/shifts', () => {
  const W = (f: ReturnType<typeof devFixtureAdapter>) => f.calls.filter((c) => (c.op === 'set' || c.op === 'update' || c.op === 'add') && c.collection === 'hrm_public' && c.id === 'shifts')
  it('an owner opening the staff Attendance backfills a missing or different copy, once, and a worker never writes it', async () => {
    history.replaceState({}, '', '/?devmirror=off')
    const f = devFixtureAdapter({ floor: true })
    history.replaceState({}, '', '/')
    await boot({ role: 'owner', path: '/attendance', adapter: f })
    await settle()
    expect(W(f)).toHaveLength(1)
    expect(f.peek('hrm_public', 'shifts')).toMatchObject({ lateGraceMinutes: 30, defaultShiftStart: '09:00' })
    expect(Object.keys(f.peek('hrm_public', 'shifts')!)).not.toContain('paygrades')
    const g = devFixtureAdapter({ floor: true }) // copy already equal: nothing is written
    await boot({ role: 'owner', path: '/attendance', adapter: g })
    await settle()
    expect(W(g)).toHaveLength(0)
    const h = devFixtureAdapter({ floor: true })
    await boot({ role: 'worker', path: '/attendance', adapter: h })
    await settle()
    expect(W(h)).toHaveLength(0)
  })
  it('a policy save of a shift rule rewrites the copy; any other key leaves it alone', async () => {
    const { useDefsStore } = await import('@/stores/policy')
    const f = devFixtureAdapter({ floor: true })
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useDefsStore()
    await s.load()
    f.calls.length = 0
    expect((await s.saveCard('lateGraceMinutes', '20', 'Shorter grace for now')).ok).toBe(true)
    expect(W(f)).toHaveLength(1)
    expect(f.peek('hrm_public', 'shifts')).toMatchObject({ lateGraceMinutes: 20 })
    f.calls.length = 0
    expect((await s.saveCard('workingDaysPerMonth', '27', 'Six day week')).ok).toBe(true)
    expect(W(f)).toHaveLength(0)
  })
})
