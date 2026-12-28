// Readable one-line summaries for the change-log tables. The Vue Policy and PolicyLog views print JSON.stringify(old) + ' to ' + JSON.stringify(new), which dumps raw JSON for the loan table,
// the grade bands, the shift templates and the holiday list (and a holiday row is cut off at the table edge). Here a known key is put in words by the portal's own helpers
// (policyEditView.histWhat, holidays.holidaySummary); an unknown object or list is summarised by what changed; a plain value is shown as it is.
import { histWhat, type HistRow } from '@hrm/logic/policyEditView'
import { holidaySummary, type Holiday } from '@hrm/logic/holidays'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
const MAX_BITS = 3
const plain = (v: unknown): string => (typeof v === 'string' ? v || '(blank)' : typeof v === 'boolean' ? (v ? 'on' : 'off') : v === null || v === undefined ? 'not set' : String(v))
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const word = (k: string) => k.replace(/([A-Z])/g, ' $1').toLowerCase()

function listWords(o: unknown[], n: unknown[]): string {
  const same = JSON.stringify(o) === JSON.stringify(n)
  if (same) return 'No change to the list'
  const mk = (v: unknown) => (isObj(v) ? String(v.name ?? v.label ?? v.id ?? v.date ?? '') : String(v))
  const a = new Set(o.map(mk)), b = new Set(n.map(mk))
  const added = [...b].filter((x) => x && !a.has(x)), removed = [...a].filter((x) => x && !b.has(x))
  const bit = (lab: string, xs: string[]) => (xs.length ? lab + ' ' + xs.slice(0, MAX_BITS).join(', ') + (xs.length > MAX_BITS ? ' and ' + (xs.length - MAX_BITS) + ' more' : '') : '')
  const parts = [bit('added', added), bit('removed', removed)].filter(Boolean)
  return `List of ${o.length} changed to ${n.length}` + (parts.length ? ': ' + parts.join('; ') : '')
}
function objWords(o: Record<string, unknown>, n: Record<string, unknown>): string {
  const keys = [...new Set([...Object.keys(o), ...Object.keys(n)])]
  const ch = keys.filter((k) => JSON.stringify(o[k]) !== JSON.stringify(n[k]))
  if (!ch.length) return 'No change'
  const bits = ch.slice(0, MAX_BITS).map((k) => (isObj(o[k]) || isObj(n[k]) || Array.isArray(o[k]) || Array.isArray(n[k]) ? word(k) + ' edited' : `${word(k)} ${plain(o[k])} to ${plain(n[k])}`))
  return bits.join(', ') + (ch.length > MAX_BITS ? ' and ' + (ch.length - MAX_BITS) + ' more' : '')
}

/** One readable line for a policy_change_log row. */
export function logChange(r: { policyKey: string; oldValue: unknown; newValue: unknown; affectedEmployees?: number; _id?: string; changedBy?: string; changedAt?: number; reason?: string }): string {
  const o: Any = r.oldValue, n: Any = r.newValue
  if (r.policyKey === 'holidays' && (Array.isArray(o) || o == null) && (Array.isArray(n) || n == null)) return holidaySummary(o as Holiday[], n as Holiday[])
  if (['loanTable', 'loanRules', 'deductionOrder', 'paygrades', 'regrade'].includes(r.policyKey)) return histWhat(r as HistRow)
  if (Array.isArray(o) && Array.isArray(n)) return listWords(o, n)
  if (isObj(o) && isObj(n)) return objWords(o, n)
  if (isObj(o) || isObj(n) || Array.isArray(o) || Array.isArray(n)) return 'Edited'
  return `${plain(o)} to ${plain(n)}`
}
