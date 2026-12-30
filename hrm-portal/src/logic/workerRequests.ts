// Worker-sent advance and loan requests (23 Dec 2026, Ammar: "workers send a request, only owners and Mustafa decide"). Pure: no data access.
// A worker sends ONLY a reason and an optional wish (an amount in mind). HR decides the amount, the months and the note. The shapes below are exactly what
// firestore.rules accepts (wrqAdvOk / wrqLoanOk / wrqDecideOk, rules-publish-requests/20261223-1300utc-ammar-worker-requests.json). Worker screens say "HR", never a
// person's name, and never show a limit.
import { clean } from './leave'

export const WISH_MAX_ADVANCE = 1_000_000
export const WISH_MAX_LOAN = 100_000_000
export const REASON_MIN = 5
export const REASON_MAX = 300
export const NOTE_MAX = 300
/** Placeholder until Mustafa confirms (Ammar's default, 23 Dec 2026). */
export const REPLY_TIME = '2 to 3 working days'

/** "5,000" / "5000" / " 5 000 " -> 5000; '' -> 0 (no wish). Anything else (5k, 5.5, -1, over the max) is an error the worker can read. */
export function parseWish(raw: unknown, max: number): { ok: true; value: number } | { ok: false; error: string } {
  const s = String(raw ?? '').replace(/[\s,]/g, '')
  if (s === '') return { ok: true, value: 0 }
  if (!/^\d+$/.test(s)) return { ok: false, error: 'Use whole rupees, or leave this empty.' }
  const n = Number(s)
  if (n > max) return { ok: false, error: 'That amount is too large. Leave it empty and let HR decide.' }
  return { ok: true, value: n }
}
export function checkReason(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const r = clean(raw)
  if (r.length < REASON_MIN) return { ok: false, error: `Please write at least ${REASON_MIN} characters so HR understands.` }
  if (r.length > REASON_MAX) return { ok: false, error: `The reason can be at most ${REASON_MAX} characters.` }
  return { ok: true, value: r }
}

export type Emp3 = { id: string; name: string; username: string }

/** The loan_requests document id: `<employeeId>_<requestedAt>` (the rules compare it with the document's own keys). */
export const loanRequestId = (empId: string, at: number) => `${empId}_${at}`
/** Exactly the 7 keys wrqLoanOk allows. */
export function buildLoanRequest(emp: Emp3, input: { reason?: unknown; wish?: unknown }, at: number): { id: string; data: Record<string, unknown> } | { error: string; field: 'reason' | 'wish' } {
  const r = checkReason(input.reason)
  if (!r.ok) return { error: r.error, field: 'reason' }
  const w = parseWish(input.wish, WISH_MAX_LOAN)
  if (!w.ok) return { error: w.error, field: 'wish' }
  return {
    id: loanRequestId(emp.id, at),
    data: { employeeId: emp.id, employeeName: emp.name.slice(0, 80), reason: r.value, wishAmount: w.value, requestedBy: emp.username.toLowerCase(), requestedAt: at, status: 'pending' },
  }
}

export interface LoanWish {
  _id: string
  employeeId: string
  employeeName?: string
  reason: string
  wishAmount: number
  requestedBy?: string
  requestedAt: number
  status: 'pending' | 'approved' | 'declined'
  decidedBy?: string
  decidedAt?: number
  decisionNote?: string
  approvedAmount?: number
  approvedMonths?: number
}

/** The update HR writes (wrqDecideOk): only these keys; an approval carries both figures, a decline carries none. */
export function loanDecisionPatch(a: { approve: true; amount: number; months: number; note: string } | { approve: false; note: string }, by: string, at: number): { patch: Record<string, unknown> } | { error: string } {
  const note = clean(a.note)
  if (note.length > NOTE_MAX) return { error: `The note can be at most ${NOTE_MAX} characters.` }
  if (!a.approve) {
    if (!note) return { error: 'A note is needed when declining. The worker reads it.' }
    return { patch: { status: 'declined', decidedBy: by, decidedAt: at, decisionNote: note } }
  }
  if (!Number.isInteger(a.amount) || a.amount < 1 || a.amount > WISH_MAX_LOAN) return { error: 'Enter the amount to lend in whole rupees.' }
  if (!Number.isInteger(a.months) || a.months < 1 || a.months > 60) return { error: 'Choose the number of months.' }
  return { patch: { status: 'approved', decidedBy: by, decidedAt: at, decisionNote: note, approvedAmount: a.amount, approvedMonths: a.months } }
}

