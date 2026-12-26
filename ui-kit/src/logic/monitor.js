// Monitor screen: the plain logic. No React, no DOM, no Firebase (tests/kit-monitor.test.js imports this under node).
// js/activity.js still reads the rows (the same single query as the old Monitor) and decides each row's category, watched flag
// and role tier with its own _monitorCategorize / _monitorIsWatched / _monitorRoleTier. This file applies the date range, groups by
// person and counts, with the same rules as the old _monitorOverviewHTML / _monitorDrilldownHTML. Read-only: nothing here writes anything.

/** @typedef {{id:string,user:string,u:string,action:string,detail:string,ts:number,dateText:string,typeKey:string,typeLabel:string,watched:boolean,tier:number}} Row */

export const PRESETS = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'all', label: 'All time' },
  { key: 'custom', label: 'Custom' },
]
export const TIER_LABELS = ['Owners', 'Managers', 'Everyone else']
export const WATCHED_PANEL_CAP = 8

/** [from, to] in ms for a filter {preset, from:'YYYY-MM-DD', to}; the same rules as the old _monitorRangeMs. */
export function rangeMs(f, now = Date.now()) {
  if (f.preset === 'today') { const d = new Date(now); d.setHours(0, 0, 0, 0); return [d.getTime(), now] }
  if (f.preset === 'week') return [now - 7 * 86400000, now]
  if (f.preset === 'month') { const d = new Date(now); d.setDate(1); d.setHours(0, 0, 0, 0); return [d.getTime(), now] }
  if (f.preset === 'custom') {
    const from = f.from ? new Date(f.from + 'T00:00:00').getTime() : 0
    const to = f.to ? new Date(f.to + 'T23:59:59').getTime() : now
    return [from, to]
  }
  return [0, now]
}

/** Rows inside the range. A row with no ts is in no range (same as the old page). @param {Row[]} rows */
export function inRange(rows, f, now = Date.now()) {
  const [from, to] = rangeMs(f, now)
  return rows.filter(a => a.ts >= from && a.ts <= to)
}

/** True when the fetched set was full and the range starts before its oldest row (the old "may be incomplete" note). */
export function mayBeIncomplete(rows, fetchLimit, f, now = Date.now()) {
  if (rows.length < fetchLimit) return false
  const oldest = rows.length ? rows[rows.length - 1].ts : now
  return rangeMs(f, now)[0] < oldest
}

/** People in the range: a Map user -> rows (keep the incoming newest-first order), keyed like the old page (blank user = 'Unknown'). */
export function groupByPerson(rangeRows) {
  const m = new Map()
  rangeRows.forEach(a => { const k = a.user || 'Unknown'; const l = m.get(k); if (l) l.push(a); else m.set(k, [a]) })
  return m
}

/** A person's tier: taken from the first of their rows that carries a username, else their first row (same as the old page). */
export function tierOfPerson(rows) {
  const r = rows.find(a => a && a.u) || rows[0]
  return r ? r.tier : 2
}

/** Overview numbers and the three tier lists, newest-active first inside a tier. q searches person names only.
 * @param {Row[]} rangeRows @param {string} [q] @param {Array<{key:string,label:string}>} cats ordered category list */
/** @returns {{actions:number,accounts:number,watched:number,watchedShown:Row[],watchedMore:number,tiers:Array<{label:string,people:Array<{name:string,count:number,last:Row,watched:number,chips:Array<{key:string,label:string,count:number}>}>}>,matches:number}} */
export function overview(rangeRows, q = '', cats = []) {
  const byUser = groupByPerson(rangeRows)
  const watched = rangeRows.filter(a => a.watched)
  const needle = String(q || '').trim().toLowerCase()
  let people = [...byUser.entries()]
  if (needle) people = people.filter(([name]) => name.toLowerCase().indexOf(needle) > -1)
  /** @type {Array<Array<{name:string,count:number,last:Row,watched:number,chips:Array<{key:string,label:string,count:number}>}>>} */
  const tiers = [[], [], []]
  people
    .map(([name, rows]) => ({ name, rows, tier: tierOfPerson(rows) }))
    .sort((x, y) => (x.tier - y.tier) || ((y.rows[0] && y.rows[0].ts || 0) - (x.rows[0] && x.rows[0].ts || 0)))
    .forEach(p => {
      const counts = new Map()
      p.rows.forEach(a => counts.set(a.typeKey, (counts.get(a.typeKey) || 0) + 1))
      tiers[p.tier].push({
        name: p.name, count: p.rows.length, last: p.rows[0], watched: p.rows.filter(a => a.watched).length,
        chips: cats.filter(c => counts.has(c.key)).map(c => ({ key: c.key, label: c.label, count: counts.get(c.key) })),
      })
    })
  return {
    actions: rangeRows.length,
    accounts: byUser.size,
    watched: watched.length,
    watchedShown: watched.slice(0, WATCHED_PANEL_CAP),
    watchedMore: Math.max(0, watched.length - WATCHED_PANEL_CAP),
    tiers: tiers.map((list, i) => ({ label: TIER_LABELS[i], people: list })),
    matches: people.length,
  }
}

/** One person's drilldown: count in range, then the rows (search matches action or detail) grouped by category in the given order.
 * @param {Row[]} rangeRows */
/** @returns {{total:number,shown:number,sections:Array<{key:string,label:string,rows:Row[]}>}} */
export function drilldown(rangeRows, name, q = '', cats = []) {
  const all = rangeRows.filter(a => (a.user || 'Unknown') === name)
  const needle = String(q || '').trim().toLowerCase()
  const rows = needle ? all.filter(a => (a.action || '').toLowerCase().indexOf(needle) > -1 || (a.detail || '').toLowerCase().indexOf(needle) > -1) : all
  const by = new Map()
  rows.forEach(a => { const l = by.get(a.typeKey); if (l) l.push(a); else by.set(a.typeKey, [a]) })
  return {
    total: all.length,
    shown: rows.length,
    sections: cats.filter(c => by.has(c.key)).map(c => ({ key: c.key, label: c.label, rows: by.get(c.key) })),
  }
}

/** "26 Dec, 08:30" from a ts, local time; with no ts the stored date text (old rows). */
export function whenText(ts, fallback) {
  if (!ts) return fallback || ''
  const d = new Date(ts)
  const mon = d.toLocaleString('en-GB', { month: 'short' })
  const p = n => (n < 10 ? '0' : '') + n
  return d.getDate() + ' ' + mon + ', ' + p(d.getHours()) + ':' + p(d.getMinutes())
}
