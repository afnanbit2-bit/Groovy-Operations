// Mark paid is INSTANT: the slip turns Paid in the list and dialog the moment "Pay now" is clicked, the real write runs in the background, a refusal or failure puts the slip back
// and says why. Also: the answer never waits for the activity log or the employees reload (the slow path before this change), and Payslip History lists an owner's own slips
// even when the login name exists on two employee records.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { FakeAdapter as Fake } from '@/data/fakeAdapter'
import { ScopedStore } from '@/data/scope'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)]
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
const click = async (sel: string) => { q(sel)!.click(); await settle() }
const set = async (sel: string, v: string) => { const e = q(sel) as HTMLInputElement; e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); await settle() }
const SLIP = 'monthly_2026-11-01_EMP-0043'
async function openHira(f: FakeAdapter) {
  await boot({ role: 'owner', path: '/payroll?tab=history', adapter: f })
  await settle()
  qa('[data-slip]').find((r) => /Hira Siddiqui/.test(r.textContent || '') && /Approved/.test(r.textContent || ''))!.click()
  await settle()
  await click('[data-act=markpaid]')
  await set('#pf-by', 'Afnan')
}
beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {}) })
afterEach(() => vi.restoreAllMocks())

describe('mark paid is optimistic', () => {
  it('flips to Paid at once while the transaction is still in flight, then the write lands', async () => {
    const f = devFixtureAdapter({ p6: true })
    await openHira(f)
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const real = f.transact.bind(f)
    f.transact = (async (body: never) => { await gate; return real(body) }) as never
    q('[data-act=paynow]')!.click()
    await settle()
    expect(q('[data-testid=slip-state]')!.textContent).toBe('Paid') // shown before any write
    expect(f.peek('payslips', SLIP)!.status).toBe('approved') // the database has not been touched yet
    expect(q('[data-testid=pay-form]')).toBeNull()
    release()
    await settle()
    expect(f.peek('payslips', SLIP)).toMatchObject({ status: 'paid', handedOverBy: 'Afnan' })
    expect(q('[data-testid=slip-state]')!.textContent).toBe('Paid')
    expect(q('[data-testid=slip-error]')).toBeNull()
  })
  it('rolls the slip back to Approved and shows the reason when the write fails', async () => {
    const f = devFixtureAdapter({ p6: true })
    await openHira(f)
    f.transact = (async () => { throw new Error('network down') }) as never
    await click('[data-act=paynow]')
    expect(f.peek('payslips', SLIP)!.status).toBe('approved')
    expect(q('[data-testid=slip-state]')!.textContent).toBe('Approved')
    expect(q('[data-testid=slip-error]')!.textContent).toBeTruthy()
    expect(q('[data-act=markpaid]')).toBeTruthy()
  })
  it('a plain refusal (nobody named as handing the money over) never flashes Paid', async () => {
    const f = devFixtureAdapter({ p6: true })
    await openHira(f)
    await set('#pf-by', '   ')
    await click('[data-act=paynow]')
    expect(q('[data-testid=slip-state]')!.textContent).toBe('Approved')
    expect(q('[data-testid=slip-error]')!.textContent).toMatch(/who handed the money over/i)
    expect(f.calls.some((c) => c.op === 'transact')).toBe(false)
  })
  it('does not wait for the activity row: a log write that never finishes still leaves the slip paid', async () => {
    const f = devFixtureAdapter({ p6: true })
    await openHira(f)
    const realAdd = f.add.bind(f)
    f.add = ((col: string, data: never) => (col === 'activity' ? new Promise(() => {}) : realAdd(col, data))) as never
    await click('[data-act=paynow]')
    await vi.waitFor(() => expect(f.peek('payslips', SLIP)!.status).toBe('paid'))
    expect(q('[data-testid=slip-state]')!.textContent).toBe('Paid')
  })
})

describe('Payslip History for an owner', () => {
  it('lists the slips of EVERY employee record that carries the login name (a duplicate record no longer hides them)', async () => {
    const f = new Fake({
      employees: { 'E-OLD': { name: 'Ammar Shah', username: 'ammar' }, 'E-NEW': { name: 'Ammar Shah', username: 'ammar' } },
      payslips: {
        n1: { employeeId: 'E-NEW', status: 'paid', month: '2026-11', periodStart: '2026-11-01', periodEnd: '2026-11-30', periodLabel: 'November 2026', netPayable: 100 },
        o1: { employeeId: 'E-OLD', status: 'paid', month: '2026-10', periodStart: '2026-10-01', periodEnd: '2026-10-31', periodLabel: 'October 2026', netPayable: 90 },
        x1: { employeeId: 'E-OTHER', status: 'paid', month: '2026-11', periodStart: '2026-11-01', periodEnd: '2026-11-30', netPayable: 1 },
      },
    })
    const s = new ScopedStore(f, { role: 'owner', uid: 'u', username: 'ammar', empId: null })
    expect((await s.resolveEmpIds()).sort()).toEqual(['E-NEW', 'E-OLD'])
    await boot({ role: 'owner', user: 'ammar', path: '/payslips', adapter: f })
    await settle()
    expect(qa('[data-slip]').map((r) => r.dataset.slip).sort()).toEqual(['n1', 'o1'])
    expect(q('[data-testid=no-payslips]')).toBeNull()
  })
  it('a stale empId claim does not hide the slips on the record found by login name', async () => {
    const f = new Fake({ employees: { 'E-1': { username: 'ammar' }, 'E-STALE': { username: 'someone' } }, payslips: { n1: { employeeId: 'E-1', status: 'paid', month: '2026-11', periodEnd: '2026-11-30' } } })
    expect((await new ScopedStore(f, { role: 'owner', uid: 'u', username: 'ammar', empId: 'E-STALE' }).resolveEmpIds()).sort()).toEqual(['E-1', 'E-STALE'])
  })
  it('a worker still asks for exactly one id and one query', async () => {
    const f = new Fake({ employees: { 'E-1': { username: 'sara' } }, payslips: {} })
    expect(await new ScopedStore(f, { role: 'worker', uid: 'u', username: 'sara', empId: 'E-1' }).resolveEmpIds()).toEqual(['E-1'])
  })
})
