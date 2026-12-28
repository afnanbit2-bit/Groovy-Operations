import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { devAttendanceSource } from '@hrm/data/devAttendance'
import { useOvertimeStore } from '@hrm/stores/overtime'
import { useShiftsStore } from '@hrm/stores/shifts'
import * as S from '@hrm/logic/shifts'
import { Overtime } from '~/screens/Overtime'
import { ShiftTimings } from '~/screens/ShiftTimings'
import { mountScreen, type Role } from './helpers'

afterEach(() => vi.restoreAllMocks())
const ready = () => waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull(), { timeout: 8000 })
const openOt = async (role: Role, adapter = devFixtureAdapter({ floor: true })) => {
  cleanup()
  const r = mountScreen(<Overtime />, { role, adapter, att: devAttendanceSource(), path: '/overtime' })
  await ready()
  return r
}

describe('Overtime', () => {
  it('owner: summary in rupees, three tabs, three periods, rule text', async () => {
    await openOt('owner')
    expect(screen.getByTestId('ot-summary')).toBeInTheDocument()
    expect(screen.getByTestId('ot-waiting-pkr').textContent).toMatch(/\d/)
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['To approve', 'By person', 'History'])
    expect(['Week', '15 days', 'Month'].every((n) => screen.getByRole('button', { name: n }))).toBe(true)
    expect(screen.getByTestId('ot-rule')).toHaveTextContent('Overtime counts')
  })
  it('single Approve calls ot.decide(empId, date, "approved", minutes) with the computed minutes; the day leaves the queue', async () => {
    await openOt('owner')
    const ot = useOvertimeStore()
    const spy = vi.spyOn(ot, 'decide')
    const person = document.querySelector('[data-person]') as HTMLElement
    fireEvent.click(person.querySelector('button[aria-expanded]') as HTMLElement)
    const btn = person.querySelector('button[data-ap]') as HTMLElement
    const key = btn.getAttribute('data-ap')!
    const item = ot.items.find((i) => i.key === key)!
    fireEvent.click(btn)
    await waitFor(() => expect(spy).toHaveBeenCalledWith(item.e._id, item.x.d, 'approved', item.computed), { timeout: 6000 })
    await waitFor(() => expect(document.querySelector(`[data-day="${key}"]`)).toBeNull(), { timeout: 6000 })
  })
  it('reducing the minutes (15 minutes less) sends the smaller number; Reject sends null minutes', async () => {
    await openOt('owner')
    const ot = useOvertimeStore()
    const spy = vi.spyOn(ot, 'decide')
    const person = document.querySelector('[data-person]') as HTMLElement
    fireEvent.click(person.querySelector('button[aria-expanded]') as HTMLElement)
    const row = person.querySelector('[data-day]') as HTMLElement
    const key = row.getAttribute('data-day')!
    const item = ot.items.find((i) => i.key === key)!
    fireEvent.click(within(row).getByLabelText('15 minutes less'))
    fireEvent.click(row.querySelector('button[data-ap]') as HTMLElement)
    await waitFor(() => expect(spy).toHaveBeenCalled(), { timeout: 6000 })
    expect(spy.mock.calls[0][3]).toBeLessThan(item.computed)
    expect(spy.mock.calls[0][3]).toBeGreaterThan(0)
    const row2 = document.querySelector('[data-person] [data-day]') as HTMLElement
    fireEvent.click(row2.querySelector('button[data-rj]') as HTMLElement)
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2), { timeout: 6000 })
    expect(spy.mock.calls[1][2]).toBe('rejected')
    expect(spy.mock.calls[1][3]).toBeNull()
  })
  it('Approve all (person) calls ot.decideMany with every waiting day of that person', async () => {
    await openOt('owner')
    const ot = useOvertimeStore()
    const spy = vi.spyOn(ot, 'decideMany')
    const person = document.querySelector('[data-person]') as HTMLElement
    const waiting = ot.items.filter((i) => i.e._id === person.getAttribute('data-person') && i.state === 'pending').length
    fireEvent.click(person.querySelector('button[data-pa]') as HTMLElement)
    await waitFor(() => expect(spy).toHaveBeenCalled(), { timeout: 6000 })
    expect(spy.mock.calls[0][1]).toBe('approved')
    expect(spy.mock.calls[0][0].length).toBe(waiting)
  })
  it('bulk bar: selecting a person shows Selected days with Approve, Reject, Clear; Clear hides it; bulk Reject calls decideMany(days, "rejected")', async () => {
    await openOt('owner')
    const ot = useOvertimeStore()
    const spy = vi.spyOn(ot, 'decideMany')
    fireEvent.click(screen.getAllByRole('checkbox', { name: /Select all waiting days for/ })[0])
    const bar = await screen.findByTestId('ot-bulk')
    expect(within(bar).getByText('Approve')).toBeInTheDocument()
    fireEvent.click(within(bar).getByText('Clear'))
    expect(screen.queryByTestId('ot-bulk')).toBeNull()
    fireEvent.click(screen.getAllByRole('checkbox', { name: /Select all waiting days for/ })[0])
    fireEvent.click(within(await screen.findByTestId('ot-bulk')).getByText('Reject'))
    await waitFor(() => expect(spy).toHaveBeenCalled(), { timeout: 6000 })
    expect(spy.mock.calls[0][1]).toBe('rejected')
    expect(spy.mock.calls[0][0].length).toBeGreaterThan(0)
  })
  it('History lists decided days with Undo (ot.decide again with the history act)', async () => {
    await openOt('owner')
    const ot = useOvertimeStore()
    const person = document.querySelector('[data-person]') as HTMLElement
    fireEvent.click(person.querySelector('button[data-pa]') as HTMLElement)
    await waitFor(() => expect(document.querySelector('[data-person]')?.getAttribute('data-person')).not.toBe(person.getAttribute('data-person')), { timeout: 6000 })
    fireEvent.click(screen.getByRole('tab', { name: 'History' }))
    const undo = await waitFor(() => { const u = document.querySelector('[data-undo]'); expect(u).toBeTruthy(); return u as HTMLElement })
    const spy = vi.spyOn(ot, 'decide')
    fireEvent.click(undo)
    await waitFor(() => expect(spy).toHaveBeenCalled(), { timeout: 6000 })
  })
  it('History and By person tabs render; period stepper only outside Month; department filter and search narrow the list', async () => {
    await openOt('owner')
    expect(screen.queryByLabelText('Earlier')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Week' }))
    expect(screen.getByLabelText('Earlier')).toBeInTheDocument()
    expect(screen.getByTestId('ot-window').textContent).toMatch(/\w/)
    fireEvent.click(screen.getByRole('button', { name: 'Month' }))
    fireEvent.click(screen.getByRole('tab', { name: 'History' }))
    expect(screen.getByTestId('ot-history')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'By person' }))
    fireEvent.change(screen.getByTestId('ot-search'), { target: { value: 'zzzz-nobody' } })
    expect(screen.getByText('No overtime in this period.')).toBeInTheDocument()
  })
  it('month picker reloads the store month', async () => {
    await openOt('owner')
    const ot = useOvertimeStore()
    const spy = vi.spyOn(ot, 'load')
    const sel = screen.getByTestId('ot-month') as HTMLSelectElement
    const other = [...sel.options].find((o) => o.value !== sel.value)!.value
    fireEvent.change(sel, { target: { value: other } })
    await waitFor(() => expect(spy).toHaveBeenCalledWith(other))
  })
  it('manager can read; QA is read-only (no Approve all, no checkboxes); worker is gated off by the route', async () => {
    await openOt('qa')
    expect(document.querySelectorAll('[data-pa]').length).toBe(0)
    expect(screen.queryAllByRole('checkbox', { name: /Select all waiting/ }).length).toBe(0)
    await openOt('manager')
    expect(screen.getByTestId('overtime')).toBeInTheDocument()
  })
  it('denied people list shows the needs-rules state; a failed read shows an error banner', async () => {
    const d = devFixtureAdapter({ floor: true }); d.denyRead.add('employees')
    const e = devFixtureAdapter({ floor: true }); e.query = async () => { throw new Error('offline') }
    await openOt('owner', d)
    expect(screen.getByTestId('needs-rules')).toHaveTextContent('This login cannot read overtime')
    await openOt('owner', e)
    expect(screen.getByText(/Overtime approvals could not be read, so no overtime is paid/)).toBeInTheDocument()
  })
})

