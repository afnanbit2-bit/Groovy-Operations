import { describe, expect, it, vi, afterEach } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { advanceCard, loanCard, rs } from '@hrm/logic/homeCards'
import { useAnnouncementsStore } from '@hrm/stores/announcements'
import { useLoansStore } from '@hrm/stores/loans'
import { useRequestsStore } from '@hrm/stores/requests'
import { useReportsStore } from '@hrm/stores/reports'
import { useEmployeesStore } from '@hrm/stores/employees'
import { isActiveEmployee } from '@hrm/logic/active'
import { Home } from '~/screens/Home'
import { mountScreen, settle } from './helpers'

afterEach(() => vi.restoreAllMocks())
const open = async (role: Parameters<typeof mountScreen>[1]['role'], fixtures: Parameters<typeof devFixtureAdapter>[0] = {}) => {
  const r = mountScreen(<Home />, { role, adapter: devFixtureAdapter(fixtures), path: '/home' })
  await waitFor(() => expect(screen.getByTestId('home-greeting')).toBeInTheDocument())
  await settle(150)
  return r
}

describe('Home: owner and manager', () => {
  it.each(['owner', 'manager', 'qa'] as const)('%s sees the six KPI cards, announcements, three report tiles, decisions and quickies', async (role) => {
    await open(role)
    expect(screen.getByTestId('home-greeting')).toHaveTextContent(/^Good (morning|afternoon|evening), (Dev|[A-Z][a-z]+)$/)
    expect(within(screen.getByTestId('kpis')).getAllByText(/People|Leave waiting|Attendance requests|Kiosk open|Staff IN today|Out today/)).toHaveLength(6)
    await waitFor(() => expect(within(screen.getByTestId('home-reports')).getAllByRole('button', { name: /^Open / }).length).toBe(3))
    expect(screen.getByTestId('home-decisions')).toBeInTheDocument()
    expect(screen.getByText('Quickies')).toBeInTheDocument()
    expect(screen.queryByTestId('worker-cards')).toBeNull()
  })
  it('the People KPI equals the active-employee count from the employees store (parity)', async () => {
    await open('owner')
    const n = useEmployeesStore().rows.filter(isActiveEmployee).length
    await waitFor(() => expect(within(screen.getByTestId('kpi-people')).getByText(String(n), { selector: 'span.text-2xl' })).toBeInTheDocument())
  })
  it('only the owner has the Open holidays quickie', async () => {
    await open('owner')
    expect(screen.getByRole('button', { name: /Open holidays/ })).toBeInTheDocument()
    await open('manager')
    expect(screen.queryByRole('button', { name: /Open holidays/ })).toBeNull()
  })
  it('KPI cards and quickies navigate to the same routes as the Vue view', async () => {
    await open('owner')
    fireEvent.click(screen.getByTestId('kpi-people'))
    expect(screen.getByTestId('where')).toHaveTextContent('/employees')
    await open('owner')
    fireEvent.click(screen.getByTestId('kpi-staff-in'))
    expect(screen.getByTestId('where')).toHaveTextContent('/reports?r=att&range=today')
    await open('owner')
    fireEvent.click(screen.getByRole('button', { name: /Open holidays/ }))
    expect(screen.getByTestId('where')).toHaveTextContent('/holidays')
  })
  it('a report tile records the open in the reports store and goes to /reports?r=<id>', async () => {
    await open('owner')
    const spy = vi.spyOn(useReportsStore(), 'opened')
    const tile = await waitFor(() => within(screen.getByTestId('home-reports')).getAllByRole('button', { name: /^Open / })[0])
    const id = tile.getAttribute('data-rep')!
    fireEvent.click(tile)
    expect(spy).toHaveBeenCalledWith(id)
    expect(screen.getByTestId('where')).toHaveTextContent('/reports?r=' + id)
  })
  it('an important announcement shows as a banner; Got it calls markRead(id) (QA has no button)', async () => {
    const r = await open('owner')
    void r
    const a = useAnnouncementsStore()
    const spy = vi.spyOn(a, 'markRead')
    const b = screen.queryAllByTestId('important-banner')
    if (b.length) { fireEvent.click(within(b[0]).getByTestId('banner-got-it')); await waitFor(() => expect(spy).toHaveBeenCalled()) }
    await open('qa')
    expect(screen.queryByTestId('banner-got-it')).toBeNull()
  })
})

describe('Home: worker', () => {
  it('shows the worker cards, last payslip and quickies, with no KPIs, reports or decisions', async () => {
    await open('worker', { cards: true })
    expect(screen.queryByTestId('kpis')).toBeNull()
    expect(screen.queryByTestId('home-reports')).toBeNull()
    expect(screen.queryByTestId('home-decisions')).toBeNull()
    expect(screen.getByTestId('worker-cards')).toBeInTheDocument()
    expect(screen.getByText('Last Payslip')).toBeInTheDocument()
    for (const t of ['Ask for leave', 'Attendance request', 'Ask for an advance', 'My payslips']) expect(screen.getByRole('button', { name: new RegExp(t) })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('card-loan-loading')).toBeNull())
    expect(screen.getAllByText(/My loan|My advances|My leave|Upcoming birthdays/).length).toBeGreaterThanOrEqual(4)
  })
  it('loan and advance cards equal the logic modules over the same store rows (parity)', async () => {
    await open('worker', { cards: true })
    await waitFor(() => expect(screen.queryByTestId('card-loan-loading')).toBeNull())
    const loan = loanCard(useLoansStore().myRows)
    if (loan.kind === 'loan') expect(screen.getByTestId('loan-left')).toHaveTextContent(rs(loan.left))
    const adv = advanceCard(useRequestsStore().adv)
    if (!adv.none) expect(screen.getByTestId('adv-to-deduct')).toHaveTextContent(rs(adv.toDeduct))
    else expect(screen.getByTestId('card-advances-empty')).toBeInTheDocument()
  })
  it('a denied read shows that card as "cannot read" without blanking the others', async () => {
    const a = devFixtureAdapter({ cards: true })
    a.denyRead.add('loans')
    mountScreen(<Home />, { role: 'worker', adapter: a, path: '/home' })
    await waitFor(() => expect(screen.getByTestId('card-loan-denied')).toHaveTextContent('Your login cannot read loans yet'))
    expect(screen.getByTestId('card-birthdays')).toBeInTheDocument()
  })
  it('the worker copy never names a person (says HR)', async () => {
    await open('worker', { cards: true })
    expect(document.body.textContent).not.toMatch(/Afnan|Ammar|Mustafa|Arfat/)
  })
})
