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

const WRITE_OPS = ['set', 'add', 'update', 'transact']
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
  it('reads pass through; set, add and update refuse with a plain message and the inner adapter sees nothing', async () => {
    const inner = new FakeAdapter(seed())
    const ro = readOnlyAdapter(inner)
    expect(await ro.get('employees', 'EMP-1')).toMatchObject({ name: 'Sara' })
    expect((await ro.query('employees', [], { broad: true })).length).toBe(1)
    const before = inner.calls.length
    const tries: Array<() => Promise<unknown>> = [
      () => ro.set('employees', 'EMP-1', { a: 1 }, { merge: true }),
      () => ro.add('employees', { a: 1 }),
      () => ro.update('employees', 'EMP-1', { a: 1 }),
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
  // The ONE exception (1 Jan 2027): a transaction that updates one employees record (detail keys) and creates the activity row whose id it carries as qaEditLog.
  const LOG = 'qa-test-log-0001'
  const okBody = async (tx: import('@/data/types').Tx) => {
    await tx.get('employees', 'EMP-1')
    tx.update('employees', 'EMP-1', { designation: 'Lead', basicSalary: 1, updatedAt: 1, qaEditLog: LOG })
    tx.set('activity', LOG, { u: 'claude', action: 'Employee details changed', detail: 'x' })
  }
  it('the logged employee edit passes: one employees update and its activity row reach the inner adapter', async () => {
    const inner = new FakeAdapter(seed())
    await readOnlyAdapter(inner).transact(okBody)
    expect(await inner.get('employees', 'EMP-1')).toMatchObject({ designation: 'Lead', qaEditLog: LOG })
    expect(await inner.get('activity', LOG)).toMatchObject({ u: 'claude' })
  })
  it.each([
    ['an employees update with no log pointer', async (tx: import('@/data/types').Tx) => tx.update('employees', 'EMP-1', { designation: 'x' })],
    ['an employees update and no activity row', async (tx: import('@/data/types').Tx) => tx.update('employees', 'EMP-1', { designation: 'x', qaEditLog: LOG })],
    ['an activity row whose id is not the pointer', async (tx: import('@/data/types').Tx) => { tx.update('employees', 'EMP-1', { designation: 'x', qaEditLog: LOG }); tx.set('activity', 'qa-other-log-01', { u: 'claude' }) }],
    ['an activity row written as someone else', async (tx: import('@/data/types').Tx) => { tx.update('employees', 'EMP-1', { designation: 'x', qaEditLog: LOG }); tx.set('activity', LOG, { u: 'afnan' }) }],
    ['a short log id', async (tx: import('@/data/types').Tx) => { tx.update('employees', 'EMP-1', { designation: 'x', qaEditLog: 'abc' }); tx.set('activity', 'abc', { u: 'claude' }) }],
    ['a set (create) on employees', async (tx: import('@/data/types').Tx) => { tx.set('employees', 'EMP-9', { name: 'x', qaEditLog: LOG }); tx.set('activity', LOG, { u: 'claude' }) }],
    ['a key the rules keep from it (status)', async (tx: import('@/data/types').Tx) => { tx.update('employees', 'EMP-1', { status: 'inactive', qaEditLog: LOG }); tx.set('activity', LOG, { u: 'claude' }) }],
    ['an owner-only key (cutMasterAlias)', async (tx: import('@/data/types').Tx) => { tx.update('employees', 'EMP-1', { cutMasterAlias: 'x', qaEditLog: LOG }); tx.set('activity', LOG, { u: 'claude' }) }],
    ['a second record in the same transaction', async (tx: import('@/data/types').Tx) => { await okBody(tx); tx.update('payslips', 'p1', { status: 'paid' }) }],
    ['another collection with the employee edit', async (tx: import('@/data/types').Tx) => { tx.update('loans', 'l1', { qaEditLog: LOG }); tx.set('activity', LOG, { u: 'claude' }) }],
  ])('refused: %s; nothing is written', async (_n, body) => {
    const inner = new FakeAdapter(seed())
    const e = (await readOnlyAdapter(inner).transact(body).catch((x) => x)) as Error
    expect(e).toBeInstanceOf(ReadOnlyError)
    expect(isDenied(e)).toBe(true)
    expect(await inner.get('employees', 'EMP-1')).toEqual({ id: 'EMP-1', name: 'Sara', username: 'sara', paygrade: 'P3' })
    expect(await inner.get('activity', LOG)).toBeNull()
  })
  it('set, add and update outside a transaction stay refused for employees and activity', async () => {
    const inner = new FakeAdapter(seed())
    const ro = readOnlyAdapter(inner)
    for (const t of [() => ro.update('employees', 'EMP-1', { designation: 'x', qaEditLog: LOG }), () => ro.set('activity', LOG, { u: 'claude' }, { merge: false }), () => ro.add('activity', { u: 'claude' })])
      expect(await t().catch((x) => x)).toBeInstanceOf(ReadOnlyError)
    expect(writesOf(inner)).toEqual([])
  })
  it('covers every method the DataAdapter interface has: a new method must be added to the wrapper', () => {
    const wrapped = Object.keys(Object.getOwnPropertyDescriptors(readOnlyAdapter(new FakeAdapter()))).sort()
    expect(wrapped).toEqual(['add', 'get', 'kind', 'query', 'set', 'transact', 'update'])
  })
})

describe('layer 2: ScopedStore refuses every write method for a read-only actor, on the first line', () => {
  const READS = ['list', 'getOwn', 'get', 'listRange', 'listRaw', 'getRaw', 'planList', 'resolveEmpId', 'resolveEmpIds']
  const proto = Object.getOwnPropertyNames(ScopedStore.prototype).filter((n) => n !== 'constructor')
  const WRITES = proto.filter((n) => !READS.includes(n) && !['isStaff', 'refuseIfReadOnly', 'plan', 'planQuery'].includes(n))
  it('the write entry points are exactly the known set (a new method forces a decision here)', () => {
    expect(WRITES.sort()).toEqual(['addStaff', 'createDoc', 'createOwnDoc', 'createOwnNoticeOnce', 'qaUpdateEmployee', 'saveOwn', 'setOwnById', 'setStaff', 'transactStaff', 'updateSelf', 'updateStaff'])
  })
  it.each(['saveOwn', 'createDoc', 'createOwnDoc', 'createOwnNoticeOnce', 'setStaff', 'updateStaff', 'addStaff', 'updateSelf', 'setOwnById', 'transactStaff'])('%s refuses before the adapter is called, even with perfectly valid arguments', async (m) => {
    const f = new FakeAdapter(seed())
    const s = new ScopedStore(f, qa) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
    const args: Record<string, unknown[]> = {
      saveOwn: ['User Profile', { about: 'x' }],
      createDoc: ['Announcement', { title: 'x' }],
      createOwnDoc: ['Loan Request', { employeeId: 'EMP-1', requestedAt: 1 }],
      createOwnNoticeOnce: ['EMP-1_missedout_2026-12-17', { type: 'missed_punch_out' }],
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

describe('the one write the test account has: a logged employee edit (1 Jan 2027)', () => {
  const emp = () => ({ employees: { 'EMP-1': { id: 'EMP-1', name: 'Sara', username: 'sara', designation: 'Tailor', basicSalary: 40000, status: 'active', payType: 'fixed', onPayroll: true, payCycle: 'monthly', bankAccount: '', cnic: '', paygrade: 'P3' } } })
  const stack = (f: FakeAdapter, a: Actor = qa) => new ScopedStore(readOnlyAdapter(f), a)
  it('ScopedStore.qaUpdateEmployee writes the record and its activity row together; the record carries the row id', async () => {
    const f = new FakeAdapter(emp())
    await stack(f).qaUpdateEmployee('EMP-1', { designation: 'Lead', basicSalary: 42000, updatedAt: 5 }, { user: 'QA', action: 'Employee salary changed', detail: 'x', ts: 5, date: '01/01/2027' })
    const doc = (await f.get('employees', 'EMP-1')) as Record<string, unknown>
    expect(doc).toMatchObject({ designation: 'Lead', basicSalary: 42000 })
    expect(typeof doc.qaEditLog).toBe('string')
    expect(String(doc.qaEditLog).length).toBeGreaterThanOrEqual(10)
    expect(String(doc.qaEditLog).length).toBeLessThanOrEqual(40)
    expect(await f.get('activity', String(doc.qaEditLog))).toMatchObject({ u: 'claude', action: 'Employee salary changed' })
  })
  it('each edit gets a new log id', async () => {
    const f = new FakeAdapter(emp())
    await stack(f).qaUpdateEmployee('EMP-1', { designation: 'A' }, { a: 1 })
    const one = ((await f.get('employees', 'EMP-1')) as Record<string, unknown>).qaEditLog
    await stack(f).qaUpdateEmployee('EMP-1', { designation: 'B' }, { a: 1 })
    expect(((await f.get('employees', 'EMP-1')) as Record<string, unknown>).qaEditLog).not.toBe(one)
  })
  it.each(['status', 'payType', 'onPayroll', 'bankAccount', 'cnic', 'username', 'cutMasterAlias', 'advanceBalance', 'qaEditLog'])('a patch carrying %s is refused and nothing is written', async (k) => {
    const f = new FakeAdapter(emp())
    await expect(stack(f).qaUpdateEmployee('EMP-1', { designation: 'Lead', [k]: 'zz' }, { a: 1 })).rejects.toThrow(/not editable/)
    expect(writesOf(f)).toEqual([])
  })
  it('a record that does not exist is not created', async () => {
    const f = new FakeAdapter(emp())
    await expect(stack(f).qaUpdateEmployee('EMP-9', { designation: 'Lead' }, { a: 1 })).rejects.toThrow(/no longer exists/)
    expect(await f.get('employees', 'EMP-9')).toBeNull()
  })
  it('anyone else is refused by this method (they use updateStaff)', async () => {
    const f = new FakeAdapter(emp())
    await expect(new ScopedStore(f, owner).qaUpdateEmployee('EMP-1', { designation: 'Lead' }, { a: 1 })).rejects.toThrow(/only the test account/)
    expect(f.calls).toEqual([])
  })
  it('updateStaff, setStaff, addStaff and transactStaff on employees stay refused for the test account', async () => {
    const f = new FakeAdapter(emp())
    const s = stack(f)
    await expect(s.updateStaff('Employee Record', 'EMP-1', { designation: 'x' })).rejects.toBeInstanceOf(ReadOnlyError)
    await expect(s.addStaff('Employee Record', () => ({ name: 'New' }))).rejects.toBeInstanceOf(ReadOnlyError)
    await expect(s.transactStaff(async (tx) => tx.update('Employee Record', 'EMP-1', { designation: 'x' }))).rejects.toBeInstanceOf(ReadOnlyError)
    expect(writesOf(f)).toEqual([])
  })
  it('the switch for it: every write switch stays off for the test account (the employee edit uses the build switch directly)', () => {
    expect(featureOn('employeesWrite', { dev: false, env: { VITE_EMPLOYEES_WRITE: 'live' }, readOnly: true })).toBe(false)
  })
  describe('the Employees store, driven as the test account', () => {
    beforeEach(() => setActivePinia(createPinia()))
    afterEach(() => __setAdapterForTest(null))
    const formOf = (e: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
      name: String(e.name), username: String(e.username), designation: String(e.designation || ''), department: '', salary: String(e.basicSalary), joinDate: '2024-02-01', k40UserId: '', shiftStart: '', shiftEnd: '',
      phone: '', cnic: '', bankAccount: '', status: 'active', address: '', notes: '', payCycle: 'monthly', payType: 'fixed', onPayroll: true, cutMasterAlias: '', dateOfBirth: '', ...over,
    })
    async function setup(f: FakeAdapter) {
      __setAdapterForTest(f)
      __setSessionForTest({ status: 'signedIn', uid: 'qa-uid', username: 'dev-qa', email: 'claude@groovy.op', name: 'QA', role: 'owner', rawRole: 'qa', isQa: true, source: 'dev', dev: true })
      const { useEmployeesStore } = await import('@/stores/employees')
      const es = useEmployeesStore()
      await es.load()
      return es
    }
    it('editing a changed detail saves that field and the audit row only', async () => {
      const f = new FakeAdapter(emp())
      const es = await setup(f)
      const e = es.rows[0] as unknown as Record<string, unknown>
      const form = formOf(e, { designation: 'Lead', phone: '0300' }) as never
      let r = await es.save('EMP-1', form)
      if (r.needsConfirm) r = await es.save('EMP-1', form) // the grade notice: the second press saves
      expect(r.ok, r.message).toBe(true)
      const doc = (await f.get('employees', 'EMP-1')) as Record<string, unknown>
      expect(doc).toMatchObject({ designation: 'Lead', phone: '0300', status: 'active' })
      expect(Object.keys(doc).filter((k) => !['id', 'name', 'username', 'designation', 'basicSalary', 'status', 'payType', 'onPayroll', 'payCycle', 'bankAccount', 'cnic', 'paygrade', 'paygradeBasis', 'paygradeFrom', 'paygradeSetAt', 'paygradeSetBy', 'phone', 'joinDate', 'updatedAt', 'qaEditLog'].includes(k))).toEqual([])
      expect(await f.get('activity', String(doc.qaEditLog))).toMatchObject({ u: 'claude', action: 'Employee details changed' })
    })
    it('a salary edit is logged as a salary change', async () => {
      const f = new FakeAdapter(emp())
      const es = await setup(f)
      const e = es.rows[0] as unknown as Record<string, unknown>
      let r = await es.save('EMP-1', formOf(e, { salary: '41000' }) as never)
      if (r.needsConfirm) r = await es.save('EMP-1', formOf(e, { salary: '41000' }) as never)
      expect(r.ok, r.message).toBe(true)
      const doc = (await f.get('employees', 'EMP-1')) as Record<string, unknown>
      expect(doc.basicSalary).toBe(41000)
      expect(await f.get('activity', String(doc.qaEditLog))).toMatchObject({ action: 'Employee salary changed' })
    })
    it('a change to a field the rules keep from it (status) is refused and nothing is written', async () => {
      const f = new FakeAdapter(emp())
      const es = await setup(f)
      const e = es.rows[0] as unknown as Record<string, unknown>
      const r = await es.save('EMP-1', formOf(e, { status: 'inactive' }) as never)
      expect(r.ok).toBe(false)
      expect(writesOf(f)).toEqual([])
    })
    it('adding an employee is refused', async () => {
      const f = new FakeAdapter(emp())
      const es = await setup(f)
      const r = await es.save('', formOf({ name: 'New', username: 'new.person', basicSalary: 1 }) as never)
      expect(r.ok).toBe(false)
      expect(writesOf(f)).toEqual([])
    })
  })
})
