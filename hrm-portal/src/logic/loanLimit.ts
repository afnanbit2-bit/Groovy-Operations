// loan_limits/{employeeId}: the one document a worker may read about what they can borrow (written by an owner or manager, never by a worker). It carries the output of the staff
// ppolLoanLimits (logic/ppol.ts, parity-tested with the main app) plus the policy's interest, so the portal never keeps a second copy of the grade rules. Shape: hrm-portal/rules/loan-requests-shape.md.
import { ppolPolicy, ppolLoanLimits } from '@/logic/ppol'

export const LOAN_LIMIT_KEYS = ['employeeId', 'grade', 'ok', 'maxAmount', 'maxMonths', 'cap', 'interestPct', 'basisAmount', 'basisKind', 'updatedAt', 'updatedBy'] as const
const GRADES = ['P1', 'P2', 'P3', 'P4', 'P5']

/** Flat interest in whole rupees, the one rounding half up (as the staff plan does). The result is always within 0.5 rupee of principal x pct / 100, the bound the rules check. */
export function loanInterest(principal: number, pct: number): number {
  const exact = (principal * pct) / 100
  const r = Math.round(Math.round(pct * 10) * principal / 1000)
  if (Math.abs(r * 100 - principal * pct) <= 50) return r
  return Math.round(exact)
}

/** The document for one person under the policy, or null when there is no id. A person with no basis gets ok:false and zero limits (the staff function says so too). */
export function loanLimitOf(emp: Record<string, unknown> | null | undefined, policy: Record<string, unknown> | null | undefined, now: number, by: string): Record<string, unknown> | null {
  const id = emp && typeof emp._id === 'string' ? emp._id : ''
  if (!id) return null
  const pol = ppolPolicy(policy)
  const lim = ppolLoanLimits(emp, pol)
  const stored = typeof emp!.paygrade === 'string' ? (emp!.paygrade as string) : ''
  // the rules take P1..P5 only: a person with no basis has no computed grade, so the stored one (or P1) stands in; ok:false and zero limits mean it is never used
  const grade = GRADES.includes(lim.grade) ? lim.grade : GRADES.includes(stored) ? stored : 'P1'
  const ok = lim.ok === true
  return {
    employeeId: id,
    grade,
    ok,
    maxAmount: ok ? lim.maxAmount : 0,
    maxMonths: ok ? lim.maxMonths : 0,
    cap: ok ? lim.cap : 0,
    interestPct: pol.loanRules.interestPct,
    basisAmount: lim.basisAmount || 0,
    basisKind: String(lim.basis || ''),
    updatedAt: now,
    updatedBy: by,
  }
}
/** Same content, ignoring the stamp (updatedAt / updatedBy). */
export function loanLimitSame(have: Record<string, unknown> | null | undefined, next: Record<string, unknown> | null | undefined): boolean {
  if (!have || !next) return false
  return LOAN_LIMIT_KEYS.filter((k) => k !== 'updatedAt' && k !== 'updatedBy').every((k) => have[k] === next[k])
}
