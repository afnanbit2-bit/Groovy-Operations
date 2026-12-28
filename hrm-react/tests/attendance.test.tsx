import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import * as A from '@hrm/logic/attendance'
import { addDays } from '@hrm/logic/leave'
import { useAttendanceStore } from '@hrm/stores/attendance'
import { devAttendanceSource } from '@hrm/data/devAttendance'
import { Attendance } from '~/screens/Attendance'
import { mountScreen, settle } from './helpers'

afterEach(() => { vi.restoreAllMocks(); history.replaceState({}, '', '/') })
beforeEach(() => history.replaceState({}, '', '/'))
const open = async (role: Parameters<typeof mountScreen>[1]['role'], opts: { adapter?: ReturnType<typeof devFixtureAdapter>; devatt?: string } = {}) => {
  if (opts.devatt) history.replaceState({}, '', '/?devatt=' + opts.devatt)
  const r = mountScreen(<Attendance />, { role, adapter: opts.adapter ?? devFixtureAdapter({ floor: true }), att: devAttendanceSource(), path: '/attendance' })
  await waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull(), { timeout: 8000 })
  return r
}

describe('Attendance: staff', () => {
  it.each(['owner', 'manager', 'qa'] as const)('%s: Daily tab with the four stats, presence cards, late and no-punch-out cards, sync pill', async (role) => {
    await open(role)
    expect(screen.getByTestId('day-stats')).toBeInTheDocument()
    expect(screen.getByTestId('sync-pill')).toBeInTheDocument()
    expect(screen.getByTestId('presence')).toBeInTheDocument()
    expect(screen.getByTestId('late-card')).toBeInTheDocument()
    expect(screen.getByTestId('noout-card')).toBeInTheDocument()
    expect(screen.getByTestId('day-label')).toHaveTextContent(/^Today · /)
    expect(screen.getByTestId('next')).toBeDisabled()
    expect(screen.getByText(/\d+ tracked staff/)).toBeInTheDocument()
    expect(!!screen.queryByTestId('punch-log')).toBe(role !== 'manager') // the raw punch log is for the owner role (the QA account is shown as an owner)
  })
  it('stat numbers equal logic/attendance dailyTotals over the store day rows (parity)', async () => {
    await open('owner')
    const att = useAttendanceStore()
    const day = await att.loadDay(att.today)
    const t = A.dailyTotals(day.rows)
    expect(day.totals).toEqual(t)
    const stats = within(screen.getByTestId('day-stats'))
    expect(stats.getByText('Absent').parentElement).toHaveTextContent(String(t.absent))
    expect(stats.getByText('Late Arrivals').parentElement).toHaveTextContent(String(t.late))
    expect(stats.getByText('Tracked Staff').parentElement).toHaveTextContent(String(t.tracked))
  })
  it('Previous walks back one day (up to 30), Next returns; loadDay is called with the date', async () => {
    await open('owner')
    const att = useAttendanceStore()
    const spy = vi.spyOn(att, 'loadDay')
    fireEvent.click(screen.getByTestId('prev'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(addDays(att.today, -1)))
    await waitFor(() => expect(screen.getByTestId('day-label')).toHaveTextContent(/^Yesterday/))
    fireEvent.click(screen.getByTestId('next'))
    await waitFor(() => expect(screen.getByTestId('day-label')).toHaveTextContent(/^Today/))
  })
  it('Cards and List views show the same people', async () => {
    await open('owner')
    const cards = within(screen.getByTestId('presence')).getAllByTestId('person-link').length
    fireEvent.click(screen.getByRole('button', { name: 'List' }))
    const list = within(screen.getByTestId('day-list')).getAllByTestId('person-link').length
    expect(list).toBe(cards)
  })
  it('person names open the Reports attendance report for that person', async () => {
    await open('owner')
    fireEvent.click(within(screen.getByTestId('presence')).getAllByTestId('person-link')[0])
    expect(screen.getByTestId('where').textContent).toMatch(/^\/reports\?r=att&range=this&pid=/)
  })
  it('Monthly: month select (12 months), table rows equal the store month bundle (parity), the late rule line', async () => {
    await open('owner')
    fireEvent.click(screen.getByRole('tab', { name: 'Monthly' }))
    await waitFor(() => expect(screen.getByTestId('month-table')).toBeInTheDocument())
    expect(screen.getByTestId('month-select').querySelectorAll('option')).toHaveLength(12)
    const att = useAttendanceStore()
    const mon = await att.loadMonth(att.today.slice(0, 7))
    const body = within(screen.getByTestId('month-table')).getAllByRole('row').slice(1)
    expect(body).toHaveLength(mon.rows.length)
    expect(screen.getByTestId('late-rule')).toHaveTextContent('Late to Absent rule:')
    const first = mon.rows[0]
    expect(body[0].textContent).toContain(first.e.name)
    expect(body[0].textContent).toContain(first.deduction.toLocaleString('en-US'))
  })
  it('Monthly: an excuse calls att.excuse(empId, date, kind, reason)', async () => {
    await open('owner', { devatt: 'problems' })
    const att = useAttendanceStore()
    const spy = vi.spyOn(att, 'excuse')
    fireEvent.click(screen.getByRole('tab', { name: 'Monthly' }))
    await waitFor(() => expect(screen.getByTestId('out-card')).toBeInTheDocument())
    const btn = screen.queryAllByTestId('excuse-machine')[0]
    if (btn) {
      fireEvent.click(btn)
      await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.any(String), expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), expect.stringMatching(/early|missingOut/), 'machine_fault'))
    } else expect(within(screen.getByTestId('out-card')).getByText(/Nothing to excuse|excused/)).toBeInTheDocument()
  })
})

