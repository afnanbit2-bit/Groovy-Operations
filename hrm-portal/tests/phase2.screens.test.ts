// Phase 2 screens, mounted whole (router, shell, stores) over the dev fixtures and a call log. No real Firestore: a write here is a
// FakeAdapter call that the assertions read back.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import App from '@/App.vue'
import { makeRouter } from '@/router'
import { __setSessionForTest } from '@/auth/session'
import { __setGateForTest } from '@/auth/gate'
import { __setAdapterForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { boot, __unmountPrevious, stubSwitchesOff } from './helpers'
// the clock is pinned (Date only): day(12) must stay inside the 2026 leave year, whatever day the suite runs
vi.useFakeTimers({ toFake: ['Date'] })
vi.setSystemTime(new Date('2026-12-10T07:00:00Z'))

afterEach(() => vi.unstubAllEnvs())

const W = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
const q = (sel: string) => document.querySelector<HTMLElement>(sel)
const day = (n: number) => new Date(Date.now() + 5 * 3600000 + n * 86400000).toISOString().slice(0, 10)
async function setv(sel: string, v: string) {
  const el = q(sel) as HTMLInputElement
  el.value = v
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
  await flushPromises()
}
async function click(sel: string) {
  q(sel)!.click()
  await flushPromises()
  await flushPromises()
}

/** A NON-dev session (a real build): every Phase 2 flag is off because no VITE_* switch is set. */
async function bootReal(role: 'owner' | 'worker', path: string, f: FakeAdapter) {
  __unmountPrevious()
  document.body.innerHTML = ''
  const pinia = createPinia()
  setActivePinia(pinia)
  __setGateForTest('ok')
  __setAdapterForTest(f)
  __setSessionForTest({ status: 'signedIn', uid: 'u1', username: role === 'owner' ? 'afnan' : 'dev-worker', email: 'x@groovy.op', name: 'Real Person', title: '', role, rawRole: role, empId: role === 'worker' ? 'EMP-0042' : null, source: 'claims', dev: false })
  const router = makeRouter(createMemoryHistory('/hrm/'))
  router.push(path)
  await router.isReady()
  const wrapper = mount(App, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  await flushPromises()
  return { wrapper, router }
}

describe('Leave (worker)', () => {
  it('shows balances and ONLY the worker\'s own requests, and sends one valid request as themselves', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'worker', path: '/leave-self', adapter: f })
    expect(q('[data-testid=leave-balances]')!.textContent).toContain('left')
    expect(document.querySelectorAll('[data-leave]')).toHaveLength(2) // lv1, lv2 are Sara's; lv3 (Hira) is never shown
    expect(W(f)).toEqual([])
    await click('[data-type=sick]') // Sick is never taken automatically, so the dev feed's absences cannot use it up (Casual can be, and the form now counts that)
    await setv('#lf-from', day(12))
    await setv('#lf-to', day(13))
    await setv('#lf-reason', 'Cousin wedding out of town')
    expect(q('[data-testid=leave-preview]')!.textContent).toMatch(/day/)
    await click('[data-testid=leave-send]')
    const w = W(f)
    expect(w).toHaveLength(1)
    expect(w[0].collection).toBe('leave_requests')
    expect(w[0].data).toMatchObject({ employeeId: 'EMP-0042', employeeUsername: 'dev-worker', status: 'pending', onBehalf: false, rev: 1, decidedBy: '', decidedAt: 0, note: '', edits: [] })
    expect(document.body.textContent).toContain('Sent to HR. It is pending until HR decides.')
    expect(document.querySelectorAll('[data-leave]')).toHaveLength(3)
    expect(document.querySelectorAll('[data-leave] button, [data-leave] a')).toHaveLength(0) // a sent request has no edit or cancel for the worker
  })
  it('does not send an invalid request (no reason), and says why', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'worker', path: '/leave-self', adapter: f })
    await click('[data-type=casual]')
    await setv('#lf-from', day(12))
    await click('[data-testid=leave-send]')
    expect(q('[data-testid=leave-errors]')!.textContent).toMatch(/reason/i)
    expect(W(f)).toEqual([])
  })
  it('no worker copy of the leave rules (not written yet, or the rules not published): own used and waiting days are shown, what is LEFT is not, no form, nothing written', async () => {
    const f = devFixtureAdapter()
    f.denyRead.add('hrm_policy_public')
    await boot({ role: 'worker', path: '/leave-self', adapter: f })
    expect(q('[data-testid=needs-rules]')!.textContent).toContain('not shown here yet')
    expect(q('[data-testid=leave-form]')).toBeNull()
    const cards = q('[data-testid=leave-balances]')!.textContent!
    expect(cards).toMatch(/Used/)
    expect(cards).not.toMatch(/half-days? left|Of \d/)
    expect(document.querySelectorAll('[data-leave]')).toHaveLength(2) // only this worker's own requests
    expect(W(f)).toEqual([])
  })
  it('leave switched off in the policy: a worker sees "not switched on yet" and no form', async () => {
    const f = devFixtureAdapter()
    await f.set('hrm_policy_public', 'leave', { leaveActive: false }, { merge: true }) // a worker reads the copy of the rules, not hrm_policies
    await boot({ role: 'worker', path: '/leave-self', adapter: f })
    expect(q('[data-testid=needs-rules]')!.textContent).toContain('not switched on yet')
    expect(q('[data-testid=leave-form]')).toBeNull()
  })
  it('real build, self-service flag off: the form explains and the send is refused before any write', async () => {
    stubSwitchesOff() // every switch is ON by default; this test simulates a build with them set to off
    const f = devFixtureAdapter()
    await bootReal('worker', '/leave-self', f)
    await click('[data-type=casual]')
    await setv('#lf-from', day(12))
    await setv('#lf-reason', 'Cousin wedding out of town')
    await click('[data-testid=leave-send]')
    expect(q('[data-testid=leave-msg]')!.textContent).toMatch(/new rules/i)
    expect(W(f)).toEqual([])
  })
})

