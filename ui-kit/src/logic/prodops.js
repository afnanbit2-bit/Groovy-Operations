// Production Ops reads (Reports and Health) of the new kit: the plain logic. No React, no DOM, no Firebase
// (tests/kit-prodops.test.js imports this under node and compares what it shows with today's tabs on the same data).
// js/ph-mod-classic.js ("New look" block) reads everything with today's own models (phmBuildModel, phcBuildModel, phrBuild, phhBuildModel) and hands
// this screen plain data. This file only decides tones (green cleared / yellow pending / red uncleared, plan N3), cuts long lists into parts and
// filters the calendar chips with today's rule. Read-only: nothing here writes anything.

export const ATT_PART = 8         // attention rows drawn per part
export const ROWS_PART = 25       // PO rows drawn per part in a list behind a number
export const HEALTH_PART = 25     // items drawn per part in an opened data-health check (today's PHH_LIST_SHOW)
export const REPORT_PART = 25     // report rows drawn per part

/** Plan N3 tone of a Needs-attention row: stuck and over the cut gate are uncleared (red), delayed is pending (yellow). */
export function kindTone(kind) {
  return kind === 'delayed' ? 'pending' : 'uncleared'
}

/** Tone of a QC reconciliation line: ready to close = cleared, short / drift / closed short = uncleared, idle / voided = pending, receiving or none = null. */
export function qcTone(key, n) {
  if (n === null || n === undefined || n === 0) return null
  if (key === 'ready') return 'cleared'
  if (key === 'short' || key === 'drift' || key === 'closedShort') return 'uncleared'
  if (key === 'idle' || key === 'voided') return 'pending'
  return null
}

/** Tone of a data-health check: could not run = uncleared (never zero), problems found = pending ("n to check"), none = cleared. */
export function healthTone(c) {
  if (c.state !== 'ok') return 'uncleared'
  return c.count > 0 ? 'pending' : 'cleared'
}

/** A tile is red only when it says something is wrong (stuck POs, needs attention, over capacity) and has a number above zero. */
export function tileTone(t) {
  if (t.state === 'unavailable') return 'uncleared'
  if ((t.id === 'stuck' || t.id === 'attention') && t.state === 'ok' && t.count > 0) return 'uncleared'
  if (t.id === 'capacity' && t.over) return 'uncleared'
  return null
}

/** Next part size: the same rule as the other screens. */
export function nextShown(shown, total, part) {
  return Math.min(total, shown + part)
}

/** Today's total of the data-health checks that ran (what the Overview card prints) and how many of them have something to look at. */
export function healthTotals(checks) {
  const withCount = checks.filter(c => c.state === 'ok' && c.count > 0)
  return { total: withCount.reduce((a, c) => a + c.count, 0), checksWithCount: withCount.length, anyUnavailable: checks.some(c => c.state === 'unavailable') }
}

/** Today's calendar search (js/ph-mod-calendar.js phcChipMatches): every word must appear in the PO, article, code or master. */
export function chipMatches(c, q) {
  const words = String(q == null ? '' : q).toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = [c && c.poId, c && c.article, c && c.code, c && c.master, c && c.poCode, c && c.poName, c && c.jobMaster].map(x => String(x == null ? '' : x).toLowerCase()).join(' ')
  return words.every(w => hay.indexOf(w) > -1)
}

/** Load bar width: planned against capacity, 0 to 100. */
export function loadPct(planned, cap) {
  if (cap === null || cap === undefined || !(cap > 0)) return 0
  return Math.max(0, Math.min(100, Math.round((planned / cap) * 100)))
}

/** The days of a calendar range cut into weeks of 7 (the range always starts on a Monday). */
export function weeks(days) {
  const out = []
  for (let i = 0; i < days.length; i += 7) out.push(days.slice(i, i + 7))
  return out
}

/** Bars of the Monitor's pipeline by stage: width is the stage count against the biggest stage (today's rule, at least 1). */
export function stageBars(counts) {
  const max = Math.max(1, ...counts.map(c => c.n))
  return counts.map(c => ({ ...c, pct: Math.round((c.n / max) * 100) }))
}

