// Four small fixes from the 23 Dec simulation (see the PR body):
//  1. Attendance Requests on a phone: a card per request, Approve and Reject not under the sticky Person column
//  2. Request rows show the person's real name to staff, never the login name; workers still see "HR" for staff
//  3. A refused missed-punch notice is swallowed: no console error, one attempt, no retry on the next open
//  4. The worker's leave form counts the days taken automatically, and a worker cannot start leave in the past (staff can)
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { flushPromises } from '@vue/test-utils'
import { devFixtureAdapter } from '@/data/devFixtures'
import { __setAttendanceSourceForTest } from '@/data/provider'
import { devAttendanceSource } from '@/data/devAttendance'
import * as L from '@/logic/leave'
import { looksLikeLogin, shownName, idsToResolve } from '@/logic/personName'
import { boot } from './helpers'
// the clock is pinned (Date only): the fixtures are written for Sun 20 Dec 2026
vi.useFakeTimers({ toFake: ['Date'] })
vi.setSystemTime(new Date('2026-12-20T07:00:00Z'))

async function settle(n = 8) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 60))
  await flushPromises()
}
const q = (s: string) => document.querySelector<HTMLElement>(s)

describe('1. Attendance Requests queue on a phone', () => {
  const css = readFileSync(join(__dirname, '../src/styles/portal.css'), 'utf8')
  it('the stylesheet turns the queue into cards under 640px and keeps the buttons tappable', () => {
    const m = css.match(/@media \(max-width:640px\)\{[^@]*?\.kt-cards thead\{display:none\}[\s\S]*?\n\}/)
    expect(m).toBeTruthy()
    const block = m![0]
    expect(block).toMatch(/\.kt-cards td,\.kt-cards td:first-child\{position:static/) // the sticky first column is switched off
    expect(block).toMatch(/\.kt-act \.btn\{min-height:44px/)
    expect(css).toMatch(/\.kt-cards\{min-width:720px\}/) // wide screens keep the table
  })
  it('the queue table carries the card hooks, labels every cell, and the Actions cell holds both buttons', async () => {
    await boot({ role: 'manager', path: '/att-requests' })
    await settle()
    const t = q('[data-testid="att-queue"] table')!
    expect(t.classList.contains('kt-cards')).toBe(true)
    expect(t.getAttribute('style') || '').not.toMatch(/min-width/)
    const row = [...t.querySelectorAll('tbody tr')].find((r) => r.querySelector('[data-act="approve"]'))!
    expect([...row.querySelectorAll('td')].map((td) => td.getAttribute('data-label'))).toEqual(['Person', 'Day', 'What happened', 'Fix', 'Status', 'Actions'])
    expect(row.querySelector('td.kt-act [data-act="approve"]')).toBeTruthy()
    expect(row.querySelector('td.kt-act [data-act="reject"]')).toBeTruthy()
  })
})

describe('2. real names on request rows', () => {
  it('pure helpers', () => {
    expect(looksLikeLogin('saad.rana')).toBe(true)
    expect(looksLikeLogin('omar_f2')).toBe(true)
    expect(looksLikeLogin('Saad Rana')).toBe(false)
    expect(looksLikeLogin('')).toBe(false)
    expect(shownName('saad.rana', 'Saad Rana')).toBe('Saad Rana')
    expect(shownName('saad.rana', '')).toBe('saad.rana')
    expect(idsToResolve([{ employeeId: 'E1', employeeName: 'saad.rana' }, { employeeId: 'E2', employeeName: 'Hira Siddiqui' }, { employeeId: 'E3', employeeName: 'x.y' }], { E3: 'Known' })).toEqual(['E1'])
  })
  it('a manager sees the employee record name for a request stored with a login name; the stored row is not changed', async () => {
    const f = devFixtureAdapter()
    await f.set('attendance_requests', 'ar2', { employeeName: 'omar.f' }, { merge: true })
    await boot({ role: 'manager', path: '/att-requests', adapter: f })
    await settle()
    const text = q('[data-testid="att-queue"]')!.textContent || ''
    expect(text).toContain('Omar Farooq')
    expect(text).not.toContain('omar.f ')
    expect(f.calls.filter((c) => c.op === 'set' && c.collection === 'attendance_requests' && c.id === 'ar2')).toHaveLength(1) // only my seeding write above
    expect((await f.get('attendance_requests', 'ar2'))!.employeeName).toBe('omar.f')
  })
  it('a worker sending a request stores their real name, and the worker screen names no staff member', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'worker', path: '/att-requests', adapter: f })
    await settle()
    const set = (sel: string, v: string) => {
      const el = q(sel) as HTMLInputElement
      el.value = v
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
    const d = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10)
    set('#ar-day', d)
    set('#ar-why', 'Forgot to punch')
    set('#ar-fix', 'OUT')
    await settle(3)
    set('#ar-time', '18:05')
    set('#ar-note', 'Left on time but forgot to punch out.')
    await settle(3)
    q('[data-testid="att-send"]')!.click()
    await settle()
    const adds = f.calls.filter((c) => c.op === 'add' && c.collection === 'attendance_requests')
    expect(adds).toHaveLength(1)
    expect((adds[0].data as Record<string, unknown>).employeeName).toBe('Sara Ahmed')
    expect(document.body.textContent).not.toMatch(/Afnan|Ammar|Mustafa|Arfat/)
  })
})

