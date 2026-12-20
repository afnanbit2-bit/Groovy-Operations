// Sign-up admin follow-ups (Dec 2026): the client and netlify/functions/signup-admin.js agree on roles and actions, the username
// check can never hang, the page is owner-only in the portal, and machine IDs compare without leading zeros.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { HttpSignupApi, SIGNUP_ROLES, SIGNUP_ROLE_OPTIONS, CALL_TIMEOUT_MS, normalizeRequest, parseRole, roleLabel, suggestRole } from '@/api/signup'
import { FakeSignupApi } from '@/api/fakeSignup'
import { NAV_ITEMS, findItem, itemAllowed, visibleWorkspaces, itemsFor } from '@/nav'
import ApproveDialog from '@/components/ApproveDialog.vue'
import { boot, flushPromises } from './helpers'

const core = createRequire(import.meta.url)(resolve(__dirname, '../../netlify/lib/signup-core.js'))
const resp = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
afterEach(() => vi.useRealTimers())

describe('roles match the server exactly', () => {
  it('the UI offers exactly the server ROLE_TEMPLATES, in order, with the server labels', () => {
    expect(SIGNUP_ROLES).toEqual(Object.keys(core.ROLE_TEMPLATES))
    expect(SIGNUP_ROLE_OPTIONS.map((o) => o.label)).toEqual(Object.values(core.ROLE_TEMPLATES).map((t) => (t as { label: string }).label))
    expect(SIGNUP_ROLES).toContain(core.DEFAULT_ROLE)
  })
  it('no UI-only role names are left', () => {
    for (const bad of ['Supervisor', 'Manager', 'supervisor', 'manager']) expect(parseRole(bad)).toBe('')
    expect(SIGNUP_ROLE_OPTIONS.map((o) => o.label)).not.toContain('Supervisor')
  })
  it('server value, label and any case all parse to the server value', () => {
    expect(parseRole('fulfillment')).toBe('fulfillment')
    expect(parseRole('Fulfilment')).toBe('fulfillment')
    expect(parseRole(' WORKER ')).toBe('worker')
    expect(parseRole(null)).toBe('')
    expect(normalizeRequest({ id: 'a', role: 'packing' }).role).toBe('packing')
    expect(normalizeRequest({ id: 'a', role: null }).role).toBe('')
    expect(roleLabel('fulfillment')).toBe('Fulfilment')
  })
  it('the suggestion comes from the department and is always a server role', () => {
    expect(suggestRole('Fulfilment')).toBe('fulfillment')
    expect(suggestRole('Packing')).toBe('packing')
    expect(suggestRole('Warehouse Store')).toBe('store')
    expect(suggestRole('Stitching')).toBe('worker')
    expect(suggestRole('')).toBe('worker')
  })
})

describe('add and username-available over the wire', () => {
  const mk = (fn: (url: string, init: RequestInit) => Promise<Response>) => new HttpSignupApi(async () => 't', fn as never)
  it('add posts the four fields and maps the server list-shape reply', async () => {
    let sent: Record<string, unknown> = {}
    const api = mk(async (_u, init) => {
      sent = JSON.parse(String(init.body))
      return resp(200, { ok: true, request: { id: 'r1', name: 'Hand Added', machineId: '7', cnicLast6: '111111', status: 'pending', createdAt: Date.UTC(2026, 11, 18), flags: { matchedEmployeeIds: ['Z1'] }, matchedEmployees: [{ id: 'Z1', name: 'Zero Pad', k40UserId: '007', sendTo: '*******1111' }], role: null, username: null } })
    })
    const r = await api.add({ name: 'Hand Added', machineId: '7', cnicLast6: '111111', mobile: '0300 1111111' })
    expect(sent).toEqual({ action: 'add', name: 'Hand Added', machineId: '7', cnicLast6: '111111', mobile: '0300 1111111' })
    expect(r.status).toBe('Pending')
    expect(r.candidates.map((c) => c.employeeId)).toEqual(['Z1'])
  })
  it('username-available sends {username, id} and reads {available}', async () => {
    let sent: Record<string, unknown> = {}
    const api = (available: unknown) => mk(async (_u, init) => ((sent = JSON.parse(String(init.body))), resp(200, { ok: true, available })))
    expect(await api(true).usernameAvailable('abc.def', 'r1')).toBe(true)
    expect(sent).toEqual({ action: 'username-available', username: 'abc.def', id: 'r1' })
    expect(await api(false).usernameAvailable('abc.def')).toBe(false)
    expect(await api(undefined).usernameAvailable('abc.def')).toBe(false)
  })
  it('a call that never answers is cut off with a message instead of hanging', async () => {
    vi.useFakeTimers()
    const api = mk((_u, init) => new Promise((_res, rej) => init.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))))
    const p = api.usernameAvailable('abc.def').catch((e) => e)
    await vi.advanceTimersByTimeAsync(CALL_TIMEOUT_MS + 10)
    const e = await p
    expect(e).toMatchObject({ kind: 'network', message: 'The server took too long to answer.' })
  })
})

