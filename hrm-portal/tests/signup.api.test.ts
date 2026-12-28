import { describe, it, expect } from 'vitest'
import { HttpSignupApi, SignupApiError, CODE_RE, SIGNUP_ENDPOINT } from '@/api/signup'
import { FakeSignupApi, makeCode } from '@/api/fakeSignup'
import { signupMode } from '@/config/flags'

const resp = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('feature flag', () => {
  it('defaults ON; off only for an explicit off value; fake only on a dev host', () => {
    expect(signupMode({ devAllowed: false, env: undefined })).toBe('live')
    expect(signupMode({ devAllowed: false, env: 'live' })).toBe('live')
    expect(signupMode({ devAllowed: false, env: 'off' })).toBe('off')
    expect(signupMode({ devAllowed: false, env: '0' })).toBe('off')
    expect(signupMode({ devAllowed: false, search: '?devsignup=fake' })).toBe('live')
    expect(signupMode({ devAllowed: true, search: '?devsignup=fake' })).toBe('fake')
    expect(signupMode({ devAllowed: true, search: '', stored: 'fake' })).toBe('fake')
    expect(signupMode({ devAllowed: true, search: '' })).toBe('live')
  })
})

describe('HttpSignupApi (the real client)', () => {
  it('POSTs the action with the bearer ID token to the documented endpoint', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const api = new HttpSignupApi(async () => 'TOK', (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return resp(200, { request: { id: 'SR-1' } })
    }) as never)
    await api.reject({ id: 'SR-1', reason: 'no' })
    expect(calls[0].url).toBe(SIGNUP_ENDPOINT)
    expect(calls[0].init.method).toBe('POST')
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer TOK')
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ action: 'reject', requestId: 'SR-1', id: 'SR-1', reason: 'no' })
  })
  it('add POSTs action "add" with the four typed fields and maps the server reply {request}', async () => {
    const calls: Array<{ init: RequestInit }> = []
    const view = { id: 'abc', name: 'Sara Khan', machineId: '7', cnicLast6: '345678', status: 'pending', createdAt: Date.UTC(2026, 11, 28), flags: {}, matchedEmployees: [] }
    const api = new HttpSignupApi(async () => 'TOK', (async (_u: string, init: RequestInit) => { calls.push({ init }); return resp(200, { ok: true, request: view }) }) as never)
    const r = await api.add({ name: 'Sara Khan', machineId: '7', cnicLast6: '345678', mobile: '03001234567' })
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ action: 'add', name: 'Sara Khan', machineId: '7', cnicLast6: '345678', mobile: '03001234567' })
    expect(r).toMatchObject({ id: 'abc', name: 'Sara Khan', status: 'Pending' })
  })
  it('no token: nothing is sent', async () => {
    let sent = false
    const api = new HttpSignupApi(async () => null, (async () => { sent = true; return resp(200, {}) }) as never)
    await expect(api.list()).rejects.toMatchObject({ kind: 'forbidden' })
    expect(sent).toBe(false)
  })
  it('404 means not deployed; 403 means owner only; other errors carry the server message', async () => {
    const mk = (r: Response) => new HttpSignupApi(async () => 't', (async () => r) as never)
    await expect(mk(resp(404, {})).list()).rejects.toMatchObject({ kind: 'not-deployed' })
    await expect(mk(resp(403, {})).approve({ id: 'a', employeeId: 'e', role: 'Worker', username: 'abc' })).rejects.toMatchObject({ kind: 'forbidden' })
    await expect(mk(resp(409, { error: 'That username is not available.' })).regenerate({ id: 'a' })).rejects.toThrow('That username is not available.')
    const net = new HttpSignupApi(async () => 't', (async () => { throw new Error('x') }) as never)
    await expect(net.list()).rejects.toMatchObject({ kind: 'network' })
  })
})

describe('FakeSignupApi behaves like the server must', () => {
  it('codes are HR-dddd-cc with the no-look-alike alphabet, never 0 1 O I L', () => {
    for (let i = 0; i < 500; i++) {
      const c = makeCode()
      expect(c).toMatch(CODE_RE)
      expect(c).toMatch(/^HR-[2-9]{4}-[2-9A-HJKMNP-Z]{2}$/)
    }
  })
  it('only the owner can approve, reject or regenerate', async () => {
    for (const role of ['manager', 'worker'] as const) {
      const api = new FakeSignupApi(role)
      await expect(api.approve({ id: 'SR-004', employeeId: 'EMP-0235', role: 'Manager', username: 'worker.e' })).rejects.toMatchObject({ kind: 'forbidden' })
      await expect(api.reject({ id: 'SR-004', reason: 'x' })).rejects.toBeInstanceOf(SignupApiError)
      await expect(api.regenerate({ id: 'SR-005' })).rejects.toBeInstanceOf(SignupApiError)
    }
    await expect(new FakeSignupApi('worker').list()).rejects.toBeInstanceOf(SignupApiError)
  })
  it('owner approval returns the code once, the number ON FILE, and refuses a taken username or a login that exists', async () => {
    const api = new FakeSignupApi('owner')
    await expect(api.approve({ id: 'SR-004', employeeId: 'EMP-0235', role: 'Manager', username: 'Ammar' })).rejects.toThrow(/not available/)
    await expect(api.approve({ id: 'SR-002', employeeId: 'EMP-0232', role: 'Worker', username: 'worker.b' })).rejects.toThrow(/already has an account/)
    const r = await api.approve({ id: 'SR-004', employeeId: 'EMP-0235', role: 'Manager', username: 'worker.e' })
    expect(r.code).toMatch(CODE_RE)
    expect(r.numberOnFile).toBe('0304 5000004')
    expect(r.request.status).toBe('Approved')
    expect((await api.list()).find((x) => x.id === 'SR-004')).not.toHaveProperty('code')
    await expect(api.approve({ id: 'SR-004', employeeId: 'EMP-0235', role: 'Manager', username: 'worker.e2' })).rejects.toThrow(/pending/)
  })
  it('regenerate issues a new code and resets the lock', async () => {
    const api = new FakeSignupApi('owner')
    const r = await api.regenerate({ id: 'SR-014' })
    expect(r.request.wrongTries).toBe(0)
    expect(r.code).toMatch(CODE_RE)
  })
})
