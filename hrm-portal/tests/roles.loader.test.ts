// src/lib/kit.ts: the door to the kit. Which files it asks for, and that a login without the flag, a file that does not load and a file that
// never answers all end in "no".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __setSessionForTest } from '@/auth/session'

const w = window as unknown as Record<string, any>
let asked: string[] = []
let answer: 'load' | 'error' | 'never'
let flags: string[]
beforeEach(() => {
  vi.resetModules()
  asked = []
  answer = 'load'
  flags = []
  vi.spyOn(document.head, 'appendChild').mockImplementation(((el: HTMLScriptElement) => {
    asked.push(new URL(el.src).pathname)
    if (el.src.includes('kit-mount')) Object.assign(w, { kitEnabled: (k: string) => !!w.session && flags.includes(k), kitPrepare: vi.fn() })
    if (answer !== 'never') queueMicrotask(() => (answer === 'load' ? el.onload?.({} as Event) : (el.onerror as () => void)?.()))
    return el
  }) as never)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  for (const k of ['session', 'kitEnabled', 'kitPrepare', 'rjlAfterClose']) delete w[k]
})
async function load(signedIn = true) {
  const s = await import('@/auth/session')
  s.__setSessionForTest({ status: signedIn ? 'signedIn' : 'signedOut', uid: 'x', username: signedIn ? 'dev-owner' : '', email: '', name: '', title: '', role: 'owner', rawRole: 'owner', isQa: false, source: 'dev', dev: true } as Parameters<typeof __setSessionForTest>[0])
  return import('@/lib/kit')
}

describe('kitOn', () => {
  it('flag off: only the flag file is read, no session is left for the kit, no role file and no call', async () => {
    const { kitOn, rolesAfterClose } = await load()
    expect(await kitOn('Roles:signup')).toBe(false)
    expect(asked).toEqual(['/js/kit-mount.js'])
    expect(w.session).toBeNull()
    expect(await rolesAfterClose('E1')).toBeNull()
    expect(asked).toHaveLength(1)
  })
  it('flag on: the four files in order, once', async () => {
    flags = ['Roles:signup']
    const { kitOn } = await load()
    expect(await kitOn('Roles:signup')).toBe(true)
    expect(await kitOn('Roles:signup')).toBe(true)
    expect(asked).toEqual(['kit-mount', 'roles-core', 'roles-give', 'roles-page', 'roles-join-leave'].map((f) => `/js/${f}.js`))
    expect(w.session).toMatchObject({ u: 'dev-owner', role: 'owner' })
  })
  it('signed out: nothing is read', async () => {
    const { kitOn } = await load(false)
    expect(await kitOn('Roles:signup')).toBe(false)
    expect(asked).toEqual([])
  })
  it('a file that does not load means no, and it is tried again the next time', async () => {
    flags = ['Roles:signup']
    answer = 'error'
    const { kitOn } = await load()
    expect(await kitOn('Roles:signup')).toBe(false)
    answer = 'load'
    expect(await kitOn('Roles:signup')).toBe(true)
  })
  it('a file that never answers means no after eight seconds', async () => {
    vi.useFakeTimers()
    answer = 'never'
    const { kitOn } = await load()
    const p = kitOn('Roles:signup')
    await vi.advanceTimersByTimeAsync(8000)
    expect(await p).toBe(false)
  })
  it('after a close with the flag on: the text comes back, a failure is silent', async () => {
    flags = ['Roles:leaver']
    const { rolesAfterClose } = await load()
    w.rjlAfterClose = vi.fn(async () => ({ text: 'Roles ended today: Packing Team.' }))
    expect(await rolesAfterClose('E1')).toBe('Roles ended today: Packing Team.')
    w.rjlAfterClose = vi.fn(async () => { throw new Error('x') })
    expect(await rolesAfterClose('E1')).toBeNull()
  })
})
