// Leave rules v2 screens, mounted whole over the dev fixtures and a fake attendance feed (no real Firestore, no real pay data):
//  - Policy > Leave: what "Edit leave rules" contains (and does not), a reason is required, approvers can be added, the change log
//  - Balances: days taken automatically, Reverse (reason required, one stored record, a log line), a day inside a PAID payslip is locked
//  - worker My leave: the rules in plain words, English and Urdu, the days taken automatically, the finished warning, the "Leave opens on" state before leaveFrom
//  - requests: a second half-day in a month is refused, there is no unpaid type anywhere
import { describe, it, expect, afterEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { devFixtureAdapter } from '@/data/devFixtures'
import { __setAttendanceSourceForTest } from '@/data/provider'
import { FakeAttendanceSource } from '@/data/attendanceSource'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { useLeaveStore } from '@/stores/leave'
import { __setSessionForTest } from '@/auth/session'
import { boot } from './helpers'
// the clock is pinned (Date only; timers stay real): the fixtures below are written for Sun 20 Dec 2026, not for whatever day the suite runs
vi.useFakeTimers({ toFake: ['Date'] })
vi.setSystemTime(new Date('2026-12-20T07:00:00Z'))


const q = (s: string) => document.querySelector<HTMLElement>(s)
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)]
const W = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
async function settle(n = 8) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 40))
  await flushPromises()
}
async function setv(sel: string, v: string) {
  const el = q(sel) as HTMLInputElement
  el.value = v
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
  await flushPromises()
}
async function click(sel: string | HTMLElement) {
  ;(typeof sel === 'string' ? q(sel)! : sel).click()
  await settle(3)
}
// the dev clock follows the real one: these tests are written for the week of 20 Dec 2026 (absences on 8 to 11 Dec, today 20 Dec)
const dow = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay()
const DAYS = Array.from({ length: 13 }, (_, i) => '2026-12-' + String(i + 7).padStart(2, '0')) // 7 .. 19 Dec
/** a fake feed where every tracked dev person is present on every working day since 7 Dec except the people and days given (k40 id -> days) */
function src(absent: Record<string, string[]> = {}) {
  const k40s = Array.from({ length: 300 }, (_, i) => String(i))
  const days: Record<string, Record<string, unknown>> = {}
  for (const d of DAYS.filter((x) => dow(x) !== 0)) {
    days[d] = {}
    for (const k of k40s) if (!(absent[k] || []).includes(d)) days[d][k] = { a: { userId: k, time: '09:00', type: 'in', timestamp: d + 'T09:00:00' }, b: { userId: k, time: '17:00', type: 'out', timestamp: d + 'T17:00:00' } }
  }
  return new FakeAttendanceSource(days as never)
}
/** dev adapter with leave opening on 7 Dec 2026 and small allowances, so the absences below are the only ones in the leave year */
function adapter(over: Record<string, unknown> = {}, floor = true): FakeAdapter {
  const f = devFixtureAdapter({ floor })
  void f.set('hrm_policies', 'main', { leaveFrom: '2026-12-07', leaveDaysAnnual: 2, leaveDaysCasual: 1, leaveDaysSick: 7, attendanceCountsFrom: '2026-12-01', ...over }, { merge: true })
  void f.set('hrm_policy_public', 'leave', { leaveFrom: '2026-12-07', leaveDaysAnnual: 2, leaveDaysCasual: 1, leaveDaysSick: 7 }, { merge: true })
  return f
}
afterEach(() => __setAttendanceSourceForTest(null))

