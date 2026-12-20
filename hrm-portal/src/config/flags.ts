// Feature flags. EVERY switch is ON unless the build sets it to an explicit off value (see envOn). Unset, `live`, `on`, `1`, `true`, anything
// else = ON. Only `off`, `0`, `false`, `no`, `disabled` (any case, spaces trimmed) turn one off. The real safety is unchanged: the rules
// refuse what is not published (shown as "needs rules published"), owner-only checks, transactions, and the read-only QA account, which never has a
// write switch on whatever the build says (readOnly below). DECISIONS.md "Switches default ON".
//
// signupBackend: the Sign-up Requests screens (HR side of self sign-up) call the server endpoints in netlify/functions/signup-*.js
// (`signup_requests` is written only by those functions; the rules deny every client). ON by default; turn off with VITE_SIGNUP_BACKEND=off.
//
// On localhost only, `?devsignup=fake` runs the screens against the in-memory fake API (tests and screenshots).
export type SignupMode = 'off' | 'live' | 'fake'

/** An env value is ON unless it is an explicit off word. Unset (undefined/empty) is ON. */
export const OFF_WORDS = ['off', '0', 'false', 'no', 'disabled']
export function envOn(v: string | undefined | null): boolean {
  if (v == null) return true
  return !OFF_WORDS.includes(String(v).trim().replace(/^["']|["']$/g, '').trim().toLowerCase())
}

export function signupMode(opts: { devAllowed: boolean; search?: string; stored?: string | null; env?: string }): SignupMode {
  if (opts.devAllowed) {
    const q = new URLSearchParams(opts.search || '').get('devsignup')
    if (q === 'fake' || opts.stored === 'fake') return 'fake'
  }
  return envOn(opts.env ?? import.meta.env.VITE_SIGNUP_BACKEND) ? 'live' : 'off'
}

export const DEV_SIGNUP_KEY = 'hrm-portal-devsignup'

// ---- Phase 2 feature flags -------------------------------------------------------------------------------------------
// Each one is ON in a real build unless its env var is an off word (VITE_X=off). A write to a collection whose rules are not published is still refused by Firestore and shown as
// "needs rules published". A simulated localhost session (?devrole, fake adapter) always has them on so screens can be developed and tested.
//
//   selfService   VITE_SELF_SERVICE         workers CREATE leave_requests / advance_requests (own) and attendance_requests, and read
//                                                their own advance_requests; owner/manager decide attendance_requests. Today's
//                                                firestore.rules refuse every one of those (leave_requests create is isHrmExcuser only;
//                                                advance_requests is isOM only; attendance_requests has no match block).
//   kiosk         VITE_KIOSK_REQUESTS       the kiosk_requests collection (rules: hrm-portal/rules/kiosk_requests.rules.txt, PROPOSED)
//   announcements VITE_ANNOUNCEMENTS        announcements + announcement_reads (rules: hrm-portal/rules/announcements.rules.txt, PROPOSED)
//
// Phase 3 WRITE flags. Reads of these collections are always allowed (the screens show the data as it is); only writes are refused while off, by the
// gate (data/gate.ts) AND by the screens, which say so instead of offering the button.
//   shiftSettingsWrite  VITE_SHIFT_SETTINGS_WRITE   Shift Timings Save: writes hrm_policies/main (shiftTemplates) + policy_change_log + hrm_notifications,
//                                                       exactly what the main app's _persistPolicyChange writes. Owners afnan/ammar only (firestore.rules isOwner).
//   holidaysWrite       VITE_HOLIDAYS_WRITE         Holidays Confirm and save (Phase 4): writes hrm_policies/main.holidays + policy_change_log + hrm_notifications, exactly what the
//                                                       main app's hshiftSaveHolidays / _persistPolicyChange writes. Owners afnan/ammar only (firestore.rules isOwner).
//   overtimeWrite       VITE_OVERTIME_WRITE         Overtime Approve / Reject: writes overtime_approvals/{emp}_{date} as hovtDecideDay does (afnan/ammar/mustafa).
//   shiftRequestsWrite  VITE_SHIFT_REQUESTS_WRITE   Shift Requests: New request, Approve, Reject (shift_requests, a NEW collection: rules proposal hrm-portal/rules/shift_requests.rules.txt) and the
//                                                       notice to the person. afnan/ammar/mustafa. An approved request changes the person's shift for its days in both engines.
//   correctionsWrite    VITE_CORRECTIONS_WRITE      Attendance correction (Attendance "Corrections", Attendance requests Approve): writes attendance_corrections as
//                                                       hcorrSave does, and attendance_excuses (excuse buttons). afnan/ammar/mustafa.
//
// Phase 5 WRITE flag. Recruitment uses four NEW collections (job_openings, job_applicants, interviews, onboarding_tasks) with no rules in firestore.rules today (proposed:
// hrm-portal/rules/recruitment.rules.txt). Reads are always attempted (a refusal shows the "needs rules" state); every write is refused until the switch is on.
//   recruitmentWrite    VITE_RECRUITMENT_WRITE      hiring requests, add candidates, move stages, notes, interviews, feedback, onboarding ticks. Owners (afnan, ammar) make requests and
//                                                       change them; owners and managers (mustafa, arfat) do everything else, as the proposed rules say.
//
// Phase 6 WRITE flags (people records and money). Reads of employees, advance_requests, loans, employee_exits, pay_rates and the policy are always attempted; writes are
// refused by the gate AND hidden by the screens while the switch is off. Every one writes exactly what the main app writes (see DECISIONS.md P6).
//   employeesWrite  VITE_EMPLOYEES_WRITE  Employee create / edit (employees), and the owner-only "Allow fingerprint sign-in" switch (user_accounts: NEW collection,
//                                              proposed rules in hrm-portal/rules/user_accounts.rules.txt; today's firestore.rules refuse it).
//   exitsWrite      VITE_EXITS_WRITE      Start / edit / move / tick an exit (employee_exits) and Close (also writes employees in the same transaction). afnan/ammar/mustafa.
//   advancesWrite   VITE_ADVANCES_WRITE   Advance approve / reject / mark paid / clear / new (advance_requests + employees.advanceBalance in one transaction).
//   loansWrite      VITE_LOANS_WRITE      Loan request / approve / reject / pause / resume / remove (loans + employees.loanMonthlyDeduction, transactions as plnApprove).
//   policyWrite     VITE_POLICY_WRITE     Policy Engine saves (hrm_policies/main single-key patch + policy_change_log + hrm_notifications), and piece-rate cards (pay_rates).
//
// Phase 7 WRITE flag (payroll, the last phase). Reads of payslips, payroll_runs, employee_purchases and piece_paid are always attempted; every write is refused by the gate AND hidden by
// the screens while the switch is off. It covers approve, unapprove and mark paid, and so every side effect of mark paid (the employee balances, loans, advance_requests, employee_purchases
// billing and the piece_paid locks): they are one transaction, so they are all on or all off. afnan/ammar/mustafa (the main app's _canManagePayslips).
//   payrollWrite    VITE_PAYROLL_WRITE    Payslip Approve / Unapprove / Mark paid / Pay selected, exactly the main app's pindApprove, pindUnapprove and _payMarkPaidTx.
export type FeatureKey =
  | 'selfService' | 'kiosk' | 'announcements' | 'shiftSettingsWrite' | 'holidaysWrite' | 'overtimeWrite' | 'correctionsWrite' | 'shiftRequestsWrite' | 'recruitmentWrite'
  | 'employeesWrite' | 'exitsWrite' | 'advancesWrite' | 'loansWrite' | 'policyWrite' | 'payrollWrite' | 'pieceRates'

const ENV_NAME: Record<FeatureKey, string> = {
  selfService: 'VITE_SELF_SERVICE',
  kiosk: 'VITE_KIOSK_REQUESTS',
  announcements: 'VITE_ANNOUNCEMENTS',
  shiftSettingsWrite: 'VITE_SHIFT_SETTINGS_WRITE',
  holidaysWrite: 'VITE_HOLIDAYS_WRITE',
  overtimeWrite: 'VITE_OVERTIME_WRITE',
  correctionsWrite: 'VITE_CORRECTIONS_WRITE',
  shiftRequestsWrite: 'VITE_SHIFT_REQUESTS_WRITE',
  recruitmentWrite: 'VITE_RECRUITMENT_WRITE',
  employeesWrite: 'VITE_EMPLOYEES_WRITE',
  exitsWrite: 'VITE_EXITS_WRITE',
  advancesWrite: 'VITE_ADVANCES_WRITE',
  loansWrite: 'VITE_LOANS_WRITE',
  policyWrite: 'VITE_POLICY_WRITE',
  payrollWrite: 'VITE_PAYROLL_WRITE',
  pieceRates: 'VITE_PIECE_RATES',
}

/** The keys that switch a WRITE on. The read-only QA account never has any of them on, in any build (the simulation included). */
export const WRITE_FEATURES: FeatureKey[] = [
  'shiftSettingsWrite', 'holidaysWrite', 'overtimeWrite', 'correctionsWrite', 'shiftRequestsWrite', 'recruitmentWrite',
  'employeesWrite', 'exitsWrite', 'advancesWrite', 'loansWrite', 'policyWrite', 'payrollWrite',
]

/** The ONE switch that is OFF unless the build says so (the owner turned the piece rate engine off, Dec 2026). `pieceRates` hides the Piece Rates nav entry and
 *  route and says "piece rate off" on payroll for piece people. Turn it back on with VITE_PIECE_RATES=on (any ON word below), or the localhost simulation. */
export const DEFAULT_OFF_FEATURES: FeatureKey[] = ['pieceRates']
export const ON_WORDS = ['on', 'live', '1', 'true', 'yes', 'enabled']
export function featureOn(key: FeatureKey, opts: { dev: boolean; env?: Record<string, string | undefined>; readOnly?: boolean }): boolean {
  if (opts.readOnly && WRITE_FEATURES.includes(key)) return false
  if (opts.dev) return true
  const env = opts.env ?? (import.meta.env as Record<string, string | undefined>)
  const v = env[ENV_NAME[key]]
  if (DEFAULT_OFF_FEATURES.includes(key)) return v != null && ON_WORDS.includes(String(v).trim().replace(/^["']|["']$/g, '').trim().toLowerCase())
  return envOn(v)
}
export const FEATURE_ENV = ENV_NAME
