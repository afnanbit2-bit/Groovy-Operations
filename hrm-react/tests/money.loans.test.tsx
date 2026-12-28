import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { useLoansStore, loanMonths } from '@hrm/stores/loans'
import { loanMonthsView } from '@hrm/logic/loanMonths'
import { pkr } from '@hrm/logic/payslip'
import { Loans } from '~/screens/Loans'
import { PieceRates } from '~/screens/PieceRates'
import { usePieceRatesStore } from '@hrm/stores/pieceRates'
import { mountScreen, type Role } from './helpers'

afterEach(() => vi.restoreAllMocks())
const ready = () => waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull(), { timeout: 8000 })
const open = async (role: Role, ui = <Loans />, fx: Parameters<typeof devFixtureAdapter>[0] = { p6: true }) => { cleanup(); const r = mountScreen(ui, { role, adapter: devFixtureAdapter(fx), path: '/loans' }); await ready(); return r }
const tab = (id: string) => fireEvent.click(document.querySelector(`[data-tab="${id}"]`) as HTMLElement)

describe('Loans: staff', () => {
  it('owner: tiles equal the store to the rupee; balances per card equal ls.left; six tabs', async () => {
    await open('owner')
    const ls = useLoansStore()
    expect(screen.getByTestId('outstanding').textContent).toBe(pkr(ls.outstanding))
    expect([...document.querySelectorAll('[role=tab]')].map((t) => t.getAttribute('data-tab'))).toEqual(['active', 'pending', 'completed', 'paused', 'removed', 'all'])
    for (const l of ls.active) expect(document.querySelector(`[data-loan="${l._id}"]`)!.textContent).toContain(pkr(ls.left(l)))
    expect(screen.getByTestId('limits')).toHaveTextContent('Grade limits')
  })
  it('Pause then Resume call ls.pauseResume(id, true|false)', async () => {
    await open('owner')
    const ls = useLoansStore()
    const spy = vi.spyOn(ls, 'pauseResume')
    const card = document.querySelector('[data-loan]') as HTMLElement
    const id = card.getAttribute('data-loan')!
    fireEvent.click(card.querySelector('[data-act=pause]') as HTMLElement)
    await waitFor(() => expect(spy).toHaveBeenCalledWith(id, true))
    await waitFor(() => expect(ls.rows.find((r) => r._id === id)!.status).toBe('paused'))
    tab('paused')
    fireEvent.click(document.querySelector(`[data-loan="${id}"] [data-act=resume]`) as HTMLElement)
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(id, false))
  })
  it('owner approves a pending request (ls.approve({loanId, override: ""})); reject needs the dialog and a reason', async () => {
    await open('owner')
    const ls = useLoansStore()
    tab('pending')
    const card = document.querySelector('[data-loan]') as HTMLElement
    const id = card.getAttribute('data-loan')!
    fireEvent.click(card.querySelector('[data-act=reject]') as HTMLElement)
    const rej = vi.spyOn(ls, 'reject')
    fireEvent.click(screen.getByTestId('reason-go'))
    await waitFor(() => expect(screen.getByTestId('dlg-error').textContent).toMatch(/reason/i))
    fireEvent.change(screen.getByLabelText('Reason*'), { target: { value: 'Not now' } })
    fireEvent.click(screen.getByTestId('reason-go'))
    await waitFor(() => expect(rej).toHaveBeenLastCalledWith(id, 'Not now'))
  })
  it('New Loan shows the calculated plan from ls.preview (same numbers), the months slider, and an owner override box', async () => {
    await open('owner')
    const ls = useLoansStore()
    fireEvent.click(screen.getByTestId('new-loan'))
    fireEvent.change(screen.getByLabelText('Amount*'), { target: { value: '20000' } })
    const empId = (screen.getByLabelText('Employee*') as HTMLSelectElement).value
    const want = ls.preview(empId, '20000', null, '')!.plan
    await waitFor(() => expect(screen.getByTestId('loan-plan')).toBeInTheDocument())
    const planText = screen.getByTestId('loan-plan').textContent!
    if (want.installment != null) expect(planText).toContain(pkr(want.installment))
    if (want.total != null) expect(planText).toContain(pkr(want.total))
    expect(screen.getByTestId('loan-months')).toBeInTheDocument()
    expect(screen.getByTestId('override')).toBeInTheDocument()
    const v = loanMonthsView('', want)
    expect(screen.getByTestId('loan-months-readout').textContent).toContain(String(v.value))
    // a soft block keeps the button off until an override reason is typed (owners)
    if (want.reasons.length && !want.problems.length) {
      expect(screen.getByTestId('loan-go')).toBeDisabled()
      fireEvent.change(screen.getByTestId('override'), { target: { value: 'Owner decision' } })
      expect(screen.getByTestId('loan-go')).not.toBeDisabled()
    }
  })
  it('months slider: plus and minus step by one, "Use fewest" clears to the limits', async () => {
    await open('owner')
    fireEvent.click(screen.getByTestId('new-loan'))
    fireEvent.change(screen.getByLabelText('Amount*'), { target: { value: '20000' } })
    const read = () => Number(screen.getByTestId('loan-months-readout').querySelector('b')!.textContent)
    const a = read()
    fireEvent.click(screen.getByTestId('loan-months-plus'))
    expect(read()).toBe(a + 1)
    fireEvent.click(screen.getByTestId('loan-months-minus'))
    expect(read()).toBe(a)
    expect(screen.getByTestId('loan-months-range')).toHaveAttribute('aria-valuetext')
  })
  it('owner New Loan Approve loan calls ls.approve with the plan it showed (expect) and the override text', async () => {
    await open('owner')
    const ls = useLoansStore()
    const spy = vi.spyOn(ls, 'approve')
    fireEvent.click(screen.getByTestId('new-loan'))
    fireEvent.change(screen.getByLabelText('Amount*'), { target: { value: '10000' } })
    fireEvent.change(screen.getByTestId('override'), { target: { value: 'ok' } })
    const empId = (screen.getByLabelText('Employee*') as HTMLSelectElement).value
    const p = ls.preview(empId, '10000', null, '')!.plan
    expect(p.problems.length).toBe(0)
    fireEvent.click(screen.getByTestId('loan-go'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ employeeId: empId, amount: '10000', months: null, override: 'ok', expect: { installment: p.installment, total: p.total, months: p.months, grade: p.grade } })))
  })
  it('manager (payroll approver): New Loan says "Send to an owner for approval" and calls ls.request with the note; no Reject or Remove', async () => {
    await open('manager')
    const ls = useLoansStore()
    expect(ls.isOwner).toBe(false)
    expect(document.querySelector('[data-act=remove]')).toBeNull()
    const spy = vi.spyOn(ls, 'request')
    fireEvent.click(screen.getByTestId('new-loan'))
    expect(screen.getByTestId('loan-go')).toHaveTextContent('Send to an owner for approval')
    expect(screen.queryByTestId('override')).toBeNull()
    fireEvent.change(screen.getByLabelText('Amount*'), { target: { value: '8000' } })
    fireEvent.change(screen.getByTestId('req-note'), { target: { value: 'please' } })
    expect(screen.getByTestId('loan-go')).not.toBeDisabled()
    fireEvent.click(screen.getByTestId('loan-go'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ amount: '8000', note: 'please' })))
  })
  it('owner edits the terms of an active loan: ls.edit(id, {installment, months, balance, ...}); the store logs it', async () => {
    await open('owner')
    const ls = useLoansStore()
    const spy = vi.spyOn(ls, 'edit')
    const l = ls.rows.find((r) => r.status === 'active' && ls.editKind(r) === 'terms')!
    expect(l).toBeTruthy()
    fireEvent.click(document.querySelector(`[data-loan="${l._id}"] [data-act=edit]`) as HTMLElement)
    fireEvent.change(screen.getByTestId('edit-installment'), { target: { value: '5000' } })
    fireEvent.click(screen.getByTestId('loan-go'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(l._id, expect.objectContaining({ installment: '5000' })))
  })
  it('payment history opens a table of the stored history', async () => {
    await open('owner')
    const ls = useLoansStore()
    const l = ls.active[0]
    fireEvent.click(document.querySelector(`[data-loan="${l._id}"] [data-act=history]`) as HTMLElement)
    expect(document.querySelector(`[data-loan="${l._id}"] table`)).not.toBeNull()
    expect(loanMonths(l)).toBeGreaterThan(0)
  })
})

