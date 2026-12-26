// Order Lookup screen: the plain logic. No React, no DOM, no Firebase (tests/kit-order-lookup.test.js imports this under node).
// js/order-lookup.js reads the data and decides every stage, due date and late flag with its own rules (olkAssemble, olkLateRows) and
// hands this screen plain rows. This file only counts, filters and cuts the list into parts. READ ONLY: nothing here writes anything.
// The late list can hold thousands of rows: the screen draws a part at a time (pageOf), never the whole list.

/** @typedef {{name:string,exchangeOf:string,placed:string,due:string,daysLate:number,courier:string,stage:string,diff:boolean,diffExtra:string,hold:null|{reason:string,expected:string,note:string}}} LateRow */

export const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'noReason', label: 'No reason given' },
  { key: 'diff', label: 'Different items' },
  { key: 'held', label: 'Has a reason' },
]

/** The numbers the old Late tab prints: past due, with no reason (only when holds are readable), with different items sent.
 * @param {LateRow[]} rows @param {boolean} holdsOk */
export function counts(rows, holdsOk) {
  let noReason = 0, diff = 0
  for (const r of rows) { if (holdsOk && !r.hold) noReason++; if (r.diff) diff++ }
  return { pastDue: rows.length, noReason, diff }
}

const norm = s => String(s == null ? '' : s).trim().toLowerCase().replace(/^#/, '')

/** Rows that pass the filter chip, the stage and the order-number search; the incoming order (oldest first) is kept.
 * @param {LateRow[]} rows @param {{q?:string,filter?:string,stage?:string}} f @param {boolean} holdsOk */
export function filterRows(rows, f, holdsOk) {
  const q = norm(f.q), flt = f.filter || 'all', stage = f.stage || ''
  if (!q && flt === 'all' && !stage) return rows
  return rows.filter(r => {
    if (stage && r.stage !== stage) return false
    if (flt === 'noReason' && !(holdsOk && !r.hold)) return false
    if (flt === 'held' && !r.hold) return false
    if (flt === 'diff' && !r.diff) return false
    if (q && norm(r.name).indexOf(q) < 0) return false
    return true
  })
}

/** Stages present in the list with how many rows each, most advanced last (the stage order of the old screen). */
const STAGE_ORDER = ['Not booked', 'Booked', 'Picked up', 'In transit', 'Out for delivery']
export function stageCounts(rows) {
  const m = new Map()
  for (const r of rows) m.set(r.stage, (m.get(r.stage) || 0) + 1)
  const rank = st => { const i = STAGE_ORDER.indexOf(st); return i < 0 ? 99 : i }
  return [...m.entries()].map(([stage, n]) => ({ stage, n })).sort((a, b) => rank(a.stage) - rank(b.stage) || (a.stage < b.stage ? -1 : 1))
}

/** The part of the list to draw: the first `shown` rows. Never more than the list; shown grows by `size` each time. */
export function pageOf(rows, shown) {
  return rows.slice(0, Math.max(0, shown))
}
export function nextShown(shown, total, size) {
  return Math.min(total, Math.max(0, shown) + size)
}

/** Plan N3 colour of an order's stage: cleared (green) = delivered; uncleared (red) = late, or returned; pending (yellow) = on its way
 * and not yet late; null (no status colour) = cancelled. A delivered parcel is never late (the caller's `late` is already false for it). */
export function stageTone(stage, late) {
  if (stage === 'Cancelled') return null
  if (stage === 'Delivered') return 'cleared'
  if (stage === 'Returned') return 'uncleared'
  return late ? 'uncleared' : 'pending'
}

export const daysText = n => n + (n === 1 ? ' day' : ' days')
export const daysLateText = n => n + (n === 1 ? ' day late' : ' days late')
export const num = n => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