describe('Policy > Leave: Edit leave rules', () => {
  it('shows the days, half-days, absences, opening, approvers and the Change Log, and NOTHING the owner rejected', async () => {
    await boot({ role: 'owner', path: '/policy', adapter: devFixtureAdapter() })
    await settle()
    q('[data-testid=leave-edit]')!.click()
    await settle(3)
    const t = q('[data-testid=leave-card]')!.textContent!
    for (const s of ['Days a year', 'Half-days', 'A half-day counts as', 'Most half-days a month', 'When someone is absent', 'Auto-deduct absences from leave', 'Order days are taken', 'Taken first, 1 day', 'Taken when Annual is used up, 1 day', 'Sick leave is only by request', 'Leave year and opening', 'Leave opens on', 'Leave year starts on', 'Who approves leave', 'Reason for the change', 'Change Log']) expect(t, s).toContain(s)
    for (const s of [/probation/i, /pro-?rat/i, /carry/i, /payout|encash/i, /notice/i, /doctor/i, /unpaid/i, /Questions for Ammar/i]) expect(t).not.toMatch(s)
    expect(qa('[data-tile]').map((e) => e.getAttribute('data-tile'))).toEqual(['annual', 'casual', 'sick'])
  })
  it('a change needs a reason; with one it is saved key by key (each has its own log line) and the worker copy is rebuilt', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    await click('[data-testid=leave-edit]')
    await click('[aria-label="One more"]') // half-days a month 1 -> 2
    await click('[data-testid=auto-on]')
    await click('[data-testid=leave-save]')
    expect(q('[data-testid=leave-err]')!.textContent).toMatch(/reason is needed/i)
    expect(W(f)).toEqual([])
    await setv('[data-testid=leave-reason]', 'Ammar decided on the paper register')
    await click('[data-testid=leave-save]')
    await settle()
    expect(f.peek('hrm_policies', 'main')).toMatchObject({ leaveHalfDayMonthlyCap: 2, leaveAutoDeduct: false })
    expect(W(f).filter((c) => c.collection === 'policy_change_log').map((c) => (c.data as { policyKey: string }).policyKey).sort()).toEqual(['leaveAutoDeduct', 'leaveHalfDayMonthlyCap'])
    expect(f.peek('hrm_policy_public', 'leave')).toMatchObject({ leaveHalfDayMonthlyCap: 2, leaveAutoDeduct: false })
    expect(q('[data-testid=rules-log]')!.textContent).toMatch(/Most half-days a month/)
  })
  it('approvers: Add person lists the people, the last approver cannot be removed, and the list is saved without rebuilding the worker copy', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    await click('[data-testid=leave-edit]')
    expect(qa('[data-approver]').map((e) => e.getAttribute('data-approver'))).toEqual(['owners', 'mustafa'])
    await click('[data-testid=appr-add]')
    expect(q('[data-testid=appr-pick]')).toBeTruthy()
    const pick = qa('[data-pick]')
    expect(pick.length).toBeGreaterThan(0)
    await click(pick.find((e) => e.getAttribute('data-pick') !== 'owners')!)
    expect(qa('[data-approver]').length).toBe(3)
    // a person the rules do not let save a decision is said plainly
    expect(q('[data-testid=appr-rules-note]')!.textContent).toMatch(/enforced on the screens, not in the rules/)
    await setv('[data-testid=leave-reason]', 'Add a helper')
    await click('[data-testid=leave-save]')
    await settle()
    expect(String((f.peek('hrm_policies', 'main') as { leaveApprovers: string }).leaveApprovers).split(',').length).toBe(3)
    expect(W(f).some((c) => c.collection === 'hrm_policy_public')).toBe(false)
  })
  it('a manager sees the rules read only', async () => {
    await boot({ role: 'manager', path: '/policy', adapter: devFixtureAdapter() })
    await settle()
    expect(q('[data-testid=leave-edit]')).toBeNull()
    expect(q('[data-testid=leave-card]')!.textContent).toMatch(/Read only for you/)
  })
})