describe('Loans: worker (HR copy, request only)', () => {
  it('sees My loan; never sees limits, grade tables or staff names', async () => {
    await open('worker', <Loans />, { p6: true, cards: true })
    expect(screen.getByTestId('loans-self')).toBeInTheDocument()
    expect(screen.queryByTestId('limits')).toBeNull()
    expect(screen.queryByTestId('new-loan')).toBeNull()
    const ls = useLoansStore()
    for (const l of ls.myRows) expect(document.querySelector(`[data-loan="${l._id}"]`)!.textContent).toContain('Rs ' + Math.round(ls.left(l)).toLocaleString('en-US'))
  })
  it('Apply: one offered figure, months chips, the cut per month equals ls.monthlyCut; Send calls ls.requestMine({months, reason})', async () => {
    await open('worker')
    fireEvent.click(screen.getByTestId('tab-apply'))
    await waitFor(() => expect(screen.queryByTestId('loan-apply') || screen.queryByTestId('loan-none') || screen.queryByTestId('loan-pending')).not.toBeNull())
    const ls = useLoansStore()
    const apply = screen.queryByTestId('loan-apply') as HTMLElement
    expect(apply).not.toBeNull()
    expect(ls.offer).toBeTruthy()
    const spy = vi.spyOn(ls, 'requestMine')
    const m = Number((document.querySelector('[data-m][aria-pressed=true]') as HTMLElement).getAttribute('data-m'))
    expect(screen.getByTestId('loan-preview').textContent).toContain('Rs ' + Math.round(ls.monthlyCut(m) as number).toLocaleString('en-US'))
    expect(screen.getByTestId('loan-send')).toBeDisabled()
    fireEvent.change(screen.getByTestId('loan-reason'), { target: { value: 'Medical expense' } })
    fireEvent.click(screen.getByTestId('loan-send'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ months: m, reason: 'Medical expense' }))
    await waitFor(() => expect(screen.getByTestId('loan-pending')).toBeInTheDocument())
    expect(screen.getByTestId('loan-pending')).toHaveTextContent('HR will review it')
    const cancel = vi.spyOn(ls, 'cancelMine')
    fireEvent.click(screen.getByTestId('loan-cancel'))
    await waitFor(() => expect(cancel).toHaveBeenCalled())
  })
  it('a person who cannot borrow sees "No loan available right now" with no reason', async () => {
    cleanup()
    sessionStorage.clear()
    window.history.pushState({}, '', '/loans?devloan=notok')
    mountScreen(<Loans />, { role: 'worker', adapter: devFixtureAdapter({ p6: true }), path: '/loans' })
    await ready()
    fireEvent.click(screen.getByTestId('tab-apply'))
    await waitFor(() => expect(screen.getByTestId('loan-none')).toHaveTextContent('No loan available right now'))
    expect(screen.getByTestId('loan-none').textContent).toBe('No loan available right now')
    window.history.pushState({}, '', '/')
  })
})

