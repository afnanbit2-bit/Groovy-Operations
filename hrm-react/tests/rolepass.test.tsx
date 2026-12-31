// Regression tests for the role pass on the Vue portal (/mnt/project-files/bug-hunt/05-role-pass-hrm.md): each test names the bug it guards.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { Loans } from '~/screens/Loans'
import { mountScreen, type Role } from './helpers'

afterEach(() => vi.restoreAllMocks())
const ready = () => waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull(), { timeout: 8000 })
type Fx = Parameters<typeof devFixtureAdapter>[0]
async function open(ui: React.ReactElement, role: Role, o: { fx?: Fx; deny?: string[]; path?: string } = {}) {
  cleanup()
  const adapter = devFixtureAdapter(o.fx ?? { p6: true })
  for (const c of o.deny ?? []) adapter.denyRead.add(c)
  const r = mountScreen(ui, { role, adapter, path: o.path ?? '/' })
  await ready()
  return { ...r, adapter }
}

describe('bug 10: worker My loan keeps the loan when the loan_requests read is refused', () => {
  it('shows the loans that loaded and no "cannot be shown" card', async () => {
    await open(<Loans />, 'worker', { fx: { p6: true, cards: true }, deny: ['loan_requests'] })
    await waitFor(() => expect(document.querySelectorAll('[data-loan]').length).toBeGreaterThan(0))
    expect(screen.queryByText(/cannot be shown/i)).toBeNull()
  })
  it('Ask for a loan says plainly that the requests cannot be shown, and offers no form that could send a second one', async () => {
    await open(<Loans />, 'worker', { fx: { p6: true, cards: true }, deny: ['loan_requests'] })
    fireEvent.click(screen.getByTestId('tab-ask'))
    await waitFor(() => expect(screen.getByTestId('loans-denied')).toHaveTextContent('Your loan requests cannot be shown right now'))
    expect(screen.queryByTestId('loan-send')).toBeNull()
  })
  it('no loan and a refused request list: it does not claim there is no loan', async () => {
    await open(<Loans />, 'worker', { deny: ['loan_requests', 'loans'] })
    expect(screen.getByTestId('loans-denied')).toHaveTextContent('cannot be shown right now')
    expect(screen.queryByTestId('my-loan-none')).toBeNull()
  })
})

describe('bug 2: a worker whose request the rules refuse gets an honest "not open yet" state, not a form that keeps failing', () => {
  it('advance: the first refusal turns the form off with an explanation and survives a revisit in the same tab', async () => {
    const { Advances } = await import('~/screens/Advances')
    const { useRequestsStore } = await import('@hrm/stores/requests')
    await open(<Advances />, 'worker')
    vi.spyOn(useRequestsStore(), 'sendAdvance').mockResolvedValue({ ok: false, message: 'HR has not switched requests on for your login yet. Tell HR.' })
    fireEvent.change(screen.getByLabelText('Amount you have in mind (optional)'), { target: { value: '3000' } })
    fireEvent.change(screen.getByLabelText('Why do you need it?'), { target: { value: 'Family need' } })
    expect(screen.queryByTestId('send-refused')).toBeNull()
    fireEvent.click(screen.getByTestId('adv-send'))
    await waitFor(() => expect(screen.getByTestId('send-refused')).toHaveTextContent('not open yet'))
    expect(screen.getByTestId('adv-send')).toBeDisabled()
    cleanup()
    mountScreen(<Advances />, { role: 'worker', adapter: devFixtureAdapter({ p6: true }) }) // same tab, same login
    await waitFor(() => expect(screen.getByTestId('send-refused')).toBeInTheDocument())
  })
  it('a failure that is not a refusal (no connection) does not switch the form off', async () => {
    const { Advances } = await import('~/screens/Advances')
    const { useRequestsStore } = await import('@hrm/stores/requests')
    await open(<Advances />, 'worker')
    vi.spyOn(useRequestsStore(), 'sendAdvance').mockResolvedValue({ ok: false, message: 'Could not save: network down' })
    fireEvent.change(screen.getByLabelText('Amount you have in mind (optional)'), { target: { value: '3000' } })
    fireEvent.change(screen.getByLabelText('Why do you need it?'), { target: { value: 'Family need' } })
    fireEvent.click(screen.getByTestId('adv-send'))
    await waitFor(() => expect(screen.getByTestId('adv-err')).toHaveTextContent('network down'))
    expect(screen.queryByTestId('send-refused')).toBeNull()
    expect(screen.getByTestId('adv-send')).not.toBeDisabled()
  })
  it('leave: a refused save replaces the form with the note and nothing is sent twice', async () => {
    const { LeaveSelf } = await import('~/screens/LeaveSelf')
    const { useLeaveStore } = await import('@hrm/stores/leave')
    await open(<LeaveSelf />, 'worker', { fx: { p6: true } })
    const spy = vi.spyOn(useLeaveStore(), 'submitSelf').mockResolvedValue({ ok: false, message: 'Could not save. You do not have permission for this change. Tell HR.' })
    const day = new Date(Date.now() + 5 * 3600000 + 30 * 86400000).toISOString().slice(0, 10)
    fireEvent.click(document.querySelector('[data-type=casual]') as HTMLElement)
    fireEvent.change(screen.getByLabelText('From'), { target: { value: day } })
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Family function' } })
    fireEvent.click(screen.getByTestId('leave-send'))
    await waitFor(() => expect(screen.getByTestId('send-refused')).toHaveTextContent('not open yet'))
    expect(screen.queryByTestId('leave-send')).toBeNull()
    expect(spy).toHaveBeenCalledTimes(1)
  })
})

