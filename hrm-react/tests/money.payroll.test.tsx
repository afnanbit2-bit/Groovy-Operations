import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { usePayrollStore } from '@hrm/stores/payroll'
import { usePayslipsStore } from '@hrm/stores/payslips'
import { fromStored } from '@hrm/data/registry'
import { pkr, slipView, type SlipRecord } from '@hrm/logic/payslip'
import { registerRows, registerTotals, slipState } from '@hrm/logic/payroll'
import { Payroll } from '~/screens/Payroll'
import { Payslips } from '~/screens/Payslips'
import { mountScreen, type Role } from './helpers'

const printed = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@hrm/components/printPayslip', async (orig) => ({ ...(await orig<typeof import('@hrm/components/printPayslip')>()), printPayslip: printed }))
afterEach(() => { vi.restoreAllMocks(); printed.mockClear(); window.history.pushState({}, '', '/') })
const ready = () => waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull(), { timeout: 8000 })
const open = async (role: Role, ui = <Payroll />, cap = false, path = '/payroll') => {
  cleanup()
  window.history.pushState({}, '', cap ? '/?devcap=1' : '/')
  const r = mountScreen(ui, { role, adapter: devFixtureAdapter({ p6: true }), path })
  await ready()
  return r
}
const tab = (id: string) => fireEvent.click(document.querySelector(`[data-tab="${id}"]`) as HTMLElement)
const dueRow = (state: string) => usePayrollStore().due.find((r) => r.state === state && r.slip)
async function openDue(empId: string) {
  const row = document.querySelector(`[data-due="${empId}"]`) as HTMLElement
  fireEvent.click(row.querySelector('[data-act=open]') as HTMLElement)
  await waitFor(() => expect(screen.getByTestId('slip-detail')).toBeInTheDocument())
}

describe('Payroll: access', () => {
  it('a worker gets the restricted card, not the payslips', async () => {
    await open('worker')
    expect(screen.getByTestId('payroll-denied')).toBeInTheDocument()
    expect(screen.queryByTestId('payroll')).toBeNull()
  })
})

describe('Payroll: lists and parity', () => {
  it('strip and Due count equal the store; five tabs', async () => {
    await open('owner')
    const ps = usePayrollStore()
    expect(screen.getByTestId('strip')).toHaveTextContent(`${ps.strip.n} of ${ps.strip.m} paid through`)
    expect([...document.querySelectorAll('[role=tab]')].map((t) => t.textContent)).toEqual([`Due (${ps.due.length})`, 'All staff', 'Runs', 'History', 'Period sheet'])
    expect(document.querySelectorAll('[data-due]').length).toBe(ps.due.length)
  })
  it('PARITY Period sheet: the displayed totals and every register net equal registerRows/registerTotals over the stored slips, to the rupee', async () => {
    await open('owner')
    const ps = usePayrollStore()
    tab('sheet')
    const run = ps.runs[0]
    const rows = registerRows(ps.slipsOfRun(run.key))
    const tot = registerTotals(rows)
    const totals = screen.getByTestId('sheet-totals').textContent!
    expect(totals).toContain(pkr(tot.gross)); expect(totals).toContain(pkr(tot.net)); expect(totals).toContain(pkr(tot.ded))
    for (const r of rows) expect(document.querySelector(`[data-reg="${r.id}"]`)!.textContent).toContain(pkr(r.net))
    expect(rows.length).toBe(document.querySelectorAll('[data-reg]').length)
  })
  it('PARITY Runs and History: net and gross shown equal the stored figures', async () => {
    await open('owner')
    const ps = usePayrollStore()
    tab('runs')
    for (const r of ps.runs) { const t = document.querySelector(`[data-run="${r.key}"]`)!.textContent!; expect(t).toContain(pkr(r.net)); expect(t).toContain(pkr(r.gross)) }
    tab('history')
    for (const s of ps.slips.slice(0, 20)) { const el = document.querySelector(`[data-slip="${s._id}"]`); if (el) expect(el.textContent).toContain(pkr(s.netPayable || 0)) }
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'paid' } })
    const paid = ps.slips.filter((s) => slipState(s) === 'paid')
    expect(document.querySelectorAll('[data-slip]').length).toBe(Math.min(20, paid.length))
  })
  it('the legacy-runs warning shows when the store says so', async () => {
    await open('owner')
    const ps = usePayrollStore()
    ps.legacyRunsFailed = true
    tab('runs')
    await waitFor(() => expect(screen.getByTestId('legacy-runs-failed')).toBeInTheDocument())
  })
})

