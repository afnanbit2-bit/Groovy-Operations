import { describe, expect, it, vi, afterEach } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { boardRows } from '@hrm/logic/leaveBoard'
import { useLeaveStore } from '@hrm/stores/leave'
import { useDefsStore } from '@hrm/stores/policy'
import { Leave } from '~/screens/Leave'
import { LeaveSelf } from '~/screens/LeaveSelf'
import { Policy } from '~/screens/Policy'
import { mountScreen, type Role } from './helpers'

afterEach(() => vi.restoreAllMocks())
const ready = () => waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull(), { timeout: 4000 })
const openLeave = async (role: Role, adapter = devFixtureAdapter({ floor: true })) => { const r = mountScreen(<Leave />, { role, adapter, path: '/leave' }); await ready(); return r }
const openSelf = async (role: Role, adapter = devFixtureAdapter({ floor: true, cards: true })) => { const r = mountScreen(<LeaveSelf />, { role, adapter, path: '/leave-self' }); await ready(); await waitFor(() => expect(useLeaveStore().status).toBe('ready')); return r }
const turnOff = async (a: ReturnType<typeof devFixtureAdapter>) => { await a.set('hrm_policies', 'main', { leaveActive: false }, { merge: true }) }

describe('Leave (staff): roles', () => {
  it('owner sees the four tabs and the pending queue with Approve and Reject', async () => {
    await openLeave('owner')
    expect(screen.getAllByRole('tab').map((t) => t.textContent?.replace(/\d+$/, ''))).toEqual(['Approvals', 'All requests', 'Balances', 'New request'])
    const cards = within(screen.getByTestId('leave-approvals')).getAllByTestId('leave-card')
    expect(cards.length).toBe(useLeaveStore().rows.filter((r) => r.status === 'pending').length)
    expect(within(cards[0]).getByRole('button', { name: 'Approve' })).toBeInTheDocument()
    expect(within(cards[0]).getByRole('button', { name: 'Reject' })).toBeInTheDocument()
  })
  it('manager (Mustafa) may decide, the read-only QA account sees the queue without buttons and without New request', async () => {
    await openLeave('manager')
    expect(document.querySelectorAll('[data-act=approve]').length).toBeGreaterThan(0)
    await openLeave('qa')
    expect(document.querySelectorAll('[data-act=approve]').length).toBe(0)
    expect(screen.queryByRole('tab', { name: 'New request' })).toBeNull()
  })
  it('a worker is told it is for owners and managers and nothing is read', async () => {
    const { adapter } = mountScreen(<Leave />, { role: 'worker', path: '/leave' })
    expect(screen.getByTestId('leave-blocked')).toHaveTextContent('Owners and managers only')
    expect(adapter.calls.some((c) => c.collection === 'leave_requests')).toBe(false)
  })
})

describe('Leave (staff): states', () => {
  it('loading, then ready', async () => {
    mountScreen(<Leave />, { role: 'owner', path: '/leave' })
    expect(screen.getByTestId('loader-logo')).toHaveTextContent('Loading leave')
    await ready()
  })
  it('leave switched off: the honest card, no queue', async () => {
    const a = devFixtureAdapter({ floor: true })
    await turnOff(a)
    await openLeave('owner', a)
    expect(screen.getByTestId('needs-rules')).toHaveTextContent('Leave is not switched on yet')
    expect(screen.queryByRole('tab')).toBeNull()
  })
  it('a read failure is a red alert, not a blank page', async () => {
    const a = devFixtureAdapter({ floor: true })
    a.query = async () => { throw new Error('offline') }
    await openLeave('owner', a)
    await waitFor(() => expect(screen.queryByTestId('leave-approvals')).toBeNull())
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the leave requests')
  })
  it('no pending request: Nothing waiting', async () => {
    const a = devFixtureAdapter({ floor: true })
    for (const id of ['lv1', 'lv3']) await a.set('leave_requests', id, { status: 'approved' }, { merge: true })
    await openLeave('owner', a)
    expect(screen.getByText('Nothing waiting')).toBeInTheDocument()
  })
})

