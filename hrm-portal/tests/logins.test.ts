import { describe, it, expect } from 'vitest'
import { boot, flushPromises } from './helpers'
import { FakeSignupApi } from '@/api/fakeSignup'
import { HttpSignupApi, normalizeLogins, normalizeRequest } from '@/api/signup'
import { readOnlySignup } from '@/api/useSignupApi'

const fake = (role: 'owner' | 'manager' | 'worker') => ({ mode: 'fake' as const, api: new FakeSignupApi(role) })
const flat = (w: { text(): string }) => w.text().replace(/\s+/g, ' ')

describe('Logins section of the Policy Engine', () => {
  it('owner: lives inside the Policy Engine, tabs filter, counts shown', async () => {
    const { wrapper } = await boot({ role: 'owner', path: '/policy', signup: fake('owner') })
    expect(wrapper.find('[data-testid=policy]').exists()).toBe(true)
    expect(wrapper.find('[data-pcard]').exists()).toBe(true) // the other sections are still there
    const sec = wrapper.get('[data-testid=logins]')
    expect(sec.element.closest('[data-testid=policy]')).not.toBeNull()
    expect(sec.findAll('[data-testid=login-row]')).toHaveLength(13)
    await sec.get('[data-tab=signup]').trigger('click')
    expect(sec.findAll('[data-testid=login-row]')).toHaveLength(8)
    await sec.get('[data-tab=builtin]').trigger('click')
    expect(sec.findAll('[data-testid=login-row]')).toHaveLength(5)
    expect(flat(sec)).toContain('Built-in login 5')
  })
  it('there is no Logins item in the People navigation', async () => {
    const { wrapper } = await boot({ role: 'owner', path: '/policy', signup: fake('owner') })
    expect(wrapper.findAll('a.nr, .nr').some((n) => n.text().trim() === 'Logins')).toBe(false)
  })
  it('filters by name, username and source; the empty state clears them', async () => {
    const { wrapper } = await boot({ role: 'owner', path: '/policy', signup: fake('owner') })
    const sec = wrapper.get('[data-testid=logins]')
    await sec.get('input[aria-label=Username]').setValue('kamran')
    expect(sec.findAll('[data-testid=login-row]')).toHaveLength(1)
    expect(sec.get('[data-testid=logins-count]').text()).toBe('1 of 13 logins')
    await sec.get('input[aria-label=Username]').setValue('')
    await sec.get('input[aria-label=Name]').setValue('worker p')
    expect(sec.findAll('[data-testid=login-row]')).toHaveLength(1)
    await sec.get('input[aria-label=Name]').setValue('')
    await sec.get('select[aria-label=Source]').setValue('builtin')
    expect(sec.findAll('[data-testid=login-row]')).toHaveLength(5)
    await sec.get('input[aria-label=Name]').setValue('nobody at all')
    expect(sec.get('[data-testid=logins-empty]').text()).toContain('No logins match.')
    await sec.get('[data-testid=logins-clear]').trigger('click')
    expect(sec.findAll('[data-testid=login-row]')).toHaveLength(13)
  })
  it('No login tab: machine id, and the pre-filled note only where the username is pre-filled', async () => {
    const { wrapper } = await boot({ role: 'owner', path: '/policy', signup: fake('owner') })
    const sec = wrapper.get('[data-testid=logins]')
    await sec.get('[data-tab=none]').trigger('click')
    const rows = sec.findAll('[data-testid=nologin-row]')
    expect(rows).toHaveLength(4)
    expect(flat(sec)).toContain('0510')
    expect(sec.findAll('[data-testid=prefilled-note]')).toHaveLength(1)
    expect(sec.get('[data-testid=prefilled-note]').text()).toBe('Username pre-filled, not a login')
    await sec.get('input[aria-label="Machine ID"]').setValue('9999')
    expect(flat(sec)).toContain('No employees match.')
  })
  it('detail drawer: read only, real fields, no password info, no reset button, no invented Locked status', async () => {
    const { wrapper } = await boot({ role: 'owner', path: '/policy', signup: fake('owner') })
    await wrapper.get('[data-testid=logins]').findAll('[data-testid=login-view]')[0].trigger('click')
    await flushPromises()
    const d = document.querySelector('[data-testid=login-detail]')!
    const t = d.textContent!.replace(/\s+/g, ' ')
    expect(t).toContain('worker.r')
    expect(t).toContain('Sign-up account')
    expect(t).toContain('Active')
    expect(t).toContain('Resets are done by owners in Security')
    expect(t).not.toMatch(/Locked|hash|reset password/i)
    expect(d.querySelectorAll('button')).toHaveLength(0)
  })
  it('manager: the Policy Engine opens but Logins is not there', async () => {
    const { wrapper } = await boot({ role: 'manager', path: '/policy', signup: fake('manager') })
    expect(wrapper.find('[data-testid=policy]').exists()).toBe(true)
    expect(wrapper.find('[data-testid=logins]').exists()).toBe(false)
  })
  it('opens one login from the View in Logins link', async () => {
    const { wrapper } = await boot({ role: 'owner', path: '/policy?login=imran&src=builtin', signup: fake('owner') })
    await flushPromises()
    expect(document.querySelector('[data-testid=login-detail]')!.textContent).toContain('no sign-up request')
    expect(wrapper.exists()).toBe(true)
  })
  it('backend off and a refused call are said plainly', async () => {
    const off = await boot({ role: 'owner', path: '/policy', signup: { mode: 'off', api: null } })
    expect(off.wrapper.get('[data-testid=logins-off]').text()).toContain('not deployed')
    const manager = new FakeSignupApi('manager')
    const bad = await boot({ role: 'owner', path: '/policy', signup: { mode: 'fake', api: manager } })
    expect(bad.wrapper.get('[data-testid=logins-error]').text()).toBe('Only the owner can do that.')
  })
})

