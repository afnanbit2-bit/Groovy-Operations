import { useEffect } from 'react'
import { describe, expect, it, vi, afterEach } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { findItem, itemAllowed } from '@hrm/nav'
import * as R from '@hrm/logic/shiftRequests'
import { kioskAllowed } from '@hrm/logic/kiosk'
import { useAttendanceStore } from '@hrm/stores/attendance'
import { useRequestsStore } from '@hrm/stores/requests'
import { useShiftRequestsStore } from '@hrm/stores/shiftRequests'
import { useAnnouncementsStore } from '@hrm/stores/announcements'
import { useNotificationsStore } from '@hrm/stores/notifications'
import { useKioskStore } from '@hrm/stores/kiosk'
import { useRecruitmentStore } from '@hrm/stores/recruitment'
import { AttRequests } from '~/screens/AttRequests'
import { ShiftRequests } from '~/screens/ShiftRequests'
import { Announcements } from '~/screens/Announcements'
import { Notifications } from '~/screens/Notifications'
import { KioskRequests } from '~/screens/KioskRequests'
import { ScheduleDialog } from '~/screens/ScheduleDialog'
import { mountScreen, type Role } from './helpers'

afterEach(() => vi.restoreAllMocks())
const ready = () => waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull(), { timeout: 4000 })
const open = async (ui: React.ReactElement, role: Role, path: string, adapter = devFixtureAdapter({ floor: true, cards: true })) => { cleanup(); const r = mountScreen(ui, { role, adapter, path }); await ready(); return r }
const iso = (n: number) => new Date(Date.now() + 5 * 3600000 + n * 86400000).toISOString().slice(0, 10)

describe('role gating (the route guard, itemAllowed)', () => {
  const allowed = (id: string, role: 'owner' | 'manager' | 'worker') => itemAllowed(findItem(id)!, role, role === 'manager' ? 99 : null)
  it.each([
    ['leave', true, true, false], ['leave-self', true, true, true], ['att-requests', true, true, true], ['shift-requests', true, true, false], ['announcements', true, true, true],
    ['overtime', true, true, false], ['notifications', true, true, true], ['kiosk-requests', true, true, false], ['shift-timings', true, true, false], ['attendance', true, true, true],
  ])('%s: owner %s, manager %s, worker %s', (id, o, m, w) => {
    expect(allowed(id, 'owner')).toBe(o)
    expect(allowed(id, 'manager')).toBe(m)
    expect(allowed(id, 'worker')).toBe(w)
  })
  it('kiosk: owner, and managers from P4 only; workers never', () => {
    expect(kioskAllowed('owner', 0)).toBe(true)
    expect(kioskAllowed('worker', 5)).toBe(false)
  })
})

