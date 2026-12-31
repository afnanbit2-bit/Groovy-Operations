import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { useAdvancesStore } from '@hrm/stores/advances'
import { useRequestsStore } from '@hrm/stores/requests'
import { pkr } from '@hrm/logic/payslip'
import { advAsked, rupees } from '@hrm/logic/workerRequests'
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
  it('a request with a wish is open for a decision; Approve sends the amount, the months, the way it is paid and the note', async () => {
    await open('owner')
    const as = useAdvancesStore()
    const spy = vi.spyOn(as, 'approve')
    const a = as.rows.find((r) => r.status === 'pending' && advAsked(r) > 0)!
    const panel = document.querySelector(`[data-decide="${a._id}"]`) as HTMLElement
    expect(document.querySelector(`[data-adv="${a._id}"]`)).toHaveTextContent('Asked for (a wish): ' + rupees(advAsked(a)))
    expect((within(panel).getByLabelText('Amount to approve') as HTMLInputElement).value).toBe(String(advAsked(a)))
    fireEvent.change(within(panel).getByLabelText('Amount to approve'), { target: { value: '3,000' } })
    fireEvent.click(panel.querySelector('[data-n="3"]') as HTMLElement)
    expect(within(panel).getByTestId('dec-preview')).toHaveTextContent('Rs 1,000 for 3 months')
    fireEvent.change(within(panel).getByLabelText('Note for the worker (optional when approving)'), { target: { value: 'Collect it today' } })
    fireEvent.click(panel.querySelector('[data-act=approve]') as HTMLElement)
    await waitFor(() => expect(spy).toHaveBeenCalledWith(a._id, 'cash', 3, { amount: '3,000', note: 'Collect it today' }))
    await waitFor(() => expect(as.rows.find((r) => r._id === a._id)).toMatchObject({ status: 'approved', amount: 3000, hrNote: 'Collect it today' }))
  })
  it('Decline takes two taps and a note, then calls as.reject(id, note)', async () => {
    await open('owner')
    const as = useAdvancesStore()
    const spy = vi.spyOn(as, 'reject')
    const a = as.rows.find((r) => r.status === 'pending' && advAsked(r) > 0)!
    const no = () => fireEvent.click(document.querySelector(`[data-decide="${a._id}"] [data-act=reject]`) as HTMLElement)
    no()
    expect(document.querySelector(`[data-decide="${a._id}"] [data-act=reject]`)).toHaveTextContent('Confirm decline')
    no()
    await waitFor(() => expect(screen.getByTestId('dec-error')).toHaveTextContent('A note is needed when declining'))
    expect(spy).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Why is it not approved? (needed)'), { target: { value: 'Not this month' } })
    no()
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(a._id, 'Not this month'))
    await waitFor(() => expect(as.rows.find((r) => r._id === a._id)!.status).toBe('rejected'))
  })
  it('a request with no wish starts closed; Decide opens it, Hide closes it', async () => {
    const adapter = devFixtureAdapter({ p6: true })
    await adapter.set('advance_requests', 'nowish', { employeeId: 'EMP-0043', employeeName: 'Bilal', reason: 'Medicine for home', wishAmount: 0, amount: 0, monthDeductionPlan: 1, requestedBy: 'dev-other', requestedAt: Date.now(), status: 'pending' }, { merge: false })
    cleanup(); mountScreen(<Advances />, { role: 'owner', adapter, path: '/advances' }); await ready()
    const card = document.querySelector('[data-adv=nowish]') as HTMLElement
    expect(card).toHaveTextContent('No amount given')
    expect(card.querySelector('[data-decide]')).toBeNull()
    fireEvent.click(within(card).getByRole('button', { name: 'Decide' }))
    expect(card.querySelector('[data-decide]')).not.toBeNull()
    fireEvent.click(within(card).getByRole('button', { name: 'Hide' }))
    expect(card.querySelector('[data-decide]')).toBeNull()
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
  it('asks for a reason and an optional wish only; no amount to set, no names, no staff controls', async () => {
    await open('worker')
    expect(screen.getByTestId('advances')).toBeInTheDocument()
    expect(screen.getByLabelText('Why do you need it?')).toBeInTheDocument()
    expect(screen.getByLabelText('Amount you have in mind (optional)')).toBeInTheDocument()
    expect(document.body.textContent).toContain('HR decides the amount')
    expect(screen.queryByTestId('new-advance')).toBeNull()
    expect(document.querySelector('[data-act=approve]')).toBeNull()
  })
  it('Send calls rq.sendAdvance({reason, wish}, selfOn); a short reason and a bad wish are said at their own box; the saved request carries exactly the 9 keys the rules accept', async () => {
    const { adapter } = await open('worker')
    const rq = useRequestsStore()
    const spy = vi.spyOn(rq, 'sendAdvance')
    fireEvent.click(screen.getByTestId('adv-send'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ reason: '', wish: '' }, true))
    expect(await screen.findByTestId('adv-reason-err')).toHaveTextContent('at least 5 characters')
    fireEvent.change(screen.getByLabelText('Why do you need it?'), { target: { value: 'School fees for the term' } })
    fireEvent.change(screen.getByLabelText('Amount you have in mind (optional)'), { target: { value: '5k' } })
    fireEvent.click(screen.getByTestId('adv-send'))
    expect(await screen.findByTestId('adv-wish-err')).toHaveTextContent('whole rupees')
    fireEvent.change(screen.getByLabelText('Amount you have in mind (optional)'), { target: { value: '5,000' } })
    fireEvent.click(screen.getByTestId('adv-send'))
    expect(await screen.findByTestId('adv-sent')).toHaveTextContent('Request sent to HR')
    const id = rq.adv[0]._id!
    const doc = adapter.peek('advance_requests', id)!
    expect(Object.keys(doc).filter((k) => k !== 'id').sort()).toEqual(['amount', 'employeeId', 'employeeName', 'monthDeductionPlan', 'reason', 'requestedAt', 'requestedBy', 'status', 'wishAmount'])
    expect(doc).toMatchObject({ amount: 0, wishAmount: 5000, status: 'pending' })
    expect(document.querySelector(`[data-adv="${id}"]`)).toHaveTextContent('Asked for Rs 5,000')
    expect(within(document.querySelector(`[data-adv="${id}"]`) as HTMLElement).getByTestId('adv-status')).toHaveTextContent('Sent')
    expect(screen.getByTestId('adv-already')).toBeInTheDocument()
  })
  it('a rules-denied read is a calm card, never a broken page', async () => {
    cleanup()
    mountScreen(<Advances />, { role: 'worker', adapter: devFixtureAdapter({ p6: true }), path: '/advances' })
    await ready()
    const rq = useRequestsStore()
    rq.advStatus = 'denied'
    await waitFor(() => expect(within(screen.getByTestId('adv-denied')).getByText(/cannot be shown right now/)).toBeInTheDocument())
  })
})