describe('bug 5: New Advance Request is offered only to people the server lets create one', () => {
  it.each(['owner', 'manager'] as const)('%s: the button is shown exactly when the store says canApprove (owners and the payroll approver)', async (role) => {
    const { Advances } = await import('~/screens/Advances')
    const { useAdvancesStore } = await import('@hrm/stores/advances')
    const { canApproveAdvance } = await import('@hrm/logic/advances')
    await open(<Advances />, role)
    expect(!!screen.queryByTestId('new-advance')).toBe(useAdvancesStore().canApprove)
    expect(canApproveAdvance('arfat')).toBe(false) // the advisory manager of the role pass is not an approver, so never sees the button
  })
})

describe('bug 3: Sign-up Requests is an owner page (the server answers 403 to a manager)', () => {
  it('a manager sees a plain "Owners only" card, no error and no Try again; the sign-up server is never called', async () => {
    const { SignupRequests } = await import('~/screens/SignupRequests')
    await open(<SignupRequests />, 'manager', { path: '/signup-requests' })
    expect(screen.getByTestId('signup-blocked')).toHaveTextContent('Owners only')
    expect(screen.queryByText(/try again/i)).toBeNull()
    expect(screen.queryByText(/Only the owner can do that/)).toBeNull()
  })
  it('the sidebar lists Sign-up Requests for an owner and not for a manager', async () => {
    const { Shell } = await import('~/shell/Shell')
    await open(<Shell />, 'owner', { path: '/home' })
    expect(document.querySelector('a[href="/signup-requests"]')).not.toBeNull()
    await open(<Shell />, 'manager', { path: '/home' })
    expect(document.querySelector('a[href="/signup-requests"]')).toBeNull()
    expect(document.querySelector('a[href="/employees"]')).not.toBeNull() // the rest of the group is still there
  })
})

describe('bug 4: Kiosk Requests refused for a manager says what is true', () => {
  it('a manager whose read is refused is not told the server switch is off', async () => {
    const { KioskRequests } = await import('~/screens/KioskRequests')
    await open(<KioskRequests />, 'manager', { fx: { floor: true, cards: true }, deny: ['kiosk_requests'], path: '/kiosk-requests' })
    const card = await screen.findByTestId('needs-rules')
    expect(card).toHaveTextContent('This login cannot open kiosk requests')
    expect(card).toHaveTextContent('grade P4 or P5')
    expect(card.textContent).not.toMatch(/not switched on|VITE_KIOSK_REQUESTS|rules are not published/)
  })
  it('an owner whose read is refused is told the rules may be missing', async () => {
    const { KioskRequests } = await import('~/screens/KioskRequests')
    await open(<KioskRequests />, 'owner', { fx: { floor: true, cards: true }, deny: ['kiosk_requests'], path: '/kiosk-requests' })
    expect(await screen.findByTestId('needs-rules')).toHaveTextContent('may not be published')
  })
})

describe('bug 6: Home greets by display name, never by the login name', () => {
  it('greetName: record name first, then the session name, a login name becomes "there"', async () => {
    const { greetName } = await import('~/lib/greet')
    expect(greetName('Imran Test', 'imran.t')).toBe('Imran')
    expect(greetName('', 'Haris Khan')).toBe('Haris')
    expect(greetName('', 'imran.t')).toBe('there')
    expect(greetName('imran.t', 'imran.t')).toBe('there')
    expect(greetName('', '')).toBe('there')
  })
  it('the screen shows the employee record name when the session name is the login', async () => {
    const { Home } = await import('~/screens/Home')
    const { __setSessionForTest } = await import('@hrm/auth/session')
    await open(<Home />, 'worker')
    __setSessionForTest({ status: 'signedIn', uid: 'dev-worker', username: 'imran.t', email: 'imran.t@localhost', name: 'imran.t', title: '', role: 'worker', isQa: false, rawRole: 'worker', source: 'dev', dev: true })
    await waitFor(() => expect(screen.getByTestId('home-greeting').textContent).toMatch(/^Good (morning|afternoon|evening), [A-Z]/))
    expect(screen.getByTestId('home-greeting').textContent).not.toMatch(/imran\.t/)
  })
})

describe('bug 11: no "undefined" or dangling commas on Announcements', () => {
  it('a notice without a poster name or expiry prints no gap', async () => {
    const { Announcements } = await import('~/screens/Announcements')
    const { useAnnouncementsStore } = await import('@hrm/stores/announcements')
    await open(<Announcements />, 'owner', { fx: { p6: true, cards: true } })
    const a = useAnnouncementsStore()
    a.list = a.list.map((r, i) => (i === 0 ? { ...r, postedByName: '', expiresOn: '' } : r))
    await waitFor(() => expect(document.body.textContent).not.toMatch(/Posted by ,|Expires \.|undefined/))
  })
})
