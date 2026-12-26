// Loan edit (21 Dec 2026, Ammar: the owners and Mustafa correct a loan). Not in the main app (js/loans-policy.js has no edit), so this is the portal's own small rule and it is
// kept out of logic/loans.ts, which is a line-for-line port.
//   'figures'  a PENDING calculated request: amount and months may change. The plan is worked out again by the same policy code as a new request (plnCompute), and nothing has
//              moved yet (no balance, no installment), so nothing else is touched. An owner still approves it afterwards.
//   'text'     an ACTIVE or PAUSED loan, or a pending legacy one: the reason and the notes only. The amount, total, installment, months, remaining balance and payment history
//              are locked: they are in the person's loan balance and in paid payslips.
//   null       completed, rejected or removed: history, never edited.
import { ppolIsLegacy } from './ppol'
import { plnClean, PLN_REASON_MAX } from './loans'

/** 26 Dec 2026: Mustafa's terms edit needs the loans rules patch (hrm/loan-terms-rules). Keep false until it is published, then set true: until then only owners see the fields. */
export const LOAN_TERMS_FOR_MUSTAFA = false
export type LoanEditKind = 'figures' | 'text' | 'terms' | null
/** owner = true: an owner may also correct the installment, months and what is still owed on an ACTIVE or PAUSED loan ('terms'); everyone else gets 'text'. */
export function loanEditKind(l: { status?: unknown } | null | undefined, owner = false): LoanEditKind {
  if (!l) return null
  if (l.status === 'pending') return ppolIsLegacy(l) ? 'text' : 'figures'
  return l.status === 'active' || l.status === 'paused' ? (owner ? 'terms' : 'text') : null
}
/** 26 Dec 2026 (Ammar): an owner corrects an approved loan going forward. The installment and what is still owed change (and the months on a calculated loan);
 *  the original amount, the total and the payment history never do. A legacy loan (no calculated fields, e.g. an opening balance) keeps its shape: only
 *  monthlyDeduction and remainingBalance are written, and an installment of 0 stays allowed (variable installment). What is owed can never go above the loan's total. */
export function loanTermsPatch(live: Record<string, unknown>, input: { installment?: unknown; months?: unknown; balance?: unknown }): { ok: true; patch: Record<string, unknown> } | { ok: false; error: string } {
  const num = (v: unknown) => (v === null || v === undefined || String(v).trim() === '' ? NaN : Number(String(v).replace(/,/g, '').trim()))
  const legacy = ppolIsLegacy(live)
  const inst = num(input.installment), mon = num(input.months), bal = num(input.balance)
  if (!Number.isInteger(inst) || inst < (legacy ? 0 : 1)) return { ok: false, error: legacy ? 'The installment must be a whole amount, 0 or more.' : 'The installment must be a whole amount above 0.' }
  if (!legacy && (!Number.isInteger(mon) || mon < 1 || mon > 60)) return { ok: false, error: 'The months must be a whole number from 1 to 60.' }
  if (!Number.isInteger(bal) || bal <= 0) return { ok: false, error: 'What is still owed must be a whole amount above 0. A loan that is fully paid is completed from the payment screen.' }
  if (inst > bal) return { ok: false, error: 'The installment cannot be more than what is still owed.' }
  const total = Number(live.totalAmount)
  if (Number.isFinite(total) && total > 0 && bal > total) return { ok: false, error: 'What is still owed cannot be more than the loan total. For more money, make a new loan.' }
  const patch: Record<string, unknown> = {}
  if (legacy) {
    if (inst !== Number(live.monthlyDeduction || 0)) patch.monthlyDeduction = inst
  } else {
    if (inst !== Number(live.monthlyDeduction) || inst !== Number(live.calcInstallment)) { patch.monthlyDeduction = inst; patch.calcInstallment = inst }
    if (mon !== Number(live.calcMonths)) patch.calcMonths = mon
  }
  const left = live.remainingBalance === undefined || live.remainingBalance === null ? Number(live.totalAmount) : Number(live.remainingBalance)
  if (bal !== left) patch.remainingBalance = bal
  return { ok: true, patch }
}
/** Where the second text box is stored: a pending request carries the note for the owner (requestNote), an approved loan its notes. */
export const loanNoteKey = (l: { status?: unknown }) => (l.status === 'pending' ? 'requestNote' : 'notes')
/** true when the typed amount or months differ from the stored request (months '' = "fewest allowed", which is a change unless proven otherwise by the plan). */
export function loanFiguresChanged(l: { principal?: unknown; calcMonths?: unknown }, amount: unknown, months: unknown): boolean {
  const m = months === null || months === undefined || String(months).trim() === '' ? NaN : Number(months)
  return Number(String(amount ?? '').trim() || NaN) !== Number(l.principal) || m !== Number(l.calcMonths)
}
/** The reason / note part of an edit, against the LIVE loan. Only keys that really change. */
export function loanTextPatch(live: Record<string, unknown>, input: { reason?: unknown; note?: unknown }): { ok: true; patch: Record<string, unknown> } | { ok: false; error: string } {
  const reason = plnClean(input.reason), note = plnClean(input.note)
  if (reason.length > PLN_REASON_MAX) return { ok: false, error: `The reason must be ${PLN_REASON_MAX} characters or fewer.` }
  if (note.length > PLN_REASON_MAX) return { ok: false, error: `The note must be ${PLN_REASON_MAX} characters or fewer.` }
  const patch: Record<string, unknown> = {}
  const nk = loanNoteKey(live)
  if (reason !== plnClean(live.reason)) patch.reason = reason
  if (note !== plnClean(live[nk])) patch[nk] = note
  return { ok: true, patch }
}