describe('3. a refused missed-punch notice is swallowed', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    history.replaceState({}, '', '/')
    __setAttendanceSourceForTest(null)
    vi.restoreAllMocks()
  })
  const reads = (f: ReturnType<typeof devFixtureAdapter>) => f.calls.filter((c) => c.op === 'get' && c.collection === 'hrm_notifications' && String(c.id).includes('_missedout_'))
  // boot() clears the storage, so a remembered refusal has to be kept across it for the "next open" cases
  const keepStorage = () => vi.spyOn(Storage.prototype, 'clear').mockImplementation(() => {})
  it('asks once, says nothing, and does not ask again on the next open', async () => {
    keepStorage()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    history.replaceState({}, '', '/?devatt=problems&devdeduct=later')
    __setAttendanceSourceForTest(devAttendanceSource())
    const f = devFixtureAdapter({ floor: true })
    f.denyRead.add('hrm_notifications')
    await boot({ role: 'worker', path: '/attendance', adapter: f })
    await settle()
    expect(reads(f)).toHaveLength(1) // several missed days, ONE refused attempt
    expect(document.body.textContent).not.toMatch(/Could not|permission|denied/i)
    expect(err).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
    expect(Object.keys(localStorage).some((k) => k.startsWith('hrm-missedout-denied:'))).toBe(true)
    __setAttendanceSourceForTest(devAttendanceSource())
    await boot({ role: 'worker', path: '/attendance', adapter: f })
    await settle()
    expect(reads(f)).toHaveLength(1) // no retry
  })
  it('asks again after a day, in case the rules were published meanwhile', async () => {
    keepStorage()
    history.replaceState({}, '', '/?devatt=problems&devdeduct=later')
    __setAttendanceSourceForTest(devAttendanceSource())
    const f = devFixtureAdapter({ floor: true })
    localStorage.setItem('hrm-missedout-denied:dev-worker', String(Date.now() - 25 * 3600 * 1000))
    await boot({ role: 'worker', path: '/attendance', adapter: f })
    await settle()
    expect(f.calls.some((c) => c.op === 'set' && c.collection === 'hrm_notifications')).toBe(true)
  })
})

