// PostEx Pipeline / COD / Cash payment receipts, Courier Settings and Bridge: the plain logic. No React, no DOM, no Firebase (tests/kit-courier-more.test.js
// imports this under node). js/fulfillment.js and js/bridge.js hand over plain rows and today's own totals; this file only filters, sorts, groups and words them.
// READ ONLY. There is no "too old" limit anywhere in the app today, so nothing here calls a parcel late: ages are shown as plain groups.
import { num, rs } from './courier.js'

/** Age groups for a chart. They only group; none of them is a limit. */
export const AGE_GROUPS = [['0 to 2', 0, 2], ['3 to 5', 3, 5], ['6 to 10', 6, 10], ['11 to 20', 11, 20], ['21 or more', 21, Infinity]]
/** rows -> [{label, n, sum}] plus an 'Unknown' group when a parcel has no usable date. days(r) = whole days or null; amount(r) = rupees. */
export function ageGroups(rows, days, amount) {
  const out = AGE_GROUPS.map(g => ({ label: String(g[0]), n: 0, sum: 0 }))
  const none = { label: 'No date', n: 0, sum: 0 }
  for (const r of rows) {
    const d = days(r)
    const i = d == null ? -1 : AGE_GROUPS.findIndex(g => d >= g[1] && d <= g[2])
    const g = i < 0 ? none : out[i]
    g.n++; g.sum += amount(r)
  }
  return none.n ? out.concat(none) : out
}