/** Worst first, by a fixed rule (Ammar, 30 Dec 2026): 1 = goes wrong in work happening now, 2 = makes the reports wrong, 3 = record cleaning.
 *  Within a group the bigger count comes first. Every check of js/ph-mod-health.js has its group here (tests/kit-prodops.test.js holds that). */
export const CHECK_GROUP = {
  cutting_no_pass: 1, reserved_issued: 1, jobs_no_fabric: 1, qc_cut_drift: 1,
  orphan_passes: 2, pass_no_master: 2, qty_mismatch: 2, released_unreadable: 2, bundles_no_cut: 2, qc_two_ledgers: 2,
  digits_only: 3, qc_completed_unreconciled: 3, qc_closed_short: 3,
}

/** The checks as Health shows them. A check that could not run is "not checked": it is never counted as fine, nor as found something. */
export function healthSplit(checks) {
  const g = c => CHECK_GROUP[c.id] || 2
  const at = new Map(checks.map((c, i) => [c.id, i]))
  const order = (a, b) => g(a) - g(b) || (b.count || 0) - (a.count || 0) || at.get(a.id) - at.get(b.id)
  return {
    notRun: checks.filter(c => c.state !== 'ok').sort(order),
    look: checks.filter(c => c.state === 'ok' && c.count > 0).sort(order),
    fine: checks.filter(c => c.state === 'ok' && !(c.count > 0)),
    total: checks.length,
  }
}

/** The one line on top of Health. tone: warn (something to look at, or not everything ran), clear (all ran, nothing found). */
export function healthHeadline(split, readText) {
  const { notRun, look, total } = split
  const read = readText ? 'Read ' + readText : ''
  if (!total || notRun.length === total) return { tone: 'warn', title: 'No check could run', sub: 'This does not mean that nothing is wrong.' }
  const left = notRun.length ? notRun.length + ' not checked: the list could not be read' : ''
  if (look.length) return { tone: 'warn', title: look.length + ' of ' + total + (look.length === 1 ? ' checks needs a look' : ' checks need a look'), sub: [read, left].filter(Boolean).join('. ') }
  if (notRun.length) return { tone: 'warn', title: 'Nothing found in the ' + (total - notRun.length) + (total - notRun.length === 1 ? ' check' : ' checks') + ' that ran', sub: [read, left].filter(Boolean).join('. ') }
  return { tone: 'clear', title: 'Nothing is wrong today', sub: 'All ' + total + ' checks ran and found nothing to look at.' + (read ? ' ' + read + '.' : '') }
}

/** The four numbers on top of Reports: today's Summary section, the same rows and the same text. */
export const SUMMARY_TILES = [['issued', 'POs issued', ''], ['units', 'Units issued', ''], ['cut', 'Units cut', ''], ['prod', 'In production', 'now, all dates']]
export function summaryTiles(sections) {
  const s = sections.find(x => x.id === 'summary')
  return SUMMARY_TILES.map(([key, label, sub]) => {
    const row = s && s.state === 'ok' ? s.rows.find(r => r.key === key) : null
    if (!row) return { key, label, sub, value: null, nodata: false, pos: 0, why: (s && s.message) || 'could not be read' }
    return { key, label, sub, value: row.cells[1].t, nodata: row.cells[1].nodata, pos: row.pos, why: '' }
  })
}

/** Cut per day as columns: the newest `max` days of today's table, from its Total column. [] when there is nothing to draw. */
export function dayColumns(section, max) {
  if (!section || section.state !== 'ok') return []
  const last = section.columns.length - 1
  const rows = section.rows.map(r => ({ key: r.key, n: Number(String(r.cells[last].t).replace(/,/g, '')) })).filter(r => isFinite(r.n)).sort((a, b) => (a.key < b.key ? -1 : 1)).slice(-max)
  if (rows.length < 2) return []
  const top = Math.max(1, ...rows.map(r => r.n))
  return rows.map(r => ({ ...r, pct: Math.round((r.n / top) * 100) }))
}
