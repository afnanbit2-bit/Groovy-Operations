// Activity screen: the plain logic. No React, no DOM, no Firebase (tests/kit-activity.test.js imports this under node).
// js/activity.js still reads the rows (the same query as before) and decides each row's type and watched flag with its own
// _monitorCategorize / _monitorIsWatched; this file filters, sorts and counts them. Read-only: nothing here writes anything.

/** @typedef {{id:string,user:string,action:string,detail:string,ts:number,dateText:string,typeKey:string,typeLabel:string,watched:boolean}} Row */

export const ALL = '__all__'

/** Lower-cased haystack of one row for the search box. */
function hay(r) { return (r.user + ' ' + r.action + ' ' + r.detail).toLowerCase() }

/** q: search text; type: typeKey or ALL; person: user or ALL.
 * @param {Row[]} rows
 * @param {{q?:string,type?:string,person?:string}} [f] */
export function filterRows(rows, { q = '', type = ALL, person = ALL } = {}) {
  const needle = String(q || '').trim().toLowerCase()
  return rows.filter(r =>
    (type === ALL || r.typeKey === type) &&
    (person === ALL || r.user === person) &&
    (!needle || hay(r).indexOf(needle) > -1))
}

const KEYS = { when: r => r.ts || 0, person: r => (r.user || '').toLowerCase(), action: r => (r.action || '').toLowerCase(), detail: r => (r.detail || '').toLowerCase() }

/** Stable sort by a column; dir 'asc' | 'desc'. Newest first (when, desc) is what the old page showed. */
/** @param {Row[]} rows */
export function sortRows(rows, col = 'when', dir = 'desc') {
  const f = KEYS[col] || KEYS.when
  const sgn = dir === 'asc' ? 1 : -1
  return rows.map((r, i) => ({ r, i, k: f(r) })).sort((a, b) => (a.k < b.k ? -sgn : a.k > b.k ? sgn : a.i - b.i)).map(o => o.r)
}

/** Local calendar day key YYYY-MM-DD of a timestamp (ms). Rows with no ts fall under '' (the old page showed their `date` text). */
export function dayKey(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const p = n => (n < 10 ? '0' : '') + n
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
}

/** Counts per day (newest day first), and the total: the numbers the page header and the day headings show. */
/** @param {Row[]} rows */
export function countsByDay(rows) {
  const m = new Map()
  rows.forEach(r => { const k = dayKey(r.ts); m.set(k, (m.get(k) || 0) + 1) })
  const days = [...m.entries()].sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0)).map(([day, count]) => ({ day, count }))
  return { total: rows.length, days }
}

/** Distinct types (in first-seen order) and people (alphabetical) present in the rows, for the two filter menus. */
/** @param {Row[]} rows */
export function facets(rows) {
  const types = new Map()
  const people = new Set()
  rows.forEach(r => { if (!types.has(r.typeKey)) types.set(r.typeKey, r.typeLabel); if (r.user) people.add(r.user) })
  return { types: [...types.entries()].map(([key, label]) => ({ key, label })), people: [...people].sort((a, b) => a.localeCompare(b)) }
}

/** "26 Dec, 08:30" from a ts, in the visitor's local time. */
export function whenText(ts, fallback) {
  if (!ts) return fallback || ''
  const d = new Date(ts)
  const mon = d.toLocaleString('en-GB', { month: 'short' })
  const p = n => (n < 10 ? '0' : '') + n
  return d.getDate() + ' ' + mon + ', ' + p(d.getHours()) + ':' + p(d.getMinutes())
}

/** Heading for a day group: "Today", "Yesterday", or "26 Dec 2026"; '' (no time stored) is "Earlier". */
export function dayLabel(key, now = Date.now()) {
  if (!key) return 'Earlier'
  if (key === dayKey(now)) return 'Today'
  if (key === dayKey(now - 864e5)) return 'Yesterday'
  const [y, m, d] = key.split('-').map(Number)
  return d + ' ' + new Date(y, m - 1, d).toLocaleString('en-GB', { month: 'short' }) + ' ' + y
}

export const COLUMNS = [
  { key: 'when', label: 'When', sortable: true },
  { key: 'person', label: 'Person', sortable: true },
  { key: 'action', label: 'Action', sortable: true },
  { key: 'type', label: 'Type', sortable: false },
  { key: 'detail', label: 'Detail', sortable: true },
]

/** Next sort state when a column heading is clicked: a new column starts descending for When, ascending for text; same column flips. */
export function nextSort(cur, col) {
  if (cur.col === col) return { col, dir: cur.dir === 'asc' ? 'desc' : 'asc' }
  return { col, dir: col === 'when' ? 'desc' : 'asc' }
}