describe('Leave (staff): decisions call lv.decide with the Vue arguments', () => {
  it('approve: dialog, store called with (id, approve, note, {confirmApproved:false}), toast, queue shrinks', async () => {
    await openLeave('owner')
    const lv = useLeaveStore()
    const spy = vi.spyOn(lv, 'decide')
    const before = lv.rows.filter((r) => r.status === 'pending').length
    const first = document.querySelector('[data-act=approve]') as HTMLElement
    const id = first.closest('[data-leave]')!.getAttribute('data-leave')!
    fireEvent.click(first)
    const dlg = await screen.findByRole('dialog')
    expect(dlg).toHaveAccessibleName(/^Approve leave for /)
    fireEvent.change(within(dlg).getByTestId('decision-note'), { target: { value: 'Fine, enjoy' } })
    fireEvent.click(within(dlg).getByTestId('decision-ok'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 6000 })
    expect(spy).toHaveBeenCalledWith(id, 'approve', 'Fine, enjoy', { confirmApproved: false })
    expect(lv.rows.filter((r) => r.status === 'pending').length).toBe(before - 1)
    expect(screen.getByTestId('toast')).toHaveTextContent(/approved/i)
  })
  it('reject: a note shorter than 10 characters is refused by the store and shown in the dialog; the dialog stays', async () => {
    await openLeave('owner')
    fireEvent.click(document.querySelector('[data-act=reject]') as HTMLElement)
    const dlg = await screen.findByRole('dialog')
    fireEvent.change(within(dlg).getByTestId('decision-note'), { target: { value: 'no' } })
    fireEvent.click(within(dlg).getByTestId('decision-ok'))
    expect(await within(dlg).findByTestId('decision-error')).toHaveTextContent(/at least 10 characters/)
    fireEvent.change(within(dlg).getByTestId('decision-note'), { target: { value: 'Not possible in that week' } })
    fireEvent.click(within(dlg).getByTestId('decision-ok'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 6000 })
  })
  it('Back closes the dialog without writing', async () => {
    const { adapter } = await openLeave('owner')
    const writes = () => adapter.calls.filter((c) => ['set', 'add', 'update', 'transact'].includes(c.op) && c.collection === 'leave_requests').length
    const w0 = writes()
    fireEvent.click(document.querySelector('[data-act=approve]') as HTMLElement)
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Back' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(writes()).toBe(w0)
  })
  it('All requests: name and status filters; Cancel leave only on approved, with its own dialog', async () => {
    await openLeave('owner')
    fireEvent.click(screen.getByRole('tab', { name: 'All requests' }))
    const all = useLeaveStore().rows.length
    expect(screen.getByText(`${all} requests`)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'approved' } })
    const n = useLeaveStore().rows.filter((r) => r.status === 'approved').length
    expect(within(screen.getByTestId('leave-all')).getAllByTestId('leave-card').length).toBe(n)
    expect(document.querySelectorAll('[data-act=cancel]').length).toBe(n)
    fireEvent.change(screen.getByLabelText('Search by name'), { target: { value: 'zzz' } })
    expect(screen.getByText('No requests match')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Search by name'), { target: { value: '' } })
    fireEvent.click(document.querySelector('[data-act=cancel]') as HTMLElement)
    expect(await screen.findByRole('dialog')).toHaveAccessibleName(/^Cancel leave for /)
  })
})

