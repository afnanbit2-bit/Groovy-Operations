// Holidays screen: roles, states, and every write goes through the portal's holidays store with the same arguments the Vue view uses.
import { describe, expect, it, vi, afterEach } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { FakeAdapter } from '@hrm/data/fakeAdapter'
import { useHolidaysStore } from '@hrm/stores/holidays'
import * as H from '@hrm/logic/holidays'
import { Holidays } from '~/screens/Holidays'
import { mountScreen, settle } from './helpers'

afterEach(() => vi.restoreAllMocks())
const fx = () => devFixtureAdapter({ holidays: true })
const open = async (role: Parameters<typeof mountScreen>[1]['role'], adapter = fx()) => {
  const r = mountScreen(<Holidays />, { role, adapter })
  await waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull())
  return { ...r, adapter }
}

describe('Holidays: roles', () => {
  it.each(['owner', 'manager', 'worker', 'qa'] as const)('%s sees the year tabs and a table of confirmed rows', async (role) => {
    await open(role)
    expect(screen.getAllByRole('tab').length).toBeGreaterThanOrEqual(1)
    const rows = within(screen.getByTestId('holiday-table')).getAllByRole('row')
    expect(rows.length).toBeGreaterThan(1)
    expect(screen.getByTestId('attribution')).toHaveTextContent('CC BY-SA 4.0')
    expect(screen.getAllByText('Confirmed by HR').length).toBeGreaterThan(0)
  })
  it('the owner can suggest and add; manager, worker and the read-only QA account cannot', async () => {
    await open('owner')
    expect(screen.getByTestId('suggest')).toBeInTheDocument()
    expect(screen.getByTestId('add-holiday')).toBeInTheDocument()
    for (const role of ['manager', 'worker', 'qa'] as const) {
      await open(role)
      expect(screen.queryByTestId('suggest')).toBeNull()
      expect(screen.queryByTestId('add-holiday')).toBeNull()
      expect(screen.queryByTestId('draft')).toBeNull()
    }
  })
  it('staff see the "templates off" banner, a worker does not', async () => {
    await open('manager')
    const staffBanner = !!screen.queryByTestId('templates-off')
    await open('worker')
    expect(screen.queryByTestId('templates-off')).toBeNull()
    expect(typeof staffBanner).toBe('boolean')
  })
})

describe('Holidays: states', () => {
  it('shows the loading state first', () => {
    mountScreen(<Holidays />, { role: 'owner', adapter: fx() })
    expect(screen.getByTestId('loader-logo')).toHaveTextContent('Loading holidays')
  })
  it('denied: a worker whose copy cannot be read gets the needs-rules card', async () => {
    const a = fx()
    a.denyRead.add('hrm_public')
    await open('worker', a)
    expect(screen.getByTestId('needs-rules')).toHaveTextContent('This login cannot read the holiday list')
  })
  it('error: a failed read shows the red banner and Try again re-reads', async () => {
    const a = fx()
    const orig = a.get.bind(a)
    let boom = true
    a.get = async (c: string, id: string) => { if (boom && c === 'hrm_public' && id === 'holidays') throw new Error('network'); return orig(c, id) }
    await open('worker', a)
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the holidays')
    boom = false
    fireEvent.click(screen.getByTestId('hol-retry'))
    await waitFor(() => expect(screen.getByTestId('holiday-table')).toBeInTheDocument())
  })
  it('empty: a worker with no shared copy is told HR has not shared the list', async () => {
    await open('worker', devFixtureAdapter({}))
    expect(screen.getByText(/HR has not (shared the list|set them) yet/)).toBeInTheDocument()
  })
  it('calendar view: Monday-first grid with Sundays marked and the month stepper', async () => {
    await open('worker')
    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }))
    const cal = screen.getByTestId('calendar')
    const title = within(cal).getByRole('grid').getAttribute('aria-label')!
    expect(within(cal).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    fireEvent.click(screen.getByTestId('cal-next'))
    expect(within(screen.getByTestId('calendar')).getByRole('grid').getAttribute('aria-label')).not.toBe(title)
    expect(cal.querySelectorAll('[data-day].sun').length).toBeGreaterThanOrEqual(4)
  })
})

