// Payroll screens, pure view logic (Phase 7). No pay figure is calculated here: every figure is the one stored on the payslip, or the one pcorePersonPlan / pcoreStripCounts (the ported
// engine, parity-tested against js/payroll-core.js) decides. This file only groups, sorts, labels and formats.
//   payResultNotes / payAppliedText   js/hrm.js _payResultNotes, _payAppliedText (the sentences, kept word for word)
//   runStatus                         js/hrm.js _payRunStatus (paid / partial / processed) with the draft and approved states the individual flow has
import { pp, pc, pi } from './payAny'
const { _hrmFmtPKR } = pi
const { _payAddDays, _payDocPeriod, _payCycleOf, HRM_PAY_CYCLES } = pp
const { pcorePayable, pcorePersonPlan, pcoreStripCounts, pcorePrevMonthEnd } = pc

export type Row = Record<string, any>
export const fmtPKR: (n: unknown) => string = _hrmFmtPKR
export const pkrPlain = (n: unknown) => Math.round(Number(n) || 0).toLocaleString('en-PK')

/** js/hrm.js _payResultNotes. */
export function payResultNotes(r: { empMissing: boolean; asked: { advance: number; loan: number }; differs: boolean; advance: number; loan: number; loanRest: number; advanceRest: number }): string[] {
  const notes: string[] = []
  const lost = r.empMissing && (r.asked.advance > 0 || r.asked.loan > 0)
  if (r.differs && !r.empMissing) notes.push(`NOTE: the payslip asked for advance ${fmtPKR(r.asked.advance)} and loan ${fmtPKR(r.asked.loan)}, but their balances had changed, so ${fmtPKR(r.advance)} and ${fmtPKR(r.loan)} were applied`)
  if (lost) notes.push('NOTE: the employee record was not found, so no balance was changed')
  if (r.loanRest > 0) notes.push(`${fmtPKR(r.loanRest)} of the loan had no active loan record to go on (only the employee's balance was reduced)`)
  if (r.advanceRest > 0) notes.push(`${fmtPKR(r.advanceRest)} of the advance had no open advance request to go on (only the employee's balance was reduced)`)
  return notes
}
/** js/hrm.js _payAppliedText. */
export function payAppliedText(r: { advance: number; loan: number; loans: Array<{ completed: boolean }>; advances: Array<{ completed: boolean }> }): string {
  const bits: string[] = []
  if (r.advance > 0) bits.push(`advance − ${fmtPKR(r.advance)}`)
  if (r.loan > 0) bits.push(`loan − ${fmtPKR(r.loan)}`)
  if (r.loans.length) bits.push(`${r.loans.length} loan record${r.loans.length === 1 ? '' : 's'} updated${r.loans.some((x) => x.completed) ? ' (completed)' : ''}`)
  if (r.advances.length) bits.push(`${r.advances.length} advance request${r.advances.length === 1 ? '' : 's'} paid down${r.advances.some((x) => x.completed) ? ' (settled)' : ''}`)
  return bits.join(' · ')
}

/** The chip a payslip shows: stored paid + paidExternally is "paid outside the app" (js/hrm.js _payIsOutside: only the boolean true counts). */
export type SlipState = 'draft' | 'approved' | 'paid' | 'paidout'
export function slipState(s: Row): SlipState {
  if (s.status === 'paid') return s.paidExternally === true ? 'paidout' : 'paid'
  return s.status === 'approved' ? 'approved' : 'draft'
}
export const STATE_CHIP: Record<SlipState | 'none' | 'blocked', { label: string; theme: string }> = {
  none: { label: 'No payslip yet', theme: 'gray' }, draft: { label: 'Draft', theme: 'amber' }, approved: { label: 'Approved', theme: 'blue' }, paid: { label: 'Paid', theme: 'green' },
  paidout: { label: 'Paid outside the app', theme: 'violet' }, blocked: { label: 'Cannot be paid', theme: 'red' },
}

