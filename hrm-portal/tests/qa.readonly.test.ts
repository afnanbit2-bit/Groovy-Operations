// The QA test account (claude@groovy.op, role 'qa') sees every portal page and can change NOTHING. Three layers hold that, and each is
// proved here on its own: (1) the read-only adapter wrapper, (2) ScopedStore's own write methods, (3) the feature switches (always off for
// QA, whatever VITE_*_WRITE says). Then every write entry point in every store is driven as QA and the in-memory "Firestore" must see no
// write, and no network call may leave (fetch is a spy). Everything runs on the in-memory adapter: nothing here touches production data.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { FakeAdapter } from '@/data/fakeAdapter'
import { readOnlyAdapter, ReadOnlyError, READ_ONLY_TEXT } from '@/data/readOnly'
import { ScopedStore } from '@/data/scope'
import { gateAdapter } from '@/data/gate'
import { isDenied, type Actor, type DataAdapter } from '@/data/types'
import { featureOn, FEATURE_ENV, WRITE_FEATURES, type FeatureKey } from '@/config/flags'
import { __setSessionForTest } from '@/auth/session'
import { __setAdapterForTest, useStore } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import { changePassword } from '@/auth/password'
import { uploadPhoto } from '@/api/cloudinary'
import { readOnlySignup } from '@/api/useSignupApi'
import { FakeSignupApi } from '@/api/fakeSignup'
import { resolveIdentity } from '@/auth/session'
import { itemAllowed, NAV_ITEMS } from '@/nav'

const WRITE_OPS = ['set', 'add', 'update', 'remove', 'transact']
const writesOf = (f: FakeAdapter) => f.calls.filter((c) => WRITE_OPS.includes(c.op))
const qa: Actor = { role: 'owner', uid: 'qa-uid', username: 'claude', empId: null, email: 'claude@groovy.op', readOnly: true }
const owner: Actor = { role: 'owner', uid: 'u9', username: 'afnan', empId: null }
const seed = () => ({ employees: { 'EMP-1': { name: 'Sara', username: 'sara', paygrade: 'P3' } }, hrm_policies: { main: { shiftTemplates: {} } }, announcement_reads: {}, hrm_notifications: { n1: { forUser: 'claude', readBy: [] } } })

describe('identity: role qa is an owner-shaped viewer that is flagged read-only', () => {
  it('claims or the table: qa maps to the owner navigation and isQa', () => {
    for (const c of [{ role: 'qa' }, null]) {
      const r = resolveIdentity('claude@groovy.op', c)
      expect(r.rawRole).toBe('qa')
      expect(r.role).toBe('owner')
      expect(r.isQa).toBe(true)
    }
    expect(resolveIdentity('afnan@groovy.op', null).isQa).toBe(false)
  })
  it('every screen is in the QA navigation, payroll, employees, recruitment and reports included', () => {
    for (const it of NAV_ITEMS.filter((i) => !i.flag)) expect(itemAllowed(it, 'owner', it.managerMinGrade ? 99 : null), it.id).toBe(true)
    // piece-rates carries the pieceRates switch (default OFF): in the nav list but hidden until VITE_PIECE_RATES is on
    expect(itemAllowed(NAV_ITEMS.find((i) => i.id === 'piece-rates')!, 'owner')).toBe(false)
    for (const id of ['payroll', 'employees', 'openings', 'candidates', 'reports', 'loans', 'piece-rates', 'policy']) expect(NAV_ITEMS.some((i) => i.id === id), id).toBe(true)
  })
})

