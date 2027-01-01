// ScopedStore: the only door views and composables use to read or write data. It enforces plan section 24:
//  - a WORKER session never issues a collection-wide query on a doctype whose scope is not `all`; it reads its own document(s)
//    (by empId, or by the owner field), because Firestore rejects a broad query the rules cannot prove safe and fails it outright;
//  - an owner or manager session may list;
//  - writes are limited to the registry's `writable` fields on the person's OWN user_profiles/{uid}.
// The adapter underneath is injected (real Firestore, or a fake in tests and in the localhost dev simulation).
import type { Actor, DataAdapter, QueryOpts, RawDoc, Where } from './types'
import { QA_EMPLOYEE_EDIT_KEYS, QA_LOGIN, ReadOnlyError } from './readOnly'
import { doctypeDef, fromStored, storedField, toStored } from './registry'

/** A transaction over registered doctypes (stored field names). */
export interface DocTx {
  get(doctype: string, id: string): Promise<RawDoc | null>
  set(doctype: string, id: string, data: Record<string, unknown>): void
  update(doctype: string, id: string, patch: Record<string, unknown>): void
  /** A fresh auto id in the shape of a Firestore one, for a document the transaction creates. */
  newId(): string
}
export function autoId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = new Uint8Array(20)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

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
   * EVERY employee record that is the signed-in person: the `empId` claim plus, for an owner or manager (who may list employees), every record
   * carrying their login name. `resolveEmpId` takes one (limit 1), which is the wrong record when the name exists twice (an old duplicate, a
   * stale claim) and the payslips hang on the other one. A worker keeps the single resolved id: the rules allow nothing wider.
   */
  async resolveEmpIds(): Promise<string[]> {
    const ids = new Set<string>()
    if (this.actor.empId) ids.add(this.actor.empId)
    if (this.actor.role !== 'worker' && this.actor.username) {
      const rows = await this.adapter.query(doctypeDef('Employee').collection, [{ field: storedField('Employee', 'user_id'), op: '==', value: this.actor.username }])
      rows.forEach((r) => ids.add(r.id))
    } else {
      const one = await this.resolveEmpId()
      if (one) ids.add(one)
    }
    return [...ids]
  }

  /**
   * Pure-ish planner (the one async step is resolving the empId): turns a list request into the exact query that will be issued, or
   * throws ScopeError. Exposed so tests can assert what a worker can and cannot construct.
   */
  async planList(doctype: string, filters: Record<string, unknown> = {}, opts: { limit?: number; teamIds?: string[]; fresh?: boolean } = {}): Promise<QueryPlan> {
    const def = doctypeDef(doctype)
    const where: Where[] = Object.entries(filters).map(([k, v]) => (Array.isArray(v) ? { field: storedField(doctype, k), op: 'in' as const, value: v } : { field: storedField(doctype, k), op: '==' as const, value: v }))
    const qopts: QueryOpts = {}
    if (opts.limit) qopts.limit = opts.limit
    if (opts.fresh) qopts.fresh = true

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
      // The link is the empId (employeeId fields) or the login name (leave_requests: the rule compares employeeUsername to the email).
      const mine = own.by === 'username' ? this.actor.username : await this.resolveEmpId()
      if (!mine) throw new ScopeError(`${doctype}: your ${own.by === 'username' ? 'login name' : 'employee record'} is not known yet`)
      const clash = where.find((w) => w.field === own.field && w.value !== mine)
      if (clash) throw new ScopeError(`${doctype}: a worker may only query their own documents`)
      const rest = where.filter((w) => w.field !== own.field)
      return { collection: def.collection, where: [...rest, { field: own.field, op: '==', value: mine }], opts: qopts }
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

  async list<T = Record<string, unknown>>(doctype: string, filters: Record<string, unknown> = {}, opts: { limit?: number; teamIds?: string[]; fresh?: boolean } = {}): Promise<T[]> {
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
    this.refuseIfReadOnly()
    const def = doctypeDef(doctype)
    if (!def.own || def.own.kind !== 'uid' || !def.writable) throw new ScopeError(`${doctype}: is not writable by the portal`)
    if (!this.actor.uid || !this.actor.username) throw new ScopeError(`${doctype}: no signed-in identity to write as`)
    for (const k of Object.keys(patch)) if (!def.writable.includes(k)) throw new ScopeError(`${doctype}: field "${k}" is not writable`)
    const data = { ...toStored(doctype, patch), uid: this.actor.uid, username: this.actor.username, updatedAt: Date.now() }
    await this.adapter.set(def.collection, this.actor.uid, data, { merge: true })
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Phase 2 writes. Every one of these runs ONLY against a fake adapter or the emulator until Ammar publishes the rules and flips
  // the flag (data/gate.ts). The assumptions each one makes of the server are listed in DECISIONS.md, "Phase 2 write paths".
  // ------------------------------------------------------------------------------------------------------------------

  /** The read-only QA account: the FIRST line of every write method, so nothing (no read, no doc build, no network call) happens first. */
  private refuseIfReadOnly() {
    if (this.actor.readOnly) throw new ReadOnlyError()
  }

  private isStaff() {
    return this.actor.role !== 'worker'
  }

  /**
   * Create a document with an auto id. Refused unless the doctype is registered `create`, every key is on its whitelist, and (for a
   * worker) the document is FOR the signed-in person: ownerField == their empId, ownerUsername == their login name, requestedBy == their
   * login name, and every `initial` value holds (a worker cannot send an already-approved request). A worker can never carry role,
   * salary, grade, link or another person's id: none of those keys are on any whitelist.
   */
  async createDoc(doctype: string, data: Record<string, unknown>): Promise<string> {
    this.refuseIfReadOnly()
    const def = doctypeDef(doctype)
    const c = def.create
    if (!c) throw new ScopeError(`${doctype}: is not creatable by the portal`)
    const worker = !this.isStaff()
    if (worker && c.staffOnly) throw new ScopeError(`${doctype}: only owners and managers create these`)
    for (const k of Object.keys(data)) if (!c.keys.includes(k)) throw new ScopeError(`${doctype}: field "${k}" is not allowed on a new document`)
    if (worker) {
      if (!this.actor.username) throw new ScopeError(`${doctype}: your login name is not known, so nothing can be sent as you`)
      const empId = await this.resolveEmpId()
      if (!empId) throw new ScopeError(`${doctype}: your employee record is not known yet`)
      if (c.ownerField && data[c.ownerField] !== empId) throw new ScopeError(`${doctype}: a worker may only create their own records`)
      if (c.ownerUsername && data[c.ownerUsername] !== this.actor.username) throw new ScopeError(`${doctype}: a worker may only create their own records`)
      if (c.requestedBy && data[c.requestedBy] !== this.actor.username && data[c.requestedBy] !== this.actor.email) throw new ScopeError(`${doctype}: the request must be sent in your own name`)
      for (const [k, v] of Object.entries(c.initial || {})) if (JSON.stringify(data[k]) !== JSON.stringify(v)) throw new ScopeError(`${doctype}: "${k}" must start as ${JSON.stringify(v)}`)
    }
    return this.adapter.add(def.collection, data)
  }

  /**
   * A worker's own notice under a FIXED id, written once (the bell's "you did not punch out" warning). The id must be `{their employee id}_missedout_{YYYY-MM-DD}` and the
   * notice must be addressed to their login name alone, so nobody can write for another person and a day can never be told twice. Read and write run in ONE transaction:
   * a document that already exists (even one the worker has dismissed) is never touched. Returns true when it was created.
   */
  async createOwnNoticeOnce(id: string, data: Record<string, unknown>): Promise<boolean> {
    this.refuseIfReadOnly()
    const def = doctypeDef('Notification')
    const c = def.create
    if (!c) throw new ScopeError('Notification: is not creatable by the portal')
    if (this.isStaff()) throw new ScopeError('Notification: only a worker writes their own warning')
    if (!this.actor.username) throw new ScopeError('Notification: your login name is not known')
    const empId = await this.resolveEmpId()
    if (!empId) throw new ScopeError('Notification: your employee record is not known yet')
    if (!new RegExp(`^${empId.replace(/[^A-Za-z0-9_-]/g, '\\$&')}_missedout_\\d{4}-\\d{2}-\\d{2}$`).test(id)) throw new ScopeError('Notification: this id is not one of your own')
    for (const k of Object.keys(data)) if (!c.keys.includes(k)) throw new ScopeError(`Notification: field "${k}" is not allowed on a new document`)
    if (data.forUser !== this.actor.username || data.forRole !== '' || data.type !== 'missed_punch_out') throw new ScopeError('Notification: a worker may only warn themselves')
    for (const [k, v] of Object.entries(c.initial || {})) if (JSON.stringify(data[k]) !== JSON.stringify(v)) throw new ScopeError(`Notification: "${k}" must start as ${JSON.stringify(v)}`)
    return this.adapter.transact(async (tx) => {
      if (await tx.get(def.collection, id)) return false
      tx.set(def.collection, id, data)
      return true
    }, { collection: def.collection })
  }

  /** Owner/manager only: write a whole document built and validated by a logic module (a decision, a status move, a post). */
  async setStaff(doctype: string, id: string, data: Record<string, unknown>): Promise<void> {
    this.refuseIfReadOnly()
    const def = doctypeDef(doctype)
    if (!this.isStaff()) throw new ScopeError(`${doctype}: workers cannot write this`)
    if (!def.staffSet) throw new ScopeError(`${doctype}: is not writable by the portal`)
    await this.adapter.set(def.collection, id, data, { merge: false })
  }

  /** Owner/manager: patch ONLY the doctype's `staffUpdate` keys (stored names) on a document. Merge semantics (updateDoc), never a replace. */
  async updateStaff(doctype: string, id: string, patch: Record<string, unknown>): Promise<void> {
    this.refuseIfReadOnly()
    const def = doctypeDef(doctype)
    if (!this.isStaff()) throw new ScopeError(`${doctype}: workers cannot write this`)
    if (!def.staffUpdate) throw new ScopeError(`${doctype}: is not patchable by the portal`)
    for (const k of Object.keys(patch)) if (!def.staffUpdate.includes(k)) throw new ScopeError(`${doctype}: field "${k}" is not patchable`)
    await this.adapter.update(def.collection, id, patch)
  }

  /**
   * The read-only test account's ONE write: update detail fields of an existing employee record, plus the audit row, in ONE transaction. Only the test account
   * calls this (anyone else is refused: they use updateStaff); it never creates or deletes a record, and every key must be on the short list the rules allow.
   * `row` is the activity document (user, role, action, detail, ...); this method stamps it with the log id and u: its own login name.
   */
  async qaUpdateEmployee(id: string, patch: Record<string, unknown>, row: Record<string, unknown>): Promise<void> {
    if (!this.actor.readOnly) throw new ScopeError('Employee Record: only the test account uses this write')
    const def = doctypeDef('Employee Record')
    for (const k of Object.keys(patch)) if (!(QA_EMPLOYEE_EDIT_KEYS as readonly string[]).includes(k) || !def.staffUpdate?.includes(k)) throw new ScopeError(`Employee Record: field "${k}" is not editable by the test account`)
    const logId = 'qa-' + Date.now().toString(36) + autoId().slice(0, 8)
    await this.adapter.transact(async (tx) => {
      if (!(await tx.get(def.collection, id))) throw new ScopeError('Employee Record: this record no longer exists')
      tx.update(def.collection, id, { ...patch, qaEditLog: logId })
      tx.set('activity', logId, { ...row, u: QA_LOGIN }) // the rules require the row to carry the account's own login name
    })
  }

  /** Owner/manager: append a document with an auto id to a doctype registered `staffAdd` (the policy change log). Returns the new id. */
  async addStaff(doctype: string, build: (id: string) => Record<string, unknown>): Promise<string> {
    this.refuseIfReadOnly()
    const def = doctypeDef(doctype)
    if (!this.isStaff()) throw new ScopeError(`${doctype}: workers cannot write this`)
    if (!def.staffAdd) throw new ScopeError(`${doctype}: is not appendable by the portal`)
    const id = autoId() // the shape of a Firestore auto id
    await this.adapter.set(def.collection, id, build(id), { merge: false })
    return id
  }

  /**
   * Owner/manager only: a RANGE read on one stored field (`from` <= field <= `to`, strings compare as dates do). A worker is refused: this is
   * a collection-wide read. The main app reads these collections the same way (hcorrLoad, hleaveLoad, hshiftLoadExcuses, hovtLoad).
   */
  async listRange<T = Record<string, unknown>>(doctype: string, field: string, from: string, to: string, filters: Record<string, unknown> = {}): Promise<T[]> {
    const def = doctypeDef(doctype)
    if (!this.isStaff()) throw new ScopeError(`${doctype}: a worker may not read a date range of everyone's records`)
    const where: Where[] = [
      ...Object.entries(filters).map(([k, v]) => ({ field: storedField(doctype, k), op: '==' as const, value: v })),
      { field: storedField(doctype, field), op: '>=' as const, value: from },
      { field: storedField(doctype, field), op: '<=' as const, value: to },
    ]
    const rows = await this.adapter.query(def.collection, where, { fresh: true })
    return rows.map((r) => fromStored<T>(doctype, r))
  }

  /** Update the one field a person may change on a document addressed to them (the bell's readBy). Nothing else, whatever the role. */
  async updateSelf(doctype: string, id: string, patch: Record<string, unknown>): Promise<void> {
    this.refuseIfReadOnly()
    const def = doctypeDef(doctype)
    if (!def.selfUpdate) throw new ScopeError(`${doctype}: is not updatable by the person it is addressed to`)
    for (const k of Object.keys(patch)) if (!def.selfUpdate.includes(k)) throw new ScopeError(`${doctype}: field "${k}" is not updatable`)
    await this.adapter.update(def.collection, id, patch)
  }

  /** Create-if-absent by a fixed id (announcement_reads: id = announcement id + login name). A worker may only write THEIR OWN. */
  async setOwnById(doctype: string, id: string, data: Record<string, unknown>): Promise<void> {
    this.refuseIfReadOnly()
    const def = doctypeDef(doctype)
    if (def.collection !== 'announcement_reads') throw new ScopeError(`${doctype}: has no own-id write`)
    if (!this.actor.username) throw new ScopeError(`${doctype}: your login name is not known`)
    if (data.username !== this.actor.username || !id.endsWith('_' + this.actor.username)) throw new ScopeError(`${doctype}: a person may only mark their own reads`)
    for (const k of Object.keys(data)) if (!['announcementId', 'username', 'readAt'].includes(k)) throw new ScopeError(`${doctype}: field "${k}" is not allowed`)
    await this.adapter.set(def.collection, id, data, { merge: false })
  }

  /** A worker writes their own document under the id `{employee id}_{requestedAt}` (loan_requests): every key on the whitelist, `employeeId` tied to the worker, `requestedBy` their login name, the `initial` values held. */
  async createOwnDoc(doctype: string, data: Record<string, unknown>): Promise<string> {
    this.refuseIfReadOnly()
    const def = doctypeDef(doctype)
    const c = def.ownIdDoc
    if (!c) throw new ScopeError(`${doctype}: is not creatable by its own id`)
    if (this.isStaff()) throw new ScopeError(`${doctype}: only a worker writes their own`)
    if (!this.actor.username) throw new ScopeError(`${doctype}: your login name is not known, so nothing can be sent as you`)
    const empId = await this.resolveEmpId()
    if (!empId) throw new ScopeError(`${doctype}: your employee record is not known yet`)
    for (const k of Object.keys(data)) if (!c.keys.includes(k)) throw new ScopeError(`${doctype}: field "${k}" is not allowed on a new document`)
    if (data.employeeId !== empId) throw new ScopeError(`${doctype}: a worker may only create their own records`)
    if (data[c.requestedBy] !== this.actor.username.toLowerCase()) throw new ScopeError(`${doctype}: the request must be sent in your own name`)
    for (const [k, v] of Object.entries(c.initial)) if (JSON.stringify(data[k]) !== JSON.stringify(v)) throw new ScopeError(`${doctype}: "${k}" must start as ${JSON.stringify(v)}`)
    if (typeof data.requestedAt !== 'number') throw new ScopeError(`${doctype}: requestedAt is missing`)
    const id = `${empId}_${data.requestedAt}`
    await this.adapter.set(def.collection, id, data, { merge: false })
    return id
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Phase 6: stored-name reads and transactions for the people-and-money screens (employees, advances, loans, exits, pay rates).
  // ------------------------------------------------------------------------------------------------------------------

  /** Like `list`, but each row carries the STORED field names plus `_id` (the doc id): the Phase 6 logic modules work on stored rows, as the main app's code does. A worker is planned exactly as `list` does. */
  async listRaw<T = Record<string, unknown>>(doctype: string, filters: Record<string, unknown> = {}, opts: { limit?: number; fresh?: boolean } = {}): Promise<T[]> {
    const def = doctypeDef(doctype)
    const plan = await this.planList(doctype, filters, opts)
    const rows = await this.adapter.query(plan.collection, plan.where, plan.opts)
    const keep = new Set(Object.values(def.fields))
    return rows.map((r) => {
      const o: Record<string, unknown> = { _id: r.id }
      for (const k of Object.keys(r)) if (k !== 'id' || keep.has('id')) if (keep.has(k)) o[k] = (r as Record<string, unknown>)[k]
      return o as T
    })
  }
  async getRaw<T = Record<string, unknown>>(doctype: string, id: string): Promise<T | null> {
    const def = doctypeDef(doctype)
    if (this.actor.role === 'worker' && def.scope !== 'all') {
      const own = def.own
      const ok = own && own.kind === 'docId' ? id === (await this.resolveEmpId()) : false
      if (!ok) throw new ScopeError(`${doctype}: a worker may only read their own document`)
    }
    const raw = await this.adapter.get(def.collection, id)
    if (!raw) return null
    const keep = new Set(Object.values(def.fields))
    const o: Record<string, unknown> = { _id: raw.id }
    for (const k of Object.keys(raw)) if (keep.has(k)) o[k] = (raw as Record<string, unknown>)[k]
    return o as T
  }

  /**
   * Owner/manager only: ONE transaction over doctypes registered `staffTx`. Reads see stored names (registered ones only); every written key must be a registered stored field
   * of that doctype; `set` needs `staffSet` or `staffAdd`. Used where the main app uses runTransaction (advance approve, loan approve, exit moves, exit close).
   */
  async transactStaff<T>(body: (tx: DocTx) => Promise<T>): Promise<T> {
    this.refuseIfReadOnly()
    if (!this.isStaff()) throw new ScopeError('Workers cannot write this')
    return this.adapter.transact((raw) =>
      body({
        get: async (doctype, id) => {
          const def = doctypeDef(doctype)
          if (!def.staffTx) throw new ScopeError(`${doctype}: is not available inside a transaction`)
          const r = await raw.get(def.collection, id)
          if (!r) return null
          const keep = new Set(Object.values(def.fields))
          const o: Record<string, unknown> = { id: r.id }
          for (const k of Object.keys(r)) if (keep.has(k)) o[k] = (r as Record<string, unknown>)[k]
          return o as RawDoc
        },
        set: (doctype, id, data) => {
          const def = doctypeDef(doctype)
          if (!def.staffTx || !(def.staffSet || def.staffAdd)) throw new ScopeError(`${doctype}: is not writable inside a transaction`)
          const keep = new Set(Object.values(def.fields))
          for (const k of Object.keys(data)) if (!keep.has(k)) throw new ScopeError(`${doctype}: field "${k}" is not registered`)
          raw.set(def.collection, id, data)
        },
        update: (doctype, id, patch) => {
          const def = doctypeDef(doctype)
          if (!def.staffTx) throw new ScopeError(`${doctype}: is not writable inside a transaction`)
          const keep = new Set(Object.values(def.fields))
          for (const k of Object.keys(patch)) if (!keep.has(k)) throw new ScopeError(`${doctype}: field "${k}" is not registered`)
          raw.update(def.collection, id, patch)
        },
        newId: autoId,
      }),
    )
  }
}
