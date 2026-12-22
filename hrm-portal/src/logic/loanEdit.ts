// Loan edit (21 Dec 2026, Ammar: the owners and Mustafa correct a loan). Not in the main app (js/loans-policy.js has no edit), so this is the portal's own small rule and it is
// kept out of logic/loans.ts, which is a line-for-line port.
//   'figures'  a PENDING calculated request: amount and months may change. The plan is worked out again by the same policy code as a new request (plnCompute), and nothing has
//              moved yet (no balance, no installment), so nothing else is touched. An owner still approves it afterwards.
//   'text'     an ACTIVE or PAUSED loan, or a pending legacy one: the reason and the notes only. The amount, total, installment, months, remaining balance and payment history
//              are locked: they are in the person's loan balance and in paid payslips.
//   null       completed, rejected or removed: history, never edited.
import { ppolIsLegacy } from './ppol'
import { plnClean, PLN_REASON_MAX } from './loans'

export type LoanEditKind = 'figures' | 'text' | null
export function loanEditKind(l: { status?: unknown } | null | undefined): LoanEditKind {
  if (!l) return null
  if (l.status === 'pending') return ppolIsLegacy(l) ? 'text' : 'figures'
  return l.status === 'active' || l.status === 'paused' ? 'text' : null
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
