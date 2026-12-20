// Regression: the sign-up detail screen went black for a request the real server returned (flags an object, no `candidates`, null
// username). The client must map the server view, and the screen must show a message instead of a blank page if a render fails.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { HttpSignupApi, normalizeRequest } from '@/api/signup'
import { boot, flushPromises } from './helpers'

const SERVER_VIEW = { id: 'abc123', name: 'Dummy Account', machineId: '78', cnicLast6: '123456', status: 'pending', createdAt: Date.UTC(2026, 11, 18, 9), flags: {}, employeeId: null, employeeName: null, username: null, role: null, decidedBy: null, decidedAt: null, rejectReason: null, expiresAt: null, used: false, usedAt: null, locked: false, expired: false, matchedEmployees: [], sendTo: '' }
const okApi = (requests: unknown[]) => new HttpSignupApi(async () => 't', (async () => new Response(JSON.stringify({ ok: true, requests }), { status: 200 })) as never)
async function settle() {
  for (let i = 0; i < 6; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
let errors: string[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
  vi.spyOn(console, 'warn').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
})
afterEach(() => vi.restoreAllMocks())

describe('server view is mapped to the screen shape', () => {
  it('a bare request: arrays present, status capitalised, no username, date as dd-mm-yyyy', () => {
    const r = normalizeRequest(SERVER_VIEW)
    expect(r.candidates).toEqual([])
    expect(r.flags).toEqual([])
    expect(r.status).toBe('Pending')
    expect(r.username).toBe('')
    expect(r.requested).toBe('18-12-2026')
    expect(r.pick).toBe(-1)
  })
  it('flags object and matched employees become flags and candidates', () => {
    const r = normalizeRequest({ ...SERVER_VIEW, flags: { ambiguous: true, nameDiffers: true }, matchedEmployees: [{ id: 'e1', name: 'A', k40UserId: '78', sendTo: '*******4567' }, { id: 'e2', name: 'B', k40UserId: '78', sendTo: '' }] })
    expect(r.flags).toEqual(['Ambiguous match', 'Name differs'])
    expect(r.candidates.map((c) => c.employeeId)).toEqual(['e1', 'e2'])
  })
  it('garbage never throws', () => {
    for (const x of [null, undefined, 5, 'x', [], { flags: 7, candidates: 'x', status: 9 }]) {
      const r = normalizeRequest(x)
      expect(Array.isArray(r.candidates) && Array.isArray(r.flags)).toBe(true)
    }
  })
})

describe('detail screen with a server-shaped request', () => {
  for (const role of ['owner', 'manager'] as const) {
    it(`${role}: list and detail render, no black screen, no console errors`, async () => {
      const signup = { mode: 'live' as const, api: okApi([SERVER_VIEW]) }
      await boot({ role, path: '/signup-requests', signup })
      await settle()
      expect(document.querySelector('[data-testid="signup-requests"]')?.textContent).toContain('Dummy Account')
      await boot({ role, path: '/signup-request/abc123', signup })
      await settle()
      const t = document.querySelector('[data-testid="signup-request"]')?.textContent || ''
      expect(t).toContain('Dummy Account')
      expect(t).toContain('Request details')
      expect(document.querySelector('[data-testid="render-error"]')).toBeNull()
      expect(errors).toEqual([])
    })
  }
  it('a render failure shows a message, not a blank page', async () => {
    const bad = okApi([SERVER_VIEW])
    const real = bad.list.bind(bad)
    bad.list = async () => {
      const l = await real()
      Object.defineProperty(l[0], 'flags', { get() { throw new Error('boom') } })
      return l
    }
    await boot({ role: 'owner', path: '/signup-request/abc123', signup: { mode: 'live', api: bad } })
    await settle()
    expect(document.querySelector('[data-testid="render-error"]')).not.toBeNull()
  })
})
