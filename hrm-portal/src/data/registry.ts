// Doctype registry shim (plan section 17). Translates a Frappe-style doctype name to OUR existing collection and field names, and
// carries the per-doctype SCOPE (plan section 24). NO data is migrated and no stored field is renamed: this table is the only place
// the two vocabularies meet.
//
// scope = the widest read a WORKER session may make through this doctype:
//   own  - only the person's own documents (by employee doc id, or by an equality on the owner field)
//   team - only documents of people in an explicit id list (needs a hierarchy; none exists yet, so no Phase 1 doctype uses it)
//   all  - the collection may be listed (the rules already let every signed-in user read it)
// Owner and manager sessions may always list (the rules allow them); a worker never issues a broad query because Firestore rejects a
// broad query that the rules cannot prove safe, and it fails the whole call (vue-portal-plan.md section 24).
//
// Every collection and field below was read from the repo, cited per line.

export type Scope = 'own' | 'team' | 'all'

export interface FieldMap {
  /** Portal (Frappe) field name -> stored Firestore field name. */
  [portalField: string]: string
}

export interface DoctypeDef {
  /** Frappe-style doctype name, the registry key. */
  doctype: string
  collection: string
  scope: Scope
  fields: FieldMap
  /**
   * How a worker's OWN documents are found:
   *  - { kind: 'docId', fallbackField }: the doc id is the person's empId (claim). With no claim, query `fallbackField` == the
   *    session's username (js/hrm.js:70 matches `allEmployees.find(x => x.username === session.u)`).
   *  - { kind: 'field', field }: documents carrying the person's empId in `field` (payslips/leave: js/payroll-history.js:473, js/hrm-leave.js:277).
   *  - { kind: 'uid' }: the doc id is the Firebase uid (user_profiles, js/profile.js:611).
   */
  own: { kind: 'docId'; fallbackField: string } | { kind: 'field'; field: string } | { kind: 'uid' } | null
  /** Portal fields a signed-in person may write on their own document (everything else is refused by `ScopedStore.saveOwn`). */
  writable?: string[]
}

export const REGISTRY: Record<string, DoctypeDef> = {
  // employees: firestore.rules:831 (read: signed-in and not fulfilment today; being restricted to owner, manager and the own record).
  Employee: {
    doctype: 'Employee',
    collection: 'employees',
    scope: 'own',
    own: { kind: 'docId', fallbackField: 'username' },
    fields: {
      employee_name: 'name',
      user_id: 'username',
      designation: 'designation',
      department: 'department',
      date_of_joining: 'joinDate',
      attendance_device_id: 'k40UserId',
      shift_start: 'shiftStart',
      shift_end: 'shiftEnd',
      grade: 'paygrade',
      status: 'status',
      reports_to: 'reportsTo',
    },
  },
  // user_profiles: firestore.rules:1742 (read: any signed-in user; create/update: own uid). Fields: js/profile.js:597-606.
  'User Profile': {
    doctype: 'User Profile',
    collection: 'user_profiles',
    scope: 'all',
    own: { kind: 'uid' },
    fields: {
      uid: 'uid',
      username: 'username',
      display_name: 'displayName',
      job_title: 'jobTitle',
      department: 'department',
      about: 'about',
      photo_url: 'photoUrl',
      name_color: 'nameColor',
      banner: 'banner',
      ask_me: 'askMe',
      reports_to: 'reportsTo',
      emp_id: 'empId',
    },
    // The edit drawer in the approved mock changes exactly these. Name, title and department stay HR's / the main app's.
    writable: ['about', 'photo_url', 'banner', 'ask_me'],
  },
  // user_accounts: planned by the auth thread (auth-plan.md 3.1, 18): one doc per uid, server-written, `fingerprintAllowed` boolean.
  // VERIFIED ABSENT today: no `match /user_accounts` in firestore.rules (so a read is denied) and no code reads it. The portal
  // reads it read-only and treats a denied or missing read as "unknown"; it never writes it.
  'User Account': {
    doctype: 'User Account',
    collection: 'user_accounts',
    scope: 'own',
    own: { kind: 'uid' },
    fields: { fingerprint_allowed: 'fingerprintAllowed', status: 'status', role: 'role', employee_id: 'employeeId' },
  },
  // payslips: firestore.rules:904. Owner link is `employeeId` (js/payroll-history.js:473). Not read in Phase 1; registered so the
  // scope rule exists before the screen does (Phase 2).
  'Salary Slip': {
    doctype: 'Salary Slip',
    collection: 'payslips',
    scope: 'own',
    own: { kind: 'field', field: 'employeeId' },
    fields: { employee: 'employeeId' },
  },
  // leave_requests: js/hrm-leave.js:277 (`where('employeeId','==',empId)`). Not read in Phase 1 (Phase 2).
  'Leave Application': {
    doctype: 'Leave Application',
    collection: 'leave_requests',
    scope: 'own',
    own: { kind: 'field', field: 'employeeId' },
    fields: { employee: 'employeeId' },
  },
}

export function doctypeDef(doctype: string): DoctypeDef {
  const d = REGISTRY[doctype]
  if (!d) throw new Error(`Unknown doctype: ${doctype}`)
  return d
}

/** Stored doc to portal (Frappe-named) object. Unmapped stored fields are dropped on purpose: a screen sees only what is registered. */
export function fromStored<T = Record<string, unknown>>(doctype: string, raw: { id: string } & Record<string, unknown>): T {
  const d = doctypeDef(doctype)
  const out: Record<string, unknown> = { name: raw.id }
  for (const [portal, stored] of Object.entries(d.fields)) if (stored in raw) out[portal] = raw[stored]
  return out as T
}

/** Portal patch to stored patch. Only registered fields; used by writes (after the `writable` check). */
export function toStored(doctype: string, patch: Record<string, unknown>): Record<string, unknown> {
  const d = doctypeDef(doctype)
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(patch)) {
    const stored = d.fields[k]
    if (!stored) throw new Error(`${doctype}: field "${k}" is not registered`)
    out[stored] = v
  }
  return out
}

export function storedField(doctype: string, portalField: string): string {
  const s = doctypeDef(doctype).fields[portalField]
  if (!s) throw new Error(`${doctype}: field "${portalField}" is not registered`)
  return s
}