/**
 * Why a time-paid slip with Present, Late, Late to absent and Absent all at 0 may be paying full basic by accident, in plain words; '' when the counts are not all zero or it is a piece slip.
 * ALSO '' when attendance is deliberately not counted for the period (treatment 'ignored': the attendance start date is blank or later than the period, the owner's "attendance off" decision):
 * zeros are expected there. It is only for the case where attendance should count but nothing was found. The slip's own `attendance` block says which reason it was.
 */
export function attendanceWarning(s: Row | null | undefined): string {
  if (!s || s.payType === 'piece') return ''
  const a: Row = s.attendance && typeof s.attendance === 'object' ? s.attendance : {}
  if (a.treatment === 'piece' || a.treatment === 'ignored') return ''
  if (n(s.presentDays) || n(s.lateDays) || n(s.lateAbsentEquivalent) || n(s.effectiveAbsentDays)) return ''
  const head = 'No attendance found for this period: Present, Late, Late to absent and Absent are all 0, so the full basic is being paid.'
  if (a.tracked === false) return `${head} This person has no fingerprint (K40) ID on their profile, so no punches can be matched to them.`
  if (Array.isArray(a.failedDays) && a.failedDays.length) return `${head} Attendance for ${a.failedDays.length} day${a.failedDays.length === 1 ? '' : 's'} could not be read; Recalculate once it can.`
  return `${head} Check the fingerprint ID and the attendance for these days before approving.`
}

// ---- the installment of a VARIABLE loan, typed on the payslip (js/payslip-screen.js _pslipInputOf / _pslipWriterInput / _pslipVal; the money is payrollCore's readTyped) ----
/** A loan with no fixed installment (js/payroll-core.js loanVariable): the engine takes nothing for it until the owner types an amount on the slip. Stored as deductionDetail.loan.variable (and loanVariable until entered). */
export function loanIsVariable(s: Row | null | undefined): boolean {
  if (!s || s.payType === 'piece') return false
  const l = s.deductionDetail && s.deductionDetail.loan
  return !!(s.loanVariable || (l && l.variable === true))
}
/** What the box shows for a stored slip: the typed amount, or a deliberate 0 (loan.entered), else blank = "not entered" (_pslipInputOf). */
export function loanTypedText(s: Row | null | undefined): string {
  if (!loanIsVariable(s)) return ''
  const l = (s!.deductionDetail && s!.deductionDetail.loan) || {}
  return n(s!.loanDeduction) > 0 || l.entered === true ? String(n(s!.loanDeduction)) : ''
}
/** The writer input for the box: blank stays '' (NOT entered, the loan keeps its flag), a number is a number, other text is kept so the core flags it (loan-typed-invalid). */
export function loanTypedInput(text: string): { loanDeduction: string | number } {
  const t = String(text ?? '').trim()
  if (t === '') return { loanDeduction: '' }
  const v = Number(t)
  return { loanDeduction: Number.isFinite(v) ? v : t }
}

export const CYCLE_LABEL = (c: string) => (HRM_PAY_CYCLES[c] ? HRM_PAY_CYCLES[c].label : c)
export const CYCLES = Object.keys(HRM_PAY_CYCLES)

// ---- runs: the payslips that share a payrollRunId (or, with none, a cycle and a period start), plus the legacy payroll_runs header ----
export interface RunRow {
  key: string; id: string; label: string; cycle: string; month: string; periodStart: string; periodEnd: string; payDay: string
  count: number; gross: number; ded: number; net: number; paid: number; approved: number; draft: number; status: 'draft' | 'processed' | 'partial' | 'paid'; legacy: boolean
}
export function runStatus(paid: number, approved: number, count: number): RunRow['status'] {
  if (!count) return 'draft'
  if (paid === count) return 'paid'
  if (paid > 0) return 'partial'
  return approved === count ? 'processed' : 'draft'
}
export const RUN_CHIP: Record<RunRow['status'], { label: string; theme: string }> = { draft: { label: 'Draft', theme: 'gray' }, processed: { label: 'Processed', theme: 'blue' }, partial: { label: 'Partly paid', theme: 'amber' }, paid: { label: 'Paid', theme: 'green' } }
const n = (x: unknown) => (typeof x === 'number' && isFinite(x) ? x : 0)

