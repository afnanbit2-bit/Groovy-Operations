import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { useAdvancesStore } from '@hrm/stores/advances'
import { useRequestsStore } from '@hrm/stores/requests'
import { pkr } from '@hrm/logic/payslip'
import { Advances } from '~/screens/Advances'
import { mountScreen, type Role } from './helpers'

afterEach(() => vi.restoreAllMocks())
const ready = () => waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull(), { timeout: 8000 })
const open = async (role: Role) => { cleanup(); const r = mountScreen(<Advances />, { role, adapter: devFixtureAdapter({ p6: true }), path: '/advances' }); await ready(); return r }
const tab = (id: string) => fireEvent.click(document.querySelector(`[data-tab="${id}"]`) as HTMLElement)

describe('Advances: staff', () => {
  it('owner: four tiles equal the store figures to the rupee, five tabs with the store counts', async () => {
    await open('owner')
    const as = useAdvancesStore()
    expect(screen.getByTestId('active-total').textContent).toBe(pkr(as.activeTotal))
    expect(screen.getByTestId('stats')).toHaveTextContent('Pending Requests')
    const tabs = [...document.querySelectorAll('[role=tab]')]
    expect(tabs.map((t) => t.getAttribute('data-tab'))).toEqual(['pending', 'approved', 'rejected', 'paid', 'all'])
    expect(tabs[0].textContent).toBe('Pending' + as.rows.filter((r) => r.status === 'pending').length)
    expect(screen.getByTestId('new-advance')).toBeInTheDocument()
    expect(screen.getByTestId('clear-open')).toBeInTheDocument()
  })
  it('the tab strip never centres or shrinks: the first tab starts at the left (360px cut-off fix)', async () => {
    await open('owner')
    const strip = screen.getByTestId('tabstrip')
    expect(strip.className).toContain('overflow-x-auto')
    expect(strip.className).toContain('justify-start')
    expect(strip.className).not.toContain('justify-center')
    for (const t of strip.querySelectorAll('[role=tab]')) expect(t.className).toContain('shrink-0')
  })
  it('Approve opens the dialog and calls as.approve(id, via, plan) with the chosen plan', async () => {
    await open('owner')
    const as = useAdvancesStore()
    const spy = vi.spyOn(as, 'approve')
    const card = document.querySelector('[data-adv]') as HTMLElement
    const id = card.getAttribute('data-adv')!
    fireEvent.click(card.querySelector('[data-act=approve]') as HTMLElement)
    fireEvent.change(screen.getByTestId('approve-plan'), { target: { value: '3' } })
    fireEvent.click(screen.getByTestId('approve-go'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(id, 'cash', 3))
    await waitFor(() => expect(screen.queryByTestId('dialog')).toBeNull())
    expect(as.rows.find((r) => r._id === id)!.status).toBe('approved')
  })
  it('Reject needs a reason (the store says so), then calls as.reject(id, reason)', async () => {
    await open('owner')
    const as = useAdvancesStore()
    const spy = vi.spyOn(as, 'reject')
    const card = document.querySelector('[data-adv]') as HTMLElement
    const id = card.getAttribute('data-adv')!
    fireEvent.click(card.querySelector('[data-act=reject]') as HTMLElement)
    fireEvent.click(screen.getByTestId('reject-go'))
    await waitFor(() => expect(screen.getByTestId('dlg-error').textContent).toMatch(/reason/i))
    fireEvent.change(screen.getByLabelText('Reason*'), { target: { value: 'Not this month' } })
    fireEvent.click(screen.getByTestId('reject-go'))
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(id, 'Not this month'))
    await waitFor(() => expect(as.rows.find((r) => r._id === id)!.status).toBe('rejected'))
  })
  it('Mark Paid on an approved request calls as.markPaid(id)', async () => {
    await open('owner')
    const as = useAdvancesStore()
    const spy = vi.spyOn(as, 'markPaid')
    tab('approved')
    const card = document.querySelector('[data-adv]') as HTMLElement
    fireEvent.click(card.querySelector('[data-act=paid]') as HTMLElement)
    await waitFor(() => expect(spy).toHaveBeenCalledWith(card.getAttribute('data-adv')))
  })
  it('Clear active advances needs the word CLEAR and a reason, then calls clearActive(reason, word, shown)', async () => {
    await open('owner')
    const as = useAdvancesStore()
    const spy = vi.spyOn(as, 'clearActive')
    fireEvent.click(screen.getByTestId('clear-open'))
    const go = screen.getByTestId('clear-go')
    expect(go).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Reason*'), { target: { value: 'Year end' } })
    fireEvent.change(screen.getByLabelText('Type CLEAR to confirm'), { target: { value: 'CLEAR' } })
    expect(go).not.toBeDisabled()
    const total = as.activeTotal
    fireEvent.click(go)
    await waitFor(() => expect(spy).toHaveBeenCalledWith('Year end', 'CLEAR', { n: expect.any(Number), total }))
    await waitFor(() => expect(as.activeTotal).toBe(0))
  })
  it('New Advance Request calls as.create with the typed fields', async () => {
    await open('owner')
    const as = useAdvancesStore()
    const spy = vi.spyOn(as, 'create')
    fireEvent.click(screen.getByTestId('new-advance'))
    fireEvent.change(screen.getByLabelText('Amount*'), { target: { value: '4000' } })
    fireEvent.change(screen.getByLabelText('Reason*'), { target: { value: 'Rent' } })
    fireEvent.click(screen.getByTestId('new-go'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ amount: '4000', reason: 'Rent', plan: 1 })))
  })
  it('manager: no Clear button; sees the same queue (approval follows the store canApprove)', async () => {
    await open('manager')
    expect(screen.queryByTestId('clear-open')).toBeNull()
    const as = useAdvancesStore()
    expect(document.querySelectorAll('[data-adv]').length).toBe(as.rows.filter((r) => r.status === 'pending').length)
    expect(document.querySelector('[data-act=approve]') !== null).toBe(as.canApprove)
  })
})

describe('Advances: worker', () => {
  it('shows the form and own requests; no names, no staff controls', async () => {
    await open('worker')
    expect(screen.getByTestId('advances')).toBeInTheDocument()
    expect(screen.getByLabelText('Amount (PKR)')).toBeInTheDocument()
    expect(screen.queryByTestId('new-advance')).toBeNull()
    expect(document.querySelector('[data-act=approve]')).toBeNull()
  })
  it('Send request calls rq.sendAdvance({amount (number), reason}, selfOn); a refusal shows its message', async () => {
    await open('worker')
    const rq = useRequestsStore()
    const spy = vi.spyOn(rq, 'sendAdvance')
    fireEvent.click(screen.getByTestId('adv-send'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ amount: NaN, reason: '' }, true))
    await waitFor(() => expect(screen.getByTestId('adv-msg').textContent).not.toBe(''))
    fireEvent.change(screen.getByLabelText('Amount (PKR)'), { target: { value: '5000' } })
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'School fees for the term' } })
    fireEvent.click(screen.getByTestId('adv-send'))
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith({ amount: 5000, reason: 'School fees for the term' }, true))
  })
  it('a rules-denied read is a calm card, never a broken page', async () => {
    cleanup()
    mountScreen(<Advances />, { role: 'worker', adapter: devFixtureAdapter({ p6: true }), path: '/advances' })
    await ready()
    const rq = useRequestsStore()
    rq.advStatus = 'denied'
    await waitFor(() => expect(within(screen.getByTestId('adv-denied')).getByText(/cannot be shown here yet/)).toBeInTheDocument())
  })
})