const rs = (n: number) => 'Rs ' + Math.round(n).toLocaleString('en-US')
export { rs as rupees }

/** What the worker asked for, in words. */
export const askedText = (wish: number) => (wish > 0 ? `Asked for ${rs(wish)}` : 'No amount given')

export interface WorkerCardView {
  tone: 'hr' | 'yes' | 'no' | 'done'
  pill: string
  big: string
  /** two-column lines: [left, right] */
  rows: Array<[string, string]>
  /** "Taken from your pay" line */
  takenText: string
  note: string
}
/** "Rs 2,000 a month for 2 months" (the last month can be a little less; the wording stays plain). */
export const takenFromPay = (amount: number, months: number) => (months <= 1 ? `${rs(amount)} in one cut` : `${rs(Math.ceil(amount / months))} a month for ${months} months`)
const sentOn = (ms: number) => {
  const d = new Date((Number(ms) || 0) + 5 * 3600000)
  return isNaN(d.getTime()) ? '' : `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}`
}

/** One loan request as the worker's card shows it. `justSent` = the moment after sending (pill "Sent"). */
export function loanCardView(r: LoanWish, justSent = false): WorkerCardView {
  if (r.status === 'approved') {
    const amt = Number(r.approvedAmount) || 0
    const mo = Number(r.approvedMonths) || 0
    return {
      tone: 'yes', pill: 'Approved', big: `${rs(amt)} approved`,
      rows: [[r.wishAmount > 0 ? `You asked for ${rs(r.wishAmount)}` : 'You gave no amount', `HR decided ${rs(amt)}`]],
      takenText: mo ? takenFromPay(amt, mo) : '', note: r.decisionNote || '',
    }
  }
  if (r.status === 'declined') return { tone: 'no', pill: 'Not approved', big: askedText(r.wishAmount), rows: [], takenText: '', note: r.decisionNote || '' }
  return { tone: 'hr', pill: justSent ? 'Sent' : 'With HR', big: askedText(r.wishAmount), rows: [[justSent ? 'Sent just now' : `Sent ${sentOn(r.requestedAt)}`, justSent ? 'With HR' : 'HR has not answered yet']], takenText: '', note: '' }
}

export interface AdvanceCardIn {
  status: string
  amount?: number
  wishAmount?: number
  requestedAt?: number
  monthDeductionPlan?: number
  rejectionReason?: string
  hrNote?: string
}
/** What the worker asked for: wishAmount, or (an older request, before wishAmount existed) the amount it carried. */
export const advAsked = (a: Pick<AdvanceCardIn, 'wishAmount' | 'amount'>) => (typeof a.wishAmount === 'number' ? a.wishAmount : Number(a.amount) || 0)
/** One advance request as the worker's card shows it. */
export function advanceCardView(a: AdvanceCardIn, justSent = false): WorkerCardView {
  const asked = advAsked(a)
  if (a.status === 'rejected') return { tone: 'no', pill: 'Not approved', big: askedText(asked), rows: [], takenText: '', note: a.rejectionReason || a.hrNote || '' }
  if (a.status === 'approved' || a.status === 'paid' || a.status === 'cleared') {
    const amt = Number(a.amount) || 0
    const plan = Math.floor(Number(a.monthDeductionPlan)) || 1
    return {
      tone: a.status === 'cleared' ? 'done' : 'yes', pill: a.status === 'paid' ? 'Paid' : a.status === 'cleared' ? 'Repaid' : 'Approved', big: `${rs(amt)} approved`,
      rows: [[asked > 0 ? `You asked for ${rs(asked)}` : 'You gave no amount', `HR decided ${rs(amt)}`]],
      takenText: a.status === 'cleared' ? '' : takenFromPay(amt, plan), note: a.hrNote || '',
    }
  }
  return { tone: 'hr', pill: justSent ? 'Sent' : 'With HR', big: askedText(asked), rows: [[justSent ? 'Sent just now' : `Sent ${sentOn(a.requestedAt || 0)}`, justSent ? 'With HR' : asked > 0 ? 'HR has not answered yet' : 'HR will set the amount']], takenText: '', note: '' }
}
