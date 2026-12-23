// Second Firestore database for HRM (PLAN: groovy-project-files/hrm/second-db/PLAN.md). ON by default since cutover; localStorage 'gv_hrm_db' = '0' forces it OFF (QA / kill switch). With the flag off every collection goes to the (default) database,
// exactly as before. Turn on for one browser with localStorage 'gv_hrm_db' = '1' (no URL switch, so a shared link can never flip it); '0' or anything else leaves the constant.
// The ONE routing decision lives here; firestoreAdapter.ts asks `dbIdFor(collection)`.

/** Build-time default. Flip to true only at cutover (after the data is copied and verified). */
export const HRM_DB_ENABLED = true
export const HRM_DB_ID = 'hrm-db'
export const HRM_DB_STORAGE_KEY = 'gv_hrm_db'

/** The collections that live in the `hrm` database. */
export const HRM_DB_COLLECTIONS: ReadonlySet<string> = new Set([
  'employees', 'payslips', 'payroll_runs', 'hrm_policies', 'hrm_policy_public', 'hrm_public', 'leave_adjustments', 'hrm_discounts', 'increment_logs', 'staff_directory',
  'employee_purchases', 'pay_rates', 'piece_paid', 'advance_requests', 'loans', 'policy_change_log', 'attendance_excuses', 'overtime_approvals', 'attendance_corrections',
  'leave_requests', 'employee_exits', 'attendance_requests', 'purchase_prices', 'announcements', 'announcement_reads', 'kiosk_requests', 'shift_requests', 'job_openings',
  'job_applicants', 'interviews', 'onboarding_tasks', 'loan_requests', 'loan_limits',
])
// Deliberately NOT here (stay in the default database): hrm_notifications, user_profiles, user_accounts, signup_requests, activity, settings, pos, gatepasses.

/** The flag: localStorage '0' forces OFF, '1' forces ON, otherwise the constant (a missing/blocked storage means the constant). */
export function hrmDbEnabled(): boolean {
  try {
    if (typeof localStorage !== 'undefined') {
      const v = localStorage.getItem(HRM_DB_STORAGE_KEY)
      if (v === '0') return false // QA / kill switch for one browser: forces OFF
      if (v === '1') return true
    }
  } catch {
    // blocked storage: fall through to the constant
  }
  return HRM_DB_ENABLED
}

/** Database id for a collection: 'hrm-db' when the flag is on and the collection moved, else '(default)'. */
export function dbIdFor(collection: string): string {
  return hrmDbEnabled() && HRM_DB_COLLECTIONS.has(collection) ? HRM_DB_ID : '(default)'
}

/** Thrown when one transaction would touch collections of two databases (Firestore cannot do that). Nothing is written. */
export class CrossDbTransactionError extends Error {
  constructor(collection: string, txDb: string, colDb: string) {
    super(`This transaction runs on database ${txDb} but "${collection}" lives in ${colDb}. A Firestore transaction cannot span two databases. Nothing was changed.`)
    this.name = 'CrossDbTransactionError'
  }
}
