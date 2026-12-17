// The real DataAdapter (Firestore). Phase 1 is READ-ONLY apart from `set`, which ScopedStore only uses for the person's own
// user_profiles/{uid}. Firestore is initialised the same way index.html does it (persistent local cache, multi-tab manager) so the
// main app and the portal do not fight over one IndexedDB (index.html:336).
import { initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager, doc, getDoc, getDocs, setDoc, collection, query, where as fsWhere, limit as fsLimit, type Firestore } from 'firebase/firestore'
import { getFirebaseApp } from '@/auth/firebase'
import type { DataAdapter, QueryOpts, RawDoc, Where } from './types'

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
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }) as RawDoc)
  }

  async set(col: string, id: string, data: Record<string, unknown>, opts: { merge: boolean }): Promise<void> {
    await setDoc(doc(getDb(), col, id), data, { merge: opts.merge })
  }
}