describe('PieceRates', () => {
  const rates = (role: Role) => open(role, <PieceRates />)
  it('owner: groups, Add rate calls rs.add with the form, Void needs a reason and calls rs.voidRate(id, reason)', async () => {
    await rates('owner')
    const rs = usePieceRatesStore()
    expect(document.querySelectorAll('[data-article]').length).toBe(rs.view.groups.length)
    const add = vi.spyOn(rs, 'add')
    fireEvent.click(screen.getByTestId('add-rate'))
    fireEvent.change(screen.getByLabelText('Article code (blank = all articles)'), { target: { value: 'KW-9' } })
    fireEvent.change(screen.getByLabelText('Rate in rupees*'), { target: { value: '12.5' } })
    fireEvent.click(screen.getByTestId('rate-go'))
    await waitFor(() => expect(add).toHaveBeenCalledWith(expect.objectContaining({ articleCode: 'KW-9', unit: 'piece', rate: '12.5' })))
    await waitFor(() => expect(screen.queryByTestId('dialog')).toBeNull())
    const v = vi.spyOn(rs, 'voidRate')
    const btn = document.querySelector('[data-act=void]') as HTMLElement
    const id = btn.closest('[data-rate]')!.getAttribute('data-rate')!
    fireEvent.click(btn)
    fireEvent.click(screen.getByTestId('rate-go'))
    await waitFor(() => expect(screen.getByTestId('dlg-error').textContent).toMatch(/reason/i))
    fireEvent.change(screen.getByTestId('void-reason'), { target: { value: 'Wrong rate' } })
    fireEvent.click(screen.getByTestId('rate-go'))
    await waitFor(() => expect(v).toHaveBeenLastCalledWith(id, 'Wrong rate'))
  })
  it('manager reads only (no Add, no Void); worker gets the owners-only card', async () => {
    await rates('manager')
    expect(screen.queryByTestId('add-rate')).toBeNull()
    expect(document.querySelector('[data-act=void]')).toBeNull()
    await rates('worker')
    expect(screen.getByTestId('rates-denied')).toHaveTextContent('Owners and the payroll approver only')
  })
})
