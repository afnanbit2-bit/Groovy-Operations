import { describe, it, expect, vi, beforeEach } from 'vitest'

// A fake firebase/firestore: every handle is tagged with its database id so the test can see where each call went.
const calls: { op: string; db: string; path: string }[] = []
const handles = new Map<string, { dbId: string }>()
function handle(dbId: string) {
  if (!handles.has(dbId)) handles.set(dbId, { dbId })
  return handles.get(dbId)!
}
vi.mock('firebase/firestore', () => {
  const ref = (d: { dbId: string }, ...p: string[]) => ({ db: d.dbId, path: p.join('/') })
  return {
    initializeFirestore: (_app: unknown, _o: unknown, id?: string) => handle(id || '(default)'),
    getFirestore: (_app: unknown, id?: string) => handle(id || '(default)'),
    persistentLocalCache: () => ({}),
    persistentMultipleTabManager: () => ({}),
    doc: (d: { dbId: string }, c: string, id: string) => ref(d, c, id),
    collection: (d: { dbId: string }, c: string) => ref(d, c),
    query: (c: unknown) => c,
    where: () => ({}),
    limit: () => ({}),
    getDoc: async (r: { db: string; path: string }) => (calls.push({ op: 'get', db: r.db, path: r.path }), { exists: () => false }),
    getDocs: async (r: { db: string; path: string }) => (calls.push({ op: 'query', db: r.db, path: r.path }), { docs: [], metadata: { fromCache: false } }),
    setDoc: async (r: { db: string; path: string }) => void calls.push({ op: 'set', db: r.db, path: r.path }),
    addDoc: async (r: { db: string; path: string }) => (calls.push({ op: 'add', db: r.db, path: r.path }), { id: 'x' }),
    updateDoc: async (r: { db: string; path: string }) => void calls.push({ op: 'update', db: r.db, path: r.path }),
    deleteDoc: async (r: { db: string; path: string }) => void calls.push({ op: 'delete', db: r.db, path: r.path }),
    runTransaction: async (d: { dbId: string }, fn: (t: unknown) => Promise<unknown>) => {
      const t = {
        get: async (r: { path: string }) => (calls.push({ op: 'txget', db: d.dbId, path: r.path }), { exists: () => false }),
        set: (r: { path: string }) => void calls.push({ op: 'txset', db: d.dbId, path: r.path }),
        update: (r: { path: string }) => void calls.push({ op: 'txupdate', db: d.dbId, path: r.path }),
      }
      return fn(t)
    },
  }
})
vi.mock('@/auth/firebase', () => ({ getFirebaseApp: () => ({}) }))

import { FirestoreAdapter } from '@/data/firestoreAdapter'
import { HRM_DB_COLLECTIONS, HRM_DB_ENABLED, dbIdFor, hrmDbEnabled, CrossDbTransactionError } from '@/data/hrmDb'

const NOT_MOVED = ['hrm_notifications', 'user_profiles', 'user_accounts', 'signup_requests', 'activity', 'settings', 'pos', 'gatepasses']

beforeEach(() => {
  calls.length = 0
  localStorage.clear()
})

describe('HRM second database routing', () => {
  it('the build constant is ON (cutover) and the list is exactly the moved collections', () => {
    expect(HRM_DB_ENABLED).toBe(true)
    expect(HRM_DB_COLLECTIONS.size).toBe(33)
    for (const c of NOT_MOVED) expect(HRM_DB_COLLECTIONS.has(c)).toBe(false)
    for (const c of ['employees', 'payslips', 'loan_limits', 'purchase_prices', 'hrm_public']) expect(HRM_DB_COLLECTIONS.has(c)).toBe(true)
  })

  it('flag off via the localStorage kill switch gv_hrm_db=0: every collection goes to the default database', async () => {
    localStorage.setItem('gv_hrm_db', '0')
    expect(hrmDbEnabled()).toBe(false)
    const a = new FirestoreAdapter()
    await a.get('employees', 'e1')
    await a.query('payslips', [{ field: 'a', op: '==', value: 1 }])
    await a.set('loans', 'l1', {}, { merge: false })
    expect(calls.map((c) => c.db)).toEqual(['(default)', '(default)', '(default)'])
    expect(dbIdFor('employees')).toBe('(default)')
  })

  it("flag on via localStorage: moved collections go to 'hrm', the rest stay default", async () => {
    localStorage.setItem('gv_hrm_db', '1')
    const a = new FirestoreAdapter()
    await a.get('employees', 'e1')
    await a.add('loan_requests', {})
    await a.update('payslips', 'p1', {})
    await a.remove('loan_requests', 'r1')
    await a.get('hrm_notifications', 'n1')
    await a.get('settings', 's')
    expect(calls.map((c) => `${c.op}:${c.path.split('/')[0]}:${c.db}`)).toEqual([
      'get:employees:hrm-db', 'add:loan_requests:hrm-db', 'update:payslips:hrm-db', 'delete:loan_requests:hrm-db', 'get:hrm_notifications:(default)', 'get:settings:(default)',
    ])
  })

  it("on by default; only the exact value '0' turns it off", () => {
    expect(hrmDbEnabled()).toBe(true)
    localStorage.setItem('gv_hrm_db', 'true')
    expect(hrmDbEnabled()).toBe(true)
    localStorage.setItem('gv_hrm_db', '0')
    expect(hrmDbEnabled()).toBe(false)
    localStorage.setItem('gv_hrm_db', '1')
    expect(hrmDbEnabled()).toBe(true)
  })

  it('transactions: default when off; hrm when on; a cross-database touch throws before any write', async () => {
    const a = new FirestoreAdapter()
    localStorage.setItem('gv_hrm_db', '0')
    await a.transact(async (tx) => { await tx.get('employees', 'e1'); tx.update('loans', 'l1', {}) })
    expect(calls.every((c) => c.db === '(default)')).toBe(true)

    localStorage.setItem('gv_hrm_db', '1')
    calls.length = 0
    await a.transact(async (tx) => { await tx.get('employees', 'e1'); tx.update('loans', 'l1', {}) })
    expect(calls.map((c) => c.db)).toEqual(['hrm-db', 'hrm-db'])

    calls.length = 0
    await expect(a.transact(async (tx) => { await tx.get('gatepasses', 'g1') })).rejects.toBeInstanceOf(CrossDbTransactionError)
    await expect(a.transact(async (tx) => { tx.set('hrm_notifications', 'n', {}) })).rejects.toBeInstanceOf(CrossDbTransactionError)
    expect(calls).toEqual([])

    // a default-database transaction (the missed-punch notice) names its collection and stays on default
    await a.transact(async (tx) => { await tx.get('hrm_notifications', 'n'); tx.set('hrm_notifications', 'n', {}) }, { collection: 'hrm_notifications' })
    expect(calls.map((c) => c.db)).toEqual(['(default)', '(default)'])
  })
})
