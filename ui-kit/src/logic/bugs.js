// Bug Tracker screen: the plain logic. No React, no DOM, no Firebase (tests/kit-bugs.test.js imports this under node).
// js/activity.js reads nothing new: it hands over the bug list js/shared.js already loaded (allBugs, same query) and the screen's own state
// (_bugFilter, _bugSort, _bugExpanded). This file only counts, filters, sorts and cuts the list, with the SAME rules as today's page
// (renderBugTrackerPage, _renderBugList, _getExportableBugs in js/shared.js). READ ONLY: nothing here writes anything.

export const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'critical', label: 'Critical' },
  { key: 'high', label: 'High' },
  { key: 'investigating', label: 'Investigating' },
  { key: 'fixed', label: 'Fixed' },
]
export const SORTS = [
  { key: 'severity', label: 'Sort by severity' },
  { key: 'newest', label: 'Newest first' },
  { key: 'oldest', label: 'Oldest first' },
  { key: 'upvotes', label: 'Most reported' },
]
const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3 }
const WEEK = 7 * 86400000

/** The five tiles. Same rules as today's page: critical / high count only open + investigating; fixed counts the last 7 days.
 * @param {{status:string,severity:string,resolvedAt?:number}[]} visible @param {number} now */
export function bugStats(visible, now) {
  const open = visible.filter(b => b.status === 'open' || b.status === 'investigating')
  return {
    critical: open.filter(b => b.severity === 'critical').length,
    high: open.filter(b => b.severity === 'high').length,
    open: open.length,
    fixedWeek: visible.filter(b => b.status === 'fixed' && (b.resolvedAt || 0) > now - WEEK).length,
    total: visible.length,
  }
}

/** The filter chip. Anything unknown = All (like today's page). */
export function filterBugs(list, f) {
  if (f === 'open') return list.filter(b => b.status === 'open' || b.status === 'investigating')
  if (f === 'critical') return list.filter(b => b.severity === 'critical')
  if (f === 'high') return list.filter(b => b.severity === 'high')
  if (f === 'investigating') return list.filter(b => b.status === 'investigating')
  if (f === 'fixed') return list.filter(b => b.status === 'fixed')
  return list.slice()
}

/** Sorted copy. Unknown sort = the incoming order (newest first from the query). */
export function sortBugs(list, s) {
  const l = list.slice()
  if (s === 'severity') l.sort((a, b) => ((SEV_RANK[a.severity] ?? 99) - (SEV_RANK[b.severity] ?? 99)) || ((b.reportedAt || 0) - (a.reportedAt || 0)))
  else if (s === 'newest') l.sort((a, b) => (b.reportedAt || 0) - (a.reportedAt || 0))
  else if (s === 'oldest') l.sort((a, b) => (a.reportedAt || 0) - (b.reportedAt || 0))
  else if (s === 'upvotes') l.sort((a, b) => ((b.upvotes ? b.upvotes.length : 0) - (a.upvotes ? a.upvotes.length : 0)))
  return l
}

/** What the list shows: filter, then sort. */
export function listFor(visible, f, s) { return sortBugs(filterBugs(visible, f), s) }

/** "Export for fix (n)": the filtered list without fixed, won't-fix and duplicate (today's _getExportableBugs). */
export function exportable(visible, f) {
  return filterBugs(visible, f).filter(b => b.status !== 'fixed' && b.status !== 'wont-fix' && b.status !== 'duplicate')
}

export const nextShown = (shown, total, size) => Math.min(total, Math.max(0, shown) + size)

/** Colour meaning. Status colours follow plan N3 only where a status applies: open / investigating = pending (yellow), fixed = cleared (green),
 * won't fix and duplicate = no status colour. Severity is a separate scale (not a status): critical red, high orange-red outline, medium and low plain. */
export function statusTone(status) {
  if (status === 'fixed') return 'cleared'
  if (status === 'open' || status === 'investigating') return 'pending'
  return null
}
export const STATUS_LABEL = { open: 'Open', investigating: 'Investigating', fixed: 'Fixed', 'wont-fix': "Won't fix", duplicate: 'Duplicate' }
export const statusLabel = s => STATUS_LABEL[s] || String(s || 'unknown')
export const sevLabel = s => ({ critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' })[s] || String(s || 'unknown')
export const CAT_LABEL = { ui: 'UI or design', data: 'Wrong data', permission: 'Permission', calculation: 'Wrong calculation', 'missing-feature': 'Missing feature', other: 'Other' }
export const catLabel = c => CAT_LABEL[c || 'other'] || String(c)

/** Only a web address is ever used as a picture or link. */
export const safeUrl = u => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '')