describe('Leave (approver)', () => {
  it('lists the waiting requests and approves one with a note: one whole-document write, rev + 1, history appended', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'owner', path: '/leave', adapter: f })
    expect(document.querySelectorAll('[data-leave]').length).toBe(2) // lv1 and lv3 pending
    ;(q('[data-leave=lv1] [data-act=approve]') as HTMLElement).click()
    await flushPromises()
    await setv('[data-testid=decision-note]', 'Approved for the wedding')
    await click('[data-testid=decision-ok]')
    const w = W(f)
    expect(w).toHaveLength(1)
    expect(w[0]).toMatchObject({ op: 'set', collection: 'leave_requests', id: 'lv1' })
    expect(w[0].data).toMatchObject({ status: 'approved', rev: 2, decidedBy: 'afnan' })
    expect((w[0].data!.edits as unknown[]).length).toBe(1)
  })
  it('a note shorter than 10 characters is refused and nothing is written', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'owner', path: '/leave', adapter: f })
    ;(q('[data-leave=lv1] [data-act=reject]') as HTMLElement).click()
    await flushPromises()
    await setv('[data-testid=decision-note]', 'no')
    await click('[data-testid=decision-ok]')
    expect(q('[data-testid=decision-error]')!.textContent).toMatch(/10 characters/)
    expect(W(f)).toEqual([])
  })
  it('leave switched off: shows the state and lists nothing', async () => {
    const f = devFixtureAdapter()
    await f.set('hrm_policies', 'main', { leaveActive: false }, { merge: true })
    f.calls.length = 0
    await boot({ role: 'owner', path: '/leave', adapter: f })
    expect(q('[data-testid=needs-rules]')!.textContent).toContain('not switched on')
    expect(document.querySelectorAll('[data-leave]')).toHaveLength(0)
    expect(W(f)).toEqual([])
  })
})

describe('Payslips', () => {
  it('a worker sees their own slips via ONE query by employeeId, and the detail opens', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'worker', path: '/payslips', adapter: f })
    expect(document.querySelectorAll('[data-slip]')).toHaveLength(2)
    const slipQueries = f.calls.filter((c) => c.collection === 'payslips' && c.op === 'query')
    expect(f.calls.filter((c) => c.collection === 'payslips' && c.op !== 'query')).toEqual([]) // and no whole-collection or by-id reads
    expect(slipQueries).toHaveLength(1)
    expect(slipQueries[0].where).toEqual([{ field: 'employeeId', op: '==', value: 'EMP-0042' }])
    await click('[data-slip=ps1]')
    expect(q('[data-testid=slip-detail]')!.textContent).toContain('Net payable')
    expect((q('[data-testid=slip-pdf]') as HTMLButtonElement).disabled).toBe(false)
    expect(document.body.textContent).not.toContain('made in GRVY Ops')
  })
})