export function groupRuns(slips: Row[], runs: Row[] = []): RunRow[] {
  const by = new Map<string, Row[]>()
  for (const s of slips) {
    const p = _payDocPeriod(s)
    if (!p) continue
    const key = s.payrollRunId ? String(s.payrollRunId) : `${_payCycleOf(s.cycle || s)}|${p.periodStart}`
    ;(by.get(key) || by.set(key, []).get(key)!).push(s)
  }
  const legacy = new Map(runs.map((r) => [String(r._id), r]))
  const out: RunRow[] = []
  for (const [key, list] of by) {
    const p = _payDocPeriod(list[0])!
    const paid = list.filter((s) => s.status === 'paid').length, approved = list.filter((s) => s.status === 'approved').length
    out.push({
      key, id: key, label: p.label, cycle: _payCycleOf(list[0].cycle || list[0]), month: p.month || String(list[0].month || ''), periodStart: p.periodStart, periodEnd: p.periodEnd, payDay: String(list[0].payDay || ''),
      count: list.length, gross: list.reduce((a, s) => a + n(s.grossSalary), 0), ded: list.reduce((a, s) => a + n(s.totalDeductions), 0), net: list.reduce((a, s) => a + n(s.netPayable), 0),
      paid, approved, draft: list.length - paid - approved, status: runStatus(paid, approved, list.length), legacy: legacy.has(key),
    })
  }
  out.sort((a, b) => (a.periodEnd < b.periodEnd ? 1 : a.periodEnd > b.periodEnd ? -1 : a.cycle < b.cycle ? -1 : 1))
  return out
}

// ---- the register (period sheet): one line per payslip of a run, the totals, and the CSV ----
export interface RegisterRow { n: number; id: string; empId: string; name: string; department: string; grade: string; basic: number; piece: boolean; days: number; present: number; absent: number; gross: number; advance: number; loan: number; purchases: number; other: number; ded: number; net: number; state: SlipState }
export function registerRows(slips: Row[]): RegisterRow[] {
  const sorted = slips.slice().sort((a, b) => String(a.employeeName || '').localeCompare(String(b.employeeName || '')))
  return sorted.map((s, i) => ({
    n: i + 1, id: s._id, empId: s.employeeId, name: String(s.employeeName || ''), department: String(s.department || ''), grade: String(s.paygrade || ''), basic: n(s.basicSalary), piece: s.payType === 'piece',
    days: n(s.workingDays), present: n(s.presentDays), absent: n(s.effectiveAbsentDays), gross: n(s.grossSalary), advance: n(s.advanceDeduction), loan: n(s.loanDeduction), purchases: n(s.purchasingDeduction),
    other: n(s.otherDeductions), ded: n(s.totalDeductions), net: n(s.netPayable), state: slipState(s),
  }))
}
export function registerTotals(rows: RegisterRow[]) {
  const sum = (f: (r: RegisterRow) => number) => rows.reduce((a, r) => a + f(r), 0)
  return { count: rows.length, gross: sum((r) => r.gross), ded: sum((r) => r.ded), net: sum((r) => r.net), advance: sum((r) => r.advance), loan: sum((r) => r.loan), purchases: sum((r) => r.purchases), other: sum((r) => r.other) }
}
const csvCell = (v: unknown) => {
  let s = String(v ?? '')
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s   // a spreadsheet must not run a name as a formula
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}
export function registerCsv(rows: RegisterRow[]): string {
  const head = ['No', 'Employee', 'Department', 'Grade', 'Basic', 'Working days', 'Present', 'Absent', 'Gross', 'Advance', 'Loan', 'Purchases', 'Other', 'Total deductions', 'Net', 'Status']
  const lines = [head.map(csvCell).join(',')]
  for (const r of rows) lines.push([r.n, r.name, r.department, r.grade, r.piece ? 'Piece' : r.basic, r.days, r.present, r.absent, r.gross, r.advance, r.loan, r.purchases, r.other, r.ded, r.net, STATE_CHIP[r.state].label].map(csvCell).join(','))
  const t = registerTotals(rows)
  lines.push(['', 'TOTAL', '', '', '', '', '', '', t.gross, t.advance, t.loan, t.purchases, t.other, t.ded, t.net, ''].map(csvCell).join(','))
  return lines.join('\r\n') + '\r\n'
}

