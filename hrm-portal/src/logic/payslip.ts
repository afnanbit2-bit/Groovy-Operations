// Display model of ONE stored payslip (payslips/{id}, built by js/payroll-core.js:917-940) for the worker's "Payslip History" screen
// (mock: portal-mock/screens-c.js PAYSLIPS). Display only: nothing is recalculated here; every figure is the stored one. The pay
// calculation, the PDF and every status change stay in the main app.
export interface SimplePieceLine { variant?: string; qty?: number; pricePaisa?: number; price4?: number; amount?: number }
/** A stored simple-piece line's price as rupees text with 2 to 4 decimals (js/payroll-core.js pcoreSimplePriceText): '12.34', '8.3333'. */
export function simplePriceText(l: SimplePieceLine | null | undefined): string {
  if (!l || typeof l !== 'object') return ''
  let p4: number | null = null
  if (Number.isSafeInteger(l.price4) && (l.price4 as number) >= 0) p4 = l.price4 as number
  else if (Number.isSafeInteger(l.pricePaisa) && (l.pricePaisa as number) >= 0) p4 = (l.pricePaisa as number) * 100
  if (p4 === null) return ''
  let frac = String(p4 % 10000).padStart(4, '0')
  if (frac.slice(2) === '00') frac = frac.slice(0, 2)
  else if (frac.slice(3) === '0') frac = frac.slice(0, 3)
  return Math.floor(p4 / 10000) + '.' + frac
}
export interface SlipRecord {
  name: string
  employee: string
  employee_name?: string
  designation?: string
  department?: string
  month?: string
  cycle?: string
  start_date?: string
  end_date?: string
  period_label?: string
  pay_day?: string
  pay_type?: string
  status?: string
  basic_salary?: number
  working_days?: number
  present_days?: number
  late_days?: number
  late_absent_equivalent?: number
  absent_days?: number
  daily_rate?: number
  absent_deduction?: number
  gross_pay?: number
  advance_deduction?: number
  loan_deduction?: number
  purchase_deduction?: number
  other_deductions?: number
  other_note?: string
  total_deduction?: number
  net_pay?: number
  paid_on?: string
  paid_via?: string
  paid_by?: string
  piece_pay?: number
  /** simple piece pay (payType 'piecesimple'): the sum of its typed variant lines */
  piece_simple_gross?: number
  /** simple piece pay: the typed lines, as stored (pricePaisa; price4 = price in 1/10000 rupee, only on a price with 3 or 4 decimals) */
  piece_simple_lines?: SimplePieceLine[]
  /** simple piece pay: the typed reason of a payslip of PKR 0 */
  zero_pay_reason?: string
  overtime_pay?: number
  /** stored pieceAdjustment (an owner's signed correction on a piece payslip; gross = piece earnings + amount) */
  piece_adjustment?: { amount?: number; reason?: string } | null
  /** stored attendance block: only the unpaid days an owner typed (js/payroll-core.js:736 manualDays, manualDeduction) are read */
  attendance?: { manualDays?: number; manualDeduction?: number } | null
  /** stored deductionDetail (only the balances after this slip are read, for the PDF) */
  deduction_detail?: { advance?: { balanceAfter?: number }; loan?: { balanceAfter?: number }; cap?: { limit?: number; pct?: number; applied?: boolean; cutAmount?: number }; capOverride?: { reason?: string } }
}
const n = (x: unknown) => (typeof x === 'number' && isFinite(x) ? x : 0)

