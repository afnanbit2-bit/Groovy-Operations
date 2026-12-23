// Saving and recalculating a payroll DRAFT: the pure parts (no database, no screen). The money is pcoreComputeSlip (parity proven); this file adds what the portal needs around it:
//   * the attendance tally of the COUNTED days of a period from the portal's attendance logic (the same job as js/payroll-individual.js _pindAttendance over js/hrm.js
//     _computeAttendanceRange; the pure range maths is logic/attendance.ts computeRange, parity proven in attendance.parity.test.ts);
//   * a fresh span reader built on the read-only attendance source (never a cached day: a device that uploads a closed day late must change the draft's inputs);
//   * the "inputs changed since this draft was calculated" detector: a hash of the attendance, the policy, the balances, the loans, the carried shortfall and the purchases that the
//     draft was made from, stored in the draft as `deductionDetail.draftStamp` (a registered field, so the rules, the registry and GRVY Ops all keep working; GRVY Ops ignores it and
//     drops it when it re-saves the slip, and a draft without a stamp is simply "not verifiable by the portal", never refused for that).
// Nothing here writes. The writer is stores/payrollWriter.ts.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { pp, pc } from '@/logic/payAny'
import { ppolPolicy } from '@/logic/ppol'
import { shiftPolicy } from '@/logic/shifts'
import * as A from '@/logic/attendance'
import * as C from '@/logic/corrections'
import * as S from '@/logic/shifts'
import { addDays, autoFromDay, autoOn, leavePolicy } from '@/logic/leave'
import type { AttendanceSource, DayData } from '@/data/attendanceSource'

type Row = Record<string, any>

export const DRAFT_STAMP_VERSION = 1
/** The inputs a draft is made from, one hash each so a screen can say WHICH changed. */
export const DRAFT_PARTS = ['attendance', 'policy', 'balances', 'loans', 'carry', 'purchases'] as const
export type DraftPart = (typeof DRAFT_PARTS)[number]
export const DRAFT_PART_WORDS: Record<DraftPart, string> = {
  attendance: 'attendance (punches, corrections or leave)',
  policy: 'the pay policy',
  balances: "the employee's pay or advance and loan balances",
  loans: 'loan records',
  carry: 'a shortfall carried from an earlier payslip',
  purchases: 'purchases or credits due',
}
export interface DraftStamp {
  v: number
  inputsHash: string
  parts: Record<DraftPart, string>
  /** when the draft was first calculated */
  calculatedAt: number
  /** when it was last recalculated; null for a draft never recalculated */
  recalculatedAt: number | null
  by: string
}

// ---- hashing: canonical JSON (keys sorted, undefined dropped, NaN and Infinity kept apart) and cyrb53 (not a security hash: a change detector) ----
export function canon(v: unknown): string {
  if (v === undefined) return 'u'
  if (typeof v === 'number') return Number.isNaN(v) ? 'nan' : v === Infinity ? 'inf' : v === -Infinity ? '-inf' : Object.is(v, -0) ? '0' : String(v)
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']'
  const o = v as Row
  return '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canon(o[k])).join(',') + '}'
}
export function cyrb53(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
}
export const hashOf = (v: unknown) => cyrb53(canon(v))