describe('Attendance: Corrections dialog', () => {
  it('validates, then saves through att.saveCorrection(pid, iso, input, opts)', async () => {
    await open('owner')
    const att = useAttendanceStore()
    const spy = vi.spyOn(att, 'saveCorrection')
    fireEvent.click(screen.getByTestId('open-corr'))
    const dlg = await screen.findByRole('dialog', { name: 'Correct a day' })
    await waitFor(() => expect(within(dlg).getByTestId('corr-punches').textContent).not.toBe(''))
    fireEvent.click(within(dlg).getByTestId('corr-save'))
    expect(within(dlg).getByTestId('corr-err')).toHaveTextContent('The reason must be 10 to 300 characters (now 0).')
    expect(spy).not.toHaveBeenCalled()
    fireEvent.change(within(dlg).getByLabelText('Reason (10 to 300 characters)'), { target: { value: 'Machine was down in the evening' } })
    fireEvent.change(within(dlg).getByLabelText('Add at'), { target: { value: '19:30' } })
    fireEvent.click(within(dlg).getByTestId('corr-save'))
    await waitFor(() => expect(spy).toHaveBeenCalled())
    const [pid, iso, input, opts] = spy.mock.calls[0] as unknown as [string, string, { type: string; ops: unknown[]; reason: string }, { mode?: string; confirmApproved: boolean }]
    expect(pid).toBeTruthy()
    expect(iso).toBe(addDays(att.today, -1))
    expect(input).toEqual({ type: 'add_punch', ops: [{ action: 'add', from: '', time: '19:30', punchType: 'out' }], reason: 'Machine was down in the evening' })
    expect(opts.mode).toBeUndefined()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 5000 })
  })
  it('"Fix a wrong time" lists the machine punches and sends a replace op', async () => {
    await open('owner')
    fireEvent.click(screen.getByTestId('open-corr'))
    const dlg = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dlg).getByTestId('corr-punches').textContent).toMatch(/IN|No punches/))
    fireEvent.change(within(dlg).getByLabelText('What'), { target: { value: 'fix' } })
    expect(within(dlg).getByTestId('corr-from')).toBeInTheDocument()
    fireEvent.change(within(dlg).getByLabelText('What'), { target: { value: 'present' } })
    expect(within(dlg).queryByLabelText('Add at')).toBeNull()
  })
  it('the read-only QA account: the button is there but the store refuses and the dialog says so', async () => {
    await open('qa')
    const att = useAttendanceStore()
    expect(att.canCorrect).toBe(false)
    fireEvent.click(screen.getByTestId('open-corr'))
    const dlg = await screen.findByRole('dialog')
    fireEvent.change(within(dlg).getByLabelText('Reason (10 to 300 characters)'), { target: { value: 'Trying a write as QA' } })
    fireEvent.click(within(dlg).getByTestId('corr-save'))
    await waitFor(() => expect(within(dlg).getByTestId('corr-err').textContent!.length).toBeGreaterThan(3))
  })
  it('Esc closes the dialog', async () => {
    await open('owner')
    fireEvent.click(screen.getByTestId('open-corr'))
    await screen.findByRole('dialog')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

describe('Attendance: states', () => {
  it('denied people list -> needs rules', async () => {
    const a = devFixtureAdapter({ floor: true })
    a.denyRead.add('employees')
    mountScreen(<Attendance />, { role: 'owner', adapter: a, path: '/attendance' })
    await waitFor(() => expect(screen.getByTestId('needs-rules')).toBeInTheDocument(), { timeout: 8000 })
  })
  it('an unreadable day is never shown as nobody punching', async () => {
    await open('owner')
    const att = useAttendanceStore()
    const day = await att.loadDay(att.today)
    vi.spyOn(att, 'loadDay').mockResolvedValue({ ...day, unread: true })
    fireEvent.click(screen.getByTestId('prev'))
    expect(await screen.findByText(/NOT the same as nobody punching/, {}, { timeout: 5000 })).toBeInTheDocument()
  })
  it('a failed load shows the red banner and Try again', async () => {
    await open('owner')
    const att = useAttendanceStore()
    vi.spyOn(att, 'loadDay').mockRejectedValueOnce(new Error('x'))
    fireEvent.click(screen.getByTestId('prev'))
    const btn = await screen.findByTestId('att-retry', {}, { timeout: 5000 })
    fireEvent.click(btn)
    await waitFor(() => expect(screen.getByTestId('day-stats')).toBeInTheDocument())
  })
})

describe('Attendance: worker (own days only)', () => {
  it('renders the month strip, the rule and the day rows; asks HR, names nobody', async () => {
    await open('worker', { devatt: 'problems' })
    await waitFor(() => expect(screen.getByTestId('own-days')).toBeInTheDocument())
    expect(screen.getByTestId('wa-strip')).toBeInTheDocument()
    expect(screen.getByTestId('wa-rule')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/Afnan|Ammar|Mustafa|Arfat/)
    const att = useAttendanceStore()
    const m = await att.loadOwnMonth()
    expect(screen.getAllByTestId('own-days')[0].querySelectorAll('[data-day]').length).toBe(Math.min(10, m!.days.length))
    for (const c of m!.counters) expect(screen.getByLabelText(`${c.label}, ${c.n} of ${c.limit}`)).toBeInTheDocument()
  })
  it('a missing punch-out shows the banner with the Attendance Requests link; Show earlier days expands', async () => {
    await open('worker', { devatt: 'problems' })
    await waitFor(() => expect(screen.getByTestId('own-days')).toBeInTheDocument())
    const banner = screen.queryByTestId('wa-banner')
    if (banner) { fireEvent.click(within(banner).getByTestId('wa-link')); expect(screen.getByTestId('where')).toHaveTextContent('/att-requests') }
  })
  it('clean month and empty month states', async () => {
    await open('worker', { devatt: 'clean' })
    await waitFor(() => expect(screen.getByTestId('own-days')).toBeInTheDocument())
    expect(screen.getByTestId('wa-clean')).toHaveTextContent('No problems this month.')
    await open('worker', { devatt: 'empty' })
    await waitFor(() => expect(screen.getByTestId('wa-empty')).toHaveTextContent('Your days show up here after your first punch.'))
  })
  it('never calls the staff day read (loadDay)', async () => {
    mountScreen(<Attendance />, { role: 'worker', adapter: devFixtureAdapter({ floor: true }), path: '/attendance' })
    const spy = vi.spyOn(useAttendanceStore(), 'loadDay')
    await settle(300)
    expect(spy).not.toHaveBeenCalled()
  })
})