describe('Approve dialog: the availability check never hangs', () => {
  const dlg = (availability: (u: string, id: string) => Promise<boolean>) => {
    document.body.innerHTML = ''
    return mount(ApproveDialog, { props: { name: 'Worker A', requestId: 'r1', suggested: 'worker', availability }, attachTo: document.body })
  }
  const q = (sel: string) => document.querySelector(sel) as HTMLElement
  async function typeName(_w: ReturnType<typeof dlg>, v: string) {
    vi.useFakeTimers()
    const el = q('#se-un') as HTMLInputElement
    el.value = v
    el.dispatchEvent(new Event('input'))
    await flushPromises()
    await vi.advanceTimersByTimeAsync(300)
    vi.useRealTimers()
    await flushPromises()
  }
  it('offers exactly the server roles', () => {
    const w = dlg(async () => true)
    expect([...document.querySelectorAll('#se-arole option')].map((o) => (o as HTMLOptionElement).value)).toEqual(SIGNUP_ROLES)
    expect(document.body.textContent).not.toContain('Supervisor')
    w.unmount()
  })
  it('a failed check shows the reason, keeps Approve off and is not stuck on Checking', async () => {
    const w = dlg(async () => { throw new Error('Could not reach the server.') })
    await typeName(w, 'worker.a')
    expect(q('[data-testid=username-error]').textContent).toContain('Could not check the username: Could not reach the server')
    expect(q('[data-testid=username-ok]').textContent).toBe('')
    expect((q('[data-testid=approve-confirm]') as HTMLButtonElement).disabled).toBe(true)
    w.unmount()
  })
  it('an available name enables Approve', async () => {
    const w = dlg(async () => true)
    await typeName(w, 'worker.a')
    expect(q('[data-testid=username-ok]').textContent).toBe('Username is available.')
    expect((q('[data-testid=approve-confirm]') as HTMLButtonElement).disabled).toBe(false)
    w.unmount()
  })
})

describe('Sign-up Requests is owner only in the portal', () => {
  it('nav: allowed for the owner, hidden from the manager and the worker', () => {
    const it = findItem('signup-requests')!
    expect(it.ownerOnly).toBe(true)
    expect(itemAllowed(it, 'owner')).toBe(true)
    expect(itemAllowed(it, 'manager')).toBe(false)
    expect(itemAllowed(it, 'manager', 99)).toBe(false)
    expect(itemAllowed(it, 'worker')).toBe(false)
    expect(itemsFor('people', 'manager').map((i) => i.id)).not.toContain('signup-requests')
    expect(itemsFor('people', 'owner').map((i) => i.id)).toContain('signup-requests')
    expect(NAV_ITEMS.filter((i) => i.ownerOnly).map((i) => i.id)).toEqual(['signup-requests'])
    expect(visibleWorkspaces('manager').length).toBeGreaterThan(0)
  })
  it('the manager does not see the nav item, and a typed address or deep link goes Home', async () => {
    const api = new FakeSignupApi('manager')
    const signup = { mode: 'fake' as const, api }
    const m = await boot({ role: 'manager', path: '/signup-requests', signup })
    await flushPromises()
    expect(m.router.currentRoute.value.path).toBe('/home')
    expect(m.wrapper.findAll('[data-nav]').map((n) => n.attributes('data-nav'))).not.toContain('signup-requests')
    expect(api.calls).toEqual([])
    await m.router.push('/signup-request/SR-001')
    await flushPromises()
    expect(m.router.currentRoute.value.path).toBe('/home')
    expect(api.calls).toEqual([])
  })
  it('the owner sees the item and the list', async () => {
    const signup = { mode: 'fake' as const, api: new FakeSignupApi('owner') }
    const o = await boot({ role: 'owner', path: '/signup-requests', signup })
    await flushPromises()
    await flushPromises()
    expect(o.router.currentRoute.value.path).toBe('/signup-requests')
    expect(o.wrapper.findAll('[data-nav]').map((n) => n.attributes('data-nav'))).toContain('signup-requests')
    expect(document.body.textContent).toContain('Worker A')
  })
  it('the fake API is owner only for list, add and the username check, like the server', async () => {
    for (const role of ['manager', 'worker'] as const) {
      const api = new FakeSignupApi(role)
      await expect(api.list()).rejects.toMatchObject({ kind: 'forbidden' })
      await expect(api.add({ name: 'x y', machineId: '7', cnicLast6: '111111', mobile: '0300' })).rejects.toMatchObject({ kind: 'forbidden' })
      await expect(api.usernameAvailable('abc.def')).rejects.toMatchObject({ kind: 'forbidden' })
    }
  })
})

describe('machine IDs compare without leading zeros', () => {
  it('the fake matches 412 to the record stored as 0412', async () => {
    const api = new FakeSignupApi('owner')
    const r = await api.add({ name: 'Worker A', machineId: '457', cnicLast6: '318842', mobile: '0302 3000002' })
    expect(r.candidates.map((c) => c.employeeId)).toEqual(['EMP-0233'])
    expect(r.pick).toBe(0) // the one exact machine + CNIC fit
  })
})