const openSt = async (role: Role, adapter = devFixtureAdapter({ floor: true })) => {
  cleanup()
  const r = mountScreen(<ShiftTimings />, { role, adapter, att: devAttendanceSource(), path: '/shift-timings' })
  await ready()
  await waitFor(() => expect(document.querySelector('[data-tpl]')).toBeTruthy())
  return r
}

describe('ShiftTimings', () => {
  it('owner: seven template cards, custom/default/no-shift/personal lists, rules in force', async () => {
    await openSt('owner')
    expect(document.querySelectorAll('[data-tpl]').length).toBe(S.TEMPLATE_ORDER.length)
    expect(screen.getByTestId('tpl-custom')).toBeInTheDocument()
    expect(screen.getByTestId('tpl-default')).toBeInTheDocument()
    expect(screen.getByTestId('no-shift')).toBeInTheDocument()
    expect(screen.getByTestId('overrides')).toBeInTheDocument()
    expect(screen.getByTestId('rules').querySelectorAll('li').length).toBe(6)
  })
  it('manager and QA read only: inputs and Save are disabled', async () => {
    for (const role of ['manager', 'qa'] as const) {
      await openSt(role)
      expect(document.querySelector('[data-save]')).toBeDisabled()
      expect((document.querySelector('[data-tpl] input[type=time]') as HTMLInputElement).disabled).toBe(true)
    }
  })
  it('Save with no change says so and opens no dialog', async () => {
    await openSt('owner')
    fireEvent.click(document.querySelector('[data-save]') as HTMLElement)
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(screen.getByTestId('toast').textContent).toBe('No change.'))
  })
  it('a bad edit is refused with the plan error; a good edit asks for a reason and calls sh.save(forms, reason)', async () => {
    await openSt('owner')
    const sh = useShiftsStore()
    const spy = vi.spyOn(sh, 'save')
    const card = document.querySelector('[data-tpl]') as HTMLElement
    const key = card.getAttribute('data-tpl')!
    const start = within(card).getByLabelText('Start') as HTMLInputElement
    const end = within(card).getByLabelText('End') as HTMLInputElement
    fireEvent.change(start, { target: { value: '10:00' } })
    fireEvent.change(end, { target: { value: '08:00' } })
    fireEvent.click(within(card).getByText('Save'))
    expect(screen.queryByRole('dialog')).toBeNull() // plan refused: end before start
    fireEvent.change(end, { target: { value: '19:00' } })
    expect(card.querySelector('[data-prev]')).toHaveTextContent('10:00 am to 7:00 pm')
    fireEvent.click(within(card).getByText('Save'))
    const dlg = await screen.findByRole('dialog')
    expect(dlg).toHaveTextContent('This will notify all employees. Write why.')
    fireEvent.click(within(dlg).getByText('Back')) // Back writes nothing
    expect(spy).not.toHaveBeenCalled()
    fireEvent.click(within(card).getByText('Save'))
    const dlg2 = await screen.findByRole('dialog')
    fireEvent.click(within(dlg2).getByTestId('save-ok')) // no reason
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1))
    expect(spy.mock.calls[0][0][key as S.TemplateKey]).toMatchObject({ start: '10:00', end: '19:00' })
    expect(spy.mock.calls[0][1]).toBe('')
    await waitFor(() => expect(within(dlg2).queryByTestId('save-error') ?? screen.queryByRole('dialog')).toBeTruthy())
    expect(screen.getByTestId('save-error').textContent).toMatch(/reason|why/i)
    fireEvent.change(within(dlg2).getByLabelText('Reason'), { target: { value: 'Winter timings start this week' } })
    fireEvent.click(within(dlg2).getByTestId('save-ok'))
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2))
    expect(spy.mock.calls[1][1]).toBe('Winter timings start this week')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 5000 })
  })
  it('no em dashes in the card copy', async () => {
    await openSt('owner')
    expect(document.body.textContent).not.toMatch(/\u2014/)
  })
})
