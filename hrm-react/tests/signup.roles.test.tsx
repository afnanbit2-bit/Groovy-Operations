// The Approve dialog offers only the roles netlify/functions/signup-admin.js accepts, Worker by default.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { __setSignupForTest } from '@hrm/api/useSignupApi'
import { FakeSignupApi } from '@hrm/api/fakeSignup'
import { SignupRequestGuarded } from '~/screens/SignupRequest'
import { APPROVE_ROLES, DEFAULT_APPROVE_ROLE } from '~/screens/signup/roles'
import { mountScreen } from './helpers'

afterEach(() => { __setSignupForTest(null); vi.restoreAllMocks() })
const core = createRequire(import.meta.url)(resolve(__dirname, '../../netlify/lib/signup-core.js'))

describe('approve roles = the server list', () => {
  it('equals ROLE_TEMPLATES keys and labels, default worker, no Supervisor or Manager', () => {
    expect(APPROVE_ROLES.map((r) => r.value)).toEqual(Object.keys(core.ROLE_TEMPLATES))
    expect(APPROVE_ROLES.map((r) => r.label)).toEqual(Object.values(core.ROLE_TEMPLATES).map((t) => (t as { label: string }).label))
    expect(DEFAULT_APPROVE_ROLE).toBe(core.DEFAULT_ROLE)
    expect(APPROVE_ROLES.map((r) => r.label)).not.toContain('Supervisor')
    expect(APPROVE_ROLES.map((r) => r.label)).not.toContain('Manager')
  })
  it('the dialog lists exactly those, Worker selected, and approve sends the chosen server key', async () => {
    const api = new FakeSignupApi('owner')
    const spy = vi.spyOn(api, 'approve')
    __setSignupForTest({ mode: 'fake', api })
    mountScreen(<Routes><Route path="/signup-request/:rid" element={<SignupRequestGuarded />} /></Routes>, { role: 'owner', path: '/signup-request/SR-003' })
    const btn = (await screen.findByTestId('approve', {}, { timeout: 8000 })) as HTMLButtonElement
    expect(btn.disabled).toBe(false)
    await userEvent.click(btn)
    const sel = (await screen.findByLabelText('Role')) as HTMLSelectElement
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Worker', 'Viewer', 'Store', 'Packing', 'Fulfilment'])
    expect(sel.value).toBe('worker')
    await userEvent.selectOptions(sel, 'packing')
    await userEvent.type(document.getElementById('se-un')!, 'worker.a')
    await waitFor(() => expect((screen.getByTestId('approve-confirm') as HTMLButtonElement).disabled).toBe(false), { timeout: 3000 })
    await userEvent.click(screen.getByTestId('approve-confirm'))
    await waitFor(() => expect(spy).toHaveBeenCalled())
    expect(spy.mock.calls[0][0]).toMatchObject({ role: 'packing', username: 'worker.a' })
  })
  it('a server refusal of approve is shown in the dialog', async () => {
    const api = new FakeSignupApi('owner')
    const { SignupApiError } = await import('@hrm/api/signup')
    vi.spyOn(api, 'approve').mockRejectedValue(new SignupApiError('That role cannot be given here.', 400))
    __setSignupForTest({ mode: 'fake', api })
    mountScreen(<Routes><Route path="/signup-request/:rid" element={<SignupRequestGuarded />} /></Routes>, { role: 'owner', path: '/signup-request/SR-003' })
    await userEvent.click(await screen.findByTestId('approve', {}, { timeout: 8000 }))
    await userEvent.type(document.getElementById('se-un')!, 'worker.a')
    await waitFor(() => expect((screen.getByTestId('approve-confirm') as HTMLButtonElement).disabled).toBe(false), { timeout: 3000 })
    await userEvent.click(screen.getByTestId('approve-confirm'))
    expect(await screen.findByTestId('approve-error')).toHaveTextContent('That role cannot be given here.')
  })
})
