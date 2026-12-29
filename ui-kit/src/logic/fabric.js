// Fabric Inventory screens (Stock, Reports, Log) of the new kit: the plain logic. No React, no DOM, no Firebase
// (tests/kit-fabric.test.js imports this under node and compares it with today's js/fabric.js pages on the same data).
// js/fabric.js still reads everything and decides each fabric's stock level with its own _fabAlertLevel (the low alert rule) and the used-per-PO table
// with _fabUsedByPO; this file filters, groups, counts and cuts the lists with the same rules as today's renderFabricInventory,
// renderFabricReportsTab and renderFabricLogTab. Read-only: nothing here writes anything.

/** @typedef {{id:string,fabType:string,gsm:number,color:string,unit:string,unitN:string,totalWeight:number,rollsCount:number,reservedWeight:number,reservedCount:number,level:string,t1:number,partialRolls:number,partial:boolean,rolls:Array<{w:number,sup:string}>}} Stock */
/** @typedef {{id:string,ts:number,subtype:string,type:string,unit:string,qty:number,codes:string[],by:string,note:string,fabType:string,gsm:number,color:string,partials:Array<{rollCode:string,usedWeight:number,weightAfter:number,weightBefore:number}>,po:string}} Mov */

/** @typedef {{key:string,label:string,totalWeight:number,rollsCount:number,alerts:number,items:Stock[]}} Group */

export const FAB_PART = 30         // stock rows drawn per part
export const LOG_PART = 50         // log rows drawn per part
export const LOG_CAP = 400         // today's Log shows the latest 400 only

/** Today's five stock levels (js/fabric.js _fabAlertLevel), by its label. Out of stock is grey, Critical red, Very low orange, Low amber, OK green. */
export const LEVELS = {
  'Out of stock': { key: 'out', word: 'Out of stock' },
  Critical: { key: 'critical', word: 'Critical' },
  'Very low': { key: 'verylow', word: 'Very low' },
  Low: { key: 'low', word: 'Low' },
  OK: { key: 'ok', word: 'OK' },
}
export const levelKey = (label) => (LEVELS[label] || LEVELS.OK).key
/** Alert = has stock and is not OK (today's `alertCount` rule). @param {Stock} s */
export const isAlert = (s) => (s.totalWeight || 0) > 0 && s.level !== 'OK'

export const unitNorm = (u) => {
  const v = String(u == null ? '' : u).trim().toLowerCase()
  if (!v || v === 'kg' || v === 'kgs') return 'kg'
  if (v === 'm' || v === 'meter' || v === 'meters' || v === 'metre' || v === 'metres') return 'm'
  return v
}

