// The words the Grade bands and Loan table editors show: the change-history lines (from policy_change_log rows) and the draft checks. Pure, no store.
import { fmtDate, fmtTime12 } from './format'
import { PPE_GRADES } from './ppolEdit'

type Any = any
export const LOAN_KEYS = ['loanTable', 'loanRules', 'deductionOrder'] as const
export const BAND_KEYS = ['paygrades', 'regrade'] as const
export interface HistRow { _id: string; policyKey: string; oldValue: unknown; newValue: unknown; changedBy: string; changedAt: number; reason: string; affectedEmployees?: number }

const LOAN_LABEL: Record<string, string> = { maxMultiple: 'max multiple', maxMonths: 'max months', maxInstallmentPct: 'installment %', minServiceMonths: 'min service months' }
const RULE_LABEL: Record<string, string> = { oneActive: 'one active loan', coolOffDays: 'cool-off days', interestPct: 'interest %' }
const BAND_LABEL: Record<string, string> = { salaryMax: 'up to', incrementPercent: 'increment %', active: 'active' }
export const ORDER_LABEL: Record<string, string> = { advance: 'Advance', loan: 'Loan installment', purchases: 'Purchases' }
const show = (v: unknown) => (typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v))

/** "2 Sep 2026, 11:05 am" */
export function histWhen(ms: number): string {
  const d = new Date(Number(ms) || 0)
  const iso = d.toISOString()
  return fmtDate(iso.slice(0, 10)) + ', ' + fmtTime12(iso.slice(11, 16))
}
function diffs(o: Any, n: Any, labels: Record<string, string>, prefix = ''): string[] {
  const out: string[] = []
  for (const k of Object.keys(labels)) if (o && n && o[k] !== n[k]) out.push(`${prefix}${labels[k]} ${show(o[k])} to ${show(n[k])}`)
  return out
}
/** One line saying what a log row changed. */
export function histWhat(r: HistRow): string {
  const o: Any = r.oldValue
  const n: Any = r.newValue
  if (r.policyKey === 'loanTable') {
    const l = PPE_GRADES.flatMap((g) => diffs(o && o[g], n && n[g], LOAN_LABEL, g + ' '))
    return l.length ? l.join(', ') : 'Loan limits edited'
  }
  if (r.policyKey === 'loanRules') {
    const l = diffs(o, n, RULE_LABEL)
    return l.length ? l.join(', ') : 'Loan rules edited'
  }
  if (r.policyKey === 'deductionOrder') return 'Deduction order ' + (Array.isArray(o) ? o.map((k) => ORDER_LABEL[k] || k).join(', ') : '') + ' to ' + (Array.isArray(n) ? n.map((k) => ORDER_LABEL[k] || k).join(', ') : '')
  if (r.policyKey === 'paygrades') {
    const l = PPE_GRADES.flatMap((g) => diffs(o && o[g], n && n[g], BAND_LABEL, g + ' '))
    return l.length ? l.join(', ') : 'Grade bands edited'
  }
  if (r.policyKey === 'regrade') {
    const c = Number((n as Any)?.count ?? r.affectedEmployees ?? 0)
    return c === 1 ? '1 person moved grade' : c + ' people moved grade'
  }
  return r.policyKey
}
/** The text of a draft number box: '' is not a number (the validators would read an empty box as 0). */
export const draftNum = (s: string): number => (String(s).trim() === '' ? NaN : Number(s))