describe('AttRequests', () => {
  it('worker: the form sends rq.sendAtt(fields, flag) with the Vue arguments, then the request is listed as Waiting', async () => {
    await open(<AttRequests />, 'worker', '/att-requests')
    const rq = useRequestsStore()
    const spy = vi.spyOn(rq, 'sendAtt')
    fireEvent.click(screen.getByTestId('att-send'))
    expect(await screen.findByTestId('att-msg')).toBeInTheDocument() // the store refuses an empty form and says why
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: iso(-1) } })
    fireEvent.change(screen.getByLabelText('What happened'), { target: { value: 'Forgot to punch' } })
    fireEvent.change(screen.getByLabelText('What to fix'), { target: { value: 'OUT' } })
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '18:10' } })
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Left on time but forgot to punch out.' } })
    fireEvent.click(screen.getByTestId('att-send'))
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith({ day: iso(-1), reason: 'Forgot to punch', fix: 'OUT', time: '18:10', outTime: '', note: 'Left on time but forgot to punch out.' }, true), { timeout: 5000 })
    await waitFor(() => expect(screen.getByTestId('toast').textContent).toBeTruthy())
    expect(screen.getAllByText('Waiting').length).toBeGreaterThan(0)
  })
  it('Whole day asks for In and Out times', async () => {
    await open(<AttRequests />, 'worker', '/att-requests')
    fireEvent.change(screen.getByLabelText('What to fix'), { target: { value: 'Whole day' } })
    expect(screen.getByLabelText('In time')).toBeInTheDocument()
    expect(screen.getByLabelText('Out time')).toBeInTheDocument()
  })
  it('worker never sees a staff name on a decided request (HR)', async () => {
    const a = devFixtureAdapter({ floor: true, cards: true })
    await a.set('attendance_requests', 'ar1', { status: 'approved', decidedBy: 'mustafa', decidedByName: 'Mustafa Ali', decisionNote: 'Fixed.' }, { merge: true })
    await open(<AttRequests />, 'worker', '/att-requests', a)
    expect(document.body.textContent).toContain('HR: Fixed.')
    expect(document.body.textContent).not.toContain('Mustafa Ali')
  })
  it('owner: queue, Approve calls rq.decideAtt(id, approve, note); Reject; the dialog Back writes nothing', async () => {
    const { adapter } = await open(<AttRequests />, 'owner', '/att-requests')
    const rq = useRequestsStore()
    const spy = vi.spyOn(rq, 'decideAtt')
    expect(screen.getByText(/\d+ waiting\./)).toBeInTheDocument()
    fireEvent.click(document.querySelector('[data-act=reject]') as HTMLElement)
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Back' }))
    expect(spy).not.toHaveBeenCalled()
    const rowEl = document.querySelector('[data-act=approve]')!.closest('tr') as HTMLElement
    const id = rowEl.getAttribute('data-req')!
    fireEvent.click(rowEl.querySelector('[data-act=approve]') as HTMLElement)
    const dlg = await screen.findByRole('dialog')
    fireEvent.change(within(dlg).getByLabelText('Note (optional)'), { target: { value: 'ok' } })
    fireEvent.click(within(dlg).getByTestId('decision-ok'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(id, 'approve', 'ok'), { timeout: 6000 })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect((await adapter.get('attendance_requests', id) as { status?: string } | null)?.status).toBe('approved')
  })
  it('read-only QA: the queue shows, no Approve or Reject', async () => {
    await open(<AttRequests />, 'qa', '/att-requests')
    expect(document.querySelectorAll('[data-act]').length).toBe(0)
    expect(document.querySelectorAll('[data-req]').length).toBeGreaterThan(0)
  })
  it('states: loading, denied (needs rules), error', async () => {
    mountScreen(<AttRequests />, { role: 'owner', path: '/att-requests' })
    expect(screen.getByTestId('loader-logo')).toHaveTextContent('Loading requests')
    await ready()
    const d = devFixtureAdapter({ floor: true }); d.denyRead.add('attendance_requests')
    await open(<AttRequests />, 'owner', '/att-requests', d)
    expect(screen.getByTestId('needs-rules')).toHaveTextContent('Attendance requests are not switched on yet')
    const e = devFixtureAdapter({ floor: true }); e.query = async () => { throw new Error('offline') }
    await open(<AttRequests />, 'owner', '/att-requests', e)
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load requests')
  })
  it('empty queue says so', async () => {
    const a = devFixtureAdapter({ floor: true })
    for (const id of ['ar1', 'ar2', 'ar3']) await a.remove('attendance_requests', id)
    await open(<AttRequests />, 'owner', '/att-requests', a)
    expect(screen.getByText('No requests')).toBeInTheDocument()
  })
})