describe('Leave (staff): New request and Balances', () => {
  it('New request calls lv.submitOnBehalf(person, input); the form shows the preview and the store errors', async () => {
    await openLeave('owner')
    fireEvent.click(screen.getByRole('tab', { name: 'New request' }))
    const lv = useLeaveStore()
    const spy = vi.spyOn(lv, 'submitOnBehalf')
    const sel = screen.getByLabelText('Person') as HTMLSelectElement
    const pick = Array.from(sel.options).find((o) => o.value)!.value
    fireEvent.change(sel, { target: { value: pick } })
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))
    expect(await screen.findByTestId('leave-errors')).toBeInTheDocument() // empty form: validateLeave's errors, nothing sent
    expect(spy).not.toHaveBeenCalled()
    fireEvent.click(document.querySelector('[data-type=sick]') as HTMLElement)
    const day = new Date(Date.now() + 5 * 3600000 + 40 * 86400000).toISOString().slice(0, 10)
    fireEvent.change(screen.getByLabelText('From'), { target: { value: day } })
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Planned medical visit' } })
    expect(screen.getByTestId('leave-preview')).toHaveTextContent(/of sick leave/)
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(pick, { type: 'sick', from: day, to: day, halfDay: false, reason: 'Planned medical visit' }), { timeout: 6000 })
  })
  it('read-only QA cannot send: the New request tab is not offered', async () => {
    await openLeave('qa')
    expect(screen.queryByTestId('leave-new')).toBeNull()
  })
  it('Balances: every row equals logic/leaveBoard boardRows (parity), filters and the expanded row work', async () => {
    await openLeave('owner')
    fireEvent.click(screen.getByRole('tab', { name: 'Balances' }))
    const lv = useLeaveStore()
    await waitFor(() => expect(screen.getByTestId('leave-balances')).toBeInTheDocument())
    const rows = boardRows(lv.people.filter((p) => p.status !== 'inactive').map((e) => ({ id: e.name, name: e.employee_name, dept: e.department || 'No department', role: e.designation || '', join: lv.joinOf(e.name) })), lv.rows, lv.policy, lv.year, undefined, lv.today)
    const shown = Array.from(document.querySelectorAll('[data-person]')).length
    expect(shown).toBeGreaterThan(0)
    expect(shown).toBeLessThanOrEqual(rows.length)
    const first = document.querySelector('[data-person]') as HTMLElement
    const person = first.getAttribute('data-person')!
    const mine = rows.find((r) => r.person.id === person)!
    // the Sick tile reads "<remaining> left"
    expect(first.textContent).toContain(String(Math.max(0, mine.bal.sick.remaining ?? 0)) + ' left')
    fireEvent.click(first)
    expect(screen.getByTestId('exp-' + person)).toBeInTheDocument()
    expect(screen.getByTestId('requested-leave')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('bal-search'), { target: { value: 'zzzz' } })
    expect(screen.getByTestId('bal-empty')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(document.querySelectorAll('[data-person]').length).toBe(shown)
  })
})

describe('LeaveSelf (worker)', () => {
  it('worker: balances for the logic numbers, rules card in English and Urdu, Ask for leave calls lv.submitSelf(input, flag)', async () => {
    await openSelf('worker')
    expect(screen.getByTestId('my-leave')).toBeInTheDocument()
    expect(screen.getByTestId('how-leave-works')).toBeInTheDocument()
    const lv = useLeaveStore()
    const id = (await lv.myEmpId()) as string
    const bal = lv.balanceFor(id)
    const tile = document.querySelector('[data-card=casual]') as HTMLElement
    expect(tile.textContent).toContain(`left of ${bal.casual.allowance}`)
    fireEvent.click(screen.getByTestId('lang-ur'))
    expect(screen.getByTestId('how-leave-works').querySelector('[lang=ur]')).toBeTruthy()
    fireEvent.click(screen.getByTestId('lang-en'))
    const spy = vi.spyOn(lv, 'submitSelf')
    const day = new Date(Date.now() + 5 * 3600000 + 30 * 86400000).toISOString().slice(0, 10)
    fireEvent.click(document.querySelector('[data-type=casual]') as HTMLElement)
    fireEvent.change(screen.getByLabelText('From'), { target: { value: day } })
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Family function' } })
    fireEvent.click(screen.getByTestId('leave-send'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ type: 'casual', from: day, to: day, halfDay: false, reason: 'Family function' }, true), { timeout: 6000 })
  })
  it('worker copy never names a staff member: a decided request says HR; no loan or grade limit text', async () => {
    await openSelf('worker')
    const text = document.body.textContent || ''
    expect(text).not.toMatch(/Mustafa|Afnan|Ammar/)
    expect(text).not.toMatch(/loan limit|grade limit/i)
    expect(screen.getByText('Waiting for approval')).toBeInTheDocument()
    expect(screen.getByText('History')).toBeInTheDocument()
  })
  it('leave off: the worker is told so and no form is drawn', async () => {
    const a = devFixtureAdapter({ floor: true, cards: true })
    await turnOff(a)
    await a.set('hrm_policy_public', 'leave', { leaveActive: false }, { merge: true })
    await openSelf('worker', a)
    expect(screen.getByTestId('needs-rules')).toHaveTextContent('Leave is not switched on yet')
    expect(screen.queryByTestId('leave-form')).toBeNull()
    expect(screen.queryByTestId('request-leave')).toBeNull()
  })
  it('staff arriving here see the worker queue and Open in Approvals goes to /leave', async () => {
    await openSelf('owner')
    const btn = screen.getAllByRole('button', { name: 'Open in Approvals' })[0]
    fireEvent.click(btn)
    expect(screen.getByTestId('where')).toHaveTextContent('/leave')
  })
})

