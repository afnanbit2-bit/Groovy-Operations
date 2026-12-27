// Production Ops reads (Overview, Monitor, Calendar, Reports, Data health) of the new kit: the plain logic. No React, no DOM, no Firebase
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
