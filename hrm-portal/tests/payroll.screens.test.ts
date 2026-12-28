// Phase 7 screens over the dev fixtures: Payroll (strip, tabs, due list, runs, history, period sheet), the payslip dialog (approve, unapprove, mark paid), access (worker refused, Arfat refused)
// and the write switch OFF state. A call log on the fake adapter proves what each action wrote.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { usePayrollStore } from '@/stores/payroll'
import { boot, flushPromises } from './helpers'
import { __setSessionForTest } from '@/auth/session'
import * as R from '@/logic/reports'
import { findItem, itemAllowed } from '@/nav'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)]
const W = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
const click = async (sel: string) => { q(sel)!.click(); await settle() }
const set = async (sel: string, v: string) => { const e = q(sel) as HTMLInputElement; e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); await settle() }
const fx = () => devFixtureAdapter({ p6: true })
let errors: string[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
  vi.spyOn(console, 'warn').mockImplementation((...a) => void errors.push('warn: ' + a.map(String).join(' ')))
})
afterEach(() => vi.restoreAllMocks())

describe('payroll access', () => {
  it('a worker is sent home and never reads the payslips collection', async () => {
    const f = fx()
    await boot({ role: 'worker', path: '/payroll', adapter: f })
    await settle()
    expect(q('[data-testid=payroll]')).toBeNull()
    expect(f.calls.some((c) => c.collection === 'payslips' && !(c.where || []).some((w) => w.field === 'employeeId'))).toBe(false)
  })
  it('the nav allows Payroll for an owner and a manager but not a worker', () => {
    const item = findItem('payroll')!
    expect(itemAllowed(item, 'owner', null)).toBe(true)
    expect(itemAllowed(item, 'manager', null)).toBe(true)
    expect(itemAllowed(item, 'worker', null)).toBe(false)
  })
  it('a manager who is not Afnan, Ammar or Mustafa (Arfat) gets the restricted card, not the payslips', async () => {
    const f = fx()
    const { router } = await boot({ role: 'manager', path: '/home', adapter: f })
    __setSessionForTest({ status: 'signedIn', uid: 'u-arfat', username: 'arfat', email: 'arfat@groovy.op', name: 'Arfat', title: 'Manager', role: 'manager', rawRole: 'manager', source: 'claim', dev: false } as never)
    f.calls.length = 0
    await router.push('/payroll')
    await settle()
    expect(q('[data-testid=payroll-denied]')).toBeTruthy()
    expect(f.calls.some((c) => c.collection === 'payslips')).toBe(false)
  })
})

describe('payroll screen (owner)', () => {
  it('shows the strip, the five tabs and the due list with a chip per payslip', async () => {
    await boot({ role: 'owner', path: '/payroll', adapter: fx() })
    await settle()
    expect(q('[data-testid=payroll]')).toBeTruthy()
    expect(q('[data-testid=strip]')!.textContent).toMatch(/paid through/)
    expect(qa('.tabs .tab').map((t) => t.dataset.tab)).toEqual(['due', 'staff', 'runs', 'history', 'sheet'])
    expect(q('[data-due=EMP-0043]')!.textContent).toMatch(/Approved/)
    expect(q('[data-due=EMP-0046]')!.textContent).toMatch(/Draft/)
    expect(errors).toEqual([])
  })
  it('the runs tab groups the four November payslips and opens the period sheet with totals that add up', async () => {
    await boot({ role: 'owner', path: '/payroll?tab=runs', adapter: fx() })
    await settle()
    const row = qa('[data-run]').find((r) => /November 2026/.test(r.textContent || ''))!
    expect(row.textContent).toMatch(/Partly paid/)
    ;(row.querySelector('[data-act=open-run]') as HTMLElement).click()
    await settle()
    const rows = qa('[data-reg]')
    expect(rows.length).toBeGreaterThanOrEqual(4)
    const s = usePayrollStore()
    const total = s.slips.filter((x) => x.periodStart === '2026-11-01' && x.cycle === 'monthly').reduce((a, x) => a + x.netPayable, 0)
    expect(q('[data-testid=sheet-totals]')!.textContent).toContain(Math.round(total).toLocaleString('en-PK'))
    expect(errors).toEqual([])
  })
  it('history filters by status and opens a slip', async () => {
    await boot({ role: 'owner', path: '/payroll?tab=history', adapter: fx() })
    await settle()
    await set('#hf-s', 'paid')
    expect(qa('[data-slip]').every((r) => /Paid/.test(r.textContent || ''))).toBe(true)
    qa('[data-slip]')[0].click()
    await settle()
    expect(q('[data-testid=slip-detail]')).toBeTruthy()
  })
  it('Reports: the payroll register tile opens the Payroll period sheet', () => {
    expect(R.findReport('reg')!.link).toBe('/payroll?tab=sheet')
  })
})