describe('Attendance requests and advances', () => {
  it('worker sees own attendance request; an owner approves it (Phase 3: the correction is made too, then the status is marked approved)', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'worker', path: '/att-requests', adapter: f })
    expect(document.body.textContent).toContain('forgot to punch out')
    await boot({ role: 'owner', path: '/att-requests', adapter: f })
    ;(document.querySelector('[data-act=approve]') as HTMLElement).click()
    await flushPromises()
    await click('[data-testid=decision-ok]')
    const w = W(f)
    // the simulated session has every switch on, so the correction (attendance_corrections, the main app's own document) is written first
    expect(w.map((c) => c.collection)).toEqual(['attendance_corrections', 'attendance_requests'])
    expect(w[1].data).toMatchObject({ status: 'approved' })
  })
  it('worker can send an advance request (pending, own id) with the flag on; owners get the approvals screen, no writes on load', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'worker', path: '/advances', adapter: f })
    await setv('#adv-amt', '5,000')
    await setv('#adv-why', 'Medical bill')
    await click('[data-testid=adv-send]')
    expect(W(f)[0].data).toMatchObject({ employeeId: 'EMP-0042', status: 'pending', amount: 0, wishAmount: 5000, monthDeductionPlan: 1, requestedBy: 'dev-worker' })
    expect(q('[data-testid=adv-sent]')!.textContent).toContain('Request sent to HR')
    const g = devFixtureAdapter()
    await boot({ role: 'owner', path: '/advances', adapter: g })
    expect(q('[data-testid=advances-staff]')).not.toBeNull()
    expect(W(g)).toEqual([])
  })
  it('real build: attendance and advances do not even query a collection with no published rules', async () => {
    stubSwitchesOff() // every switch is ON by default; this test simulates a build with them set to off
    const f = devFixtureAdapter()
    await bootReal('worker', '/att-requests', f)
    await bootReal('worker', '/advances', f)
    expect(f.calls.filter((c) => c.collection === 'attendance_requests' || c.collection === 'advance_requests')).toEqual([])
  })
})

describe('Kiosk requests', () => {
  it('owner: lists, opens the drawer with a timeline, moves Open -> In progress with one write', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'owner', path: '/kiosk-requests', adapter: f })
    expect(document.querySelectorAll('[data-row]')).toHaveLength(2)
    await click('[data-row=kr1]')
    expect(q('[data-testid=kiosk-timeline]')!.textContent).toContain('Logged by supervisor')
    await click('[data-move="In progress"]')
    const w = W(f)
    expect(w).toHaveLength(1)
    expect(w[0]).toMatchObject({ collection: 'kiosk_requests', id: 'kr1' })
    expect(w[0].data).toMatchObject({ status: 'In progress', rev: 2 })
  })
  it('manager P4 may open it; a worker never reaches it', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'manager', path: '/kiosk-requests', adapter: f })
    expect(q('[data-testid=kiosk-requests]')).toBeTruthy()
    const g = devFixtureAdapter()
    const { router } = await boot({ role: 'worker', path: '/kiosk-requests', adapter: g })
    expect(router.currentRoute.value.path).toBe('/home')
    expect(g.calls.filter((c) => c.collection === 'kiosk_requests')).toEqual([])
  })
  it('real build, flag off: honest state and not one call to kiosk_requests', async () => {
    stubSwitchesOff() // every switch is ON by default; this test simulates a build with them set to off
    const f = devFixtureAdapter()
    await bootReal('owner', '/kiosk-requests', f)
    expect(q('[data-testid=needs-rules]')!.textContent).toMatch(/not switched on/i)
    expect(f.calls.filter((c) => c.collection === 'kiosk_requests')).toEqual([])
  })
  it('the station finds a worker by machine ID and logs one kiosk request with via = kiosk', async () => {
    const f = devFixtureAdapter()
    // a worker with no login and a machine id, like the real kiosk users
    await f.set('employees', 'EMP-0099', { name: 'Kamran Ali', department: 'Cutting', k40UserId: '17', status: 'active', paygrade: 'P1' }, { merge: false })
    f.calls.length = 0
    await boot({ role: 'owner', path: '/kiosk-station', adapter: f })
    await click('[data-act=adv]')
    for (const d of ['0', '0', '1', '7']) {
      ;[...document.querySelectorAll<HTMLElement>('.kr-key')].find((b) => b.textContent === d)!.click()
      await flushPromises()
    }
    await click('[data-testid=station-next]')
    await click('[data-testid=station-yes]')
    await setv('#sk-amt', '8000')
    await click('[data-testid=station-send]')
    const w = W(f)
    expect(w).toHaveLength(1)
    expect(w[0].data).toMatchObject({ via: 'kiosk', type: 'Advance', sentTo: 'Accounts', employeeId: 'EMP-0099' })
    expect(q('[data-testid=station-ref]')!.textContent).toMatch(/^KR-/)
  })
})

