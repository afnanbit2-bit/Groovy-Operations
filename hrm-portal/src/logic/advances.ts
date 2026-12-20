// Advances (js/hrm.js 4431-4760): who may do what, and the exact documents and patches each action writes. Pure: the store runs them inside a transaction.
// hrm.js has no module.exports, so these are written from the original's text (cited per function) and tests/advances.test.ts checks every field.
import { ADVANCE_PLANS } from './requests' // ONE list of repayment plans for the worker's form and the staff form (js/hrm.js:4575-4578)
export const ADV_APPROVERS = ['afnan', 'ammar', 'mustafa'] as const // _canApproveAdvances: approve, reject, mark paid
export const ADV_OWNERS = ['afnan', 'ammar'] as const // _canApproveHRMOps: auto-approve own entries, clear active advances
export const ADV_REASON_MAX = 300 // _HRM_REASON_MAX
export type AdvStatus = 'pending' | 'approved' | 'rejected' | 'paid'
export interface AdvActor { u: string; name: string }
export interface AdvEmp { _id: string; name?: string; username?: string; advanceBalance?: number; advanceClears?: unknown[]; status?: string }
export interface AdvRow {
  _id: string; id?: string; employeeId: string; employeeName: string; amount: number; reason: string; requestedBy: string; requestedAt: number; status: AdvStatus
  approvedBy: string; approvedAt: number; rejectionReason: string; paidVia: string; paidOn: string; paidBy: string; notes: string; monthDeductionPlan: number; remainingBalance: number
}
export const canApproveAdvance = (u: string) => (ADV_APPROVERS as readonly string[]).includes(u)
export const canAutoApprove = (u: string) => (ADV_OWNERS as readonly string[]).includes(u)
export const cleanReason = (s: unknown) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim() // _hrmCleanReason

/** _hrmAdvanceRows: THE definition of an active advance, the employee's advanceBalance. */
export const advanceRows = (emps: AdvEmp[]) => emps.filter((e) => (Number(e.advanceBalance) || 0) > 0)
export const activeAdvancesTotal = (emps: AdvEmp[]) => advanceRows(emps).reduce((s, e) => s + (Number(e.advanceBalance) || 0), 0)

export function advanceMonthBucket(ms: unknown): string {
  // _advanceMonthBucket: 'YYYY-MM' of a timestamp. The original slices UTC; the portal buckets by the Karachi calendar month (UTC+5), so an advance approved on the 1st before 05:00 PKT counts in the month the office lives in.
  const d = new Date((Number(ms) || 0) + 5 * 3600000)
  return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 7)
}

export interface NewAdvanceInput { employeeId: string; amount: unknown; reason: unknown; plan?: unknown; notes?: unknown }
/** advSubmitRequest: the form check, then the document. Owners (afnan, ammar) auto-approve. */
export function buildRequest(emp: AdvEmp | null | undefined, input: NewAdvanceInput, actor: AdvActor, now: number, id: string): { ok: true; data: Omit<AdvRow, '_id'>; autoApprove: boolean } | { ok: false; error: string } {
  const amount = Number(input.amount || 0)
  const reason = String(input.reason == null ? '' : input.reason).trim()
  const plan = Number(input.plan || 1)
  const notes = String(input.notes == null ? '' : input.notes).trim()
  if (!input.employeeId || !amount || !reason) return { ok: false, error: 'Employee, amount and reason are required.' }
  if (!(ADVANCE_PLANS as readonly number[]).includes(plan)) return { ok: false, error: 'Pick a repayment plan.' }
  if (!emp) return { ok: false, error: 'That employee could not be found.' }
  if (!isFinite(amount) || amount <= 0) return { ok: false, error: 'The amount must be more than 0.' }
  const autoApprove = canAutoApprove(actor.u)
  return {
    ok: true,
    autoApprove,
    data: {
      id, employeeId: input.employeeId, employeeName: emp.name || '', amount, reason,
      requestedBy: actor.name, requestedAt: now, status: autoApprove ? 'approved' : 'pending',
      approvedBy: autoApprove ? actor.name : '', approvedAt: autoApprove ? now : 0,
      rejectionReason: '', paidVia: '', paidOn: '', paidBy: '',
      notes, monthDeductionPlan: plan, remainingBalance: amount,
    },
  }
}
/** advApprove: the request patch, and the employee's new balance read INSIDE the transaction. */
export const approvePatch = (via: string, actor: AdvActor, now: number, plan?: number) => ({ status: 'approved' as const, approvedBy: actor.name, approvedAt: now, paidVia: via.trim().toLowerCase(), ...(plan === undefined ? {} : { monthDeductionPlan: plan }) })
/** the repayment plan an owner or manager chose while approving (a worker's request always arrives as plan 1): one of ADVANCE_PLANS, else null */
export const planChoice = (v: unknown): number | null => { const n = Number(v); return (ADVANCE_PLANS as readonly number[]).includes(n) ? n : null }
export const approveBalance = (liveBalance: unknown, amount: unknown) => (Number(liveBalance) || 0) + (Number(amount) || 0)
/** advReject */
export const rejectPatch = (reason: string, actor: AdvActor, now: number) => ({ status: 'rejected' as const, rejectionReason: reason.trim(), approvedBy: actor.name, approvedAt: now })
/** advMarkPaid */
export const paidPatch = (today: string, actor: AdvActor) => ({ status: 'paid' as const, paidOn: today, paidBy: actor.name })
/** advClearConfirm: one employee's patch (balance to 0, append to advanceClears). */
export function clearPatch(e: AdvEmp, actor: AdvActor, reason: string, now: number) {
  const amount = Number(e.advanceBalance) || 0
  const clears = (Array.isArray(e.advanceClears) ? e.advanceClears.slice() : []).concat([{ at: now, by: actor.u, byName: actor.name, amount, reason }])
  return { amount, patch: { advanceBalance: 0, advanceClears: clears, updatedAt: now } }
}
/** advClearConfirm's checks before anything is written. */
export function clearCheck(reasonRaw: unknown, word: unknown): { ok: true; reason: string } | { ok: false; error: string } {
  const reason = cleanReason(reasonRaw)
  if (!reason) return { ok: false, error: 'A reason is required to clear advances.' }
  if (reason.length > ADV_REASON_MAX) return { ok: false, error: `The reason must be ${ADV_REASON_MAX} characters or fewer.` }
  if (String(word == null ? '' : word).trim() !== 'CLEAR') return { ok: false, error: 'Type CLEAR in capital letters to confirm.' }
  return { ok: true, reason }
}
export const CLEAR_BATCH = 500 // Firestore batch limit; the portal clears in chunks of this size, one transaction per chunk (each person re-read inside it)
