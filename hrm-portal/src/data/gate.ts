// A wrapper around the REAL adapter that refuses every call on a collection whose rules are not published yet (flag OFF). It exists so
// a screen that forgets to check the flag still cannot read or write a collection the rules do not know: the call fails here with a
// DeniedError (shown as "needs rules published") instead of reaching Firestore. Fake adapters are never wrapped (dev and tests).
import { featureOn, type FeatureKey } from '@/config/flags'
import { DeniedError, type DataAdapter, type QueryOpts, type RawDoc, type Tx, type Where } from './types'

interface Gate {
  feature: FeatureKey
  /** Other switches that also open this collection (hrm_policies holds both the shift timings and the holidays). The screen of each feature still checks its own switch. */
  also?: FeatureKey[]
  /** 'all' = every operation; 'worker-write' = only writes by a worker; 'worker' = every operation by a worker; 'write' = every WRITE by anyone (reads stay allowed). */
  scope: 'all' | 'worker' | 'worker-write' | 'write'
  /** A write by an owner or manager also needs this switch (advance_requests: a worker's own request is the `selfService` switch, the approval queue is `advancesWrite`). */
  staffWrite?: FeatureKey
  /** Other switches that also satisfy `staffWrite` (a payment writes advance_requests: it is the payroll switch, not the advances one). */
  staffWriteAlso?: FeatureKey[]
}
export const GATED: Record<string, Gate> = {
  kiosk_requests: { feature: 'kiosk', scope: 'all' },
  announcements: { feature: 'announcements', scope: 'all' },
  announcement_reads: { feature: 'announcements', scope: 'all' },
  attendance_requests: { feature: 'selfService', scope: 'all' },
  leave_requests: { feature: 'selfService', scope: 'worker-write' },
  advance_requests: { feature: 'selfService', scope: 'worker', staffWrite: 'advancesWrite', staffWriteAlso: ['payrollWrite'] },
  // Phase 3: reads allowed, writes only with the flag on
  hrm_public: { feature: 'holidaysWrite', also: ['employeesWrite'], scope: 'write' },
  hrm_policies: { feature: 'shiftSettingsWrite', also: ['holidaysWrite', 'policyWrite'], scope: 'write' },
  policy_change_log: { feature: 'shiftSettingsWrite', also: ['holidaysWrite', 'policyWrite'], scope: 'write' },
  hrm_discounts: { feature: 'policyWrite', scope: 'write' },
  hrm_policy_public: { feature: 'policyWrite', scope: 'write' },
  overtime_approvals: { feature: 'overtimeWrite', scope: 'write' },
  attendance_corrections: { feature: 'correctionsWrite', scope: 'write' },
  attendance_excuses: { feature: 'correctionsWrite', scope: 'write' },
  shift_requests: { feature: 'shiftRequestsWrite', scope: 'write' },
  // Phase 5: recruitment. Reads allowed (a refusal by the rules shows the "needs rules" state), writes only with the flag on.
  job_openings: { feature: 'recruitmentWrite', scope: 'write' },
  job_applicants: { feature: 'recruitmentWrite', scope: 'write' },
  interviews: { feature: 'recruitmentWrite', scope: 'write' },
  onboarding_tasks: { feature: 'recruitmentWrite', scope: 'write' },
  settings: { feature: 'recruitmentWrite', scope: 'write' },
  // Phase 6: people records and money. Reads allowed, writes only with the flag on.
  employees: { feature: 'employeesWrite', also: ['exitsWrite', 'advancesWrite', 'loansWrite', 'payrollWrite'], scope: 'write' },
  user_accounts: { feature: 'employeesWrite', scope: 'write' },
  employee_exits: { feature: 'exitsWrite', scope: 'write' },
  loans: { feature: 'loansWrite', also: ['payrollWrite'], scope: 'write' },
  // a worker's own loan request is the self-service switch; the figure a worker may ask for (loan_limits) is written by owners and managers with the loans switch
  loan_requests: { feature: 'selfService', scope: 'worker-write' },
  loan_limits: { feature: 'loansWrite', also: ['payrollWrite', 'policyWrite'], scope: 'write' },
  pay_rates: { feature: 'policyWrite', scope: 'write' },
  // Phase 7: payroll. Reads allowed, writes only with the flag on (one transaction touches all of these, so the gate refuses it before anything commits).
  payslips: { feature: 'payrollWrite', scope: 'write' },
  payroll_runs: { feature: 'payrollWrite', scope: 'write' },
  employee_purchases: { feature: 'payrollWrite', scope: 'write' },
  piece_paid: { feature: 'payrollWrite', scope: 'write' },
}

export class FeatureOffError extends DeniedError {
  constructor(readonly feature: FeatureKey, collection: string) {
    super(`${collection} needs its rules published first (feature "${feature}" is off).`)
    this.name = 'FeatureOffError'
  }
}

export function gateAdapter(inner: DataAdapter, actorRole: () => 'owner' | 'manager' | 'worker', on: (k: FeatureKey) => boolean = (k) => featureOn(k, { dev: false })): DataAdapter {
  function check(collection: string, write: boolean) {
    const g = GATED[collection]
    if (!g) return
    const worker = actorRole() === 'worker'
    if (write && !worker && g.staffWrite && !on(g.staffWrite) && !(g.staffWriteAlso ?? []).some(on)) throw new FeatureOffError(g.staffWrite, collection)
    if (on(g.feature) || (g.also ?? []).some(on)) return
    if (g.scope === 'all' || (g.scope === 'worker' && worker) || (g.scope === 'worker-write' && worker && write) || (g.scope === 'write' && write)) throw new FeatureOffError(g.feature, collection)
  }
  return {
    get kind() {
      return inner.kind
    },
    async get(c: string, id: string): Promise<RawDoc | null> {
      check(c, false)
      return inner.get(c, id)
    },
    async query(c: string, w: Where[], o?: QueryOpts): Promise<RawDoc[]> {
      check(c, false)
      return inner.query(c, w, o)
    },
    async set(c: string, id: string, d: Record<string, unknown>, o: { merge: boolean }) {
      check(c, true)
      return inner.set(c, id, d, o)
    },
    async add(c: string, d: Record<string, unknown>) {
      check(c, true)
      return inner.add(c, d)
    },
    async remove(c: string, id: string) {
      check(c, true)
      return inner.remove(c, id)
    },
    async update(c: string, id: string, p: Record<string, unknown>) {
      check(c, true)
      return inner.update(c, id, p)
    },
    async transact<T>(body: (tx: Tx) => Promise<T>, opts?: { collection?: string }): Promise<T> {
      // Every staged write is checked BEFORE the transaction starts committing: the checks run as the body stages them, and the body runs before any commit.
      return inner.transact((tx) =>
        body({
          get: (c, id) => (check(c, false), tx.get(c, id)),
          set: (c, id, d) => (check(c, true), tx.set(c, id, d)),
          update: (c, id, p) => (check(c, true), tx.update(c, id, p)),
        }),
        opts,
      )
    },
  }
}
