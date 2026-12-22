// What a worker is offered on "Apply for loan": ONE figure and the months it can be paid back over. Everything comes from the staff side's own plan (ppolLoanPlan), never a second set of rules:
// the grade limits, the one-loan-at-a-time rule, the wait after a finished loan and the service rule all decide here exactly as they do when HR approves. The worker never sees why a
// loan is not offered: no offer is `null`, and the screen says "No loan available right now" and nothing else.
import { ppolPolicy, ppolLoanLimits, ppolLoanPlan } from '@/logic/ppol'
import { LM_TRACK_MAX } from '@/logic/loanMonths'

export interface LoanOffer {
  /** The one figure shown: the most this person can ask for that HR could approve, in whole rupees. */
  amount: number
  /** Months the payback can run over, fewest first (the staff months track, 1 to 12, cut to what the grade allows for this amount). */
  months: number[]
}
export interface LoanOfferInput {
  /** The person's own employee record, with `_id`. */
  emp: Record<string, unknown>
  /** The loan terms copy workers can read (paygrades, loanTable, loanRules), or null when it is missing. */
  terms: Record<string, unknown> | null
  /** The person's own loans, every status. */
  loans: Array<Record<string, unknown>>
  /** Today in Karachi, YYYY-MM-DD. */
  today: string
}

const NICE = 100
const ctx = (i: LoanOfferInput) => ({ today: i.today, loans: i.loans, joinDateProvisional: !i.emp.joinDate })
/** The plan staff would see for this amount and months (months null = the fewest that fit). */
export const loanOfferPlan = (i: LoanOfferInput, amount: number, months: number | null) => ppolLoanPlan(i.emp, amount, months, ppolPolicy(i.terms), ctx(i))

export function loanOffer(i: LoanOfferInput): LoanOffer | null {
  if (!i.terms || typeof i.terms !== 'object' || !i.emp) return null
  const pol = ppolPolicy(i.terms)
  const lim = ppolLoanLimits(i.emp, pol)
  if (!lim.ok || lim.maxAmount < 1) return null
  const hi = Math.min(LM_TRACK_MAX, lim.maxMonths)
  if (hi < 1) return null
  // any eligibility reason (one loan at a time, wait after a finished loan, service) = no offer; the worker is not told which
  if (loanOfferPlan(i, lim.maxAmount, hi).reasons.length) return null
  const fits = (a: number) => loanOfferPlan(i, a, hi).problems.length === 0
  // the largest amount that can still be repaid inside the longest term under the monthly cap (the amount never goes above the grade's own limit)
  let a = lim.maxAmount
  if (!fits(a)) {
    let lo = 0
    let top = a
    while (top - lo > 1) {
      const mid = Math.floor((lo + top) / 2)
      if (fits(mid)) lo = mid
      else top = mid
    }
    a = lo
    const clean = Math.floor(a / NICE) * NICE
    if (clean >= 1 && fits(clean)) a = clean
  }
  if (a < 1) return null
  const plan = loanOfferPlan(i, a, hi)
  const lo = Math.max(1, plan.minMonths ?? 1)
  if (lo > hi) return null
  const months: number[] = []
  for (let m = lo; m <= hi; m++) months.push(m)
  return { amount: a, months }
}

/** What comes off the pay each month if the person picks `months`; null when that choice is not on offer. */
export function loanMonthlyCut(i: LoanOfferInput, offer: LoanOffer, months: number): number | null {
  if (!offer.months.includes(months)) return null
  const p = loanOfferPlan(i, offer.amount, months)
  return p.problems.length ? null : p.installment
}

export const REASON_MIN = 5
export const reasonOk = (s: string) => s.replace(/\s+/g, ' ').trim().length >= REASON_MIN

// The copy of the loan terms workers may read (hrm_public/loanTerms). Only the three keys the plan needs; a key the policy has not stored is left out, so the worker side falls back to the same defaults staff get.
export const LOAN_TERMS_DOC = 'loanTerms'
export const LOAN_TERMS_KEYS = ['paygrades', 'loanTable', 'loanRules'] as const
export function loanTermsOf(policy: Record<string, unknown> | null | undefined, now: number, by: string): Record<string, unknown> {
  const out: Record<string, unknown> = { updatedAt: now, updatedBy: by }
  for (const k of LOAN_TERMS_KEYS) if (policy && policy[k] !== undefined && policy[k] !== null) out[k] = policy[k]
  return out
}
export function loanTermsSame(copy: Record<string, unknown> | null | undefined, policy: Record<string, unknown> | null | undefined): boolean {
  if (!copy) return false
  return LOAN_TERMS_KEYS.every((k) => JSON.stringify(copy[k] ?? null) === JSON.stringify(policy?.[k] ?? null))
}