/** The employee fields that change what a slip pays (pcoreComputeSlip and _computeOneRow read exactly these, plus the overtime and shift fields that decide who is judged). */
const BALANCE_KEYS = ['basicSalary', 'payCycle', 'payType', 'paygrade', 'status', 'onPayroll', 'joinDate', 'k40UserId', 'advanceBalance', 'loanBalance', 'loanMonthlyDeduction', 'purchasingDeduction', 'name', 'designation', 'department', 'shiftTemplate', 'shift', 'exempt', 'managerial']
export interface DraftInputs {
  emp: Row
  /** the RAW loaded hrm_policies/main (or null) */
  rawPolicies: Row | null
  win: Row
  att: Row | null
  failedDays: string[]
  loans: Row[]
  carryIn: unknown
  purchasesCtx: unknown
}
export function draftParts(i: DraftInputs): Record<DraftPart, string> {
  const raw = i.rawPolicies || pp.HRM_DEFAULT_POLICIES || {}
  const bal: Row = {}
  BALANCE_KEYS.forEach((k) => { if (i.emp && i.emp[k] !== undefined) bal[k] = i.emp[k] })
  const loans = (Array.isArray(i.loans) ? i.loans : []).map((l) => ({ ...l })).sort((a, b) => String(a._id).localeCompare(String(b._id)))
  return {
    attendance: hashOf({ win: i.win, att: i.att, failedDays: i.failedDays }),
    policy: hashOf({ pay: pc.pcorePolicy(raw), ded: ppolPolicy(raw), shift: shiftPolicy(raw) }),
    balances: hashOf(bal),
    loans: hashOf(loans),
    carry: hashOf(i.carryIn === undefined ? null : i.carryIn),
    purchases: hashOf(i.purchasesCtx === undefined ? null : i.purchasesCtx),
  }
}
export const inputsHashOf = (parts: Record<DraftPart, string>) => hashOf(DRAFT_PARTS.map((k) => parts[k]))
/** `firstAt`: when the draft was first calculated, if it is being RECALCULATED (null for a new draft). */
export function makeStamp(i: DraftInputs, now: number, by: string, firstAt?: number | null): DraftStamp {
  const parts = draftParts(i)
  const recalc = firstAt !== undefined && firstAt !== null
  return { v: DRAFT_STAMP_VERSION, inputsHash: inputsHashOf(parts), parts, calculatedAt: recalc && Number.isFinite(firstAt) ? (firstAt as number) : now, recalculatedAt: recalc ? now : null, by }
}
export const stampOf = (slip: Row | null | undefined): DraftStamp | null => {
  const s = slip && slip.deductionDetail && slip.deductionDetail.draftStamp
  return s && typeof s === 'object' && typeof s.inputsHash === 'string' && s.parts && typeof s.parts === 'object' ? (s as DraftStamp) : null
}
/** Which inputs differ between the stored stamp and the inputs read now. `stamped` false = a draft made elsewhere (GRVY Ops): the portal cannot say, and does not pretend to. */
export function staleness(stamp: DraftStamp | null, nowParts: Record<DraftPart, string>): { stamped: boolean; stale: boolean; changed: DraftPart[] } {
  if (!stamp) return { stamped: false, stale: false, changed: [] }
  const changed = DRAFT_PARTS.filter((k) => stamp.parts[k] !== nowParts[k])
  const stale = changed.length > 0 || stamp.inputsHash !== inputsHashOf(nowParts)
  return { stamped: true, stale, changed }
}
export const staleWords = (changed: DraftPart[]) => (changed.length ? changed.map((k) => DRAFT_PART_WORDS[k]).join('; ') : 'the inputs')
export const STALE_TEXT = (changed: DraftPart[]) => `This draft is out of date: ${staleWords(changed)} changed since it was calculated. Recalculate it, then approve it. Nothing was changed.`

/** js/payroll-individual.js _pindClean: every undefined removed (Firestore refuses it), everything else kept exactly. */
export function clean<T>(v: T): T {
  if (Array.isArray(v)) return v.map(clean) as unknown as T
  if (v && typeof v === 'object') {
    const o: Row = {}
    Object.keys(v as Row).forEach((k) => { if ((v as Row)[k] !== undefined) o[k] = clean((v as Row)[k]) })
    return o as T
  }
  return v
}

/** The manual typed values a stored draft was made with, so a recalculation keeps them unless the caller types new ones (the screen of the main app loads them from the stored payslip too). */
export function inputOfDraft(slip: Row | null | undefined): Row {
  if (!slip) return {}
  const a = slip.attendance || {}
  const l = (slip.deductionDetail && slip.deductionDetail.loan) || {}
  const out: Row = {}
  if (Number(a.manualDays) > 0) { out.manualDays = Number(a.manualDays); out.manualNote = a.manualNote }
  if (Number(slip.otherDeductions) > 0) { out.other = Number(slip.otherDeductions); out.otherNote = slip.otherNote }
  if (l.variable === true && l.entered === true) out.loanDeduction = l.installment
  const co = slip.deductionDetail && slip.deductionDetail.capOverride
  if (co && typeof co.reason === 'string' && co.reason.trim()) out.capOverride = { on: true, reason: co.reason }
  return out
}