export const SLIP_STATUS: Record<string, { label: string; theme: string }> = {
  draft: { label: 'Draft', theme: 'amber' },
  approved: { label: 'Approved', theme: 'blue' },
  paid: { label: 'Paid', theme: 'green' },
}
export function slipStatus(s: string | undefined) {
  return SLIP_STATUS[String(s || 'draft')] ?? { label: String(s || 'Draft'), theme: 'gray' }
}
export function slipPeriod(r: SlipRecord): string {
  // a start after the end is shown the right way round (display only; the record is not touched)
  const [a, b] = r.start_date && r.end_date && r.start_date > r.end_date ? [r.end_date, r.start_date] : [r.start_date, r.end_date]
  return r.period_label || (a && b ? `${a} to ${b}` : r.month || r.name)
}
/** Newest first by period end (or month), the order of the mock's list. */
export function sortSlips(rows: SlipRecord[]): SlipRecord[] {
  const k = (r: SlipRecord) => r.end_date || (r.month ? r.month + '-31' : '') || ''
  return rows.slice().sort((a, b) => (k(a) < k(b) ? 1 : k(a) > k(b) ? -1 : 0))
}
export interface SlipView {
  gross: number
  deductions: number
  net: number
  lines: Array<{ label: string; sub?: string; amount: number; neg?: boolean }>
  time: Array<{ label: string; value: number }>
}
/** Unpaid days an owner typed on the payslip (js/hrm.js:4002-4003 'Unpaid days (N)'): they reduce the earnings like absence does, they are NOT in totalDeductions. */
export function slipUnpaid(r: SlipRecord): { days: number; amount: number } {
  return { days: n(r.attendance?.manualDays), amount: n(r.attendance?.manualDeduction) }
}
/** A piece payslip's owner adjustment, signed (gross = piece earnings + this). 0 when none. */
export const slipPieceAdj = (r: SlipRecord): number => n(r.piece_adjustment?.amount)
/** The deduction cap (advance + loan + purchases at most deductionCapPct of the gross): the line to show when it cut something on this payslip, or when an owner lifted it (with the reason), else null. */
export function slipCapNote(r: SlipRecord): { en: string; ur: string } | null {
  const o = String(r.deduction_detail?.capOverride?.reason || '').trim()
  if (o) return { en: `Cap overridden by owner: ${o}`, ur: `مالک نے حد ختم کی: ${o}` }
  const c = r.deduction_detail?.cap
  if (!c || c.applied !== true) return null
  const pct = n(c.pct) || 50
  return { en: `Capped at ${pct}% of pay, rest carried to next payslip`, ur: `تنخواہ کے ${pct} فیصد پر حد، باقی اگلی سلپ میں منتقل` }
}
/** The stored figures, arranged like the mock's slip: earnings, time, deductions, net. */
export function slipView(r: SlipRecord): SlipView {
  const lines: SlipView['lines'] = []
  const piece = r.pay_type === 'piece' || r.pay_type === 'piecesimple'
  lines.push({ label: 'Basic salary', sub: piece ? 'Paid by piece' : undefined, amount: piece ? 0 : n(r.basic_salary) })
  if (n(r.overtime_pay)) lines.push({ label: 'Overtime', amount: n(r.overtime_pay) })
  if (n(r.piece_pay)) lines.push({ label: 'Piece earnings', amount: n(r.piece_pay) })
  if (n(r.piece_simple_gross)) lines.push({ label: 'Piece pay', amount: n(r.piece_simple_gross) })
  const adj = slipPieceAdj(r)
  if (adj) lines.push({ label: 'Piece adjustment', sub: r.piece_adjustment?.reason || undefined, amount: Math.abs(adj), neg: adj < 0 })
  const ded: SlipView['lines'] = []
  if (n(r.absent_deduction)) ded.push({ label: `Absent ${n(r.absent_days)} day${n(r.absent_days) === 1 ? '' : 's'}`, sub: r.daily_rate ? `at ${Math.round(n(r.daily_rate)).toLocaleString('en-PK')} a day` : undefined, amount: n(r.absent_deduction), neg: true })
  const up = slipUnpaid(r)
  if (up.amount > 0) ded.push({ label: `Unpaid days (${up.days})`, amount: up.amount, neg: true })
  if (n(r.advance_deduction)) ded.push({ label: 'Advance', amount: n(r.advance_deduction), neg: true })
  if (n(r.loan_deduction)) ded.push({ label: 'Loan', amount: n(r.loan_deduction), neg: true })
  if (n(r.purchase_deduction)) ded.push({ label: 'Purchases', amount: n(r.purchase_deduction), neg: true })
  if (n(r.other_deductions)) ded.push({ label: 'Other', sub: r.other_note || undefined, amount: n(r.other_deductions), neg: true })
  return {
    gross: n(r.gross_pay), deductions: n(r.total_deduction), net: n(r.net_pay), lines: [...lines, ...ded],
    time: [{ label: 'Present', value: n(r.present_days) }, { label: 'Late', value: n(r.late_days) }, { label: 'Late to absent', value: n(r.late_absent_equivalent) }, { label: 'Absent', value: n(r.absent_days) }],
  }
}
export const pkr = (v: number) => 'PKR ' + Math.round(v).toLocaleString('en-PK')
