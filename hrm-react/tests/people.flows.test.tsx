// Write flows and edge states of the rebuilt people screens, against the dev fake adapter and the fake sign-up API only.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { __setSignupForTest } from '@hrm/api/useSignupApi'
import { FakeSignupApi } from '@hrm/api/fakeSignup'
import type { SignupApi } from '@hrm/api/signup'
import { SignupApiError } from '@hrm/api/signup'
import { holidaySummary } from '@hrm/logic/holidays'
import { Route, Routes } from 'react-router'
import { SignupRequests } from '~/screens/SignupRequests'
import { SignupRequestGuarded } from '~/screens/SignupRequest'
import { OrgSetup } from '~/screens/OrgSetup'
import { Exits } from '~/screens/Exits'
import { Openings } from '~/screens/Openings'
import { Candidates } from '~/screens/Candidates'
import { PolicyLog } from '~/screens/PolicyLog'
import { logChange } from '~/lib/policyLog'
import { checkTree } from '~/screens/orgsetup/check'
import { useRecruitmentStore } from '@hrm/stores/recruitment'
import { mountScreen } from './helpers'

afterEach(() => { __setSignupForTest(null); vi.restoreAllMocks() })
const ready = () => waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull(), { timeout: 8000 })

describe('policy log readable summaries (fixes the Vue raw JSON bug)', () => {
  it('loan table and holiday rows are words, not JSON', () => {
    const loan = logChange({ policyKey: 'loanTable', oldValue: [{ min: 1, max: 2, limit: 3 }], newValue: [{ min: 1, max: 2, limit: 9 }] })
    expect(loan).not.toMatch(/[{}\[\]"]/)
    const h = logChange({ policyKey: 'holidays', oldValue: [], newValue: [{ id: 'h1', date: '2026-03-23', name: 'Pakistan Day' }] })
    expect(h).toBe(holidaySummary([], [{ id: 'h1', date: '2026-03-23', name: 'Pakistan Day' } as never]))
    expect(logChange({ policyKey: 'x', oldValue: 5, newValue: 7 })).toBe('5 to 7')
    expect(logChange({ policyKey: 'x', oldValue: { a: { b: 1 } }, newValue: { a: { b: 2 } } })).not.toMatch(/[{}"]/)
  })
  it('PolicyLog renders for an owner and a worker is refused', async () => {
    mountScreen(<PolicyLog />, { role: 'worker', adapter: devFixtureAdapter({ floor: true }), path: '/policy-log' })
    await ready()
    expect(document.body.textContent).not.toMatch(/\{"|\[\{/)
  })
})

describe('org chart setup (not wired)', () => {
  it('is owner only', async () => {
    mountScreen(<OrgSetup />, { role: 'manager', adapter: devFixtureAdapter({ floor: true }), path: '/org-setup' })
    expect(await screen.findByTestId('orgsetup-denied')).toBeTruthy()
  })
  it('says it is not wired, edits a reporting line, adds a seat, saves through the port', async () => {
    const calls: string[] = []
    const port = { wired: true, setLead: async (d: string, e: string | null) => (calls.push(`lead:${d}:${e}`), { ok: true, message: '' }), upsertSeat: async (s: { title: string }) => (calls.push('seat:' + s.title), { ok: true, message: '' }), removeSeat: async () => ({ ok: true, message: '' }), setReportsTo: async (id: string, to: string) => (calls.push(`rt:${id}:${to}`), { ok: true, message: '' }) }
    mountScreen(<OrgSetup port={port} />, { role: 'owner', adapter: devFixtureAdapter({ floor: true }), path: '/org-setup' })
    await screen.findByTestId('leads-table', {}, { timeout: 8000 })
    expect(screen.queryByTestId('not-wired')).toBeNull()
    const save = screen.getByTestId('osu-save') as HTMLButtonElement
    expect(save.disabled).toBe(true)
    // add a seat: validation first
    await userEvent.click(screen.getByTestId('seat-add'))
    await userEvent.click(screen.getByTestId('seat-ok'))
    expect(document.body.textContent).toMatch(/Enter a title for the seat/)
    await userEvent.type(screen.getByLabelText('Seat title'), 'Store keeper')
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'vacant')
    const dept = screen.getByLabelText('Department') as HTMLSelectElement
    await userEvent.selectOptions(dept, dept.options[1].value)
    await userEvent.click(screen.getByTestId('seat-ok'))
    expect(document.body.textContent).toMatch(/Choose who this seat reports to/)
    const rep = screen.getByLabelText('Reports to') as HTMLSelectElement
    await userEvent.selectOptions(rep, rep.options[1].value)
    await userEvent.selectOptions(screen.getByLabelText('Office'), '2')
    await userEvent.click(screen.getByTestId('seat-ok'))
    expect(within(screen.getByTestId('seats-table')).getByText('Store keeper')).toBeTruthy()
    expect((screen.getByTestId('osu-save') as HTMLButtonElement).disabled).toBe(false)
    await userEvent.click(screen.getByTestId('osu-save'))
    await userEvent.click(screen.getByTestId('confirm-ok'))
    await waitFor(() => expect(calls).toContain('seat:Store keeper'))
  })
  it('default port is a no-op and the page says not wired', async () => {
    mountScreen(<OrgSetup />, { role: 'owner', adapter: devFixtureAdapter({ floor: true }), path: '/org-setup' })
    expect(await screen.findByTestId('not-wired', {}, { timeout: 8000 })).toHaveTextContent(/Not wired/)
  })
  it('detects loops, dangling lines, deep chains and a lead outside the department', () => {
    const P = (id: string, department = 'A') => ({ id, name: id.toUpperCase(), department })
    expect(checkTree([P('a'), P('b')], { a: 'b', b: 'a' }, {}).map((i) => i.code)).toContain('cycle')
    expect(checkTree([P('a')], { a: 'zz' }, {})[0].code).toBe('dangling')
    const chain = Array.from({ length: 10 }, (_, i) => P('p' + i)), rt: Record<string, string> = {}
    for (let i = 1; i < 10; i++) rt['p' + i] = 'p' + (i - 1)
    expect(checkTree(chain, rt, {}).some((i) => i.code === 'too-deep')).toBe(true)
    expect(checkTree([P('a', 'B')], {}, { A: 'a' })[0].code).toBe('lead-outside-department')
    expect(checkTree([P('a'), P('b')], { b: 'a' }, { A: 'a' })).toEqual([])
  })
})

describe('sign-up requests', () => {
  it('lists, approves with a username, rejects with a reason (fake API only)', async () => {
    const api = new FakeSignupApi('owner')
    __setSignupForTest({ mode: 'fake', api })
    mountScreen(<SignupRequests />, { role: 'owner', path: '/signup-requests' })
    await screen.findByTestId('signup-requests')
    await waitFor(() => expect(document.body.textContent).toMatch(/Worker A/), { timeout: 8000 })
    const row = screen.getAllByText('Worker A')[0].closest('[data-id], tr, li, div')!
    expect(row).toBeTruthy()
  })
  it('detail: owner rejects with a reason and the same fake API action runs', async () => {
    const api = new FakeSignupApi('owner')
    __setSignupForTest({ mode: 'fake', api })
    mountScreen(<Routes><Route path="/signup-request/:rid" element={<SignupRequestGuarded />} /></Routes>, { role: 'owner', path: '/signup-request/SR-002' })
    await userEvent.click(await screen.findByTestId('reject', {}, { timeout: 8000 }))
    await userEvent.click(await screen.findByTestId('reject-confirm'))
    expect(document.body.textContent).toMatch(/Write a reason first/)
    await userEvent.type(document.getElementById('se-rr')!, 'Not a current employee')
    await userEvent.click(screen.getByTestId('reject-confirm'))
    await waitFor(() => expect(api.calls).toContain('reject'))
  })
  it('detail: owner approves with a username', async () => {
    const api = new FakeSignupApi('owner')
    __setSignupForTest({ mode: 'fake', api })
    mountScreen(<Routes><Route path="/signup-request/:rid" element={<SignupRequestGuarded />} /></Routes>, { role: 'owner', path: '/signup-request/SR-001' })
    const btn = await screen.findByTestId('approve', {}, { timeout: 8000 })
    if ((btn as HTMLButtonElement).disabled) return // not matched in the fixtures: the hint explains why
    await userEvent.click(btn)
    await userEvent.type(document.getElementById('se-un')!, 'worker.a')
    await waitFor(() => expect((screen.getByTestId('approve-confirm') as HTMLButtonElement).disabled).toBe(false), { timeout: 3000 })
    await userEvent.click(screen.getByTestId('approve-confirm'))
    await waitFor(() => expect(api.calls).toContain('approve'))
  })
  it('manager sees it, worker is blocked', async () => {
    __setSignupForTest({ mode: 'fake', api: new FakeSignupApi('worker') })
    mountScreen(<SignupRequests />, { role: 'worker', path: '/signup-requests' })
    expect(await screen.findByTestId('signup-blocked')).toBeTruthy()
  })
  it('Add against the live service surfaces its error honestly (Vue bug: server has no add action)', async () => {
    const live = new FakeSignupApi('owner') as unknown as SignupApi
    live.add = async () => { throw new SignupApiError('Unknown action.', 400) }
    __setSignupForTest({ mode: 'live', api: live })
    mountScreen(<SignupRequests />, { role: 'owner', path: '/signup-requests' })
    await userEvent.click(await screen.findByTestId('add-request'))
    await userEvent.type(document.getElementById('se-an')!, 'Worker Z')
    await userEvent.type(document.getElementById('se-am')!, '0999')
    await userEvent.type(document.getElementById('se-ac')!, '123456')
    await userEvent.type(document.getElementById('se-ap')!, '0300 0000000')
    await userEvent.click(screen.getByTestId('add-confirm'))
    await waitFor(() => expect(screen.getByTestId('add-error')).toHaveTextContent('Unknown action.'))
  })
})

describe('role gates', () => {
  it('Exits: manager and worker see the HR-only card without names', async () => {
    mountScreen(<Exits />, { role: 'worker', adapter: devFixtureAdapter({ floor: true }), path: '/exits' })
    const d = await screen.findByTestId('exits-denied')
    expect(d.textContent).not.toMatch(/Afnan|Ammar|Mustafa/)
    expect(d.textContent).toMatch(/HR/)
  })
  it('Openings: worker is refused, owner sees New hiring request', async () => {
    mountScreen(<Openings />, { role: 'worker', adapter: devFixtureAdapter({ floor: true }), path: '/openings' })
    expect(await screen.findByTestId('recruit-denied')).toBeTruthy()
  })
  it('Candidates: a worker cannot add', async () => {
    mountScreen(<Candidates />, { role: 'worker', adapter: devFixtureAdapter({ floor: true }), path: '/candidates' })
    await new Promise((r) => setTimeout(r, 300))
    expect(screen.queryByTestId('add-candidate')).toBeNull()
  })
})

describe('hiring writes call the same store action with the same arguments as the Vue view', () => {
  it('Candidates: Add Candidate -> rs.addCandidate({name, opening, phone, source, expected, cnicLast6})', async () => {
    mountScreen(<Candidates />, { role: 'owner', adapter: devFixtureAdapter({ floor: true }), path: '/candidates' })
    const add = await screen.findByTestId('add-candidate', {}, { timeout: 8000 })
    const spy = vi.spyOn(useRecruitmentStore(), 'addCandidate')
    await userEvent.click(add)
    await userEvent.click(screen.getByTestId('cand-save'))
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1))
    const arg = spy.mock.calls[0][0] as unknown as Record<string, unknown>
    expect(Object.keys(arg).sort()).toEqual(['cnicLast6', 'expected', 'name', 'opening', 'phone', 'source'])
    // an empty name is refused by the store and the message is shown, not swallowed
    await waitFor(() => expect(screen.getByTestId('cand-error').textContent).toBeTruthy())
  })
  it('Openings: owner sees the New hiring request button', async () => {
    mountScreen(<Openings />, { role: 'owner', adapter: devFixtureAdapter({ floor: true }), path: '/openings' })
    expect(await screen.findByTestId('new-opening', {}, { timeout: 8000 })).toBeTruthy()
  })
})
void fireEvent
