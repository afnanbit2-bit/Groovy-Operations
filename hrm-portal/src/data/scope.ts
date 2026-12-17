// ScopedStore: the only door views and composables use to read or write data. It enforces plan section 24:
//  - a WORKER session never issues a collection-wide query on a doctype whose scope is not `all`; it reads its own document(s)
//    (by empId, or by the owner field), because Firestore rejects a broad query the rules cannot prove safe and fails it outright;
//  - an owner or manager session may list;
//  - writes are limited to the registry's `writable` fields on the person's OWN user_profiles/{uid}.
// The adapter underneath is injected (real Firestore, or a fake in tests and in the localhost dev simulation).
import type { Actor, DataAdapter, QueryOpts, RawDoc, Where } from './types'
import { doctypeDef, fromStored, storedField, toStored } from './registry'

export class ScopeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ScopeError'
  }
}

export interface QueryPlan {
  collection: string
  where: Where[]
  opts: QueryOpts
}

export class ScopedStore {
  private empIdCache: string | null | undefined

  constructor(
    private readonly adapter: DataAdapter,
    readonly actor: Actor,
  ) {
    this.empIdCache = actor.empId || undefined
  }

  /** The Employee doc id of the signed-in person: the `empId` claim, else the employee whose `username` is theirs. */
  async resolveEmpId(): Promise<string | null> {
    if (this.empIdCache !== undefined) return this.empIdCache
    const def = doctypeDef('Employee')
    if (!this.actor.username) return (this.empIdCache = null)
    const rows = await this.adapter.query(def.collection, [{ field: storedField('Employee', 'user_id'), op: '==', value: this.actor.username }], { limit: 1 })
    return (this.empIdCache = rows[0]?.id ?? null)
  }

  /**
   * Pure-ish planner (the one async step is resolving the empId): turns a list request into the exact query that will be issued, or
   * throws ScopeError. Exposed so tests can assert what a worker can and cannot construct.
   */
  async planList(doctype: string, filters: Record<string, unknown> = {}, opts: { limit?: number; teamIds?: string[] } = {}): Promise<QueryPlan> {
    const def = doctypeDef(doctype)
    const where: Where[] = Object.entries(filters).map(([k, v]) => ({ field: storedField(doctype, k), op: '==' as const, value: v }))
    const qopts: QueryOpts = {}
    if (opts.limit) qopts.limit = opts.limit

    if (this.actor.role !== 'worker') {
      if (!where.length) qopts.broad = true
      return { collection: def.collection, where, opts: qopts }
    }
    // ---- worker session ----
    if (def.scope === 'all') {
      if (!where.length) qopts.broad = true
      return { collection: def.collection, where, opts: qopts }
    }
    if (def.scope === 'team') {
      const ids = opts.teamIds
      if (!ids || !ids.length) throw new ScopeError(`${doctype}: a worker may only list team documents with an explicit list of team members`)
      if (ids.length > 10) throw new ScopeError(`${doctype}: team lists are limited to 10 ids per query`)
      const ownerField = def.own && def.own.kind === 'field' ? def.own.field : null
      if (!ownerField) throw new ScopeError(`${doctype}: has no owner field to scope a team read`)
      return { collection: def.collection, where: [...where, { field: ownerField, op: 'in', value: ids }], opts: qopts }
    }
    // scope own
    const own = def.own
    if (!own) throw new ScopeError(`${doctype}: has no owner link, a worker cannot read it`)
    if (own.kind === 'field') {
      const empId = await this.resolveEmpId()
      if (!empId) throw new ScopeError(`${doctype}: your employee record is not known yet`)
      const clash = where.find((w) => w.field === own.field && w.value !== empId)
      if (clash) throw new ScopeError(`${doctype}: a worker may only query their own documents`)
      const rest = where.filter((w) => w.field !== own.field)
      return { collection: def.collection, where: [...rest, { field: own.field, op: '==', value: empId }], opts: qopts }
    }
    if (own.kind === 'docId') {
      if (!this.actor.username) throw new ScopeError(`${doctype}: your login name is not known, a worker cannot list this`)
      const clash = where.find((w) => w.field === own.fallbackField && w.value !== this.actor.username)
      if (clash) throw new ScopeError(`${doctype}: a worker may only query their own record`)
      const rest = where.filter((w) => w.field !== own.fallbackField)
      return { collection: def.collection, where: [...rest, { field: own.fallbackField, op: '==', value: this.actor.username }], opts: { ...qopts, limit: 1 } }
    }
    throw new ScopeError(`${doctype}: a worker cannot list this`)
  }

  async list<T = Record<string, unknown>>(doctype: string, filters: Record<string, unknown> = {}, opts: { limit?: number; teamIds?: string[] } = {}): Promise<T[]> {
    const plan = await this.planList(doctype, filters, opts)
    const rows = await this.adapter.query(plan.collection, plan.where, plan.opts)
    return rows.map((r) => fromStored<T>(doctype, r))
  }

  /** The signed-in person's own document for a doctype that has exactly one per person (Employee, User Profile). */
  async getOwn<T = Record<string, unknown>>(doctype: string): Promise<T | null> {
    const def = doctypeDef(doctype)
    const own = def.own
    if (!own) throw new ScopeError(`${doctype}: has no owner link`)
    let raw: RawDoc | null = null
    if (own.kind === 'uid') {
      if (!this.actor.uid) return null
      raw = await this.adapter.get(def.collection, this.actor.uid)
    } else if (own.kind === 'docId') {
      const empId = await this.resolveEmpId()
      if (!empId) return null
      raw = await this.adapter.get(def.collection, empId)
    } else {
      throw new ScopeError(`${doctype}: has many documents per person, use list()`)
    }
    return raw ? fromStored<T>(doctype, raw) : null
  }

  /**
   * One document by id. A worker may read: any doc of a scope-`all` doctype (user_profiles is a directory the rules open to every
   * signed-in user), or their OWN doc of a docId/uid doctype. Anything else is refused before it reaches Firestore.
   */
  async get<T = Record<string, unknown>>(doctype: string, id: string): Promise<T | null> {
    const def = doctypeDef(doctype)
    if (this.actor.role === 'worker' && def.scope !== 'all') {
      const own = def.own
      const ok =
        own && own.kind === 'docId' ? id === (await this.resolveEmpId())
        : own && own.kind === 'uid' ? id === this.actor.uid
        : false
      if (!ok) throw new ScopeError(`${doctype}: a worker may only read their own document`)
    }
    const raw = await this.adapter.get(def.collection, id)
    return raw ? fromStored<T>(doctype, raw) : null
  }

  /** Write the person's own document (doctypes with a `uid` owner link and a `writable` list). Merges; never replaces. */
  async saveOwn(doctype: string, patch: Record<string, unknown>): Promise<void> {
    const def = doctypeDef(doctype)
    if (!def.own || def.own.kind !== 'uid' || !def.writable) throw new ScopeError(`${doctype}: is not writable by the portal`)
    if (!this.actor.uid || !this.actor.username) throw new ScopeError(`${doctype}: no signed-in identity to write as`)
    for (const k of Object.keys(patch)) if (!def.writable.includes(k)) throw new ScopeError(`${doctype}: field "${k}" is not writable`)
    const data = { ...toStored(doctype, patch), uid: this.actor.uid, username: this.actor.username, updatedAt: Date.now() }
    await this.adapter.set(def.collection, this.actor.uid, data, { merge: true })
  }
}