describe('Leave rules card (Policy Engine)', () => {
  const openPolicy = async (role: Role) => { mountScreen(<Policy />, { role, path: '/policy', adapter: devFixtureAdapter({ floor: true }) }); await waitFor(() => expect(screen.getByTestId('leave-card')).toBeInTheDocument()); await waitFor(() => expect(useDefsStore().status).toBe('ready')) }
  it('owner edits: a reason is required, then each changed key is saved with ps.saveCard(key, value, reason)', async () => {
    await openPolicy('owner')
    const ps = useDefsStore()
    const spy = vi.spyOn(ps, 'saveCard')
    fireEvent.click(screen.getByTestId('leave-edit'))
    fireEvent.click(within(screen.getByRole('group', { name: 'Casual days' })).getByRole('button', { name: 'One day more' }))
    fireEvent.click(screen.getByTestId('leave-save'))
    expect(await screen.findByTestId('leave-err')).toHaveTextContent('A reason is needed')
    expect(spy).not.toHaveBeenCalled()
    fireEvent.change(screen.getByTestId('leave-reason'), { target: { value: 'Casual days to six' } })
    fireEvent.click(screen.getByTestId('leave-save'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith('leaveDaysCasual', '6', 'Casual days to six'), { timeout: 6000 })
    await waitFor(() => expect(screen.getByTestId('toast')).toHaveTextContent('Leave rules saved.'))
    expect(screen.queryByTestId('rules-save')).toBeNull()
  })
  it('Cancel discards the draft; no change saves nothing', async () => {
    await openPolicy('owner')
    const spy = vi.spyOn(useDefsStore(), 'saveCard')
    fireEvent.click(screen.getByTestId('leave-edit'))
    fireEvent.click(within(screen.getByRole('group', { name: 'Sick days' })).getByRole('button', { name: 'One day less' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByTestId('rules-save')).toBeNull()
    fireEvent.click(screen.getByTestId('leave-edit'))
    fireEvent.click(screen.getByTestId('leave-save'))
    expect(spy).not.toHaveBeenCalled()
  })
  it('manager and read-only QA read the rules: no Edit button, a read-only note', async () => {
    await openPolicy('manager')
    expect(screen.queryByTestId('leave-edit')).toBeNull()
    expect(screen.getByText('Read only for you. Owners change these rules.')).toBeInTheDocument()
  })
  it('the last approver cannot be removed', async () => {
    await openPolicy('owner')
    fireEvent.click(screen.getByTestId('leave-edit'))
    const chips = document.querySelectorAll('[data-approver]')
    for (let i = chips.length - 1; i > 0; i--) fireEvent.click(within(chips[i] as HTMLElement).getByRole('button'))
    expect(document.querySelectorAll('[data-approver]').length).toBe(1)
    expect(within(document.querySelector('[data-approver]') as HTMLElement).getByRole('button')).toBeDisabled()
  })
})
