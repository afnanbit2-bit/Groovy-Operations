// The worker Home cards (My loan, My advances, My leave): what each card shows, worked out from the person's OWN rows. Pure functions; the caller passes the rows and `today`.
// Money is whole rupees (pkr from logic/payslip). A figure that cannot be worked out is null, never an invented number.
import { plnLeft } from './loans'
import type { LoanRow } from '@/stores/loans'
import type { AdvanceRequest } from './requests'
import { advAsked } from './workerRequests'
import type { LeaveRow, LeavePolicy } from './leave'
import { balance } from './leave'
import { PAID_TYPES, TYPE_NAME, type PaidType } from './leaveBoard'

/** "Rs 42,000", as in the approved mock. */
export const rs = (n: number): string => 'Rs ' + Math.round(Number(n) || 0).toLocaleString('en-US')
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** "19 Dec" from a stored time in ms (Karachi day). */
export function dayMon(ms: number): string {
  const d = new Date(ms + 5 * 3600000)
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`
}
/** "Tue 29 Dec" from an ISO day. */
export function wdDayMon(iso: string): string {
  const t = Date.parse(iso + 'T00:00:00Z')
  return isNaN(t) ? iso : `${WD[new Date(t).getUTCDay()]} ${+iso.slice(8, 10)} ${MON[+iso.slice(5, 7) - 1]}`
}

// ---- My loan -------------------------------------------------------------------------------------------------------------
export type LoanCard = { kind: 'none' } | { kind: 'pending'; amount: number } | { kind: 'loan'; paused: boolean; total: number; left: number; pct: number; monthly: number; monthsLeft: number | null; paid: number; months: number | null }
export function loanCard(rows: LoanRow[]): LoanCard {
  const live = rows.find((l) => l.status === 'active') || rows.find((l) => l.status === 'paused')
  if (live) {
    const total = Number(live.totalAmount) || 0
    const left = Math.max(0, plnLeft(live))
    const monthly = Number(live.monthlyDeduction) || 0
    return {
      kind: 'loan', paused: live.status === 'paused', total, left,
      pct: total > 0 ? Math.max(0, Math.min(100, Math.round(((total - left) / total) * 100))) : 0,
      monthly, monthsLeft: monthly > 0 ? Math.ceil(left / monthly) : null,
      paid: (live.paymentHistory || []).length, months: Number(live.calcMonths) || Number(live.totalMonths) || null,
    }
  }
  const wait = rows.find((l) => l.status === 'pending')
  return wait ? { kind: 'pending', amount: Number(wait.totalAmount) || 0 } : { kind: 'none' }
}

// ---- My advances ---------------------------------------------------------------------------------------------------------
export interface AdvanceCard { none: boolean; toDeduct: number; nextDeduction: number; pendingCount: number; pendingAmount: number; latest: { amount: number; day: string; text: string } | null }
const ADV_TEXT: Record<string, string> = { pending: 'with HR', approved: 'approved', paid: 'paid out, to be taken from your pay', cleared: 'taken from your pay', rejected: 'not approved' }
/** An approved or paid advance is still to be deducted until payroll clears it. Workers repay by full deduction, so the next deduction is the whole of what is left, unless a manager split it. */
export function advanceCard(rows: AdvanceRequest[]): AdvanceCard {
  const owing = rows.filter((a) => a.status === 'approved' || a.status === 'paid')
  const left = (a: AdvanceRequest) => Math.max(0, Math.round(Number(a.remainingBalance ?? a.amount) || 0))
  const toDeduct = owing.reduce((s, a) => s + left(a), 0)
  const nextDeduction = owing.reduce((s, a) => {
    const plan = Math.max(1, Math.round(Number(a.monthDeductionPlan) || 1))
    return s + Math.min(left(a), Math.ceil((Number(a.amount) || 0) / plan))
  }, 0)
  const pend = rows.filter((a) => a.status === 'pending')
  const l = rows[0]
  return {
    none: rows.length === 0, toDeduct, nextDeduction, pendingCount: pend.length, pendingAmount: pend.reduce((s, a) => s + advAsked(a), 0),
    latest: l ? { amount: l.status === 'pending' || l.status === 'rejected' ? advAsked(l) : Number(l.amount) || 0, day: dayMon(l.requestedAt), text: ADV_TEXT[l.status] || String(l.status) } : null,
  }
}

// ---- My leave ------------------------------------------------------------------------------------------------------------
export interface LeaveLine { type: PaidType; name: string; remaining: number; allowance: number; pct: number }
export interface LeaveCardData { lines: LeaveLine[]; next: { text: string } | null }
/** `bal` = the person's balance with the automatic days already in it (the leave store's balanceFor); without it the days left come from requests alone, as before. */
export function leaveCard(policy: LeavePolicy, rows: LeaveRow[], empId: string, year: string, today: string, bal?: ReturnType<typeof balance>, skipAnnual = false): LeaveCardData {
  const b = bal || balance(policy, rows, empId, year)
  const lines: LeaveLine[] = []
  for (const t of PAID_TYPES) {
    if (skipAnnual && t === 'annual') continue
    const a = b[t].allowance
    if (a == null) continue
    const rem = Math.max(0, b[t].remaining ?? 0)
    lines.push({ type: t, name: TYPE_NAME[t], remaining: rem, allowance: a, pct: a > 0 ? Math.max(0, Math.min(100, Math.round((rem / a) * 100))) : 0 })
  }
  const nx = rows.filter((r) => r.employeeId === empId && r.status === 'approved' && r.to >= today).sort((x, y) => (x.from < y.from ? -1 : x.from > y.from ? 1 : 0))[0]
  const span = nx ? (nx.to !== nx.from ? `${wdDayMon(nx.from)} to ${wdDayMon(nx.to)}` : wdDayMon(nx.from)) : ''
  const days = nx ? (nx.days === 0.5 ? 'half day' : `${nx.days} ${nx.days === 1 ? 'day' : 'days'}`) : ''
  return { lines, next: nx ? { text: `${span}, ${TYPE_NAME[nx.type] ?? nx.type} (${days})` } : null }
}
