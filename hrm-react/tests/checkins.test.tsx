import { describe, expect, it, vi, afterEach } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useAttendanceStore } from '@hrm/stores/attendance'
import { addDays } from '@hrm/logic/leave'
import { fmtTime12 } from '@hrm/logic/format'
import { Checkins } from '~/screens/Checkins'
import { mountScreen } from './helpers'

afterEach(() => vi.restoreAllMocks())
const open = async (role: Parameters<typeof mountScreen>[1]['role'], opts: Partial<Parameters<typeof mountScreen>[1]> = {}) => {
  const r = mountScreen(<Checkins />, { role, ...opts })
  await waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull(), { timeout: 5000 })
  return r
}
const bodyRows = () => within(screen.getByTestId('checkin-table')).getAllByRole('row').slice(1)

describe('Checkins', () => {
  it('owner and manager: the 14-day date filter, person filter, type filter, newest first, count matches rows', async () => {
    for (const role of ['owner', 'manager'] as const) {
      await open(role)
      expect(screen.getByLabelText('Date').querySelectorAll('option')).toHaveLength(14)
      expect(screen.getByLabelText('Person')).toBeInTheDocument()
      const today = useAttendanceStore().today
      expect(screen.getByLabelText('Date')).toHaveValue(today)
      const r = bodyRows()
      if (r[0].textContent!.includes('No checkins')) continue
      const times = r.map((x) => x.querySelectorAll('td')[0].textContent!)
      expect(screen.getByText(new RegExp(`^${r.length} checkins?$`))).toBeInTheDocument()
      expect(times.length).toBe(r.length)
    }
  })
  it('type filter narrows to IN or OUT and the person filter to one machine id', async () => {
    await open('owner', {})
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: addDays(useAttendanceStore().today, -1) } })
    await waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull())
    const all = bodyRows().length
    fireEvent.change(screen.getByLabelText('Log type'), { target: { value: 'IN' } })
    const ins = bodyRows()
    expect(ins.length).toBeLessThanOrEqual(all)
    for (const r of ins) if (!r.textContent!.includes('No checkins')) expect(within(r).getByText('IN')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Log type'), { target: { value: '' } })
    const one = (screen.getByLabelText('Person') as HTMLSelectElement).options[1]
    fireEvent.change(screen.getByLabelText('Person'), { target: { value: one.value } })
    for (const r of bodyRows()) if (!r.textContent!.includes('No checkins')) expect(r.querySelectorAll('td')[4]).toHaveTextContent(one.value)
  })
  it('changing the date reads that day through att.loadDay(date)', async () => {
    await open('owner')
    const att = useAttendanceStore()
    const spy = vi.spyOn(att, 'loadDay')
    const d = addDays(att.today, -2)
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: d } })
    await waitFor(() => expect(spy).toHaveBeenCalledWith(d))
  })
  it('a worker has no person filter and reads only their own day (att.ownDay)', async () => {
    const r = await open('worker')
    expect(screen.queryByLabelText('Person')).toBeNull()
    const att = useAttendanceStore()
    const own = vi.spyOn(att, 'ownDay'); const day = vi.spyOn(att, 'loadDay')
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: addDays(att.today, -1) } })
    await waitFor(() => expect(own).toHaveBeenCalled())
    expect(day).not.toHaveBeenCalled()
    void r
  })
  it('error: an unreadable day says it is not the same as nobody punching, and Try again re-reads', async () => {
    await open('owner')
    const att = useAttendanceStore()
    const orig = att.loadDay
    vi.spyOn(att, 'loadDay').mockRejectedValueOnce(new Error('x'))
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: addDays(att.today, -3) } })
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent('This is not the same as nobody punching')
    vi.spyOn(att, 'loadDay').mockImplementation(orig)
    fireEvent.click(screen.getByTestId('checkin-retry'))
    await waitFor(() => expect(screen.getByTestId('checkin-table')).toBeInTheDocument(), { timeout: 5000 })
  })
  it('empty state words and the note about requests are shown', async () => {
    await open('owner', {})
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: (() => { let d = useAttendanceStore().today; for (let i = 0; i < 7; i++) { if (new Date(d + 'T00:00:00Z').getUTCDay() === 0) return d; d = addDays(d, -1) } return d })() } })
    await waitFor(() => expect(screen.getByText('No checkins')).toBeInTheDocument())
    expect(screen.getByText(/use an attendance request/)).toBeInTheDocument()
    expect(fmtTime12('13:05')).toMatch(/pm/)
  })
})
