// In-memory DataAdapter. Used by Vitest and by the localhost-only dev simulation (?devrole). Records every call so tests can assert
// what was (and was not) asked of "Firestore". Mirrors the one behaviour that matters for scope: a query with no `where` and no
// `broad` flag throws, as a rules-restricted Firestore would reject it.
import { DeniedError, type DataAdapter, type QueryOpts, type RawDoc, type Tx, type Where } from './types'

export interface FakeCall {
  op: 'get' | 'query' | 'set' | 'add' | 'update' | 'remove' | 'transact'
  collection: string
  id?: string
  where?: Where[]
  opts?: QueryOpts
  data?: Record<string, unknown>
}

export class FakeAdapter implements DataAdapter {
  readonly kind = 'fake' as const
  readonly calls: FakeCall[] = []
  private store = new Map<string, Map<string, Record<string, unknown>>>()

  /** Collections whose READS this fake refuses, like rules that do not let this person read them. */
  denyRead = new Set<string>()
  /** Collections whose WRITES this fake refuses. */
  denyWrite = new Set<string>()
  /** Per collection: a function that says why a write is refused ('' = allowed). Lets the simulation enforce the same shape rules as the live Firestore rules. */
  writeRules = new Map<string, (existing: Record<string, unknown> | null, next: Record<string, unknown>) => string>()
  private seq = 0

  constructor(seed: Record<string, Record<string, Record<string, unknown>>> = {}) {
    for (const [col, docs] of Object.entries(seed)) {
      const m = new Map<string, Record<string, unknown>>()
      for (const [id, d] of Object.entries(docs)) m.set(id, { ...d })
      this.store.set(col, m)
    }
  }

  private col(name: string) {
    let m = this.store.get(name)
    if (!m) this.store.set(name, (m = new Map()))
    return m
  }

  async get(collection: string, id: string): Promise<RawDoc | null> {
    this.calls.push({ op: 'get', collection, id })
    if (this.denyRead.has(collection)) throw new DeniedError()
    const d = this.col(collection).get(id)
    return d ? ({ ...d, id } as RawDoc) : null
  }

  async query(collection: string, where: Where[], opts: QueryOpts = {}): Promise<RawDoc[]> {
    this.calls.push({ op: 'query', collection, where, opts })
    if (this.denyRead.has(collection)) throw new DeniedError()
    if (!where.length && !opts.broad) throw new Error('FakeAdapter: collection-wide query refused (no where, no broad flag)')
    let rows: RawDoc[] = []
    for (const [id, d] of this.col(collection)) {
      const ok = where.every((w) => {
        const v = d[w.field]
        if (w.op === '>=') return typeof v === 'string' && typeof w.value === 'string' && v >= w.value
        if (w.op === '<=') return typeof v === 'string' && typeof w.value === 'string' && v <= w.value
        return w.op === '==' ? v === w.value : Array.isArray(w.value) && (w.value as unknown[]).includes(v)
      })
      if (ok) rows.push({ ...d, id } as RawDoc)
    }
    if (opts.limit) rows = rows.slice(0, opts.limit)
    return rows
  }

  async set(collection: string, id: string, data: Record<string, unknown>, opts: { merge: boolean }): Promise<void> {
    this.calls.push({ op: 'set', collection, id, data })
    if (this.denyWrite.has(collection)) throw new DeniedError()
    const m = this.col(collection)
    const next = opts.merge ? { ...(m.get(id) || {}), ...data } : { ...data }
    const why = this.writeRules.get(collection)?.(m.get(id) ?? null, next)
    if (why) throw new DeniedError(why)
    m.set(id, next)
  }

  async add(collection: string, data: Record<string, unknown>): Promise<string> {
    this.calls.push({ op: 'add', collection, data })
    if (this.denyWrite.has(collection)) throw new DeniedError()
    const why = this.writeRules.get(collection)?.(null, data)
    if (why) throw new DeniedError(why)
    const id = `fake-${collection}-${++this.seq}`
    this.col(collection).set(id, { ...data })
    return id
  }

  async remove(collection: string, id: string): Promise<void> {
    this.calls.push({ op: 'remove', collection, id })
    if (this.denyWrite.has(collection)) throw new DeniedError()
    this.col(collection).delete(id)
  }

  async update(collection: string, id: string, patch: Record<string, unknown>): Promise<void> {
    this.calls.push({ op: 'update', collection, id, data: patch })
    if (this.denyWrite.has(collection)) throw new DeniedError()
    const m = this.col(collection)
    const cur = m.get(id)
    if (!cur) throw new Error(`FakeAdapter: no document ${collection}/${id} to update`)
    m.set(id, { ...cur, ...patch })
  }

  /** Collections whose transactional WRITES this fake refuses (the commit fails and nothing is applied). */
  failTransactionOn = new Set<string>()
  /** Test hook: runs inside `transact` after the body's reads and before the commit, to simulate someone else writing meanwhile (the SDK would then re-run the body). */
  beforeCommit: (() => void) | null = null

  /** A Firestore-like transaction: reads see the live store; writes are staged and applied together when the body returns. A write the fake refuses applies none of them. */
  async transact<T>(body: (tx: Tx) => Promise<T>): Promise<T> {
    this.calls.push({ op: 'transact', collection: '*' })
    for (let attempt = 0; attempt < 5; attempt++) {
      const reads: Array<[string, string, string]> = []
      const staged: Array<{ kind: 'set' | 'update'; c: string; id: string; data: Record<string, unknown> }> = []
      const tx: Tx = {
        get: async (c, id) => {
          this.calls.push({ op: 'get', collection: c, id })
          // the real SDK refuses a read once a write is staged (FirestoreError invalid-argument); the fake must too, or a body that only works here ships
          if (staged.length) throw new Error('Firestore transactions require all reads to be executed before all writes.')
          if (this.denyRead.has(c)) throw new DeniedError()
          const d = this.col(c).get(id)
          reads.push([c, id, JSON.stringify(d ?? null)])
          return d ? ({ ...d, id } as RawDoc) : null
        },
        set: (c, id, data) => void staged.push({ kind: 'set', c, id, data: { ...data } }),
        update: (c, id, patch) => void staged.push({ kind: 'update', c, id, data: { ...patch } }),
      }
      const out = await body(tx)
      this.beforeCommit?.()
      // Firestore re-runs the body when a document it read changed before the commit.
      if (reads.some(([c, id, snap]) => JSON.stringify(this.col(c).get(id) ?? null) !== snap)) continue
      for (const w of staged) if (this.denyWrite.has(w.c) || this.failTransactionOn.has(w.c)) throw new DeniedError()
      for (const w of staged) {
        this.calls.push({ op: w.kind, collection: w.c, id: w.id, data: w.data })
        const m = this.col(w.c)
        if (w.kind === 'set') m.set(w.id, { ...w.data })
        else {
          const cur = m.get(w.id)
          if (!cur) throw new Error(`FakeAdapter: no document ${w.c}/${w.id} to update`)
          m.set(w.id, { ...cur, ...w.data })
        }
      }
      return out
    }
    throw new Error('FakeAdapter: transaction kept conflicting')
  }

  /** Test helper: the stored document, no call recorded. */
  peek(collection: string, id: string) {
    return this.col(collection).get(id)
  }
}