/** Fabric types (trimmed), sorted, without blanks: the category chips. @param {Stock[]} stocks */
export function categories(stocks) {
  return [...new Set(stocks.map(s => (s.fabType || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b))
}

/** @param {Stock[]} stocks */
export function stockTotals(stocks) {
  const sum = (arr, f) => arr.reduce((a, s) => a + f(s), 0)
  return {
    totalKg: sum(stocks.filter(s => s.unitN === 'kg'), s => s.totalWeight || 0),
    totalM: sum(stocks.filter(s => s.unitN === 'm'), s => s.totalWeight || 0),
    rolls: sum(stocks, s => s.rollsCount || 0),
    reservedKg: sum(stocks, s => s.reservedWeight || 0),
    alerts: stocks.filter(isAlert).length,
    out: stocks.filter(s => !(s.totalWeight > 0)).length,
    partialRolls: sum(stocks, s => s.partialRolls || 0),
    cats: categories(stocks),
  }
}

/** Vendor map from the active rolls (in stock or reserved): total weight, roll count and the fabrics each vendor supplied. Names sorted by weight, biggest first. @param {Stock[]} stocks */
export function vendorMap(stocks) {
  const map = {}
  for (const s of stocks) for (const r of s.rolls || []) {
    const v = map[r.sup] || (map[r.sup] = { name: r.sup, totalWeight: 0, rollsCount: 0, ids: new Set() })
    v.totalWeight += r.w || 0; v.rollsCount++; v.ids.add(s.id)
  }
  const names = Object.keys(map).sort((a, b) => map[b].totalWeight - map[a].totalWeight)
  return { map, names }
}

const byName = (a, b) => (a.fabType || '').localeCompare(b.fabType || '') || (a.color || '').localeCompare(b.color || '') || (a.gsm || 0) - (b.gsm || 0)
const textHit = (s, q) => `${s.fabType || ''} ${s.color || ''} ${s.gsm || ''}`.toLowerCase().includes(q.toLowerCase())

/** The By Fabric list: today's filter (in stock / empty / partial / all), category and search (search not trimmed, as today), sorted fabric, colour, gsm. @param {Stock[]} stocks */
export function fabricList(stocks, { filter = 'in_stock', cat = 'all', q = '' } = {}) {
  return stocks.filter(s => {
    if (filter === 'in_stock' && !(s.totalWeight > 0)) return false
    if (filter === 'empty' && (s.totalWeight > 0)) return false
    if (filter === 'partial' && !s.partial) return false
    if (cat !== 'all' && (s.fabType || '').trim() !== cat) return false
    if (q && !textHit(s, q)) return false
    return true
  }).sort(byName)
}

/** The By Vendor groups. Today's rule: the "partial" filter is not applied inside this view (today's page draws By Fabric instead when it is chosen). @param {Stock[]} stocks */
/** @returns {Group[]} */
export function vendorGroups(stocks, { filter = 'in_stock', cat = 'all', q = '' } = {}) {
  const vm = vendorMap(stocks)
  const byId = new Map(stocks.map(s => [s.id, s]))
  /** @type {Group[]} */
  const out = []
  for (const name of vm.names) {
    const v = vm.map[name]
    const items = [...v.ids].map(id => byId.get(id)).filter(Boolean).filter(s => {
      if (filter === 'in_stock' && !(s.totalWeight > 0)) return false
      if (filter === 'empty' && (s.totalWeight > 0)) return false
      if (cat !== 'all' && (s.fabType || '').trim() !== cat) return false
      if (q && !textHit(s, q)) return false
      return true
    }).sort(byName)
    if (!items.length) continue
    out.push({ key: name, label: name, totalWeight: v.totalWeight, rollsCount: v.rollsCount, alerts: items.filter(isAlert).length, items })
  }
  return out
}

/** Which vendors supplied each fabric (the chips in the By Fabric view): { stockId: [vendor, ...] }. @param {Stock[]} stocks @returns {Record<string,string[]>} */
export function fabricVendors(stocks) {
  const vm = vendorMap(stocks)
  /** @type {Record<string,string[]>} */
  const out = {}
  for (const n of vm.names) for (const id of vm.map[n].ids) { const a = out[id] || (out[id] = []); if (!a.includes(n)) a.push(n) }
  return out
}

/** The groups to draw for the chosen view and filters: By Vendor, except that the partial filter always means one flat group (as today). */
/** @returns {Group[]} */
export function stockGroups(stocks, { view = 'vendor', filter = 'in_stock', cat = 'all', q = '' } = {}) {
  if (view === 'vendor' && filter !== 'partial') return vendorGroups(stocks, { filter, cat, q })
  const items = fabricList(stocks, { filter, cat, q })
  return items.length ? [{ key: '', label: '', totalWeight: 0, rollsCount: 0, alerts: 0, items }] : []
}

/** The first `shown` rows of the groups (a heading stays for each group that still has rows). */
/** @param {Group[]} groups @param {number} shown @returns {Group[]} */
export function cutGroups(groups, shown) {
  /** @type {Group[]} */
  const out = []
  let left = Math.max(0, shown)
  for (const g of groups) {
    if (left <= 0) break
    const items = g.items.slice(0, left)
    out.push(Object.assign({}, g, { items }))
    left -= items.length
  }
  return out
}
export const nextShown = (shown, total, size) => Math.min(total, Math.max(0, shown) + size)
/** @param {Group[]} groups */
export const rowCount = (groups) => groups.reduce((a, g) => a + g.items.length, 0)

/** Level bar width: scaled to 2x the Low threshold, as today's mini bar. @param {Stock} s */
export const levelPct = (s) => (s.totalWeight || 0) > 0 ? Math.min(100, ((s.totalWeight || 0) / ((s.t1 || 50) * 2)) * 100) : 0

/** Issued vs returned chart: per day (7 or 30 days) or per week (90 days), one unit only (kilos and metres are never added). "Returned" = back into stock.
 * @param {Mov[]} movs @param {number} days 7|30|90 @param {string} unit 'kg'|'m' @param {number} now */
export function series(movs, days, unit, now) {
  const day = 86400000
  const sod = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
  const last = sod(now), step = days === 90 ? 7 : 1, n = days === 90 ? 13 : days
  const start = last - (n * step - 1) * day
  const buckets = []
  for (let i = 0; i < n; i++) buckets.push({ from: start + i * step * day, issued: 0, returned: 0 })
  for (const m of movs) {
    if (unitNorm(m.unit) !== unit) continue
    const isIssue = m.subtype === 'issue', isBack = m.subtype === 'return_in'
    if (!isIssue && !isBack) continue
    const t = sod(m.ts)
    if (t < start || t > last) continue
    const b = buckets[Math.min(n - 1, Math.floor((t - start) / (step * day)))]
    if (isIssue) b.issued += m.qty || 0; else b.returned += m.qty || 0
  }
  return { buckets, issued: buckets.reduce((a, b) => a + b.issued, 0), returned: buckets.reduce((a, b) => a + b.returned, 0), weekly: days === 90 }
}

// ── Reports ──
export const PERIODS = [['today', 'Today'], ['7d', 'Week'], ['month', 'Month'], ['custom', 'Specific date'], ['all', 'All time']]

/** Same ranges as today's _fabPeriodRange (including how a specific date is read). @param {string} period @param {string} dateStr 'YYYY-MM-DD' or '' @param {Date} now */
export function periodRange(period, dateStr, now) {
  const sod = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime() }
  const eod = (d) => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x.getTime() }
  switch (period) {
    case 'today': return { from: sod(now), to: eod(now), label: 'Today \u00b7 ' + now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) }
    case '7d': return { from: sod(new Date(now.getTime() - 6 * 864e5)), to: eod(now), label: 'Last 7 days' }
    case 'month': return { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), to: eod(now), label: now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) }
    case 'custom': { const d = dateStr ? new Date(dateStr) : now; return { from: sod(d), to: eod(d), label: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) } }
    default: return { from: 0, to: now.getTime() + 864e5, label: 'All time' }
  }
}