// ---- attendance of the counted days ----
export type SpanReader = (start: string, end: string) => Promise<Omit<A.RangeInput, 'startDay' | 'endDay'>>
/** js/payroll-individual.js _pindAttendance: att over the COUNTED days only, with every day that could not be read in failedDays. */
export async function readCountedAttendance(read: SpanReader, empId: string, win: Row, today: string): Promise<{ att: Row | null; failedDays: string[] }> {
  if (!win.countedFrom || !win.countedTo || win.countedTo < win.countedFrom) return { att: null, failedDays: [] }
  const span = await read(win.countedFrom, win.countedTo)
  const r = A.computeRange({ ...span, startDay: win.countedFrom, endDay: win.countedTo, today: span.today || today })
  const a: Row = (r.byEmp && r.byEmp[empId]) || { present: 0, late: 0, absent: 0 }
  const failed = (r.failedDays || []).slice()
  const att: Row = { ...a, failedDays: failed }
  if (r.correctionsUnread) att.correctionsUnread = true
  if (r.leaveUnread) att.leaveUnread = true
  if (r.shiftRequestsUnread) att.shiftRequestsUnread = true
  return { att, failedDays: failed }
}

/**
 * A span reader over the READ-ONLY attendance source and the scoped store. Every day is read fresh, every time (no cache), and a day whose read fails is listed in `failed`, never
 * shown as a day nobody punched. The people and the policy are the caller's (the payroll page holds both).
 */
export function freshSpanReader(deps: {
  source: () => AttendanceSource
  listRange: (doctype: string, field: string, from: string, to: string) => Promise<Row[]>
  people: () => Row[]
  rawPolicies: () => Row | null
  today: () => string
  stored: (doctype: string, row: Row) => Row
  shiftRequests?: (start: string, end: string) => Promise<{ rows: S.ShiftRequest[]; unread: boolean }>
  /** every document of a collection (leave rules v2: all leave requests and reversals, to work out what an absence comes off) */
  listAll?: (doctype: string) => Promise<Row[]>
}): SpanReader {
  return async (start0, end) => {
    const today = deps.today()
    const policies = deps.rawPolicies() || {}
    // leave rules v2: while auto-deduction is in force the whole leave year up to the range is read too (same rule as the attendance store); otherwise start0 = start and nothing differs
    const lpol = leavePolicy(policies)
    const autoWanted = !!deps.listAll && autoOn(lpol, end > today ? today : end)
    const from = autoWanted ? autoFromDay(lpol, start0) : start0
    const start = from < start0 ? from : start0
    const days = A.rangeDays(start, end, today)
    const failed: string[] = []
    const data: Record<string, DayData | null> = {}
    await Promise.all(days.map(async (d) => {
      try { data[d] = await deps.source().getDay(d) } catch { failed.push(d); data[d] = null }
    }))
    const safe = async <T,>(f: () => Promise<T>, empty: T) => { try { return { v: await f(), unread: false } } catch { return { v: empty, unread: true } } }
    const corr = await safe(async () => C.map((await deps.listRange('Attendance Correction', 'date', start, end)).map((r) => ({ ...deps.stored('Attendance Correction', r) }))), {} as Row)
    const exc = await safe(async () => S.excuseMap((await deps.listRange('Attendance Excuse', 'date', start, end)).map((r) => deps.stored('Attendance Excuse', r))), {} as Row)
    const leaveOn = !!(policies as Row).leaveActive
    const lv = leaveOn ? await safe(async () => A.leaveMap((await deps.listRange('Leave Application', 'from_date', addDays(start, -92), end)).map((r) => deps.stored('Leave Application', r)), start, end), {} as Row) : { v: {} as Row, unread: false }
    // approved shift requests (only while templates are in force, like the main app): a server refusal means the rules are not published, so none can exist
    const sr = S.activeOn(S.shiftPolicy(policies), end) && deps.shiftRequests ? await deps.shiftRequests(start, end) : { rows: [], unread: false }
    let auto: A.RangeInput['auto']
    let autoUnread = false
    if (autoWanted) {
      const rows = await safe(async () => (await deps.listAll!('Leave Application')).map((r) => deps.stored('Leave Application', r)), [] as Row[])
      const adj = await safe(async () => (await deps.listAll!('Leave Adjustment')).map((r) => deps.stored('Leave Adjustment', r)), [] as Row[])
      autoUnread = rows.unread || adj.unread
      if (!autoUnread) auto = { rows: rows.v, adjustments: adj.v, from }
    }
    return { employees: deps.people(), policies, data, failed, today, corrMap: corr.v, corrUnread: corr.unread, leave: lv.v, leaveUnread: lv.unread || autoUnread, excuses: exc.v, excusesUnread: exc.unread, shiftRequests: sr.rows, shiftRequestsUnread: sr.unread, ...(auto ? { auto } : {}) }
  }
}
