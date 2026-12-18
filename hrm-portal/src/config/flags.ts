// Feature flags. Defaults are the SAFE state: nothing that needs a server that is not deployed is switched on.
//
// signupBackend: the Sign-up Requests screens (HR side of self sign-up) call server endpoints owned by the sign-up/auth thread
// (`signup_requests` is written only by a server function). None exist in this branch (verified: no signup file under
// netlify/functions/, no signup_requests match in firestore.rules). So the flag is OFF and the screens show an honest
// "backend not deployed" state. Switch on, once the endpoints are live, by building with VITE_SIGNUP_BACKEND=live.
//
// On localhost only, `?devsignup=fake` runs the screens against the in-memory fake API (tests and screenshots).
export type SignupMode = 'off' | 'live' | 'fake'

export function signupMode(opts: { devAllowed: boolean; search?: string; stored?: string | null; env?: string }): SignupMode {
  if (opts.devAllowed) {
    const q = new URLSearchParams(opts.search || '').get('devsignup')
    if (q === 'fake' || opts.stored === 'fake') return 'fake'
  }
  return (opts.env ?? import.meta.env.VITE_SIGNUP_BACKEND) === 'live' ? 'live' : 'off'
}

export const DEV_SIGNUP_KEY = 'hrm-portal-devsignup'

// ---- Phase 2 feature flags -------------------------------------------------------------------------------------------
// Each one is OFF in a real build until Ammar has published the rules it needs and builds with the matching env var set to `live`.
// A simulated localhost session (?devrole, fake adapter) always has them on so screens can be developed and tested.
//
//   selfService   VITE_SELF_SERVICE=live         workers CREATE leave_requests / advance_requests (own) and attendance_requests, and read
//                                                their own advance_requests; owner/manager decide attendance_requests. Today's
//                                                firestore.rules refuse every one of those (leave_requests create is isHrmExcuser only;
//                                                advance_requests is isOM only; attendance_requests has no match block).
//   kiosk         VITE_KIOSK_REQUESTS=live       the kiosk_requests collection (rules: hrm-portal/rules/kiosk_requests.rules.txt, PROPOSED)
//   announcements VITE_ANNOUNCEMENTS=live        announcements + announcement_reads (rules: hrm-portal/rules/announcements.rules.txt, PROPOSED)
//
// Phase 3 WRITE flags. Reads of these collections are always allowed (the screens show the data as it is); only writes are refused while off, by the
// gate (data/gate.ts) AND by the screens, which say so instead of offering the button.
//   shiftSettingsWrite  VITE_SHIFT_SETTINGS_WRITE=live   Shift Timings Save: writes hrm_policies/main (shiftTemplates) + policy_change_log + hrm_notifications,
//                                                       exactly what the main app's _persistPolicyChange writes. Owners afnan/ammar only (firestore.rules isOwner).
//   holidaysWrite       VITE_HOLIDAYS_WRITE=live         Holidays Confirm and save (Phase 4): writes hrm_policies/main.holidays + policy_change_log + hrm_notifications, exactly what the
//                                                       main app's hshiftSaveHolidays / _persistPolicyChange writes. Owners afnan/ammar only (firestore.rules isOwner).
//   overtimeWrite       VITE_OVERTIME_WRITE=live         Overtime Approve / Reject: writes overtime_approvals/{emp}_{date} as hovtDecideDay does (afnan/ammar/mustafa).
//   correctionsWrite    VITE_CORRECTIONS_WRITE=live      Attendance correction (Attendance "Corrections", Attendance requests Approve): writes attendance_corrections as
//                                                       hcorrSave does, and attendance_excuses (excuse buttons). afnan/ammar/mustafa.
//
// Phase 5 WRITE flag. Recruitment uses four NEW collections (job_openings, job_applicants, interviews, onboarding_tasks) with no rules in firestore.rules today (proposed:
// hrm-portal/rules/recruitment.rules.txt). Reads are always attempted (a refusal shows the "needs rules" state); every write is refused until the switch is on.
//   recruitmentWrite    VITE_RECRUITMENT_WRITE=live      Post a job, add candidates, move stages, notes, interviews, feedback, onboarding ticks. Owners (afnan, ammar) post and
//                                                       change openings; owners and managers (mustafa, arfat) do everything else, as the proposed rules say.
//
// Phase 6 WRITE flags (people records and money). Reads of employees, advance_requests, loans, employee_exits, pay_rates and the policy are always attempted; writes are
// refused by the gate AND hidden by the screens while the switch is off. Every one writes exactly what the main app writes (see DECISIONS.md P6).
//   employeesWrite  VITE_EMPLOYEES_WRITE=live  Employee create / edit (employees), and the owner-only "Allow fingerprint sign-in" switch (user_accounts: NEW collection,
//                                              proposed rules in hrm-portal/rules/user_accounts.rules.txt; today's firestore.rules refuse it).
//   exitsWrite      VITE_EXITS_WRITE=live      Start / edit / move / tick an exit (employee_exits) and Close (also writes employees in the same transaction). afnan/ammar/mustafa.
//   advancesWrite   VITE_ADVANCES_WRITE=live   Advance approve / reject / mark paid / clear / new (advance_requests + employees.advanceBalance in one transaction).
//   loansWrite      VITE_LOANS_WRITE=live      Loan request / approve / reject / pause / resume / remove (loans + employees.loanMonthlyDeduction, transactions as plnApprove).
//   policyWrite     VITE_POLICY_WRITE=live     Policy Engine saves (hrm_policies/main single-key patch + policy_change_log + hrm_notifications), and piece-rate cards (pay_rates).
//
// Phase 7 WRITE flag (payroll, the last phase). Reads of payslips, payroll_runs, employee_purchases and piece_paid are always attempted; every write is refused by the gate AND hidden by
// the screens while the switch is off. It covers approve, unapprove and mark paid, and so every side effect of mark paid (the employee balances, loans, advance_requests, employee_purchases
// billing and the piece_paid locks): they are one transaction, so they are all on or all off. afnan/ammar/mustafa (the main app's _canManagePayslips).
//   payrollWrite    VITE_PAYROLL_WRITE=live    Payslip Approve / Unapprove / Mark paid / Pay selected, exactly the main app's pindApprove, pindUnapprove and _payMarkPaidTx.
export type FeatureKey =
  | 'selfService' | 'kiosk' | 'announcements' | 'shiftSettingsWrite' | 'holidaysWrite' | 'overtimeWrite' | 'correctionsWrite' | 'recruitmentWrite'
  | 'employeesWrite' | 'exitsWrite' | 'advancesWrite' | 'loansWrite' | 'policyWrite' | 'payrollWrite'