/** The numbers of today's Reports tab for one period. @param {Mov[]} allMovs @param {Stock[]} stocks @param {Array<{po:string,unit:string,issued:number,used:number,returned:number,usedPct:number}>} used today's _fabUsedByPO() rows @param {string} period @param {string} dateStr @param {Date} now */
export function report(allMovs, stocks, used, period, dateStr, now) {
  const { from, to, label } = periodRange(period, dateStr, now)
  const movs = allMovs.filter(m => m.ts >= from && m.ts <= to).sort((a, b) => b.ts - a.ts)
  const agg = (arr) => arr.reduce((o, m) => { o.count++; const u = unitNorm(m.unit); o.qty[u] = (o.qty[u] || 0) + (m.qty || 0); o.rolls += (m.codes || []).length; return o }, { count: 0, qty: {}, rolls: 0 })
  const sub = (s) => movs.filter(m => m.subtype === s)
  const issues = sub('issue')
  const byPO = {}
  issues.forEach(m => {
    const po = m.po || '\u2014'
    const x = byPO[po] || (byPO[po] = { po, qty: {}, sum: 0, rolls: 0, count: 0 })
    const u = unitNorm(m.unit); x.qty[u] = (x.qty[u] || 0) + (m.qty || 0); x.sum += m.qty || 0; x.rolls += (m.codes || []).length; x.count++
  })
  const byUser = {}
  movs.forEach(m => { const u = m.by || '\u2014'; (byUser[u] = byUser[u] || { u, n: 0 }).n++ })
  const lv = stocks.map(s => s.level)
  return {
    label, events: movs.length,
    received: agg(sub('receipt')), issued: agg(issues), returned: agg(sub('return_out')), edited: agg(sub('edit')), deleted: agg(sub('delete')),
    poRows: Object.values(byPO).sort((a, b) => b.sum - a.sum),
    rets: sub('return_out'),
    userRows: Object.values(byUser).sort((a, b) => b.n - a.n),
    now: {
      fabrics: stocks.length,
      rolls: stocks.reduce((a, s) => a + (s.rollsCount || 0), 0),
      kg: stocks.filter(s => s.unitN === 'kg').reduce((a, s) => a + (s.totalWeight || 0), 0),
      crit: lv.filter(l => l === 'Critical' || l === 'Out of stock').length,
      low: lv.filter(l => l === 'Low' || l === 'Very low').length,
    },
    used,
  }
}
/** [['kg', 12.5], ['m', 105]]: the non-zero amounts of an aggregate, one per unit (never added together). */
export const amounts = (q) => Object.entries(q).filter(([, n]) => n).sort()