describe('4. the leave form: balance after automatic deductions, and no past start for a worker', () => {
  const pol = L.leavePolicy({ leaveActive: true, leaveDaysAnnual: 10, leaveDaysCasual: 8, leaveDaysSick: 6, leaveFrom: '2026-01-01' })
  const emp = { _id: 'EMP-1', name: 'Sara Ahmed', username: 'sara' }
  const today = '2026-12-21' // a Monday
  const base = { policy: pol, emp, today, requests: [], join: '2020-01-01' }
  const casual = (from: string, to: string) => ({ type: 'casual', from, to, halfDay: false, reason: 'Family visit' })
  // eight absences, none on a Sunday, all inside the leave year and before today: they take Annual (10) first, so 8 of them leave Casual intact
  const absences = (n: number): L.Absence[] => Array.from({ length: n }, (_, i) => ({ d: `2026-11-${String(2 + i).padStart(2, '0')}`, n: 1 }))
  it('without absences the request fits; with absences that used up the balance it is refused with the days left', () => {
    expect(L.validateLeave(casual('2026-12-22', '2026-12-23'), { ...base }).ok).toBe(true)
    const auto = { ...base, absences: absences(18), adjustments: [] }
    const v = L.validateLeave(casual('2026-12-22', '2026-12-23'), { ...auto, afterAbsences: true })
    expect(v.ok).toBe(false)
    expect(v.errors.join(' ')).toMatch(/Casual leave for 2026: 0 day\(s\) left after the days taken for absences, and this request needs 2/)
    expect(v.errors.join(' ')).not.toMatch(/\u2014|\u2013/) // no dashes
    expect(L.validateLeave(casual('2026-12-22', '2026-12-23'), auto).ok).toBe(true) // an approver entering leave keeps the old rule (requests go first)
    expect(L.validateLeave(casual('2026-12-22', '2026-12-23'), { ...base, absences: absences(10), adjustments: [], afterAbsences: true }).ok).toBe(true) // annual took them all, casual is whole
    expect(L.validateLeave(casual('2026-12-22', '2026-12-23'), { ...base, absences: absences(17), adjustments: [], afterAbsences: true }).ok).toBe(false) // 1 casual left, needs 2
    expect(L.validateLeave(casual('2026-12-22', '2026-12-22'), { ...base, absences: absences(17), adjustments: [], afterAbsences: true }).ok).toBe(true) // 1 day fits
  })
  it('a worker cannot start in the past; today and later are fine; staff may backdate', () => {
    const past = casual('2026-12-14', '2026-12-15')
    const w = L.validateLeave(past, { ...base, noPast: true })
    expect(w.ok).toBe(false)
    expect(w.errors.join(' ')).toMatch(/today or a later day/)
    expect(w.errors.join(' ')).not.toMatch(/\u2014|\u2013/)
    expect(L.validateLeave(casual('2026-12-21', '2026-12-22'), { ...base, noPast: true }).ok).toBe(true)
    expect(L.validateLeave(past, { ...base }).ok).toBe(true) // owners and HR
    expect(L.buildSelf(emp, past, 'Sara Ahmed', 1, { ...base, noPast: true })).toHaveProperty('error')
  })
  it('buildSelf through the store passes noPast for a worker (the form and the save agree)', async () => {
    const f = devFixtureAdapter()
    await f.set('hrm_policies', 'main', { leaveActive: true, leaveFrom: '2026-01-01', leaveDaysAnnual: 10, leaveDaysCasual: 8, leaveDaysSick: 6, leaveAutoDeduct: false }, { merge: true })
    await f.set('hrm_policy_public', 'leave', { leaveActive: true, leaveFrom: '2026-01-01', leaveDaysAnnual: 10, leaveDaysCasual: 8, leaveDaysSick: 6, leaveAutoDeduct: false }, { merge: true })
    await boot({ role: 'worker', path: '/leave-self', adapter: f })
    await settle()
    const set = (sel: string, v: string) => {
      const el = q(sel) as HTMLInputElement
      el.value = v
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
    q('[data-type="casual"]')!.click()
    set('#lf-from', '2026-12-14')
    set('#lf-to', '2026-12-15')
    set('#lf-reason', 'Family visit')
    await settle(3)
    q('[data-testid="leave-form"]')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await settle(3)
    expect(q('[data-testid="leave-errors"]')?.textContent || '').toMatch(/Pick today or a later day/)
    expect(f.calls.filter((c) => c.op === 'add' && c.collection === 'leave_requests')).toHaveLength(0)
  })
})
