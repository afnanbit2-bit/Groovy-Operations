// What a worker is offered on "Apply for loan": ONE figure and the months it can be paid back over, worked out from the person's own loan_limits/{employeeId} document
// (refreshed by the loans thread, not by this portal). The worker never sees why: no offer is `null`, and the screen says "No loan available right now".
// The figure is the limit's maxAmount, lowered when the monthly cap cannot carry it over the longest term. Months run from the fewest the cap allows to maxMonths (the staff track, 1 to 12).
import { LM_TRACK_MAX } from '@/logic/loanMonths'

export interface LoanOffer {
  /** The one figure shown: the most this person can ask for, in whole rupees. */
  amount: number
  /** Months the payback can run over, fewest first. */
  months: number[]
}
/** The loan_limits/{employeeId} document, as stored. */
export interface LoanLimitDoc {
  employeeId?: string
  grade?: string
  ok?: boolean
  maxAmount?: number
  maxMonths?: number
  cap?: number
  interestPct?: number
  basisAmount?: number
  basisKind?: string
}
export interface LoanOfferInput {
  /** loan_limits/{own id}; null when missing or unreadable. */
  limit: LoanLimitDoc | null
  /** The person's own employees.loanBalance (above 0 = a loan is running). */
  balance: number
  /** The person's own loans, every status (an open one means nothing is offered). */
  loans: Array<Record<string, unknown>>
}

const NICE = 100
const whole = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) ? n : 0)
/** Flat interest in whole rupees, the one rounding half up (as the staff plan does). The result is always within 0.5 rupee of principal x pct / 100, the bound the rules check. */
export function loanInterest(principal: number, pct: number): number {
  const exact = (principal * pct) / 100
  const r = Math.round(Math.round(pct * 10) * principal / 1000)
  if (Math.abs(r * 100 - principal * pct) <= 50) return r
  return Math.round(exact)
}
const total = (amount: number, pct: number) => amount + loanInterest(amount, pct)
/** What comes off the pay each month for `amount` over `months`: the total rounded up so the loan clears inside the months. */
const cutOf = (amount: number, pct: number, months: number) => Math.ceil(total(amount, pct) / months)

export function loanOffer(i: LoanOfferInput): LoanOffer | null {
  const l = i.limit
  if (!l || typeof l !== 'object' || l.ok !== true) return null
  if (i.balance > 0) return null
  if (i.loans.some((x) => x.status === 'active' || x.status === 'paused' || x.status === 'pending')) return null
  const max = whole(l.maxAmount), cap = whole(l.cap), pct = typeof l.interestPct === 'number' ? l.interestPct : 0
  const hi = Math.min(LM_TRACK_MAX, whole(l.maxMonths))
  if (max < 1 || cap < 1 || hi < 1) return null
  const fits = (a: number) => cutOf(a, pct, hi) <= cap
  // the largest amount that can still be repaid inside the longest term under the monthly cap (never above the limit itself)
  let a = max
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
  const lo = Math.max(1, Math.ceil(total(a, pct) / cap))
  if (lo > hi) return null
  const months: number[] = []
  for (let m = lo; m <= hi; m++) months.push(m)
  return { amount: a, months }
}

/** What comes off the pay each month if the person picks `months`; null when that choice is not on offer. */
export function loanMonthlyCut(i: LoanOfferInput, offer: LoanOffer, months: number): number | null {
  if (!offer.months.includes(months) || !i.limit) return null
  return cutOf(offer.amount, typeof i.limit.interestPct === 'number' ? i.limit.interestPct : 0, months)
}

export const REASON_MIN = 5
export const reasonOk = (s: string) => s.replace(/\s+/g, ' ').trim().length >= REASON_MIN

/** The loan_requests/{employeeId} document, exactly the keys the rules list (hrm-portal/rules/loan-requests-shape.md), for the offered figure over `months`. */
export function loanRequestDoc(a: { empId: string; empName: string; limit: LoanLimitDoc; offer: LoanOffer; months: number; reason: string; user: string; userName: string; now: number }): Record<string, unknown> {
  const pct = typeof a.limit.interestPct === 'number' ? a.limit.interestPct : 0
  const principal = a.offer.amount
  const interestAmount = loanInterest(principal, pct)
  const totalAmount = principal + interestAmount
  const installment = Math.ceil(totalAmount / a.months)
  return {
    id: 'req-' + a.empId,
    employeeId: a.empId,
    employeeName: String(a.empName || '').slice(0, 80),
    reason: a.reason.replace(/\s+/g, ' ').trim(),
    startMonth: '', endMonth: '', paidVia: '', paidOn: '', notes: '',
    approvedBy: '', approvedAt: null, override: null,
    status: 'pending',
    remainingBalance: totalAmount,
    paymentHistory: [],
    eligibility: { ok: true, reasons: [] },
    requestedBy: a.user.toLowerCase(),
    requestedByName: a.userName || '',
    requestedAt: a.now,
    createdVia: 'policy',
    calcInstallment: installment,
    calcMonths: a.months,
    gradeAtApproval: a.limit.grade,
    principal,
    interestAmount,
    totalAmount,
    monthlyDeduction: installment,
    totalMonths: a.months,
    basisAmount: whole(a.limit.basisAmount),
    basisKind: String(a.limit.basisKind || ''),
  }
}