describe('Sign-up request: why it is flagged', () => {
  const reason = (w: { find(s: string): { exists(): boolean; text(): string } }) => (w.find('[data-testid=flag-reason]').exists() ? flat(w.find('[data-testid=flag-reason]')) : '')
  it('sign-up account: username, source and created date, with a link into the Policy Engine', async () => {
    const { wrapper } = await boot({ role: 'owner', path: '/signup-request/SR-002', signup: fake('owner') })
    expect(reason(wrapper)).toBe("Already has a login: username 'worker.b' (Sign-up account, created 3 Nov). View in Logins")
    expect(wrapper.get('[data-testid=view-in-logins]').attributes('href')).toBe('/hrm/policy?login=worker.b&src=signup#logins')
    expect(wrapper.get('[data-testid=login-on-file]').text()).toBe('Sign-up account')
  })
  it('built-in login', async () => {
    const { wrapper } = await boot({ role: 'owner', path: '/signup-request/SR-015', signup: fake('owner') })
    expect(reason(wrapper)).toBe("Already has a login: built-in login 'imran'. View in Logins")
    expect(wrapper.get('[data-testid=login-on-file]').text()).toBe('Built-in login')
  })
  it('only a pre-filled username: no flag, the plain note instead', async () => {
    const { wrapper } = await boot({ role: 'owner', path: '/signup-request/SR-016', signup: fake('owner') })
    expect(reason(wrapper)).toBe('')
    expect(flat(wrapper)).not.toContain('Already has a login')
    expect(wrapper.get('[data-testid=prefilled-note]').text()).toBe('A username is pre-filled on the employee record. It is not a login.')
    expect((wrapper.get('[data-testid=approve]').element as HTMLButtonElement).disabled).toBe(false)
  })
  it('nothing special: no reason line, no note; a manager sees the reason without the link', async () => {
    const none = await boot({ role: 'owner', path: '/signup-request/SR-003', signup: fake('owner') })
    expect(reason(none.wrapper)).toBe('')
    expect(none.wrapper.find('[data-testid=prefilled-note]').exists()).toBe(false)
    const mgr = await boot({ role: 'manager', path: '/signup-request/SR-002', signup: fake('manager') })
    expect(reason(mgr.wrapper)).toContain("username 'worker.b'")
    expect(mgr.wrapper.find('[data-testid=view-in-logins]').exists()).toBe(false)
  })
})

describe('Logins API shapes', () => {
  it('the real client posts the logins action and keeps only known fields', async () => {
    let body = ''
    const api = new HttpSignupApi(async () => 'TOK', (async (_u: string, init: RequestInit) => {
      body = String(init.body)
      return new Response(JSON.stringify({ ok: true, logins: [{ source: 'signup', username: 'a.b', name: 'A B', employeeId: 'E1', machineId: '7', department: 'X', role: 'Worker', createdAt: 1, status: 'active', cnic: '4210112345678', phone: '0300' }], noLogin: [{ employeeId: 'E2', name: 'C', machineId: '', department: '', joinDate: '', usernamePrefilled: true, salary: 5 }] }), { status: 200 })
    }) as never)
    const d = await api.logins()
    expect(JSON.parse(body)).toEqual({ action: 'logins' })
    expect(JSON.stringify(d)).not.toMatch(/cnic|phone|salary|4210112345678/)
    expect(d.logins[0].status).toBe('active')
    expect(d.noLogin[0].usernamePrefilled).toBe(true)
  })
  it('normalizeLogins survives junk; normalizeRequest carries the server reason fields', () => {
    expect(normalizeLogins(null)).toEqual({ logins: [], noLogin: [] })
    expect(normalizeLogins({ logins: [1, null, { source: 'weird' }] }).logins).toHaveLength(1)
    const r = normalizeRequest({ id: 'S', status: 'pending', flags: { alreadyHasLogin: true }, matchedEmployees: [{ id: 'E1', name: 'N', hasLogin: true, login: { source: 'signup', username: 'u', createdAt: 5 }, usernamePrefilled: false }, { id: 'E2', name: 'M', hasLogin: false, login: null, usernamePrefilled: true }] })
    expect(r.candidates[0].login).toEqual({ source: 'signup', username: 'u', createdAt: 5 })
    expect(r.candidates[1].usernamePrefilled).toBe(true)
  })
  it('the read-only QA wrapper may read logins', async () => {
    const d = await readOnlySignup(new FakeSignupApi('owner')).logins()
    expect(d.logins.length).toBeGreaterThan(0)
  })
})