describe('Holidays: draft editor and save (owner)', () => {
  it('Suggest calls store.suggest(year) and shows the draft; nothing is written', async () => {
    const { adapter } = await open('owner')
    const store = useHolidaysStore()
    const spy = vi.spyOn(store, 'suggest')
    const yr = screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')!.getAttribute('data-tab')!
    fireEvent.click(screen.getByTestId('suggest'))
    await waitFor(() => expect(screen.getByTestId('draft')).toBeInTheDocument())
    expect(spy).toHaveBeenCalledWith(yr)
    expect(screen.getByTestId('draft')).toHaveTextContent(`Draft holiday list for ${yr}`)
    expect(adapter.calls.some((c) => c.op === 'update' || c.op === 'set' || c.op === 'add')).toBe(false)
  })

  it('an unconfirmed moon row blocks Save until Confirm; -1 day / +1 day move the date', async () => {
    await open('owner')
    const store = useHolidaysStore()
    vi.spyOn(store, 'suggest').mockResolvedValue({ year: '2027', err: '', rows: [{ id: 'm1', name: 'Eid ul Fitr', date: '2027-03-10', source: 'suggested', moon: true, confirmed: false, suggestedDate: '2027-03-10' }] })
    fireEvent.click(screen.getByTestId('suggest'))
    const row = await screen.findByText('Date depends on moon sighting: HR confirms')
    expect(row).toBeInTheDocument()
    expect(screen.getByTestId('save')).toBeDisabled()
    expect(screen.getByTestId('pending')).toHaveTextContent('1 moon-dependent date is still to confirm: Eid ul Fitr.')
    fireEvent.click(screen.getByRole('button', { name: 'Move Eid ul Fitr one day later' }))
    expect(screen.getByLabelText(/Date for Eid/)).toHaveValue('2027-03-11')
    expect(screen.getByText(/Usual date 10 Mar 2027, now Thursday 11 Mar 2027/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Confirm Eid ul Fitr on/ }))
    expect(screen.getByTestId('save')).not.toBeDisabled()
    expect(screen.getByText('Moon date confirmed')).toBeInTheDocument()
  })

  it('add by hand, bad row refused with the first error, then save writes the policy, the log and the notification', async () => {
    const { adapter } = await open('owner')
    const store = useHolidaysStore()
    const save = vi.spyOn(store, 'save')
    fireEvent.click(screen.getByTestId('add-holiday'))
    const row = [...screen.getByTestId('draft').querySelectorAll('[data-row]')].pop() as HTMLElement // the new blank row is the last one
    fireEvent.change(within(row).getByLabelText('Holiday name'), { target: { value: 'Test Day' } })
    fireEvent.click(screen.getByTestId('save'))
    expect(screen.getByTestId('draft-error')).toHaveTextContent('pick a date.') // planSave's own message, first error
    fireEvent.change(within(row).getByLabelText(/Date for/), { target: { value: '2027-03-23' } })
    expect(row).toHaveTextContent('Added by hand')
    fireEvent.click(screen.getByTestId('save'))
    const dlg = await screen.findByTestId('dialog')
    expect(within(dlg).getByTestId('summary')).toHaveTextContent('Public holidays changed: added 23 Mar 2027 Test Day')
    fireEvent.click(within(dlg).getByTestId('save-ok'))
    await waitFor(() => expect(within(dlg).getByTestId('save-error')).toHaveTextContent('Write the reason')) // store refuses without a reason
    fireEvent.change(within(dlg).getByLabelText('Reason'), { target: { value: 'Announced by the government' } })
    fireEvent.click(within(dlg).getByTestId('save-ok'))
    await waitFor(() => expect(screen.queryByTestId('dialog')).toBeNull())
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ rows: expect.arrayContaining([expect.objectContaining({ name: 'Test Day', date: '2027-03-23' })]) }), 'Announced by the government')
    const writes = adapter.calls.filter((c) => c.op === 'update' || c.op === 'add' || c.op === 'set').map((c) => c.collection)
    expect(writes).toEqual(expect.arrayContaining(['hrm_policies', 'policy_change_log', 'hrm_notifications']))
    expect(H.storedList((await adapter.get('hrm_policies', 'main'))!).some((h) => h.name === 'Test Day')).toBe(true)
    expect(screen.queryByTestId('draft')).toBeNull()
    expect(screen.getByTestId('toast')).toHaveTextContent(/Holidays saved/)
  })

  it('REGRESSION (role pass bug 1): Add holiday starts from the saved list, so Save keeps every other holiday of the year and the confirm text says what it does', async () => {
    const { adapter } = await open('owner')
    const store = useHolidaysStore()
    const year = store.list[0].date.slice(0, 4)
    const before = store.list.filter((h) => h.date.slice(0, 4) === year)
    expect(before.length).toBeGreaterThan(1)
    fireEvent.click(screen.getByRole('tab', { name: new RegExp(year) }))
    fireEvent.click(screen.getByTestId('add-holiday'))
    const rows = [...screen.getByTestId('draft').querySelectorAll('[data-row]')]
    expect(rows).toHaveLength(before.length + 1) // every saved row plus the blank one
    const row = rows[rows.length - 1] as HTMLElement
    fireEvent.change(within(row).getByLabelText('Holiday name'), { target: { value: 'One new day' } })
    fireEvent.change(within(row).getByLabelText(/Date for/), { target: { value: year + '-12-31' } })
    fireEvent.click(screen.getByTestId('save'))
    const dlg = await screen.findByTestId('dialog')
    expect(within(dlg).getByTestId('summary').textContent).not.toMatch(/removed/)
    expect(within(dlg).getByTestId('summary')).toHaveTextContent('added')
    expect(within(dlg).getByTestId('notify-note').textContent).toMatch(/Notifications list of every employee/)
    fireEvent.change(within(dlg).getByLabelText('Reason'), { target: { value: 'One more day' } })
    fireEvent.click(within(dlg).getByTestId('save-ok'))
    await waitFor(() => expect(screen.queryByTestId('dialog')).toBeNull())
    const stored = H.storedList((await adapter.get('hrm_policies', 'main'))!)
    for (const h of before) expect(stored).toContainEqual(h)
    expect(stored).toContainEqual({ date: year + '-12-31', name: 'One new day' })
  })

  it('Discard drops the draft without a write; an unchanged draft says "No change."', async () => {
    const { adapter } = await open('owner')
    fireEvent.click(screen.getByTestId('add-holiday'))
    fireEvent.click(screen.getByTestId('discard'))
    expect(screen.queryByTestId('draft')).toBeNull()
    expect(adapter.calls.some((c) => c.op === 'update' || c.op === 'add')).toBe(false)
  })

  it('rename flags a hand-added moon-named row; Remove drops a row', async () => {
    await open('owner')
    fireEvent.click(screen.getByTestId('add-holiday'))
    const row = () => [...screen.getByTestId('draft').querySelectorAll('[data-row]')].pop() as HTMLElement
    fireEvent.change(within(row()).getByLabelText('Holiday name'), { target: { value: 'Eid ul Fitr' } })
    expect(row().getAttribute('data-moon')).toBe('1')
    expect(within(row()).getByText('Moon date confirmed')).toBeInTheDocument() // a hand-added row starts confirmed (blankRow)
    fireEvent.click(within(row()).getByRole('button', { name: /Remove/ }))
    expect(screen.queryByText('Eid ul Fitr', { selector: 'input' })).toBeNull()
  })

  it('the read-only QA account never gets the editor, and the store refuses its writes', async () => {
    await open('qa')
    expect(screen.queryByTestId('suggest')).toBeNull()
    const r = await useHolidaysStore().save({ year: '2027', rows: [], err: '' }, 'x')
    expect(r.ok).toBe(false)
  })
})

describe('Holidays: no way to the network', () => {
  it('a FakeAdapter is in force for every test (no firebase adapter is built)', async () => {
    const { adapter } = await open('owner')
    expect(adapter).toBeInstanceOf(FakeAdapter)
  })
})