// ── Log ──
export const LOG_ACTIONS = [['all', 'All'], ['receipt', 'Received'], ['issue', 'Issued'], ['return_out', 'Returned'], ['reserve', 'Reserved'], ['edit', 'Edited'], ['delete', 'Deleted']]

/** Display label and sign per movement subtype (today's _fabActionMeta words). A kind of event, not a status: the kit draws it in neutral colours. @param {Mov} m */
export function actionMeta(m) {
  const s = m.subtype || ''
  if (s === 'receipt') return { label: 'Received', sign: '+', icon: 'in' }
  if (s === 'issue') return { label: 'Issued to factory', sign: '\u2212', icon: 'out' }
  if (s === 'return_out') return { label: 'Returned to supplier', sign: '\u2212', icon: 'back' }
  if (s === 'return_in') return { label: 'Returned to stock', sign: '+', icon: 'in' }
  if (s === 'reserve') return { label: 'Reserved', sign: '\u25c6', icon: 'reserve' }
  if (s === 'release') return { label: 'Released', sign: '\u25cb', icon: 'release' }
  if (s === 'delete') return { label: 'Deleted', sign: '\u2715', icon: 'delete' }
  if (s === 'edit') return { label: 'Edited', sign: '\u270e', icon: 'edit' }
  if (s === 'relabel') return { label: 'Label reprinted', sign: '\ud83d\udda8', icon: 'print' }
  return { label: String(m.type || 'move').toUpperCase(), sign: '\u2022', icon: 'other' }
}

/** PO chip, supplier chip and any real extra note from a movement note (today's _fabLogDetail). @param {Mov} m */
export function logDetail(m) {
  const note = m.note || ''
  let po = '', supplier = '', extra = '', mm
  if ((mm = /for\s+(\S+)\s+by/i.exec(note))) po = mm[1]
  if ((mm = /from\s+(.+?)\s*$/i.exec(note)) && /^Receipt/i.test(note)) supplier = mm[1].trim()
  const isStd = (/\bby\b/i.test(note) && /^(Issued|Reserved|Released|Returned|Received)/i.test(note)) || /^Receipt from/i.test(note)
  if (note && !isStd) extra = note
  return { po, supplier, extra }
}

export function dayLabel(ts, now) {
  const d = new Date(ts), n = new Date(now), s = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((s(n) - s(d)) / 86400000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: '2-digit' })
}

/** Today's Log rule: search first (the chip counts follow the search), then the action chip, newest first, only the latest 400. @param {Mov[]} allMovs @returns {{counts:Record<string,number>,total:number,rows:Mov[]}} */
export function logView(allMovs, { action = 'all', q = '' } = {}) {
  const ql = q.toLowerCase()
  let base = allMovs.slice().sort((a, b) => b.ts - a.ts)
  if (ql) base = base.filter(m => `${m.fabType || ''} ${m.gsm || ''} ${m.color || ''} ${(m.codes || []).join(' ')} ${m.by || ''} ${m.note || ''}`.toLowerCase().includes(ql))
  const counts = { all: base.length }
  for (const m of base) { const s = m.subtype || ''; counts[s] = (counts[s] || 0) + 1 }
  const movs = action !== 'all' ? base.filter(m => (m.subtype || '') === action) : base
  return { counts, total: movs.length, rows: movs.slice(0, LOG_CAP) }
}

/** Rows grouped under day headings (today's day labels), for the rows drawn so far. @param {Mov[]} rows @param {number} now @returns {Array<{day:string,rows:Mov[]}>} */
export function logDays(rows, now) {
  /** @type {Array<{day:string,rows:Mov[]}>} */
  const out = []
  let last = ''
  for (const m of rows) {
    const d = dayLabel(m.ts, now)
    if (d !== last) { last = d; out.push({ day: d, rows: [] }) }
    out[out.length - 1].rows.push(m)
  }
  return out
}