const ENV_NAME: Record<FeatureKey, string> = {
  selfService: 'VITE_SELF_SERVICE',
  kiosk: 'VITE_KIOSK_REQUESTS',
  announcements: 'VITE_ANNOUNCEMENTS',
  shiftSettingsWrite: 'VITE_SHIFT_SETTINGS_WRITE',
  holidaysWrite: 'VITE_HOLIDAYS_WRITE',
  overtimeWrite: 'VITE_OVERTIME_WRITE',
  correctionsWrite: 'VITE_CORRECTIONS_WRITE',
  recruitmentWrite: 'VITE_RECRUITMENT_WRITE',
  employeesWrite: 'VITE_EMPLOYEES_WRITE',
  exitsWrite: 'VITE_EXITS_WRITE',
  advancesWrite: 'VITE_ADVANCES_WRITE',
  loansWrite: 'VITE_LOANS_WRITE',
  policyWrite: 'VITE_POLICY_WRITE',
  payrollWrite: 'VITE_PAYROLL_WRITE',
}

/** The keys that switch a WRITE on. The read-only QA account never has any of them on, in any build (the simulation included). */
export const WRITE_FEATURES: FeatureKey[] = [
  'shiftSettingsWrite', 'holidaysWrite', 'overtimeWrite', 'correctionsWrite', 'recruitmentWrite',
  'employeesWrite', 'exitsWrite', 'advancesWrite', 'loansWrite', 'policyWrite', 'payrollWrite',
]

export function featureOn(key: FeatureKey, opts: { dev: boolean; env?: Record<string, string | undefined>; readOnly?: boolean }): boolean {
  if (opts.readOnly && WRITE_FEATURES.includes(key)) return false
  if (opts.dev) return true
  const env = opts.env ?? (import.meta.env as Record<string, string | undefined>)
  return env[ENV_NAME[key]] === 'live'
}
export const FEATURE_ENV = ENV_NAME