describe('layer 1: the read-only adapter refuses before the inner adapter is touched', () => {
  it('reads pass through; set, add, update, remove and transact refuse with a plain message and the inner adapter sees nothing', async () => {
    const inner = new FakeAdapter(seed())
    const ro = readOnlyAdapter(inner)
    expect(await ro.get('employees', 'EMP-1')).toMatchObject({ name: 'Sara' })
    expect((await ro.query('employees', [], { broad: true })).length).toBe(1)
    const before = inner.calls.length
    const tries: Array<() => Promise<unknown>> = [
      () => ro.set('employees', 'EMP-1', { a: 1 }, { merge: true }),
      () => ro.add('employees', { a: 1 }),
      () => ro.update('employees', 'EMP-1', { a: 1 }),
      () => ro.remove('loan_requests', 'EMP-1'),
      () => ro.transact(async (tx) => tx.set('employees', 'x', {})),
    ]
    for (const t of tries) {
      const e = (await t().catch((x) => x)) as Error
      expect(e).toBeInstanceOf(ReadOnlyError)
      expect(isDenied(e)).toBe(true)
      expect(String(e.message)).toContain(READ_ONLY_TEXT)
    }
    expect(inner.calls.length).toBe(before)
    expect(writesOf(inner)).toEqual([])
  })
  it('a transaction body never runs', async () => {
    const inner = new FakeAdapter(seed())
    const body = vi.fn(async () => 1)
    await expect(readOnlyAdapter(inner).transact(body)).rejects.toBeInstanceOf(ReadOnlyError)
    expect(body).not.toHaveBeenCalled()
  })
  it('covers every method the DataAdapter interface has: a new method must be added to the wrapper', () => {
    const wrapped = Object.keys(Object.getOwnPropertyDescriptors(readOnlyAdapter(new FakeAdapter()))).sort()
    expect(wrapped).toEqual(['add', 'get', 'kind', 'query', 'remove', 'set', 'transact', 'update'])
  })
})

describe('layer 2: ScopedStore refuses every write method for a read-only actor, on the first line', () => {
  const READS = ['list', 'getOwn', 'get', 'listRange', 'listRaw', 'getRaw', 'planList', 'resolveEmpId', 'resolveEmpIds']
  const proto = Object.getOwnPropertyNames(ScopedStore.prototype).filter((n) => n !== 'constructor')
  const WRITES = proto.filter((n) => !READS.includes(n) && !['isStaff', 'refuseIfReadOnly', 'plan', 'planQuery'].includes(n))
  it('the write entry points are exactly the known set (a new method forces a decision here)', () => {
    expect(WRITES.sort()).toEqual(['addStaff', 'createDoc', 'createOwnDoc', 'createOwnNoticeOnce', 'deleteOwnDoc', 'saveOwn', 'setOwnById', 'setStaff', 'transactStaff', 'updateSelf', 'updateStaff'])
  })
  it.each(['saveOwn', 'createDoc', 'createOwnDoc', 'createOwnNoticeOnce', 'deleteOwnDoc', 'setStaff', 'updateStaff', 'addStaff', 'updateSelf', 'setOwnById', 'transactStaff'])('%s refuses before the adapter is called, even with perfectly valid arguments', async (m) => {
    const f = new FakeAdapter(seed())
    const s = new ScopedStore(f, qa) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
    const args: Record<string, unknown[]> = {
      saveOwn: ['User Profile', { about: 'x' }],
      createDoc: ['Announcement', { title: 'x' }],
      createOwnDoc: ['Loan Request', { id: 'req-EMP-1', employeeId: 'EMP-1' }],
      createOwnNoticeOnce: ['EMP-1_missedout_2026-12-17', { type: 'missed_punch_out' }],
      deleteOwnDoc: ['Loan Request'],
      setStaff: ['Announcement', 'a1', { title: 'x' }],
      updateStaff: ['Policy', 'main', { shiftTemplates: {} }],
      addStaff: ['Policy Change Log', () => ({ a: 1 })],
      updateSelf: ['Notification', 'n1', { readBy: ['claude'] }],
      setOwnById: ['Announcement Read', 'a1_claude', { announcementId: 'a1', username: 'claude', readAt: 1 }],
      transactStaff: [async () => 1],
    }
    await expect(s[m](...args[m])).rejects.toBeInstanceOf(ReadOnlyError)
    expect(f.calls).toEqual([])
  })
  it('the same call by a normal owner DOES reach the adapter (so the checks above can detect a write)', async () => {
    const f = new FakeAdapter(seed())
    await new ScopedStore(f, owner).setStaff('Announcement', 'a1', { title: 'x' }).catch(() => {})
    await new ScopedStore(f, owner).updateStaff('Policy', 'main', { shiftTemplates: {} }).catch(() => {})
    expect(writesOf(f).length).toBeGreaterThan(0)
  })
  it('reads still work for the read-only actor', async () => {
    const f = new FakeAdapter(seed())
    const rows = await new ScopedStore(f, qa).list('Employee')
    expect(rows.length).toBe(1)
  })
})