describe('payslip dialog: approve, unapprove and mark paid', () => {
  it('Mark paid takes the loan from the balance, in one transaction, and the slip turns paid', async () => {
    const f = fx()
    await boot({ role: 'owner', path: '/payroll?tab=history', adapter: f })
    await settle()
    qa('[data-slip]').find((r) => /Hira Siddiqui/.test(r.textContent || '') && /Approved/.test(r.textContent || ''))!.click()
    await settle()
    expect((q('[data-act=approve]') as HTMLButtonElement).disabled).toBe(true)
    expect(q('[data-testid=draft-chip]')!.textContent).toBe('Approved and locked')
    // the second check: waiting; Mark paid is ON (CHANGED: it was off until checked; an unchecked slip is paid only with a reason) and the owner check is the normal route
    expect(q('[data-testid=check-tag]')!.textContent).toBe('Waiting for check')
    expect((q('[data-act=markpaid]') as HTMLButtonElement).disabled).toBe(false)
    expect((q('[data-act=check]') as HTMLButtonElement).disabled).toBe(false)
    await click('[data-act=check]')
    const slipWrites = W(f).filter((c) => c.collection === 'payslips').length   // the check itself is one
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0043')).toMatchObject({ checkedBy: 'afnan', checkedByName: 'Dev owner', status: 'approved' })
    expect(q('[data-testid=check-tag]')!.textContent).toBe('Checked by Dev owner')
    expect((q('[data-act=markpaid]') as HTMLButtonElement).disabled).toBe(false)
    await click('[data-act=markpaid]')
    await set('#pf-by', '   ')
    await click('[data-act=paynow]')
    expect(q('[data-testid=slip-error]')!.textContent).toMatch(/who handed the money over/i)
    expect(W(f).filter((c) => c.collection === 'payslips').length).toBe(slipWrites)
    await set('#pf-by', 'Afnan')
    await click('[data-act=paynow]')
    expect(q('[data-testid=slip-state]')!.textContent).toBe('Paid') // instant: the slip shows Paid before the write has landed
    await vi.waitFor(() => expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0043')).toMatchObject({ status: 'paid', handedOverBy: 'Afnan' }))
    await settle()
    expect(f.peek('employees', 'EMP-0043')!.loanBalance).toBe(48000)
    expect(f.peek('loans', 'ln1')).toMatchObject({ remainingBalance: 48000 })
    expect(f.calls.filter((c) => c.op === 'transact').length).toBe(2) // the check, then the payment (one transaction for all of it)
    expect(q('[data-testid=slip-state]')!.textContent).toBe('Paid')
    expect(errors).toEqual([])
  })
  it('Mustafa (the manager) sees Check slip greyed and Mark paid ON on a slip nobody has checked; an amber notice and a required reason come with it', async () => {
    const f = fx()
    await boot({ role: 'manager', path: '/payroll?tab=history', adapter: f })
    await settle()
    qa('[data-slip]').find((r) => /Hira Siddiqui/.test(r.textContent || '') && /Approved/.test(r.textContent || ''))!.click()
    await settle()
    expect((q('[data-act=check]') as HTMLButtonElement).disabled).toBe(true)
    expect(q('[data-act=check]')!.getAttribute('title')).toBe('Someone else must check this.')
    expect((q('[data-act=markpaid]') as HTMLButtonElement).disabled).toBe(false)   // CHANGED: was disabled with 'Needs a check by Afnan or Ammar first'
    expect(q('[data-testid=check-note]')!.textContent).toMatch(/Waiting for a check/)
    expect(q('[data-testid=check-note]')!.textContent).toMatch(/Prepared by/)   // CHANGED: plain muted text now; Ammar's rule is no blue/green info banner
    expect(q('[data-testid=check-note]')!.classList.contains('bn')).toBe(false)
    expect(q('[data-testid=check-note]')!.classList.contains('blue')).toBe(false)
    expect(q('[data-testid=check-tag]')!.textContent).toBe('Waiting for check')
    expect(W(f).filter((c) => c.collection === 'payslips')).toEqual([])
    await click('[data-act=markpaid]')
    expect(q('[data-testid=nocheck-note]')!.textContent).toBe('This slip has not been checked by Afnan or Ammar.')
    expect(q('[data-testid=nocheck-note]')!.classList.contains('amber')).toBe(true)
    expect(q('label[for=pf-why]')!.textContent).toBe('Reason for paying without a check')
    const payNow = () => q('[data-act=paynow]') as HTMLButtonElement
    await set('#pf-by', 'Mustafa')
    expect(payNow().disabled).toBe(true)
    await set('#pf-why', 'abc')
    expect(payNow().disabled).toBe(true)
    await set('#pf-why', '  Both owners are away today  ')
    expect(payNow().disabled).toBe(false)
    await click('[data-act=paynow]')
    await vi.waitFor(() => expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0043')).toMatchObject({ status: 'paid', paidWithoutCheck: true, paidWithoutCheckReason: 'Both owners are away today', paidWithoutCheckBy: 'mustafa' }))
    await settle()
    expect(q('[data-testid=nocheck-tag]')!.textContent).toBe('Paid without check')
    expect(q('[data-testid=nocheck-meta]')!.textContent).toMatch(/Both owners are away today, by /)
    expect(errors).toEqual([])
  })
  it('a slip paid with a check carries no "Paid without check" tag; History lists the ones paid without, behind a chip', async () => {
    const f = fx()
    await boot({ role: 'manager', path: '/payroll?tab=history', adapter: f })
    await settle()
    // pay the unchecked Hira slip with a reason (Mustafa), then look at History
    qa('[data-slip]').find((r) => /Hira Siddiqui/.test(r.textContent || '') && /Approved/.test(r.textContent || ''))!.click()
    await settle()
    await click('[data-act=markpaid]')
    await set('#pf-by', 'Mustafa')
    await set('#pf-why', 'Pay day, owners away')
    await click('[data-act=paynow]')
    await vi.waitFor(() => expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0043')).toMatchObject({ status: 'paid' }))
    await click('[data-testid=close], [data-close]')
    await settle()
    expect(qa('[data-slip]').length).toBeGreaterThan(1)
    expect(q('[data-testid=nocheck-filter]')!.textContent).toBe('Paid without a check (1)')
    await click('[data-testid=nocheck-filter]')
    expect(qa('[data-slip]').length).toBe(1)
    const row = qa('[data-slip]')[0]
    expect(row.textContent).toMatch(/Hira Siddiqui/)
    expect(row.querySelector('[data-testid=nocheck-row-tag]')!.textContent).toBe('Paid without check')
    expect(row.querySelector('[data-testid=nocheck-row-why]')!.textContent).toMatch(/^Pay day, owners away, by /)
    await click('[data-testid=nocheck-filter]')
    expect(qa('[data-slip]').length).toBeGreaterThan(1)
    expect(qa('[data-testid=nocheck-row-tag]').length).toBe(1)   // the checked, paid slips carry none
    expect(errors).toEqual([])
  })
  it('the slip footer is two groups (slip actions, then PDF / Check slip / Close) so it can sit on one row at 520px or drop to two clean rows on a phone', async () => {
    const f = fx()
    await boot({ role: 'owner', path: '/payroll?tab=history', adapter: f })
    await settle()
    qa('[data-slip]').find((r) => /Hira Siddiqui/.test(r.textContent || '') && /Approved/.test(r.textContent || ''))!.click()
    await settle()
    const groups = qa('.mf > .pf-grp')
    expect(groups.length).toBe(2)
    expect([...groups[0].querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Unapprove', 'Mark paid'])
    expect([...groups[1].querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Download PDF', 'Check slip', 'Close'])
    expect(groups[1].classList.contains('pf-end')).toBe(true)
    const css = (await import('node:fs')).readFileSync('src/styles/portal.css', 'utf8')
    expect(css).toMatch(/\.mf:has\(>\.pf-grp\)\{[^}]*justify-content:space-between/)
    expect(css).toMatch(/\.pf-grp\.pf-end\{[^}]*margin-left:auto/)
  })
  it('Unapprove sets an approved payslip back to a draft, Approve approves it again', async () => {
    const f = fx()
    await boot({ role: 'owner', path: '/payroll?tab=history', adapter: f })
    await settle()
    qa('[data-slip]').find((r) => /Omar Farooq/.test(r.textContent || '') && /Approved/.test(r.textContent || ''))!.click()
    await settle()
    await click('[data-act=unapprove]')
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0044')).toMatchObject({ status: 'draft', rev: 3 })
    expect(q('[data-act=approve]')).toBeTruthy()
    await click('[data-act=approve]')
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0044')).toMatchObject({ status: 'approved', rev: 4 })
    // the second check follows the approval: the check Ammar made is gone with the unapprove, and the owner who approved it again cannot check his own approval
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0044')).toMatchObject({ checkedBy: null, checkedNet: null })
    expect(((f.peek('payslips', 'monthly_2026-11-01_EMP-0044')!.manualAdjustments as Array<{ reason: string }>) || []).map((h) => h.reason)).toEqual(['unapproved', 'check cleared'])
    expect(q('[data-testid=check-tag]')!.textContent).toBe('Waiting for check')
    expect((q('[data-act=check]') as HTMLButtonElement).disabled).toBe(true)
    expect(q('[data-act=check]')!.getAttribute('title')).toBe('Someone else must check this.')
  })
  it('Pay selected with an unchecked slip asks ONE question; "Pay only the checked ones" pays the checked and leaves the rest ticked', async () => {
    const f = fx()
    await boot({ role: 'owner', path: '/payroll', adapter: f })
    await settle()
    await click('[data-testid=select-approved]')
    await click('[data-testid=pay-selected]')
    await set('#bp-by', 'Afnan')
    await click('[data-testid=bulk-go]')
    // CHANGED: the unchecked slip is no longer skipped in silence; nothing is paid until the question is answered
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0044')!.status).toBe('approved')
    expect(q('[data-testid=bulk-ask-text]')!.textContent).toBe('1 of 2 are not checked. Pay them anyway?')
    expect((q('[data-testid=bulk-ask-yes]') as HTMLButtonElement).disabled).toBe(true)
    await click('[data-testid=bulk-ask-only]')
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0043')!.status).toBe('approved')
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0044')!.status).toBe('paid')
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0046')!.status).toBe('draft')
    expect(Object.keys(f.peek('payslips', 'monthly_2026-11-01_EMP-0044')!).filter((k) => /^paidWithoutCheck/.test(k))).toEqual([])
    expect(q('[data-testid=bulk-msg]')!.textContent).toMatch(/1 paid\. 1 not checked, left ticked\./)
    expect(errors).toEqual([])
  })
  it('Pay selected, confirmed with one shared reason: all are paid and the unchecked one is flagged', async () => {
    const f = fx()
    await boot({ role: 'owner', path: '/payroll', adapter: f })
    await settle()
    await click('[data-testid=select-approved]')
    await click('[data-testid=pay-selected]')
    await set('#bp-by', 'Afnan')
    await click('[data-testid=bulk-go]')
    await set('#bp-why', 'abc')
    expect((q('[data-testid=bulk-ask-yes]') as HTMLButtonElement).disabled).toBe(true)
    await set('#bp-why', 'Owners away on pay day')
    expect((q('[data-testid=bulk-ask-yes]') as HTMLButtonElement).disabled).toBe(false)
    await click('[data-testid=bulk-ask-yes]')
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0043')).toMatchObject({ status: 'paid', paidWithoutCheck: true, paidWithoutCheckReason: 'Owners away on pay day', paidWithoutCheckBy: 'afnan' })
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0044')!.status).toBe('paid')
    expect(Object.keys(f.peek('payslips', 'monthly_2026-11-01_EMP-0044')!).filter((k) => /^paidWithoutCheck/.test(k))).toEqual([])
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0046')!.status).toBe('draft')
    expect(errors).toEqual([])
  })
  it('Pay selected: Back on the question pays nothing; with every selected slip checked there is no question', async () => {
    const f = fx()
    await boot({ role: 'owner', path: '/payroll', adapter: f })
    await settle()
    await click('[data-testid=select-approved]')
    await click('[data-testid=pay-selected]')
    await set('#bp-by', 'Afnan')
    await click('[data-testid=bulk-go]')
    await click('[data-testid=bulk-ask-back]')
    expect(q('[data-testid=bulk-ask]')).toBeNull()
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0044')!.status).toBe('approved')
    expect(W(f).filter((c) => c.collection === 'payslips')).toEqual([])
    // untick the unchecked row: only the checked one is ticked, so no question
    const cb = q('[data-due=EMP-0043] input[type=checkbox]') as HTMLInputElement
    cb.click()
    await settle()
    await click('[data-testid=bulk-go]')
    expect(q('[data-testid=bulk-ask]')).toBeNull()
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0044')!.status).toBe('paid')
    expect(errors).toEqual([])
  })
  // Bulk-run ticks (one rule for Pay selected and Check selected, legacy screen and portal): rows that were processed are unticked, rows that were
  // skipped stay ticked so the person sees what is left.
  it('after Pay selected the paid row is unticked and the skipped row stays ticked', async () => {
    const f = fx()
    await boot({ role: 'owner', path: '/payroll', adapter: f })
    await settle()
    const box = (id: string) => q(`[data-due=${id}] input[type=checkbox]`) as HTMLInputElement
    await click('[data-testid=select-approved]')
    expect(box('EMP-0043').checked && box('EMP-0044').checked).toBe(true)
    await click('[data-testid=pay-selected]')
    await set('#bp-by', 'Afnan')
    await click('[data-testid=bulk-go]')
    await click('[data-testid=bulk-ask-only]')   // CHANGED: the unchecked EMP-0043 now raises the question first; declining pays the checked one only
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0044')!.status).toBe('paid')
    expect(q('[data-testid=pay-selected]')!.textContent).toBe('Pay selected (1)') // only the skipped EMP-0043 is still ticked
    expect(box('EMP-0043').checked).toBe(true)
    expect(q('[data-due=EMP-0044]')?.querySelector('input[type=checkbox]') ? box('EMP-0044').checked : false).toBe(false)
  })
  it('after Check selected the checked row is unticked', async () => {
    const f = fx()
    await boot({ role: 'owner', path: '/payroll', adapter: f })
    await settle()
    __setSessionForTest({ status: 'signedIn', uid: 'u-ammar', username: 'ammar', email: 'ammar@groovy.op', name: 'Ammar', title: '', role: 'owner', rawRole: 'owner', empId: null, source: 'claims', dev: false } as never)
    await settle()
    const box = (id: string) => q(`[data-due=${id}] input[type=checkbox]`) as HTMLInputElement
    await click('[data-testid=select-approved]')
    expect(q('[data-testid=check-selected]')!.textContent).toBe('Check selected (1)') // EMP-0043 only; EMP-0044 is checked already
    await click('[data-testid=check-selected]')
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0043')).toMatchObject({ checkedBy: 'ammar' })
    expect(box('EMP-0043').checked).toBe(false) // processed: unticked
    expect(box('EMP-0044').checked).toBe(true) // not part of the run: left as it was
    expect(q('[data-testid=check-selected]')!.textContent).toBe('Check selected (0)')
  })
  it('a due person with no payslip opens straight to the slip (or the reason it cannot be computed), with no save-first step and nothing written', async () => {
    const f = fx()
    await boot({ role: 'owner', path: '/payroll', adapter: f })
    await settle()
    const s = usePayrollStore()
    const none = s.due.find((r) => !r.slip)
    if (!none) return
    ;(q(`[data-due=${none.empId}] [data-act=open]`) as HTMLElement).click()
    await settle()
    expect(q('[data-testid=no-slip]')).toBeNull()
    // the computed slip when it can be worked out, otherwise the plain reason; never the old "save the first draft" step (the computed slip itself is covered in payroll.draftbar.test.ts)
    expect(q('[data-testid=slip-detail]') || q('[data-testid=slip-unavailable]') || q('[data-testid=slip-loading]')).not.toBeNull()
    expect(W(f)).toEqual([])
  })
})

describe('write switch off', () => {
  it('with the flag off the buttons are disabled with the sentence, and nothing is written', async () => {
    const f = fx()
    const flags = await import('@/config/flags')
    const spy = vi.spyOn(flags, 'featureOn').mockImplementation((k) => k !== 'payrollWrite')
    await boot({ role: 'owner', path: '/payroll?tab=history', adapter: f })
    await settle()
    qa('[data-slip]').find((r) => /Hira Siddiqui/.test(r.textContent || ''))!.click()
    await settle()
    expect((q('[data-act=markpaid]') as HTMLButtonElement).disabled).toBe(true)
    expect(W(f)).toEqual([])
    spy.mockRestore()
  })
})