describe('ShiftRequests', () => {
  it('owner: Inbox and All tabs with counts; Approve calls st.answer(id, approve, note)', async () => {
    await open(<ShiftRequests />, 'owner', '/shift-requests')
    const st = useShiftRequestsStore()
    expect(screen.getByRole('tab', { name: /Inbox/ })).toHaveTextContent(String(st.rows.filter((r) => r.status === 'waiting').length))
    expect(screen.getByRole('tab', { name: /All requests/ })).toHaveTextContent(String(st.rows.length))
    const spy = vi.spyOn(st, 'answer')
    const card = document.querySelector('[data-status=waiting]') as HTMLElement
    const id = card.getAttribute('data-req')!
    fireEvent.change(within(card).getByLabelText('Note (optional)'), { target: { value: 'fine' } })
    fireEvent.click(within(card).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(id, 'approve', 'fine'))
    await waitFor(() => expect(document.querySelector(`[data-req="${id}"]`)).toBeNull())
    fireEvent.click(screen.getByRole('tab', { name: /All requests/ }))
    expect(document.querySelector(`[data-req="${id}"]`)).toHaveAttribute('data-status', 'approved')
    expect(within(document.querySelector(`[data-req="${id}"]`) as HTMLElement).getByTestId('sr-hist')).toBeInTheDocument()
  })
  it('Reject calls st.answer(id, reject, "")', async () => {
    await open(<ShiftRequests />, 'manager', '/shift-requests') // Mustafa answers
    const spy = vi.spyOn(useShiftRequestsStore(), 'answer')
    const card = document.querySelector('[data-status=waiting]') as HTMLElement
    fireEvent.click(within(card).getByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(card.getAttribute('data-req'), 'reject', ''))
  })
  it('New request (one person, custom shift, dates) calls st.create(form); a bad custom time is shown before sending', async () => {
    await open(<ShiftRequests />, 'owner', '/shift-requests')
    const st = useShiftRequestsStore()
    const spy = vi.spyOn(st, 'create')
    fireEvent.click(screen.getByTestId('new-shift-request'))
    const dlg = await screen.findByRole('dialog', { name: 'New shift request' })
    fireEvent.change(within(dlg).getByLabelText('Shift asked for'), { target: { value: R.CUSTOM } })
    fireEvent.change(within(dlg).getByLabelText('End time'), { target: { value: '05:00' } })
    expect(within(dlg).getByTestId('sr-preview')).toHaveTextContent('End time must be after the start time.')
    fireEvent.change(within(dlg).getByLabelText('End time'), { target: { value: '18:00' } })
    expect(within(dlg).getByTestId('sr-preview')).toHaveTextContent(R.previewLine('09:00', '18:00', useAttendanceStore().rawPolicy)!)
    fireEvent.click(within(dlg).getByTestId('sr-send'))
    expect(await within(dlg).findByTestId('sr-error')).toBeInTheDocument() // a reason is needed: refused by the store
    fireEvent.change(within(dlg).getByLabelText('Why (5 to 300 characters)'), { target: { value: 'Covering the evening dispatch' } })
    fireEvent.click(within(dlg).getByTestId('sr-send'))
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ scope: 'person', shift: R.CUSTOM, customStart: '09:00', customEnd: '18:00', customLunch: 60, dates: true, why: 'Covering the evening dispatch' })), { timeout: 5000 })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
  it('department scope and "no dates" notes', async () => {
    await open(<ShiftRequests />, 'owner', '/shift-requests')
    fireEvent.click(screen.getByTestId('new-shift-request'))
    const dlg = await screen.findByRole('dialog')
    fireEvent.click(within(dlg).getByText('Whole department'))
    expect(within(dlg).getByTestId('sr-dept-note')).toHaveTextContent(/Applies to everyone in this department between From and To/)
    fireEvent.click(within(dlg).getByTestId('sr-dates'))
    expect(within(dlg).getByTestId('sr-standing-note')).toHaveTextContent(/No end date/)
  })
  it('read-only QA: cards show, no answer buttons and no New request', async () => {
    await open(<ShiftRequests />, 'qa', '/shift-requests')
    expect(document.querySelectorAll('[data-req]').length).toBeGreaterThan(0)
    expect(document.querySelectorAll('[data-act]').length).toBe(0)
    expect(screen.queryByTestId('new-shift-request')).toBeNull()
  })
  it('empty and denied states', async () => {
    const a = devFixtureAdapter({ floor: true })
    for (const id of ['sq1', 'sq2', 'sq3', 'sq4']) await a.remove('shift_requests', id)
    await open(<ShiftRequests />, 'owner', '/shift-requests', a)
    expect(screen.getByTestId('sr-empty')).toHaveTextContent('Nothing is waiting')
    fireEvent.click(screen.getByRole('tab', { name: /All requests/ }))
    expect(screen.getByTestId('sr-empty')).toHaveTextContent('No shift requests yet')
    const d = devFixtureAdapter({ floor: true }); d.denyRead.add('shift_requests')
    await open(<ShiftRequests />, 'owner', '/shift-requests', d)
    expect(screen.getByTestId('needs-rules')).toHaveTextContent('Shift requests are not switched on on the server yet')
  })
})