describe('layer 3: the write switches are off for QA in every build', () => {
  it('every *_WRITE key is off with every environment variable set to live, and in the simulation', () => {
    const allLive = Object.fromEntries(Object.values(FEATURE_ENV).map((v) => [v, 'live']))
    for (const k of WRITE_FEATURES) {
      expect(featureOn(k, { dev: false, env: allLive, readOnly: true }), k).toBe(false)
      expect(featureOn(k, { dev: true, readOnly: true }), k).toBe(false)
      expect(featureOn(k, { dev: false, env: allLive }), k + ' still works for everyone else').toBe(true)
    }
  })
  it('WRITE_FEATURES lists every key that ends in Write', () => {
    const all = Object.keys(FEATURE_ENV) as FeatureKey[]
    expect(WRITE_FEATURES.slice().sort()).toEqual(all.filter((k) => /Write$/.test(k)).sort())
  })
  it('the other switches (reads of announcements, kiosk, self service) are not turned off by it', () => {
    for (const k of ['selfService', 'kiosk', 'announcements'] as FeatureKey[]) expect(featureOn(k, { dev: true, readOnly: true })).toBe(true)
  })
  it('the real-adapter gate (for a flag that is on) does not let a write through either: layer 1 sits above it', async () => {
    const inner = new FakeAdapter(seed())
    const stack: DataAdapter = readOnlyAdapter(gateAdapter(inner, () => 'owner', () => true))
    await expect(stack.set('employees', 'EMP-1', {}, { merge: true })).rejects.toBeInstanceOf(ReadOnlyError)
    expect(inner.calls).toEqual([])
  })
})

describe('every write entry point in every store, driven as QA', () => {
  let fetchSpy: ReturnType<typeof vi.fn>
  const realFetch = globalThis.fetch
  beforeEach(() => {
    setActivePinia(createPinia())
    fetchSpy = vi.fn(async () => new Response('{}', { status: 200 }))
    globalThis.fetch = fetchSpy as unknown as typeof fetch
  })
  afterEach(() => {
    globalThis.fetch = realFetch
    __setAdapterForTest(null)
  })

  const mods = import.meta.glob('../src/stores/*.ts', { eager: true }) as Record<string, Record<string, unknown>>
  const stores = Object.entries(mods).flatMap(([file, m]) => Object.entries(m).filter(([k, v]) => /^use[A-Z]/.test(k) && typeof v === 'function' && (v as { $id?: string }).$id).map(([k, v]) => ({ file, k, use: v as () => Record<string, unknown> })))

  it('finds the stores (a sweep that finds nothing proves nothing)', () => {
    expect(stores.length).toBeGreaterThanOrEqual(20)
  })

  const ARGS: unknown[][] = [[], ['x'], ['x', 'y'], [{}], [{ id: 'x', amount: 1, reason: 'x', note: 'x', date: '2026-12-18' }], ['x', { a: 1 }, 'z'], [[]]]

  for (const mode of ['simulation', 'real-shaped (fake adapter standing in for Firestore)'] as const) {
    it(`${mode}: no store method can write or reach the network`, async () => {
      const dev = mode === 'simulation'
      const inner = devFixtureAdapter({ hierarchy: true, floor: true, holidays: true, p6: true })
      __setAdapterForTest(inner)
      __setSessionForTest({ status: 'signedIn', uid: 'qa-uid', username: dev ? 'dev-qa' : 'claude', email: 'claude@groovy.op', name: 'QA', role: 'owner', rawRole: 'qa', isQa: true, source: dev ? 'dev' : 'claims', dev })
      // the store the stores use really is wrapped
      const ss = useStore().value
      expect(ss.actor.readOnly).toBe(true)
      let called = 0
      for (const { use } of stores) {
        const st = use()
        for (const [name, fn] of Object.entries(st)) {
          if (typeof fn !== 'function' || /^\$|^_/.test(name)) continue
          for (const a of ARGS) {
            called++
            try {
              await Promise.race([Promise.resolve((fn as (...x: unknown[]) => unknown)(...a)), new Promise((r) => setTimeout(r, 40))])
            } catch {
              /* a refusal or a validation error is the expected outcome */
            }
          }
        }
      }
      expect(called).toBeGreaterThan(300)
      await new Promise((r) => setTimeout(r, 30))
      expect(writesOf(inner as FakeAdapter), 'a write reached the adapter').toEqual([])
      const wrote = fetchSpy.mock.calls.filter(([, init]) => init && (init as RequestInit).method && (init as RequestInit).method !== 'GET')
      expect(wrote, 'a non-GET network call left the browser').toEqual([])
    }, 60000)
  }

  it('the same sweep as a normal owner DOES write (so the sweep can see a write)', async () => {
    const inner = devFixtureAdapter({ hierarchy: true, floor: true, holidays: true, p6: true })
    __setAdapterForTest(inner)
    __setSessionForTest({ status: 'signedIn', uid: 'dev-owner', username: 'dev-owner', email: 'o@localhost', name: 'Owner', role: 'owner', rawRole: 'owner', isQa: false, source: 'dev', dev: true })
    const s = useStore().value
    await s.setStaff('Announcement', 'a-probe', { title: 'probe' })
    expect(writesOf(inner as FakeAdapter).length).toBe(1)
  })
})