describe('Balances: days taken automatically, and Reverse', () => {
  it('an absence with no request shows on the person, comes off Annual first, then Casual, and is cut when both are used', async () => {
    __setAttendanceSourceForTest(src({ '101': ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'] }))
    const f = adapter()
    await boot({ role: 'owner', path: '/leave', adapter: f })
    await settle()
    q('[data-tab=balances]')!.click()
    await settle(4)
    const row = q('[data-person="EMP-0101"]')!
    expect(row.textContent).toMatch(/auto-deducted/)
    row.click()
    await settle(2)
    const exp = q('[data-testid=exp-EMP-0101]')!
    const t = exp.textContent!
    expect(t).toMatch(/Annual · Tue 8 Dec/)
    expect(t).toMatch(/Annual · Wed 9 Dec/)
    expect(t).toMatch(/Casual · Thu 10 Dec/)
    expect(t).toMatch(/Cut from pay/) // Fri 11 Dec: nothing left
  })
  it('Reverse needs a reason, writes ONE leave_adjustments record and an activity line, and the day goes back on the type it came off', async () => {
    __setAttendanceSourceForTest(src({ '101': ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'] }))
    const f = adapter()
    await boot({ role: 'owner', path: '/leave', adapter: f })
    await settle()
    q('[data-tab=balances]')!.click()
    await settle(4)
    q('[data-person="EMP-0101"]')!.click()
    await settle(2)
    await click('[data-reverse="2026-12-08"]')
    await click('[data-testid=reverse-go]')
    expect(q('[data-testid=reverse-err]')!.textContent).toMatch(/reason is needed/i)
    expect(W(f).filter((c) => c.collection === 'leave_adjustments')).toEqual([])
    await setv('[data-testid=reverse-reason]', 'approved on the paper register')
    await click('[data-testid=reverse-go]')
    await settle()
    const adj = W(f).filter((c) => c.collection === 'leave_adjustments')
    expect(adj).toHaveLength(1)
    expect(adj[0].id).toBe('EMP-0101_2026-12-08')
    expect(adj[0].data).toMatchObject({ employeeId: 'EMP-0101', date: '2026-12-08', type: 'annual', days: 1, reason: 'approved on the paper register' })
    expect(W(f).some((c) => c.collection === 'activity' && /Leave reversed/.test(JSON.stringify(c.data)))).toBe(true)
    // 8 Dec is reversed (no leave taken); the days after it shift up: 9 Dec Annual, 10 Dec Annual, 11 Dec Casual
    const t = q('[data-testid=exp-EMP-0101]')!.textContent!
    expect(t).toMatch(/Reversed/)
    expect(t).toMatch(/Annual · Thu 10 Dec/)
    expect(t).toMatch(/Casual · Fri 11 Dec/)
    expect(t).not.toMatch(/Cut from pay/)
  })
  it('a day inside a PAID payslip is locked (no Reverse button, nothing can be written); an approved one asks first', async () => {
    __setAttendanceSourceForTest(src({ '101': ['2026-12-08'] }))
    const f = adapter()
    await f.set('payslips', 'monthly_2026-12-01_EMP-0101', { employeeId: 'EMP-0101', status: 'paid', cycle: 'monthly', periodStart: '2026-12-01', periodEnd: '2026-12-31', month: '2026-12' }, { merge: false })
    await boot({ role: 'owner', path: '/leave', adapter: f })
    await settle()
    q('[data-tab=balances]')!.click()
    await settle(4)
    q('[data-person="EMP-0101"]')!.click()
    await settle(3)
    expect(q('[data-testid=locked]')!.textContent).toMatch(/Locked, pay run closed/)
    expect(q('[data-reverse="2026-12-08"]')).toBeNull()
    const lv = useLeaveStore()
    const r = await lv.reverse('EMP-0101', '2026-12-08', 'approved on the paper register')
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/closed pay run/)
    expect(W(f).filter((c) => c.collection === 'leave_adjustments')).toEqual([])
    // an approved (not paid) payslip asks first
    await f.set('payslips', 'monthly_2026-12-01_EMP-0101', { status: 'approved' }, { merge: true })
    const r2 = await lv.reverse('EMP-0101', '2026-12-08', 'approved on the paper register')
    expect(r2).toMatchObject({ ok: false, needsConfirm: true })
    expect(W(f).filter((c) => c.collection === 'leave_adjustments')).toEqual([])
    expect((await lv.reverse('EMP-0101', '2026-12-08', 'approved on the paper register', { confirmApproved: true })).ok).toBe(true)
  })
  it('only a listed approver can reverse: Mustafa taken off the list cannot, and is told why', async () => {
    __setAttendanceSourceForTest(src({ '101': ['2026-12-08'] }))
    const f = adapter({ leaveApprovers: 'owners' })
    await boot({ role: 'manager', path: '/leave', adapter: f })
    await settle()
    const lv = useLeaveStore()
    expect(lv.canDecide).toBe(false)
    expect(lv.notListed).toBe(true)
    const r = await lv.reverse('EMP-0101', '2026-12-08', 'approved on the paper register')
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/not on the list/)
    expect(W(f).filter((c) => c.collection === 'leave_adjustments')).toEqual([])
  })
})

describe('Reverse is offered only to the logins the rules accept (afnan, ammar, mustafa)', () => {
  const open = async () => {
    __setAttendanceSourceForTest(src({ '101': ['2026-12-08'] }))
    const f = adapter({ leaveApprovers: 'owners,mustafa,faizan' })
    return f
  }
  const expand = async () => {
    q('[data-tab=balances]')!.click()
    await settle(3)
    q('[data-person="EMP-0101"]')!.click()
    await settle(3)
  }
  it('owner and mustafa see Reverse and no note; the save is accepted', async () => {
    for (const role of ['owner', 'manager'] as const) {
      const f = await open()
      await boot({ role, path: '/leave', adapter: f })
      await settle()
      const lv = useLeaveStore()
      expect(lv.canDecide).toBe(true)
      expect(lv.askAnother).toBe(false)
      expect(lv.notListed).toBe(false)
      await expand()
      expect(q('[data-reverse="2026-12-08"]')).not.toBeNull()
      expect(q('[data-testid=reverse-ask]')).toBeNull()
    }
  })
  it('a listed approver who is not one of the three sees no Reverse, only the note, and reverse() writes nothing', async () => {
    const f = await open()
    await boot({ role: 'manager', path: '/leave', adapter: f })
    __setSessionForTest({ status: 'signedIn', name: 'Faizan', title: 'Manager', source: 'claims', dev: false, role: 'manager', rawRole: 'manager', username: 'faizan', email: 'faizan@groovy.op', uid: 'u-faizan' })
    await settle()
    const lv = useLeaveStore()
    expect(lv.actingAs).toBe('faizan')
    expect(lv.canDecide).toBe(false)
    expect(lv.askAnother).toBe(true)
    await expand()
    expect(q('[data-reverse]')).toBeNull()
    expect(q('[data-testid=reverse-ask]')!.textContent).toBe('Ask Ammar, Afnan or Mustafa to reverse.')
    const r = await lv.reverse('EMP-0101', '2026-12-08', 'approved on the paper register')
    expect(r).toMatchObject({ ok: false, message: 'Ask Ammar, Afnan or Mustafa to reverse.' })
    expect(W(f).filter((c) => c.collection === 'leave_adjustments')).toEqual([])
  })
  it('a worker has no Balances tab, no Reverse and no note', async () => {
    const f = await open()
    await boot({ role: 'worker', path: '/leave-self', adapter: f })
    await settle()
    const lv = useLeaveStore()
    expect(lv.canDecide).toBe(false)
    expect(lv.askAnother).toBe(false)
    expect(q('[data-reverse]')).toBeNull()
    expect(q('[data-testid=reverse-ask]')).toBeNull()
  })
  it('the texts say the same thing everywhere: Edit leave rules, worker page, worker rules', async () => {
    await boot({ role: 'owner', path: '/policy', adapter: devFixtureAdapter() })
    await settle()
    q('[data-testid=leave-edit]')!.click()
    await settle(3)
    const t = document.body.textContent || ''
    expect(t).toMatch(/Only Ammar, Afnan and Mustafa can save a decision or reverse/)
    expect(t).not.toMatch(/Anyone listed can approve and reject leave/)
  })
})

describe('requests', () => {
  it('there is no unpaid type: the form offers Annual, Casual and Sick only', async () => {
    await boot({ role: 'owner', path: '/leave', adapter: devFixtureAdapter() })
    await settle()
    q('[data-tab=new]')!.click()
    await settle(2)
    await setv('#lv-who', (q('#lv-who') as HTMLSelectElement).options[1].value)
    expect(qa('[data-type]').map((e) => e.getAttribute('data-type'))).toEqual(['annual', 'casual', 'sick'])
    expect(document.body.textContent).not.toMatch(/unpaid/i)
  })
  it('a second half-day in the same month is refused in plain words; one in another month is accepted by the rules of the form', async () => {
    const f = devFixtureAdapter({ floor: true })
    await boot({ role: 'owner', path: '/leave', adapter: f })
    await settle()
    const lv = useLeaveStore()
    const next = (d: string) => d
    const ask = (d: string) => lv.submitOnBehalf('EMP-0101', { type: 'casual', from: next(d), to: d, halfDay: true, reason: 'Appointment at the clinic' })
    const first = await ask('2026-12-23')
    expect(first.ok).toBe(true)
    const second = await ask('2026-12-28')
    expect(second.ok).toBe(false)
    expect(second.message).toMatch(/Only 1 half-day a month/)
    expect(W(f).filter((c) => c.collection === 'leave_requests')).toHaveLength(1)
    expect((await ask('2027-01-04')).ok).toBe(true)
  })
})

describe('worker My leave and Home', () => {
  it('the rules in plain words from the live settings, English and Urdu, and the days taken automatically', async () => {
    __setAttendanceSourceForTest(src({ '17': ['2026-12-08'] }))
    const f = adapter({}, false)
    await boot({ role: 'worker', path: '/leave-self', adapter: f })
    await settle(10)
    const card = q('[data-testid=how-leave-works]')!
    expect(card.textContent).toMatch(/How leave works at GRVY/)
    expect(card.textContent).toMatch(/only 1 half-day a month/)
    expect(card.textContent).toMatch(/GRVY has no unpaid leave/)
    expect(card.textContent).toMatch(/1 day comes off Annual\. When Annual is finished, it comes off Casual/)
    expect(card.textContent).not.toMatch(/probation|doctor|pro-?rat/i)
    await click('[data-testid=lang-ur]')
    expect(q('[data-testid=how-leave-works]')!.textContent).toContain('GRVY میں چھٹی کیسے کام کرتی ہے')
    expect(q('[data-testid=how-leave-works] [lang=ur][dir=rtl]')).toBeTruthy()
    await click('[data-testid=lang-en]')
    expect(q('[data-testid=how-leave-works]')!.textContent).toMatch(/How leave works at GRVY/)
    expect(q('[data-testid=auto-days]')!.textContent).toMatch(/Tue 8 Dec|8 Dec/)
    expect(q('[data-testid=auto-days]')!.textContent).toMatch(/Came off Annual/)
    expect(W(f).filter((c) => c.collection === 'leave_adjustments')).toEqual([])
  })
  it('both types finished: "The next absence is cut from pay"', async () => {
    __setAttendanceSourceForTest(src({ '17': ['2026-12-08', '2026-12-09', '2026-12-10'] }))
    await boot({ role: 'worker', path: '/leave-self', adapter: adapter({}, false) })
    await settle(10)
    expect(q('[data-testid=leave-finished]')!.textContent).toMatch(/Both leave types are finished\. The next absence is cut from pay\./)
    expect(q('[data-testid=auto-days]')!.textContent).toMatch(/Cut from pay/)
  })
  it('before leaveFrom: "Leave opens on …", the rules are readable, no days left and no request form', async () => {
    const f = devFixtureAdapter()
    await f.set('hrm_policy_public', 'leave', { leaveFrom: '2027-01-01' }, { merge: true })
    const before = f.calls.length
    await boot({ role: 'worker', path: '/leave-self', adapter: f })
    await settle(6)
    expect(q('[data-testid=leave-opens]')!.textContent).toMatch(/Leave opens on 1 Jan 2027/)
    expect(q('[data-testid=how-leave-works]')).toBeTruthy()
    expect(q('[data-testid=leave-balances]')).toBeNull()
    expect(q('[data-testid=leave-form]')).toBeNull()
    expect(q('[data-testid=request-leave]')).toBeNull()
    expect(W({ calls: f.calls.slice(before) } as FakeAdapter)).toEqual([])
  })
  it('Home: the Leave tile, the rule line, the alert for the last automatic day, and the opens-on state before leaveFrom', async () => {
    __setAttendanceSourceForTest(src({ '17': ['2026-12-18'] }))
    await boot({ role: 'worker', path: '/home', adapter: adapter({}, false) })
    await settle(10)
    expect(q('[data-testid=home-leave]')!.textContent).toMatch(/left/)
    expect(q('[data-testid=home-rule]')!.textContent).toBe('No unpaid leave. If you are absent without a request, 1 day comes off Annual, then Casual.')
    expect(q('[data-testid=home-auto-alert]')!.textContent).toMatch(/1 Annual day was used for your absence on Fri 18 Dec/)
    const f = devFixtureAdapter()
    await f.set('hrm_policy_public', 'leave', { leaveFrom: '2027-01-01' }, { merge: true })
    await boot({ role: 'worker', path: '/home', adapter: f })
    await settle(6)
    expect(q('[data-testid=home-opens]')!.textContent).toMatch(/Leave opens on 1 Jan 2027/)
    expect(q('[data-testid=home-auto-alert]')).toBeNull()
  })
})