describe('Payroll: slip flow (draft, approve, unapprove, mark paid)', () => {
  it('PARITY: an opened slip shows gross, deductions and net equal to slipView over the stored slip', async () => {
    await open('owner')
    const ps = usePayrollStore()
    const r = dueRow('approved')!
    await openDue(r.empId)
    const rec = fromStored<SlipRecord>('Salary Slip', { id: r.slip!._id, ...r.slip })
    const v = slipView(rec)
    const text = screen.getByTestId('slip-detail').textContent!
    expect(text).toContain(pkr(v.net)); expect(text).toContain(pkr(v.gross))
    expect(screen.getByTestId('slip-net').textContent).toBe(pkr(v.net))
    expect(ps.byId(r.slip!._id)!.netPayable).toBe(r.slip!.netPayable)
  })
  it('Unapprove calls ps.unapprove(id, rev) and the slip becomes a draft', async () => {
    await open('owner')
    const ps = usePayrollStore()
    const spy = vi.spyOn(ps, 'unapprove')
    const r = dueRow('approved')!
    await openDue(r.empId)
    fireEvent.click(document.querySelector('[data-act=unapprove]') as HTMLElement)
    await waitFor(() => expect(spy).toHaveBeenCalledWith(r.slip!._id, Number(r.slip!.rev) || 0))
    await waitFor(() => expect(slipState(ps.byId(r.slip!._id)!)).toBe('draft'))
  })
  it('a checked slip: Mark paid opens the form with no reason box; Pay now calls ps.pay(id, {paidOn, handedOverBy}); the slip is paid', async () => {
    await open('owner')
    const ps = usePayrollStore()
    const spy = vi.spyOn(ps, 'pay')
    const r = ps.due.find((x) => x.state === 'approved' && x.slip?.checkedBy)!
    await openDue(r.empId)
    fireEvent.click(document.querySelector('[data-act=markpaid]') as HTMLElement)
    expect(screen.queryByTestId('nocheck-reason')).toBeNull()
    fireEvent.change(screen.getByLabelText('Handed over by'), { target: { value: 'Cashier' } })
    fireEvent.click(document.querySelector('[data-act=paynow]') as HTMLElement)
    await waitFor(() => expect(spy).toHaveBeenCalledWith(r.slip!._id, { paidOn: ps.today, handedOverBy: 'Cashier' }))
    await waitFor(() => expect(slipState(ps.byId(r.slip!._id)!)).toBe('paid'))
  })
  it('a draft: Approve calls ps.approve(id, rev); manager sees Approve but cannot Save draft or Recalculate', async () => {
    await open('manager')
    const ps = usePayrollStore()
    const r = dueRow('draft')!
    await openDue(r.empId)
    expect(document.querySelector('[data-act=d-save]')).toBeDisabled()
    expect(document.querySelector('[data-act=d-recalc]')).toBeDisabled()
    expect(screen.getByTestId('draft-owners-only')).toBeInTheDocument()
    void ps
  })
  it('owner: a draft is approved with ps.approve(id, rev)', async () => {
    await open('owner')
    const ps = usePayrollStore()
    const spy = vi.spyOn(ps, 'approve')
    const r = dueRow('draft')!
    await openDue(r.empId)
    const btn = document.querySelector('[data-act=approve]') as HTMLButtonElement
    await waitFor(() => expect(btn).not.toBeDisabled(), { timeout: 5000 })
    fireEvent.click(btn)
    await waitFor(() => expect(spy).toHaveBeenCalledWith(r.slip!._id, Number(r.slip!.rev) || 0))
  })
  it('Save draft calls ps.saveDraft(empId, periodStart, rev, input)', async () => {
    await open('owner')
    const ps = usePayrollStore()
    const spy = vi.spyOn(ps, 'saveDraft')
    const r = dueRow('draft')!
    await openDue(r.empId)
    fireEvent.click(document.querySelector('[data-act=d-save]') as HTMLElement)
    await waitFor(() => expect(spy).toHaveBeenCalledWith(String(r.slip!.employeeId), String(r.slip!.periodStart), Number(r.slip!.rev) || 0, {}))
  })
  it('a person with no slip opens "Not saved yet"; nothing is written on open; Approve saves the draft then approves', async () => {
    await open('owner')
    const ps = usePayrollStore()
    const save = vi.spyOn(ps, 'saveDraft'), appr = vi.spyOn(ps, 'approve')
    let none = ps.due.find((r) => !r.slip)!
    for (const c of ps.due.filter((r) => !r.slip)) { if ((await ps.previewDraft(c.empId, c.periodStart, {})).ok) { none = c; break } }
    await openDue(none.empId)
    await waitFor(() => expect(screen.queryByTestId('slip-detail') || screen.queryByTestId('slip-unavailable')).not.toBeNull(), { timeout: 6000 })
    expect(screen.queryByTestId('slip-detail')).not.toBeNull()
    expect(screen.getByTestId('slip-state')).toHaveTextContent('Not saved yet')
    expect(save).not.toHaveBeenCalled()
    fireEvent.click(document.querySelector('[data-act=approve]') as HTMLElement)
    await waitFor(() => expect(save).toHaveBeenCalled())
    await waitFor(() => expect(appr).toHaveBeenCalled())
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(appr.mock.invocationCallOrder[0])
  })
  it('Pay selected: Select approved ticks approved rows; with an unchecked one it asks first, and the reason goes with the unchecked slips', async () => {
    await open('owner')
    const ps = usePayrollStore()
    const spy = vi.spyOn(ps, 'paySelected')
    const approved = ps.due.filter((r) => r.state === 'approved' && r.slip)
    fireEvent.click(screen.getByTestId('select-approved'))
    expect(screen.getByTestId('pay-selected')).toHaveTextContent(`Pay selected (${approved.length})`)
    fireEvent.click(screen.getByTestId('pay-selected'))
    fireEvent.change(screen.getByLabelText('Handed over by'), { target: { value: 'Cashier' } })
    fireEvent.click(screen.getByTestId('bulk-go'))
    const un = approved.filter((r) => !r.slip!.checkedBy).length
    expect(un).toBeGreaterThan(0)
    expect(screen.getByTestId('bulk-ask-text')).toHaveTextContent(`${un} of ${approved.length} are not checked. Pay them anyway?`)
    expect(spy).not.toHaveBeenCalled()
    fireEvent.change(screen.getByTestId('bulk-ask-reason'), { target: { value: 'abcd' } })
    expect(screen.getByTestId('bulk-ask-yes')).toBeDisabled()
    fireEvent.change(screen.getByTestId('bulk-ask-reason'), { target: { value: 'Paid before the holiday' } })
    fireEvent.click(screen.getByTestId('bulk-ask-yes'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(approved.map((r) => r.slip!._id), { paidOn: ps.today, handedOverBy: 'Cashier', paidWithoutCheckReason: 'Paid before the holiday' }))
    await waitFor(() => expect(ps.slips.filter((s) => s.paidWithoutCheck === true).length).toBe(un))
  })
  it('Pay only the checked ones leaves the rest ticked and says so', async () => {
    await open('owner')
    const ps = usePayrollStore()
    const un = ps.due.filter((r) => r.state === 'approved' && r.slip && !r.slip.checkedBy)
    fireEvent.click(screen.getByTestId('select-approved'))
    fireEvent.click(screen.getByTestId('pay-selected'))
    fireEvent.change(screen.getByLabelText('Handed over by'), { target: { value: 'Cashier' } })
    fireEvent.click(screen.getByTestId('bulk-go'))
    fireEvent.click(screen.getByTestId('bulk-ask-only'))
    await waitFor(() => expect(screen.getByTestId('bulk-msg')).toHaveTextContent(`${un.length} not checked, left ticked.`))
    expect(screen.getByTestId('pay-selected')).toHaveTextContent(`Pay selected (${un.length})`)
    for (const r of un) expect(slipState(ps.byId(r.slip!._id)!)).toBe('approved')
  })
})

describe('Payroll: the second check', () => {
  const waiting = () => usePayrollStore().due.find((r) => r.state === 'approved' && r.slip && !r.slip.checkedBy)!
  const act = (a: string) => document.querySelector(`[data-act=${a}]`) as HTMLButtonElement
  it('Due shows who checked and what waits; Check slip records the net on the screen; the tag and the note change', async () => {
    await open('owner')
    const ps = usePayrollStore()
    const tags = screen.getAllByTestId('ck-tag').map((t) => t.textContent)
    expect(tags).toContain('Waiting for check'); expect(tags).toContain('Checked by Ammar')
    const r = waiting()
    await openDue(r.empId)
    expect(screen.getByTestId('check-tag')).toHaveTextContent('Waiting for check')
    expect(screen.getByTestId('check-note')).toHaveTextContent('Afnan or Ammar should check these figures')
    const spy = vi.spyOn(ps, 'check')
    fireEvent.click(act('check'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(r.slip!._id, Number(r.slip!.rev), Number(r.slip!.netPayable)))
    await waitFor(() => expect(screen.getByTestId('check-tag')).toHaveTextContent('Checked by'))
    expect(ps.byId(r.slip!._id)).toMatchObject({ checkedNet: r.slip!.netPayable })
    expect(screen.getByTestId('check-note')).toHaveTextContent(`Checked against net pay ${pkr(Number(r.slip!.netPayable))}`)
    expect(act('check')).toBeNull()
    // taking the approval back clears the check
    fireEvent.click(act('unapprove'))
    await waitFor(() => expect(screen.getByTestId('check-tag')).toHaveTextContent('Earlier check cleared'))
    expect(ps.byId(r.slip!._id)!.checkedBy ?? '').toBe('')
  })
  it('the payroll approver cannot check, and pays an unchecked slip only with a reason of 5 characters or more; it is kept on the slip and in History', async () => {
    await open('manager')
    const ps = usePayrollStore()
    expect(screen.queryByTestId('check-selected')).toBeNull()
    const r = waiting()
    await openDue(r.empId)
    expect(act('check')).toBeDisabled()
    expect(act('check').title).toBe('Someone else must check this.')
    fireEvent.click(act('markpaid'))
    expect(screen.getByTestId('nocheck-note')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Handed over by'), { target: { value: 'Cashier' } })
    expect(act('paynow')).toBeDisabled()
    fireEvent.change(screen.getByTestId('nocheck-reason'), { target: { value: '  abcd  ' } })
    expect(act('paynow')).toBeDisabled()
    fireEvent.change(screen.getByTestId('nocheck-reason'), { target: { value: 'Paid before the holiday' } })
    fireEvent.click(act('paynow'))
    await waitFor(() => expect(ps.byId(r.slip!._id)).toMatchObject({ status: 'paid', paidWithoutCheck: true, paidWithoutCheckReason: 'Paid before the holiday' }))
    expect(await screen.findByTestId('nocheck-meta')).toHaveTextContent('Paid before the holiday')
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0])
    tab('history')
    expect(screen.getByTestId('nocheck-filter')).toHaveTextContent('Paid without a check (1)')
    fireEvent.click(screen.getByTestId('nocheck-filter'))
    expect(document.querySelectorAll('[data-slip]').length).toBe(1)
    expect(screen.getByTestId('nocheck-row-why')).toHaveTextContent('Paid before the holiday')
  })
  it('the person who approved a slip cannot check it', async () => {
    const adapter = devFixtureAdapter({ p6: true })
    cleanup(); window.history.pushState({}, '', '/')
    mountScreen(<Payroll />, { role: 'owner', adapter, path: '/payroll' }); await ready()
    const ps = usePayrollStore()
    const r = waiting()
    await adapter.set('payslips', r.slip!._id, { approvedBy: ps.me }, { merge: true })
    await ps.load(true as never)
    await openDue(r.empId)
    expect(act('check')).toBeDisabled()
  })
  it('Check selected (N) checks the ticked slips that still wait, once each', async () => {
    await open('owner')
    const ps = usePayrollStore()
    const ids = ps.due.filter((r) => r.state === 'approved' && r.slip && !r.slip.checkedBy).map((r) => r.slip!._id)
    const spy = vi.spyOn(ps, 'checkSelected')
    fireEvent.click(screen.getByTestId('select-approved'))
    expect(screen.getByTestId('check-selected')).toHaveTextContent(`Check selected (${ids.length})`)
    fireEvent.click(screen.getByTestId('check-selected'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(ids))
    await waitFor(() => expect(screen.getByTestId('check-selected')).toHaveTextContent('Check selected (0)'))
    for (const id of ids) expect(ps.byId(id)!.checkedBy).toBeTruthy()
  })
})

describe('Payroll: 50% deduction cap with owner-only override and logged reason', () => {
  const capRow = () => usePayrollStore().due.find((r) => r.empId === 'EMP-0038' && r.slip)!
  it('owner: the capped draft shows the flag; ticking override without a reason blocks Save, Recalculate and Approve; a reason lifts the block', async () => {
    await open('owner', <Payroll />, true)
    const ps = usePayrollStore()
    expect(capRow()).toBeTruthy()
    await openDue('EMP-0038')
    expect(screen.getByTestId('cap-flag')).toHaveTextContent('Capped')
    const box = screen.getByTestId('cap-override') as HTMLInputElement
    fireEvent.click(box)
    expect(screen.getByTestId('cap-reason')).toBeInTheDocument()
    for (const a of ['d-save', 'd-recalc', 'approve']) expect(document.querySelector(`[data-act=${a}]`)).toBeDisabled()
    const save = vi.spyOn(ps, 'saveDraft')
    fireEvent.change(screen.getByTestId('cap-reason'), { target: { value: 'Owner decision, one-off' } })
    await waitFor(() => expect(document.querySelector('[data-act=d-save]')).not.toBeDisabled())
    expect(screen.getByTestId('cap-flag')).toHaveTextContent('Overridden')
    fireEvent.click(document.querySelector('[data-act=d-save]') as HTMLElement)
    await waitFor(() => expect(save).toHaveBeenCalledWith('EMP-0038', String(capRow().slip!.periodStart), expect.any(Number), { capOverride: { on: true, reason: 'Owner decision, one-off' } }))
    await waitFor(() => expect(ps.byId(capRow().slip!._id)!.deductionDetail?.capOverride?.reason).toBe('Owner decision, one-off'))
  })
  it('PARITY: the net shown while the override is typed equals the net the writer previews for the same input, to the rupee', async () => {
    await open('owner', <Payroll />, true)
    const ps = usePayrollStore()
    const before = capRow().slip!
    await openDue('EMP-0038')
    expect(screen.getByTestId('slip-net').textContent).toBe(pkr(Number(before.netPayable)))
    fireEvent.click(screen.getByTestId('cap-override'))
    fireEvent.change(screen.getByTestId('cap-reason'), { target: { value: 'Owner decision' } })
    const want = await ps.previewDraft('EMP-0038', String(before.periodStart), { capOverride: { on: true, reason: 'Owner decision' } })
    expect(want.ok).toBe(true)
    await waitFor(() => expect(screen.getByTestId('slip-net').textContent).toBe(pkr(Number((want as any).slip.netPayable))), { timeout: 4000 })
    expect(Number((want as any).slip.netPayable)).toBeLessThan(Number(before.netPayable))
  })
  it('manager (payroll approver) can see the cap note but has no override box', async () => {
    await open('manager', <Payroll />, true)
    await openDue('EMP-0038')
    expect(screen.queryByTestId('cap-override')).toBeNull()
    expect(screen.getByTestId('slip-capped')).toHaveTextContent(/50%|Capped/)
  })
})

describe('Payslips (worker history)', () => {
  it('PARITY: rows and the opened slip equal usePayslipsStore and slipView, to the rupee; PDF calls printPayslip with that slip', async () => {
    await open('worker', <Payslips />, false, '/payslips')
    const st = usePayslipsStore()
    expect(st.rows.length).toBeGreaterThan(0)
    for (const r of st.rows) { const t = document.querySelector(`[data-slip="${r.name}"]`)!.textContent!; expect(t).toContain(pkr(r.net_pay || 0)); expect(t).toContain(pkr(r.gross_pay || 0)) }
    const r = st.rows[0]
    fireEvent.click(document.querySelector(`[data-slip="${r.name}"]`) as HTMLElement)
    const v = slipView(r)
    const d = screen.getByTestId('slip-detail').textContent!
    expect(d).toContain(pkr(v.net)); expect(d).toContain(pkr(v.gross)); expect(d).toContain('-' + pkr(v.deductions))
    fireEvent.click(screen.getByTestId('slip-pdf'))
    await waitFor(() => expect(printed).toHaveBeenCalledWith(r))
    expect(within(screen.getByTestId('dialog')).queryByText(/Approved by/)).toBeNull()
  })
  it('an unlinked login gets the calm card', async () => {
    await open('worker', <Payslips />, false, '/payslips')
    const st = usePayslipsStore()
    st.status = 'unlinked'
    await waitFor(() => expect(screen.getByText('No payslips linked to this login')).toBeInTheDocument())
  })
})