const low = v => String(v == null ? '' : v).toLowerCase()
/** Every word typed must appear somewhere in the fields. */
export function matches(q, fields) {
  const words = low(q).replace(/#/g, '').split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = fields.map(low).join(' ')
  return words.every(w => hay.indexOf(w) > -1)
}
/** Parcel list filter. stage: 'all' | 'flight' | a stage key. */
export function filterParcels(rows, { q = '', stage = 'all' } = {}) {
  return rows.filter(r => (stage === 'all' || (stage === 'flight' ? r.flight : r.stage === stage)) && matches(q, [r.trk, r.ref, r.city, r.label, r.raw, r.cpr]))
}
/** COD list. view: 'owed' = PostEx still owes money on it, 'moving' = cash not collected yet, 'all' = every parcel that changes the figures. */
export function filterCod(rows, { q = '', view = 'owed' } = {}) {
  const on = { owed: r => r.kind === 'delivered' && r.owed > 0, moving: r => r.flight && r.cod > 0, all: r => r.kind === 'delivered' || r.kind === 'rto' || r.flight || r.released !== 0 }[view] || (() => true)
  return rows.filter(r => on(r) && matches(q, [r.trk, r.ref, r.city, r.label, r.cpr]))
}
/** Stable sort by a field; empty values always last; dir 'asc' | 'desc'. Never changes the list it is given. */
export function sortRows(rows, key, dir) {
  const s = dir === 'asc' ? 1 : -1, blank = v => v == null || v === ''
  return rows.map((r, i) => [r, i]).sort((a, b) => {
    const x = a[0][key], y = b[0][key]
    if (blank(x) || blank(y)) return blank(x) && blank(y) ? a[1] - b[1] : blank(x) ? 1 : -1
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true })
    return c ? c * s : a[1] - b[1]
  }).map(x => x[0])
}
export const nextDir = (cur, key) => (cur.key === key ? { key, dir: cur.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' })

/** Open until PostEx has marked every shipment on the receipt as settled. */
export const receiptCleared = c => c.n > 0 && c.settled === c.n
export function filterReceipts(list, { q = '', view = 'all' } = {}) {
  const on = { all: () => true, open: c => !receiptCleared(c), cleared: receiptCleared, returns: c => c.returned > 0 && c.delivered === 0 }[view] || (() => true)
  return list.filter(c => on(c) && matches(q, [c.cpr, c.date]))
}
/** The newest receipts with a date, oldest first, for the columns. */
export const recentPayouts = (list, n) => list.filter(c => c.day).slice(0, n).reverse()

const s = (n, one, many) => num(n) + ' ' + (n === 1 ? one : many)
/** "Needs action" lines: facts only. Each has a key the screen turns into a filter. */
export function pipelineActions(pipe) {
  const n = k => (pipe.stages.find(x => x.key === k) || { n: 0 }).n
  const out = []
  if (n('attempted')) out.push({ key: 'attempted', tone: 'uncleared', text: s(n('attempted'), 'parcel was', 'parcels were') + ' tried but not delivered', help: 'PostEx went to the customer and could not hand it over. Call the customer or tell PostEx to try again.' })
  if (n('unbooked')) out.push({ key: 'unbooked', tone: 'pending', text: s(n('unbooked'), 'parcel is', 'parcels are') + ' not booked yet', help: 'PostEx has the order but it is not booked for pickup.' })
  if (n('unknown')) out.push({ key: 'unknown', tone: 'pending', text: s(n('unknown'), 'parcel has', 'parcels have') + ' a status the app does not know', help: 'These are left out of every other count. See Raw statuses and report the wording.' })
  return out
}
export function codActions(cod, rows) {
  const out = []
  if (cod.outstanding > 0) out.push({ key: 'owed', tone: 'pending', text: 'PostEx still owes ' + rs(cod.outstanding), help: 'Net earned, less what PostEx has released. Payouts follow their own cycle, so some of this is only timing.' })
  const noCpr = rows ? rows.filter(r => r.kind === 'delivered' && r.owed > 0 && !r.cpr).length : 0
  if (noCpr) out.push({ key: 'nocpr', tone: 'pending', text: s(noCpr, 'delivered parcel has', 'delivered parcels have') + ' no payment receipt yet', help: 'No Cash Payment Receipt number has been fetched for them. Fetch receipts on the CPR tab.' })
  return out
}
export function receiptActions(r) {
  const open = r.list.filter(c => !receiptCleared(c)), missing = r.eligible - r.withCpr, out = []
  if (open.length) out.push({ key: 'open', tone: 'pending', text: s(open.length, 'receipt is', 'receipts are') + ' open', help: 'PostEx has not marked every shipment on them as settled. Check the net payout against the PostEx receipt.' })
  if (missing > 0) out.push({ key: 'fetch', tone: 'pending', text: s(missing, 'finished parcel has', 'finished parcels have') + ' no receipt number yet', help: 'Receipt numbers are fetched one parcel at a time, over a few daily runs.' })
  return out
}
export function settingsActions(vm) {
  const out = vm.notices.map((t, i) => ({ key: 'notice' + i, tone: 'uncleared', text: t, help: '' }))
  vm.skipped.forEach((t, i) => out.push({ key: 'skipped' + i, tone: 'pending', text: t, help: '' }))
  if (vm.dirty) out.push({ key: 'dirty', tone: 'pending', text: "Today's form has changes that are not saved", help: 'Open the form to save or reset them. This screen shows the saved rows.' })
  return out
}

/** Where the collected cash went: whole-number rupee parts that a bar chart can draw. */
export function moneyParts(cod) {
  return [
    { key: 'collected', label: 'Collected', sign: '', value: cod.collected, tone: 'cleared' },
    { key: 'delFee', label: 'Delivery fee', sign: '-', value: cod.delFee, tone: 'uncleared' },
    { key: 'delTax', label: 'Delivery tax', sign: '-', value: cod.delTax, tone: 'uncleared' },
    { key: 'revFee', label: 'Return fee', sign: '-', value: cod.revFee, tone: 'uncleared' },
    { key: 'revTax', label: 'Return tax', sign: '-', value: cod.revTax, tone: 'uncleared' },
    { key: 'net', label: 'Net to you', sign: '=', value: cod.net, tone: null },
  ]
}
/** Width in percent of the biggest value; anything above zero stays visible, negatives draw nothing. */
export const barWidth = (v, max) => (v > 0 && max > 0 ? Math.max(2, (100 * v) / max) : 0)
/** Rs 1,234,567 -> "1.2m", for the top of a narrow column. */
export function shortRs(n) {
  const v = Number(n) || 0, a = Math.abs(v), sign = v < 0 ? '-' : ''
  if (a >= 1e6) return sign + (a / 1e6).toFixed(1) + 'm'
  if (a >= 1e3) return sign + Math.round(a / 1e3) + 'k'
  return sign + Math.round(a)
}
/** A minus sign, not brackets: "-Rs 1,200". */
export const rsSigned = n => (Math.round(Number(n) || 0) < 0 ? '-' + rs(-n) : rs(n))

/** Settings rows: search and view ('all' | 'active' | 'archived' | 'unused'). */
export function filterSetRows(rows, { q = '', view = 'all' } = {}) {
  const on = { all: () => true, active: r => r.active, archived: r => !r.active, unused: r => r.active && r.used === 0 }[view] || (() => true)
  return rows.filter(r => on(r) && matches(q, [r.brand, r.courier]))
}
