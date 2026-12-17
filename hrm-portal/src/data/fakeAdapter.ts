// In-memory DataAdapter. Used by Vitest and by the localhost-only dev simulation (?devrole). Records every call so tests can assert
// what was (and was not) asked of "Firestore". Mirrors the one behaviour that matters for scope: a query with no `where` and no
// `broad` flag throws, as a rules-restricted Firestore would reject it.
import type { DataAdapter, QueryOpts, RawDoc, Where } from './types'

export interface FakeCall {
  op: 'get' | 'query' | 'set'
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
    const d = this.col(collection).get(id)
    return d ? ({ ...d, id } as RawDoc) : null
  }

  async query(collection: string, where: Where[], opts: QueryOpts = {}): Promise<RawDoc[]> {
    this.calls.push({ op: 'query', collection, where, opts })
    if (!where.length && !opts.broad) throw new Error('FakeAdapter: collection-wide query refused (no where, no broad flag)')
    let rows: RawDoc[] = []
    for (const [id, d] of this.col(collection)) {
      const ok = where.every((w) => {
        const v = d[w.field]
        return w.op === '==' ? v === w.value : Array.isArray(w.value) && (w.value as unknown[]).includes(v)
      })
      if (ok) rows.push({ ...d, id } as RawDoc)
    }
    if (opts.limit) rows = rows.slice(0, opts.limit)
    return rows
  }

  async set(collection: string, id: string, data: Record<string, unknown>, opts: { merge: boolean }): Promise<void> {
    this.calls.push({ op: 'set', collection, id, data })
    const m = this.col(collection)
    m.set(id, opts.merge ? { ...(m.get(id) || {}), ...data } : { ...data })
  }

  /** Test helper: the stored document, no call recorded. */
  peek(collection: string, id: string) {
    return this.col(collection).get(id)
  }
}
