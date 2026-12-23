// Worker screens say "HR" instead of naming staff, and the shared kiosk station only offers the way back to Kiosk Requests to a role that may open it.
import { describe, it, expect, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import LeaveCard from '@/components/LeaveCard.vue'
import { staffLabel, hrWords } from '@/logic/staffLabel'
import { KIOSK_DENY } from '@/logic/kiosk'
import { VIEW_ONLY_TEXT } from '@/logic/shiftRequests'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { LeaveRow } from '@/logic/leave'
import { __setSessionForTest } from '@/auth/session'
import { devFixtureAdapter } from '@/data/devFixtures'
import { __unmountPrevious, boot, flushPromises } from './helpers'

afterEach(() => __unmountPrevious())
const text = () => document.body.textContent || ''
const STAFF = /Imran Sheikh|Mustafa|Afnan|Ammar|Arfat/

describe('staffLabel', () => {
  it('a worker sees HR, staff see the name, a missing name is HR', () => {
    expect(staffLabel('Mustafa', false)).toBe('HR')
    expect(staffLabel('Mustafa', true)).toBe('Mustafa')
    expect(staffLabel('', true)).toBe('HR')
    expect(staffLabel(undefined, true)).toBe('HR')
  })
})

describe('worker screens', () => {
  it('Attendance requests: the decision note on a worker request is signed HR', async () => {
    const f = devFixtureAdapter()
    await f.set('attendance_requests', 'ar1', { status: 'approved', decidedBy: 'mustafa', decidedByName: 'Mustafa', decidedAt: Date.now(), decisionNote: 'Noted, thanks.' }, { merge: true })
    await boot({ role: 'worker', path: '/att-requests', adapter: f })
    const hist = document.querySelector('.sb-req .hist')
    expect(hist?.textContent).toBe('HR: Noted, thanks.')
  })
})

describe('LeaveCard history', () => {
  const row = {
    _id: 'lv9', employeeName: 'Sara Ahmed', type: 'casual', from: '2026-12-30', to: '2026-12-31', days: 2, halfDay: false, reason: 'Family visit.', status: 'approved',
    requestedBy: 'afnan', requestedByName: 'Afnan', onBehalf: true, createdAt: Date.UTC(2026, 11, 20),
    edits: [{ status: 'approved', decidedBy: 'mustafa', decidedByName: 'Mustafa', decidedAt: 1, note: 'Fine.', rev: 2 }],
  } as unknown as LeaveRow
  const hist = (role: 'worker' | 'manager') => {
    setActivePinia(createPinia())
    __setSessionForTest({ status: 'signedIn', uid: 'u', username: 'u', email: 'u@localhost', name: 'U', title: '', role, rawRole: role, isQa: false, source: 'dev', dev: true })
    return mount(LeaveCard, { props: { row, showWho: true } }).find('.hist').text()
  }
  it('a worker reads HR for who sent it on their behalf and who decided', () => {
    const h = hist('worker')
    expect(h).toContain('by HR for them')
    expect(h).toContain('Approved by HR: Fine.')
    expect(h).not.toMatch(STAFF)
  })
  it('a manager still reads the names', () => {
    const h = hist('manager')
    expect(h).toContain('by Afnan for them')
    expect(h).toContain('Approved by Mustafa: Fine.')
  })
})

describe('Kiosk station back link', () => {
  it('an owner may open Kiosk Requests, so the link shows and goes there', async () => {
    const { router } = await boot({ role: 'owner', path: '/kiosk-station' })
    const b = document.querySelector<HTMLButtonElement>('[data-testid=station-back]')
    expect(b?.textContent).toBe('Back to Kiosk Requests')
    b!.click()
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/kiosk-requests')
  })
  it('a worker never sees the link or the station', async () => {
    await boot({ role: 'worker', path: '/kiosk-station' })
    expect(document.querySelector('[data-testid=station-back]')).toBeNull()
    expect(document.querySelector('[data-testid=kiosk-station]')).toBeNull()
    expect(text()).not.toContain('Back to Kiosk Requests')
  })
  it('a manager at grade P4 may open Kiosk Requests, so the link shows', async () => {
    await boot({ role: 'manager', path: '/kiosk-station' })
    expect(document.querySelector('[data-testid=station-back]')).not.toBeNull()
  })
  it('a manager below grade P4 gets neither the station nor the link', async () => {
    const f = devFixtureAdapter()
    await f.set('employees', 'EMP-0040', { paygrade: 'P3' }, { merge: true })
    await boot({ role: 'manager', path: '/kiosk-station', adapter: f })
    expect(document.querySelector('[data-testid=station-back]')).toBeNull()
    expect(text()).not.toContain('Back to Kiosk Requests')
  })
})

describe('messages a worker or a restricted person can read say HR', () => {
  it('hrWords rewrites the staff refusal and leaves other text alone', () => {
    expect(hrWords('Only Afnan, Ammar and Mustafa can enter leave.')).toBe('Only HR can enter leave.')
    expect(hrWords('Only Afnan, Ammar and Mustafa can decide leave.')).toBe('Only HR can decide leave.')
    expect(hrWords('Only Afnan, Ammar and Mustafa can answer shift requests.')).toBe('Only HR can answer shift requests.')
    expect(hrWords('Pick a start date.')).toBe('Pick a start date.')
  })
  it('the kiosk and shift-request restriction texts name no one', () => {
    expect(KIOSK_DENY).toBe('Kiosk requests are for the owners and for managers at grade P4 and above.')
    expect(VIEW_ONLY_TEXT).toBe('Only HR answers shift requests. You can look at them here.')
    for (const t of [KIOSK_DENY, VIEW_ONLY_TEXT]) expect(t).not.toMatch(STAFF)
  })
  it('a loan decision notice and the worker view of a decided attendance request name no staff member', () => {
    const src = readFileSync(resolve(__dirname, '../src/stores/loans.ts'), 'utf8')
    expect(src).toContain('was approved by HR.')
    expect(src).toContain('was rejected by HR: ${why}')
    expect(src).not.toMatch(/(approved|rejected) by \$\{who\.name/)
  })
})
