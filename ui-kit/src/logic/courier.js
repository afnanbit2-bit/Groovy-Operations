// Courier Performance + PostEx screens: the plain logic. No React, no DOM, no Firebase (tests/kit-courier.test.js imports this under node).
// js/fulfillment.js computes every number with the helpers the old tabs use (_sumFulfill, _fulfillWeekly, _postexOverview, _postexCohorts ...) and hands
// plain data to the screens; this file only formats, bands and cuts lists into parts. READ ONLY: nothing here writes anything.

export const PRESETS = [
  ['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days'],
  ['thismonth', 'This month'], ['lastmonth', 'Last month'], ['all', 'All time'], ['custom', 'Custom range'],
]
export const MODES = [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']]

export const num = n => Number(n || 0).toLocaleString('en-US')
export const rs = n => 'Rs ' + num(Math.round(Number(n || 0)))

/** The RETURN-RATE scale (a metric, not a status; plan N3 clash 7): today's thresholds, 15 or more high, 8 or more watch. */
export function rateBand(pct) {
  const p = Number(pct) || 0
  return p >= 15 ? 'high' : p >= 8 ? 'watch' : 'healthy'
}
export const BAND_WORD = { high: 'High', watch: 'Watch', healthy: 'Healthy' }

/** The arrow chip of today's _deltaChip as text. d = {pct,good}|{isNew}|null. */
export function deltaText(d) {
  if (!d) return ''
  if (d.isNew) return 'new'
  const arrow = d.pct > 0 ? '▲' : d.pct < 0 ? '▼' : '▬'
  return arrow + ' ' + Math.abs(d.pct) + '%'
}

/** Search over the Log's pre-built lower-case text (date, day, person). Empty = all. */
export function filterLog(rows, q) {
  const n = String(q || '').trim().toLowerCase()
  return n ? rows.filter(r => r.hay.indexOf(n) > -1) : rows
}
export const nextShown = (shown, total, size) => Math.min(total, Math.max(0, shown) + size)

/** Chart points -> SVG path pieces for the return-rate area chart. Gaps (null) break the line. Returns {line, area, ymax}. */
export function ratePath(rates, w, h) {
  const vals = rates.filter(v => v != null)
  const ymax = Math.max(20, Math.ceil(Math.max(0, ...vals) / 5) * 5)
  const n = rates.length
  const x = i => (n <= 1 ? w / 2 : (i * w) / (n - 1))
  const y = v => h - (Math.min(v, ymax) / ymax) * h
  let line = '', area = '', seg = []
  const flush = () => {
    if (!seg.length) return
    line += seg.map((p, k) => (k ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('')
    area += 'M' + seg[0][0].toFixed(1) + ' ' + h + seg.map(p => 'L' + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('') + 'L' + seg[seg.length - 1][0].toFixed(1) + ' ' + h + 'Z'
    seg = []
  }
  rates.forEach((v, i) => { if (v == null) flush(); else seg.push([x(i), y(v)]) })
  flush()
  return { line, area, ymax }
}
