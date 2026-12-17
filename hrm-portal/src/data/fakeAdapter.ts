// In-memory DataAdapter. Used by Vitest and by the localhost-only dev simulation (?devrole). Records every call so tests can assert
// what was (and was not) asked of "Firestore". Mirrors the one behaviour that matters for scope: a query with no `where` and no
// `broad` flag throws, as a rules-restricted Firestore would reject it.
import { DeniedError, type DataAdapter, type QueryOpts, type RawDoc, type Where } from './types'

export interface FakeCall {
  op: 'get' | 'query' | 'set' | 'add' | 'update'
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
    m.set(id, opts.merge ? { ...(m.get(id) || {}), ...data } : { ...data })
  }

  async add(collection: string, data: Record<string, unknown>): Promise<string> {
    this.calls.push({ op: 'add', collection, data })
    if (this.denyWrite.has(collection)) throw new DeniedError()
    const id = `fake-${collection}-${++this.seq}`
    this.col(collection).set(id, { ...data })
    return id
  }

  async update(collection: string, id: string, patch: Record<string, unknown>): Promise<void> {
    this.calls.push({ op: 'update', collection, id, data: patch })
    if (this.denyWrite.has(collection)) throw new DeniedError()
    const m = this.col(collection)
    const cur = m.get(id)
    if (!cur) throw new Error(`FakeAdapter: no document ${collection}/${id} to update`)
    m.set(id, { ...cur, ...patch })
  }

  /** Test helper: the stored document, no call recorded. */
  peek(collection: string, id: string) {
    return this.col(collection).get(id)
  }
}
