// The real DataAdapter (Firestore). Writes only ever come through ScopedStore (and the gate in gate.ts for collections whose rules are not published). Firestore is initialised the same way index.html does it (persistent local cache, multi-tab manager) so the
// main app and the portal do not fight over one IndexedDB (index.html:336).
import { initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, collection, query, where as fsWhere, limit as fsLimit, runTransaction, type Firestore } from 'firebase/firestore'
import { getFirebaseApp } from '@/auth/firebase'
import type { DataAdapter, QueryOpts, RawDoc, Tx, Where } from './types'

let db: Firestore | null = null
function getDb(): Firestore {
  if (db) return db
  const app = getFirebaseApp()
  try {
    db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })
  } catch {
    // Already initialised on this page (hot reload): reuse it.
    db = getFirestore(app)
  }
  return db
}

export class FirestoreAdapter implements DataAdapter {
  readonly kind = 'firestore' as const

  async get(col: string, id: string): Promise<RawDoc | null> {
    const snap = await getDoc(doc(getDb(), col, id))
    return snap.exists() ? ({ ...snap.data(), id: snap.id } as RawDoc) : null
  }

  async query(col: string, where: Where[], opts: QueryOpts = {}): Promise<RawDoc[]> {
    if (!where.length && !opts.broad) throw new Error('Refusing a collection-wide query: ScopedStore did not mark it broad')
    const parts = [...where.map((w) => fsWhere(w.field, w.op, w.value)), ...(opts.limit ? [fsLimit(opts.limit)] : [])]
    const snap = await getDocs(query(collection(getDb(), col), ...parts))
    if (opts.fresh && snap.metadata.fromCache) throw new Error('Could not read this from the server (offline?). Nothing was changed.')
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }) as RawDoc)
  }

  async set(col: string, id: string, data: Record<string, unknown>, opts: { merge: boolean }): Promise<void> {
    await setDoc(doc(getDb(), col, id), data, { merge: opts.merge })
  }

  async add(col: string, data: Record<string, unknown>): Promise<string> {
    const ref = await addDoc(collection(getDb(), col), data)
    return ref.id
  }

  /** The ONE delete the portal has: a worker withdrawing their own loan request. Any other collection is refused here, so nothing else (a payslip above all) can ever be deleted through the portal. */
  async remove(col: string, id: string): Promise<void> {
    if (col !== 'loan_requests') throw new Error(`The portal does not delete ${col} documents.`)
    await deleteDoc(doc(getDb(), col, id))
  }

  async update(col: string, id: string, patch: Record<string, unknown>): Promise<void> {
    await updateDoc(doc(getDb(), col, id), patch)
  }

  /** One Firestore transaction. The body may be run again by the SDK on a conflict, so it must only read through `tx` and stage writes through `tx`. */
  async transact<T>(body: (tx: Tx) => Promise<T>): Promise<T> {
    const d = getDb()
    return runTransaction(d, async (t) => {
      const tx: Tx = {
        get: async (c, id) => {
          const snap = await t.get(doc(d, c, id))
          return snap.exists() ? ({ ...snap.data(), id: snap.id } as RawDoc) : null
        },
        set: (c, id, data) => void t.set(doc(d, c, id), data),
        update: (c, id, patch) => void t.update(doc(d, c, id), patch),
      }
      return body(tx)
    })
  }
}
