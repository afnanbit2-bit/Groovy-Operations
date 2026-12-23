// Typed shapes the portal works with. Field NAMES here are the portal's (Frappe-style where a Frappe doctype exists);
// registry.ts is the one place that maps them to the names stored in Firestore.

/** A raw Firestore document as the adapter returns it: the stored fields plus the doc id. */
export type RawDoc = Record<string, unknown> & { id: string }

export interface Where {
  field: string
  /** '>=' and '<=' are for staff range reads on a day field (attendance_corrections, attendance_excuses, overtime_approvals), like the main app's range queries. */
  op: '==' | 'in' | '>=' | '<='
  value: unknown
}

export interface QueryOpts {
  limit?: number
  /**
   * Set ONLY by ScopedStore, and only for a read the rules allow to be collection-wide (an owner/manager session, or a doctype whose
   * scope is `all`). An adapter refuses a query with no `where` and no `broad`: a second tripwire behind ScopedStore.
   */
  broad?: boolean
  /** Judge on the SERVER's answer: an answer served from the device copy is refused (a decision must not be made on a list that could be stale). */
  fresh?: boolean
}

/** What a transaction body may do: read (and see the server's answer), then stage writes that land together or not at all (Firestore runTransaction). */
export interface Tx {
  get(collection: string, id: string): Promise<RawDoc | null>
  set(collection: string, id: string, data: Record<string, unknown>): void
  update(collection: string, id: string, patch: Record<string, unknown>): void
}

/** The ONLY thing that talks to Firestore. Tests inject a fake; views never see it (they use ScopedStore). */
export interface DataAdapter {
  readonly kind: 'firestore' | 'fake'
  get(collection: string, id: string): Promise<RawDoc | null>
  query(collection: string, where: Where[], opts?: QueryOpts): Promise<RawDoc[]>
  set(collection: string, id: string, data: Record<string, unknown>, opts: { merge: boolean }): Promise<void>
  /** Create a document with an auto id and return the id. */
  add(collection: string, data: Record<string, unknown>): Promise<string>
  /** Delete one document (a worker's own loan request; the rules decide who). */
  remove(collection: string, id: string): Promise<void>
  /** Partial update of an EXISTING document (fails if it does not exist), like updateDoc. */
  update(collection: string, id: string, patch: Record<string, unknown>): Promise<void>
  /** Phase 6: ONE Firestore transaction (the main app's runTransaction): reads inside it are re-read on a conflict, the staged writes commit together or not at all. */
  /** `opts.collection` names the one collection the transaction touches when it is NOT an HRM one (picks the database when the second HRM database is on). */
  transact<T>(body: (tx: Tx) => Promise<T>, opts?: { collection?: string }): Promise<T>
}

/** Thrown (by an adapter or the gate) when the rules refuse, or a feature that needs published rules is switched off. */
export class DeniedError extends Error {
  readonly code = 'permission-denied'
  constructor(message = 'Not allowed by the rules.') {
    super(message)
    this.name = 'DeniedError'
  }
}
/** True for a Firestore permission-denied error or our own DeniedError. */
export function isDenied(e: unknown): boolean {
  const x = e as { code?: string; message?: string } | null
  return !!x && (x.code === 'permission-denied' || /permission|insufficient/i.test(String(x.message || '')))
}

/** Who is asking. Built from the session (claims first, USER_DEFS fallback). */
export interface Actor {
  role: 'owner' | 'manager' | 'worker'
  uid: string | null
  username: string | null
  /** Employee document id from the `empId` claim, when claims exist. Resolved lazily from `employees.username` otherwise. */
  empId: string | null
  /** The signed-in person's email local part (the way the rules link `employeeUsername`). Null in simulated sessions. */
  email?: string | null
  /** The read-only QA test account: every write is refused before it leaves the browser (data/readOnly.ts, ScopedStore, the screens). */
  readOnly?: boolean
}

/** employees/{id}, Frappe names. Source of the stored names: js/hrm.js:879-897. */
export interface EmployeeRecord {
  name: string // doc id
  employee_name: string
  user_id: string // stored `username`, the link to the login (js/hrm.js:70)
  designation: string
  department: string
  date_of_joining: string
  attendance_device_id: string // stored `k40UserId`
  shift_start: string
  shift_end: string
  /** Stored `paygrade`: 'P1'..'P5' or ''. Never derived on the client. */
  grade: string
  status: string
  /** Additive, written by nobody yet (verified: no `reportsTo` anywhere in js/ or firestore.rules, 17 Dec). Read when present. */
  reports_to: string
}

/** user_profiles/{uid}. Stored fields: js/profile.js:597-606. `banner` and `ask_me` are ADDITIVE fields written by the portal. */
export interface ProfileRecord {
  uid: string
  username: string
  display_name: string
  job_title: string
  department: string
  about: string
  photo_url: string
  name_color: string
  banner: { a: string; b: string } | null
  ask_me: string[]
  reports_to: string
  /** ADDITIVE, nobody writes it yet: the person's Employee doc id, so a directory row can be joined to a reportsTo without reading `employees`. */
  emp_id: string
}

/** The public face of a person: only what the directory is allowed to show (no pay, no CNIC, no phone). */
export interface PublicPerson {
  /** Route id: the Firebase uid when a profile exists, else the Employee doc id. */
  id: string
  /** Employee doc id when known (from the employees join for owner/manager, or the additive profile.empId). */
  empId: string
  username: string
  name: string
  title: string
  department: string
  /** 1..5 or null when no stored grade is readable for this person. Only owner/manager sessions can read it for others. */
  grade: number | null
  about: string
  photoUrl: string
  banner: { a: string; b: string } | null
  askMe: string[]
  /** Whoever this person reports to, as an Employee doc id, a uid or a username: orgchart.ts matches all three. */
  reportsTo: string
}

/** user_accounts/{uid}: planned, server-written (auth-plan.md). Read-only here. */
export interface AccountRecord {
  name: string
  fingerprint_allowed?: boolean
  status?: string
  role?: string
  employee_id?: string
}