describe('the other write paths: password, photo upload, sign-up service', () => {
  it('changePassword refuses first, with no Firebase call', async () => {
    const deps = { getUser: vi.fn(() => ({}) as never), reauth: vi.fn(async () => {}), update: vi.fn(async () => {}) }
    const msg = await changePassword({ current: 'aaaaaaaaaaaa', next: 'bbbbbbbbbbbbbbbb', confirm: 'bbbbbbbbbbbbbbbb', email: 'claude@groovy.op', username: 'claude', name: 'QA', readOnly: true }, deps)
    expect(msg).toBe(READ_ONLY_TEXT)
    expect(deps.getUser).not.toHaveBeenCalled()
    expect(deps.reauth).not.toHaveBeenCalled()
    expect(deps.update).not.toHaveBeenCalled()
  })
  it('uploadPhoto refuses for QA before any request', async () => {
    const spy = vi.fn()
    const realFetch = globalThis.fetch
    globalThis.fetch = spy as unknown as typeof fetch
    __setSessionForTest({ status: 'signedIn', uid: 'q', username: 'claude', role: 'owner', rawRole: 'qa', isQa: true })
    await expect(uploadPhoto(new File(['x'], 'x.png'))).rejects.toBeInstanceOf(ReadOnlyError)
    expect(spy).not.toHaveBeenCalled()
    globalThis.fetch = realFetch
  })
  it('the sign-up service: list and a username check pass, add, approve, reject and regenerate refuse before the API is called', async () => {
    const api = new FakeSignupApi('owner')
    const spies = { add: vi.spyOn(api, 'add'), approve: vi.spyOn(api, 'approve'), reject: vi.spyOn(api, 'reject'), regenerate: vi.spyOn(api, 'regenerate'), list: vi.spyOn(api, 'list') }
    const ro = readOnlySignup(api)
    await ro.list()
    expect(spies.list).toHaveBeenCalledTimes(1)
    await expect(ro.add({} as never)).rejects.toMatchObject({ kind: 'forbidden' })
    await expect(ro.approve({} as never)).rejects.toMatchObject({ kind: 'forbidden' })
    await expect(ro.reject({} as never)).rejects.toMatchObject({ kind: 'forbidden' })
    await expect(ro.regenerate({} as never)).rejects.toMatchObject({ kind: 'forbidden' })
    expect(spies.add).not.toHaveBeenCalled()
    expect(spies.approve).not.toHaveBeenCalled()
    expect(spies.reject).not.toHaveBeenCalled()
    expect(spies.regenerate).not.toHaveBeenCalled()
  })
})