// ---- the Due and All staff tabs: the ported engine's plan per person ----
export interface DueRow { empId: string; name: string; department: string; cycle: string; payType: string; periodStart: string; periodEnd: string; label: string; payDay: string; overdue: boolean; days: number; slip: Row | null; state: SlipState | 'none' }
export function dueRows(emps: Row[], slips: Row[], today: string, pol: unknown): DueRow[] {
  const out: DueRow[] = []
  const byEmp = slipsByEmp(slips)
  for (const e of emps) {
    if (!pcorePayable(e).ok) continue
    const plan = pcorePersonPlan(e, byEmp[e._id] || [], today, pol)
    const r = plan.periods.find((x: Row) => x.state === 'due')
    if (!r) continue
    const overdue = !!r.overdue
    out.push({ empId: e._id, name: String(e.name || ''), department: String(e.department || ''), cycle: plan.cycle, payType: String(e.payType || 'fixed'), periodStart: r.period.periodStart, periodEnd: r.period.periodEnd, label: r.period.label, payDay: r.payDay, overdue, days: r.payDay && today > r.payDay ? daysBetween(r.payDay, today) : 0, slip: r.slip || null, state: r.slip ? slipState(r.slip) : 'none' })
  }
  out.sort((a, b) => b.days - a.days || a.name.localeCompare(b.name))
  return out
}
export function daysBetween(a: string, b: string): number {
  let d = 0
  for (let x = a; x < b && d < 4000; x = _payAddDays(x, 1)) d++
  return d
}
export function slipsByEmp(slips: Row[]): Record<string, Row[]> {
  const m: Record<string, Row[]> = {}
  for (const s of slips) if (s.employeeId) (m[s.employeeId] || (m[s.employeeId] = [])).push(s)
  return m
}
export interface StaffRow { empId: string; name: string; department: string; cycle: string; payType: string; reason: string; paidThrough: string | null; gaps: number; next: { label: string; overdue: boolean } | null }
export function staffRows(emps: Row[], slips: Row[], today: string, pol: unknown, reasonText: (r: string) => string): StaffRow[] {
  const byEmp = slipsByEmp(slips)
  return emps.filter((e) => e && e._id && e.status !== 'inactive').map((e) => {
    const plan = pcorePersonPlan(e, byEmp[e._id] || [], today, pol)
    return { empId: e._id, name: String(e.name || ''), department: String(e.department || ''), cycle: plan.cycle, payType: String(e.payType || 'fixed'), reason: plan.payable ? '' : reasonText(plan.reason), paidThrough: plan.paidThrough || null, gaps: (plan.gaps || []).length, next: plan.nextUnpaid ? { label: plan.nextUnpaid.period.label, overdue: !!plan.nextUnpaid.overdue } : null }
  }).sort((a, b) => a.name.localeCompare(b.name))
}
export function strip(emps: Row[], slips: Row[], today: string, pol: unknown) {
  const refDay = pcorePrevMonthEnd(today)
  return pcoreStripCounts(emps, slipsByEmp(slips), refDay, pol) as { n: number; m: number; refDay: string }
}