describe('Announcements', () => {
  it('worker: feed limited to their audience, banner for the important one, "Got it" writes one own marker and clears the banner', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'worker', path: '/home', adapter: f })
    expect(q('[data-testid=important-banner]')!.textContent).toContain('Fire drill')
    await click('[data-testid=banner-got-it]')
    const w = W(f)
    expect(w).toHaveLength(1)
    expect(w[0]).toMatchObject({ collection: 'announcement_reads', id: 'an2_dev-worker' })
    expect(w[0].data).toMatchObject({ announcementId: 'an2', username: 'dev-worker' })
    expect(q('[data-testid=important-banner]')).toBeNull()
  })
  it('worker cannot post, edit, pin or expire: no such controls', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'worker', path: '/announcements', adapter: f })
    expect(q('[data-testid=ann-new]')).toBeNull()
    expect(q('[data-act=edit]')).toBeNull()
    expect(q('[data-act=pin]')).toBeNull()
  })
  it('owner posts a notice (one create, rev 1, own login) and pins another', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'owner', path: '/announcements', adapter: f })
    await click('[data-testid=ann-new]')
    await setv('#an-t', 'Canteen timings')
    await setv('#an-b', 'The canteen opens at 12 noon from Monday.')
    await click('[data-testid=ann-save]')
    const created = W(f).filter((c) => c.op === 'add')
    expect(created).toHaveLength(1)
    expect(created[0].data).toMatchObject({ title: 'Canteen timings', rev: 1, expired: false, postedBy: 'dev-owner' })
    ;(q('[data-nid=an1] [data-act=pin]') as HTMLElement).click()
    await flushPromises()
    expect(W(f).find((c) => c.id === 'an1')!.data).toMatchObject({ pinned: false, rev: 2 })
  })
  it('real build, flag off: honest state, not one call to announcements or reads (Home included)', async () => {
    stubSwitchesOff() // every switch is ON by default; this test simulates a build with them set to off
    const f = devFixtureAdapter()
    await bootReal('worker', '/announcements', f)
    await bootReal('worker', '/home', f)
    expect(f.calls.filter((c) => c.collection === 'announcements' || c.collection === 'announcement_reads')).toEqual([])
  })
})

describe('Notifications and Home', () => {
  it('the inbox lists only what is addressed to the worker, and Mark read writes only readBy', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'worker', path: '/notifications', adapter: f })
    expect(document.querySelectorAll('[data-nid]')).toHaveLength(1)
    expect(q('[data-nid=nt1]')).toBeTruthy()
    await click('[data-act=read]')
    expect(W(f)).toHaveLength(1)
    expect(W(f)[0]).toMatchObject({ op: 'update', collection: 'hrm_notifications', id: 'nt1', data: { readBy: ['dev-worker'] } })
  })
  it('Home renders for each role with data where available and a dash where not', async () => {
    for (const role of ['owner', 'manager', 'worker'] as const) {
      await boot({ role, path: '/home' })
      expect(q('[data-testid=home-greeting]')!.textContent).toContain('Good')
      expect(q('[data-testid=home-announcements]')).toBeTruthy()
    }
    await boot({ role: 'owner', path: '/home' })
    expect(q('[data-testid=kpis]')!.textContent).toContain('Staff IN today')
    expect(q('[data-testid=home-reports]')).toBeTruthy()
    expect(q('[data-testid=home-decisions]')).toBeTruthy()
  })
  it('the bell shows its dot only when something is unread', async () => {
    await boot({ role: 'worker', path: '/home' })
    expect(q('[data-testid=bell-dot]')).toBeTruthy()
    const f = devFixtureAdapter()
    await f.set('hrm_notifications', 'nt1', { readBy: ['dev-worker'] }, { merge: true })
    await boot({ role: 'worker', path: '/home', adapter: f })
    expect(q('[data-testid=bell-dot]')).toBeNull()
  })
  it('a worker cannot open Shift Requests (shift changes go through the Kiosk)', async () => {
    const { router } = await boot({ role: 'worker', path: '/shift-requests' })
    expect(router.currentRoute.value.path).toBe('/home')
    await boot({ role: 'owner', path: '/shift-requests' })
    expect(q('[data-testid=shift-requests]')).toBeTruthy()
  })
})
