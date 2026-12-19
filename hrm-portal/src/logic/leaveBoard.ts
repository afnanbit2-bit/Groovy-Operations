// The numbers behind the leave allowance screens (Policy, Balances, My leave): per person used / pending / left for each paid type, half-days taken, unpaid days,
// and the flags ("none left", "running low", "pending"). Everything comes from logic/leave.ts balance(); nothing is stored and nothing is guessed.
import { balance, daysInYear, leaveYearRange, type BalanceLine, type LeavePolicy, type LeaveRow, type LeaveType } from './leave'

export const PAID_TYPES = ['annual', 'casual', 'sick'] as const
export type PaidType = (typeof PAID_TYPES)[number]
export const TYPE_NAME: Record<LeaveType, string> = { annual: 'Annual', casual: 'Casual', sick: 'Sick', unpaid: 'Unpaid' }

/** The ask: a person as the board needs them (the employee record, trimmed). */
export interface BoardPerson { id: string; name: string; dept: string; role: string }

export interface BoardRow {
  person: BoardPerson
  bal: Record<LeaveType, BalanceLine>
  /** approved half-days of a paid type in the leave year */
  halves: number
  /** approved half-days of each paid type */
  halvesBy: Record<PaidType, number>
  /** days of unpaid leave used in the leave year (approved) */
  unpaid: number
  /** requests waiting for a decision (any year) */
  pendingRequests: number
  /** paid types with an allowance and nothing left */
  zero: PaidType[]
  /** paid types with an allowance and one day or less left */
  low: PaidType[]
}

type RowLike = Partial<LeaveRow> & { _id?: string }

/** Approved half-day requests of a paid type that fall in the leave year `year`. */
export function halfDaysOf(rows: RowLike[], empId: string, type: LeaveType, year: string, ys?: unknown): number {
  let n = 0
  for (const r of rows) {
    if (!r || r.employeeId !== empId || r.type !== type || r.status !== 'approved' || r.halfDay !== true) continue
    if (daysInYear(r, year, ys) > 0) n++
  }
  return n
}

export function boardRow(person: BoardPerson, rows: RowLike[], pol: LeavePolicy, year: string): BoardRow {
  const bal = balance(pol, rows, person.id, year)
  const halvesBy = { annual: 0, casual: 0, sick: 0 } as Record<PaidType, number>
  for (const t of PAID_TYPES) halvesBy[t] = halfDaysOf(rows, person.id, t, year, pol.yearStart)
  const zero: PaidType[] = []
  const low: PaidType[] = []
  for (const t of PAID_TYPES) {
    const b = bal[t]
    if (b.allowance == null || b.remaining == null) continue
    if (b.remaining <= 0) zero.push(t)
    else if (b.remaining <= 1) low.push(t)
  }
  return {
    person, bal, halvesBy, zero, low,
    halves: halvesBy.annual + halvesBy.casual + halvesBy.sick,
    unpaid: bal.unpaid.used,
    pendingRequests: rows.filter((r) => r && r.employeeId === person.id && r.status === 'pending').length,
  }
}

export function boardRows(people: BoardPerson[], rows: RowLike[], pol: LeavePolicy, year: string): BoardRow[] {
  return people.map((p) => boardRow(p, rows, pol, year))
}

export interface BoardStats { people: number; departments: number; noneLeft: number; pending: number; halves: number }
export function boardStats(list: BoardRow[]): BoardStats {
  return {
    people: list.length,
    departments: new Set(list.map((r) => r.person.dept)).size,
    noneLeft: list.filter((r) => r.zero.length).length,
    pending: list.reduce((a, r) => a + r.pendingRequests, 0),
    halves: list.reduce((a, r) => a + r.halves, 0),
  }
}

export interface BoardFilter { q: string; dept: string; need: boolean }
export function boardFilter(list: BoardRow[], f: BoardFilter): BoardRow[] {
  const q = f.q.trim().toLowerCase()
  return list.filter((r) => {
    if (f.dept && r.person.dept !== f.dept) return false
    if (q && r.person.name.toLowerCase().indexOf(q) < 0) return false
    if (f.need && !(r.zero.length || r.low.length || r.pendingRequests)) return false
    return true
  })
}

/** "7 half-days" style words: a count of half-days from days (0.5 = 1). */
export const halfDaysFromDays = (d: number) => Math.max(0, Math.round(d * 2))
/** 4 -> "4", 4.5 -> "4.5" */
export const nf = (n: number) => String(Math.round(n * 2) / 2)
export const plural = (n: number, w: string) => nf(n) + ' ' + w + (n === 1 ? '' : 's')

/** The plain rule line shown on Policy, My leave and the request form (one wording, kept in one place). */
export function ruleLine(pol: LeavePolicy): string {
  const set = PAID_TYPES.map((t) => pol.allowance[t]).filter((x): x is number => x != null)
  if (!set.length) return 'Yearly leave days are not set yet.'
  const same = set.every((x) => x === set[0]) && set.length === 3
  if (same) return 'Each type gives ' + set[0] + ' days a year. A half-day counts as 0.5, so you can take up to ' + set[0] * 2 + ' half-days of each type.'
  return 'A half-day counts as 0.5 day of that type\'s yearly allowance, so you can take up to twice as many half-days as days.'
}


// ---- the leave rules text (Policy, My leave and the request form share it) ----------------------------------------------------------------------------------
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const dmWords = (iso: string) => +iso.slice(8, 10) + ' ' + MON[+iso.slice(5, 7) - 1]
/** { title, body } for the "leave year" rule line. */
export function yearRule(pol: LeavePolicy): { title: string; body: string } {
  const ys = pol.yearStart
  const tail = ' Pending requests count against the balance until decided.'
  if (ys === '01-01') return { title: 'The leave year is the calendar year', body: 'It runs 1 Jan to 31 Dec. Balances start fresh each January.' + tail }
  const w = leaveYearRange(2027, ys)
  const start = dmWords(w.from)
  if (ys === '02-29') return { title: 'The leave year starts on 29 Feb', body: 'In a year that is not a leap year it starts on 28 Feb. Balances start fresh on that day.' + tail }
  return { title: 'The leave year starts on ' + start, body: 'It runs ' + start + ' to ' + dmWords(w.to) + '. Balances start fresh each ' + start + '.' + tail }
}
/** The half-day rule line, from the three yearly allowances. */
export function halfDayRule(pol: LeavePolicy): string {
  const set = PAID_TYPES.map((t) => pol.allowance[t]).filter((x): x is number => x != null)
  const base = 'It takes 0.5 day from that type\'s yearly allowance.'
  if (!set.length) return base
  if (set.length === 3 && set.every((x) => x === set[0])) return base + ' With ' + set[0] + ' days that is at most ' + set[0] * 2 + ' half-days of each type a year.'
  return base + ' Each type allows twice as many half-days as it has days.'
}
/** Name of a month number 1..12 and the days it can hold (29 for Feb, so 29 Feb can be chosen). */
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const daysInMonthMax = (m: number) => new Date(Date.UTC(2024, m, 0)).getUTCDate()