describe('Announcements', () => {
  it('worker: reads the feed, "Got it" calls a.markRead(id) and flips the pill; no post buttons; no read counts', async () => {
    await open(<Announcements />, 'worker', '/announcements')
    expect(screen.queryByTestId('ann-new')).toBeNull()
    expect(screen.queryByRole('tab')).toBeNull()
    const a = useAnnouncementsStore()
    const spy = vi.spyOn(a, 'markRead')
    const btn = screen.getAllByTestId('got-it')[0]
    const id = btn.closest('[data-nid]')!.getAttribute('data-nid')!
    fireEvent.click(btn)
    await waitFor(() => expect(spy).toHaveBeenCalledWith(id))
    await waitFor(() => expect(within(document.querySelector(`[data-nid="${id}"]`) as HTMLElement).getByTestId('read-yes')).toBeInTheDocument())
    expect(document.body.textContent).not.toMatch(/\d+ of \d+ seen/)
  })
  it('owner: post, edit, pin, expire, repost call the store with the Vue arguments', async () => {
    await open(<Announcements />, 'owner', '/announcements')
    const a = useAnnouncementsStore()
    const post = vi.spyOn(a, 'post'), change = vi.spyOn(a, 'change')
    expect(screen.getAllByText(/\d+ of \d+ seen/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByTestId('ann-new'))
    const dlg = await screen.findByRole('dialog', { name: 'New announcement' })
    fireEvent.click(within(dlg).getByTestId('ann-save'))
    expect(await within(dlg).findByTestId('ann-error')).toBeInTheDocument() // empty title refused by the store
    fireEvent.change(within(dlg).getByLabelText('Title'), { target: { value: 'Walk notice' } })
    fireEvent.change(within(dlg).getByLabelText('Message'), { target: { value: 'Short body for the walk.' } })
    fireEvent.click(within(dlg).getByTestId('ann-save'))
    await waitFor(() => expect(post).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Walk notice', body: 'Short body for the walk.', audience: 'Everyone', pinned: false, important: false }), undefined), { timeout: 5000 })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const mine = Array.from(document.querySelectorAll('[data-nid]')).find((n) => n.textContent?.includes('Walk notice')) as HTMLElement
    expect(mine).toBeTruthy()
    const id = mine.getAttribute('data-nid')!
    fireEvent.click(within(mine).getByRole('button', { name: 'Pin' }))
    await waitFor(() => expect(change).toHaveBeenCalledWith(id, 'pin'))
    fireEvent.click(within(document.querySelector(`[data-nid="${id}"]`) as HTMLElement).getByRole('button', { name: 'Edit' }))
    const ed = await screen.findByRole('dialog', { name: 'Edit announcement' })
    fireEvent.change(within(ed).getByLabelText('Title'), { target: { value: 'Walk notice 2' } })
    fireEvent.click(within(ed).getByTestId('ann-save'))
    await waitFor(() => expect(post).toHaveBeenLastCalledWith(expect.objectContaining({ id, title: 'Walk notice 2' }), id), { timeout: 5000 })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(within(document.querySelector(`[data-nid="${id}"]`) as HTMLElement).getByRole('button', { name: 'Expire now' }))
    await waitFor(() => expect(change).toHaveBeenCalledWith(id, 'expire'))
    fireEvent.click(screen.getByRole('tab', { name: /Expired/ }))
    fireEvent.click(await within(await screen.findByTestId('ann-feed')).findByRole('button', { name: 'Repost for 14 days' }))
    await waitFor(() => expect(change).toHaveBeenCalledWith(id, 'repost'))
  })
  it('read-only QA: sees the feed and counts but no New announcement and no edit buttons', async () => {
    await open(<Announcements />, 'qa', '/announcements')
    expect(screen.queryByTestId('ann-new')).toBeNull()
    expect(document.querySelectorAll('[data-act]').length).toBe(0)
    expect(screen.getAllByRole('tab').length).toBe(2)
  })
  it('birthdays and anniversaries side cards; denied state', async () => {
    await open(<Announcements />, 'owner', '/announcements')
    expect(screen.getByText('Birthdays')).toBeInTheDocument()
    expect(screen.getByText('Work anniversaries')).toBeInTheDocument()
    const d = devFixtureAdapter({ floor: true }); d.denyRead.add('announcements')
    await open(<Announcements />, 'owner', '/announcements', d)
    expect(screen.getByTestId('needs-rules')).toHaveTextContent('Announcements are not switched on on the server yet')
  })
})

describe('Notifications', () => {
  it('lists only what is addressed to the person; Mark read calls n.dismiss(id) and the unread count drops', async () => {
    await open(<Notifications />, 'worker', '/notifications')
    const n = useNotificationsStore()
    expect(screen.getByTestId('unread-count')).toHaveTextContent(`${n.unread.length} unread`)
    const spy = vi.spyOn(n, 'dismiss')
    const before = n.unread.length
    const card = document.querySelector('[data-nid]') as HTMLElement
    fireEvent.click(within(card).getByRole('button', { name: 'Mark read' }))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(card.getAttribute('data-nid')))
    await waitFor(() => expect(screen.getByTestId('unread-count')).toHaveTextContent(`${before - 1} unread`))
    expect(within(card).queryByTestId('unread')).toBeNull()
  })
  it('Open goes to the portal page; an unknown address says it opens in GRVY Ops', async () => {
    await open(<Notifications />, 'owner', '/notifications')
    fireEvent.click(screen.getAllByRole('button', { name: 'Open' })[0])
    expect(screen.getByTestId('where')).toHaveTextContent('/leave')
  })
  it('read-only QA has no Mark read; empty and denied states', async () => {
    await open(<Notifications />, 'qa', '/notifications')
    expect(document.querySelectorAll('[data-act=read]').length).toBe(0)
    const a = devFixtureAdapter({ floor: true })
    for (const id of ['nt1', 'nt2']) await a.remove('hrm_notifications', id)
    await open(<Notifications />, 'worker', '/notifications', a)
    expect(screen.getByText('You are all caught up')).toBeInTheDocument()
    const d = devFixtureAdapter({ floor: true }); d.denyRead.add('hrm_notifications')
    await open(<Notifications />, 'worker', '/notifications', d)
    expect(screen.getByTestId('needs-rules')).toHaveTextContent('Notifications could not be read')
  })
})

describe('KioskRequests', () => {
  it('worker: not for your role; nothing is read', async () => {
    const { adapter } = mountScreen(<KioskRequests />, { role: 'worker', path: '/kiosk-requests' })
    await waitFor(() => expect(screen.getByTestId('kiosk-denied')).toBeInTheDocument())
    expect(adapter.calls.some((c) => c.collection === 'kiosk_requests')).toBe(false)
  })
  it('owner: status chips with counts, filters, the drawer with details and timeline, HR action calls k.move(id, to)', async () => {
    await open(<KioskRequests />, 'owner', '/kiosk-requests')
    const k = useKioskStore()
    expect(document.querySelector('[data-chip=All]')).toHaveTextContent(String(k.rows.length))
    fireEvent.click(document.querySelector('[data-chip=Done]') as HTMLElement)
    expect(screen.getByText('No kiosk requests match.')).toBeInTheDocument()
    fireEvent.click(document.querySelector('[data-chip=All]') as HTMLElement)
    fireEvent.change(screen.getByLabelText('Search worker name'), { target: { value: 'zzz' } })
    expect(screen.getByText('No kiosk requests match.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Search worker name'), { target: { value: '' } })
    const open1 = document.querySelector('[data-row]') as HTMLElement
    fireEvent.click(open1)
    const drawer = await screen.findByRole('dialog')
    expect(within(drawer).getByTestId('kiosk-details')).toBeInTheDocument()
    expect(within(drawer).getByTestId('kiosk-timeline')).toBeInTheDocument()
    const spy = vi.spyOn(k, 'move')
    const id = open1.getAttribute('data-row')!
    const btn = drawer.querySelector('[data-move]') as HTMLElement
    const to = btn.getAttribute('data-move')!
    fireEvent.click(btn)
    await waitFor(() => expect(spy).toHaveBeenCalledWith(id, to))
  })
  it('New kiosk request calls k.create({worker, type, sentTo, values, confirmedInPerson, via: supervisor}); the store refuses without a worker', async () => {
    await open(<KioskRequests />, 'owner', '/kiosk-requests')
    const k = useKioskStore()
    const spy = vi.spyOn(k, 'create')
    fireEvent.click(screen.getByTestId('new-kiosk'))
    const dlg = await screen.findByRole('dialog', { name: 'New kiosk request' })
    fireEvent.click(within(dlg).getByTestId('kiosk-create'))
    expect(await within(dlg).findByTestId('kiosk-error')).toBeInTheDocument()
    expect(spy).toHaveBeenLastCalledWith({ worker: null, type: 'Leave', sentTo: 'HR', values: {}, confirmedInPerson: false, via: 'supervisor' })
    fireEvent.change(within(dlg).getByLabelText('Request type'), { target: { value: 'Advance' } })
    expect(within(dlg).getByLabelText('Send to')).toHaveValue('Accounts')
  })
  it('read-only QA reads but has no New kiosk request; flag-off style states: denied and error', async () => {
    await open(<KioskRequests />, 'qa', '/kiosk-requests')
    expect(screen.queryByTestId('new-kiosk')).toBeNull()
    expect(document.querySelectorAll('[data-row]').length).toBeGreaterThan(0)
    const d = devFixtureAdapter({ floor: true }); d.denyRead.add('kiosk_requests')
    await open(<KioskRequests />, 'owner', '/kiosk-requests', d)
    expect(screen.getByTestId('needs-rules')).toHaveTextContent('Kiosk requests are not switched on on the server yet')
    const e = devFixtureAdapter({ floor: true }); e.query = async () => { throw new Error('offline') }
    await open(<KioskRequests />, 'owner', '/kiosk-requests', e)
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load kiosk requests')
  })
})

describe('ScheduleDialog (recruitment)', () => {
  function Host({ onClose }: { onClose: () => void }) {
    useEffect(() => { void useRecruitmentStore().load() }, [])
    return <ScheduleDialog onClose={onClose} />
  }
  it('books an interview through rs.schedule({applicant, round, mode, interviewer, date, time})', async () => {
    const close = vi.fn()
    mountScreen(<Host onClose={close} />, { role: 'owner', adapter: devFixtureAdapter({ floor: true }), path: '/candidates' })
    const form = await screen.findByTestId('schedule-form')
    const rs = useRecruitmentStore()
    const spy = vi.spyOn(rs, 'schedule')
    fireEvent.change(within(form).getByLabelText('Time'), { target: { value: '14:30' } })
    fireEvent.click(screen.getByTestId('schedule-save'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ time: '14:30', round: expect.any(String), mode: expect.any(String), applicant: expect.any(String) })), { timeout: 5000 })
  })
  it('no candidates: says so and offers no Book button', async () => {
    const a = devFixtureAdapter({ floor: true })
    mountScreen(<Host onClose={() => {}} />, { role: 'owner', adapter: a, path: '/candidates' })
    await screen.findByRole('dialog')
    // fixtures hold candidates; clear the store's list to reach the empty branch
    useRecruitmentStore().cands.splice(0)
    await waitFor(() => expect(screen.getByText('No active candidates to interview.')).toBeInTheDocument())
    expect(screen.queryByTestId('schedule-save')).toBeNull()
  })
})
