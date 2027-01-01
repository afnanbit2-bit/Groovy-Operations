// The Sales Team / Marketing screens of the new kit (Creator Database, Dispatch Log, Paid PR Approvals, Reports): the plain logic.
// No React, no DOM, no Firebase, no clock: every function that depends on "now" or "today" takes it as an argument.
// tests/kit-marketing.test.js imports this under node and compares every function with today's js/marketing.js on the same data.
// js/marketing.js still loads, writes and rolls up everything; this file only reads: it filters, sorts, pages, counts and sums with the
// same rules and the same arithmetic as the old pages (the function names keep the old `mkt` names so the two are easy to lay side by side).
// Read-only: nothing here writes anything.

// ── Constants (copied from js/marketing.js, which keeps its own) ─────────────────────────────────────────────────
export const MKT_PAGE_SIZE = 50
export const MKT_STATUSES = [
  { k: 'active', label: 'Active' },
  { k: 'do_not_use', label: 'Do not use' },
  { k: 'blacklisted', label: 'Blacklisted' },
]
export const MKT_TIERS = ['A', 'B', 'C', 'below_threshold']
export const MKT_DISPATCH_STATUSES = [
  { k: 'confirmed', label: 'Confirmed' },
  { k: 'in_transit', label: 'In transit' },
  { k: 'shipped', label: 'Shipped' },
  { k: 'content_received', label: 'Content received' },
  { k: 'on_hold_stock', label: 'On Hold \u2014 Stock/Production', off_flow: true },
]
export const MKT_PR_STATUSES = [
  { k: 'pending', label: 'Pending' },
  { k: 'approved', label: 'Approved' },
  { k: 'rejected', label: 'Rejected' },
]
export const MKT_PR_TABS = [['pending', 'Pending'], ['approved', 'Approved'], ['unpaid', 'Approved, unpaid'], ['rejected', 'Rejected'], ['all', 'All']]
export const MKT_TIER_FILTERS = [['all', 'All tiers'], ['A', 'Tier A'], ['B', 'Tier B'], ['C', 'Tier C'], ['below_threshold', 'Below threshold'], ['unscored', 'Unscored']]
export const MKT_LEAD_ROLE = 'creator_content_ops_lead'
const DAY_MS = 86400000
const TIERING_FIELDS = ['follower_count', 'avg_views', 'avg_likes', 'avg_comments']
const COMPLETION_FIELDS = [
  ['phone', 'phone'], ['address', 'address'], ['top_size', 'top size'], ['bottom_size', 'bottom size'],
  ['follower_count', 'followers'], ['avg_views', 'avg views'], ['avg_likes', 'avg likes'], ['avg_comments', 'avg comments'],
]
export const MKT_DEFAULT_SCORING = {
  reach_bands: [
    { max_followers: 10000, points: 5 },
    { max_followers: 25000, points: 15 },
    { max_followers: 50000, points: 25 },
    { max_followers: 100000, points: 33 },
    { max_followers: null, points: 40 },
  ],
  engagement_bands: [
    { min_rate: 0, points: 0 },
    { min_rate: 0.01, points: 10 },
    { min_rate: 0.02, points: 20 },
    { min_rate: 0.03, points: 30 },
    { min_rate: 0.05, points: 40 },
  ],
  view_through_bands: [
    { min_ratio: 0, points: 5 },
    { min_ratio: 0.5, points: 10 },
    { min_ratio: 1, points: 15 },
    { min_ratio: 2, points: 20 },
  ],
  tier_thresholds: { A: 75, B: 50, C: 25 },
  engagement_floor_override: 0.01,
}

// ── Small helpers ──────────────────────────────────────────────────────────────────────────────────────────────
const trim = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200)
const finite = (v, dflt) => (typeof v === 'number' && isFinite(v) ? v : dflt)

/** A count from a form or a sheet: '', null, junk give null. Accepts 12,500 / 12.5k / 1.2m (same as today's mktNum). */
export function mktNum(v) {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return isFinite(v) && v >= 0 ? v : null
  let s = String(v).trim().toLowerCase().replace(/,/g, '')
  if (!s) return null
  let mult = 1
  if (/k$/.test(s)) { mult = 1e3; s = s.slice(0, -1) } else if (/m$/.test(s)) { mult = 1e6; s = s.slice(0, -1) }
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  return Math.round(parseFloat(s) * mult)
}

/** A Firestore Timestamp, a millisecond number or an ISO string to ms, else null (today's _mktMs). */
export function mktMs(v) {
  if (v == null || v === '') return null
  if (typeof v === 'number') return isFinite(v) ? v : null
  if (typeof v.toMillis === 'function') return v.toMillis()
  if (typeof v.seconds === 'number') return v.seconds * 1000
  const t = Date.parse(v)
  return isNaN(t) ? null : t
}
export function isoDay(v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '' }
/** A local calendar day as YYYY-MM-DD (the old page reads the browser's own time zone, so does this). */
export function dayStr(ms) { const d = new Date(ms); const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) }
export function dayLabel(iso) {
  if (!iso) return '\u2014'
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
export function monthLabel(key) { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) }
export function shortMonth(key) { const [y, m] = String(key).split('-').map(Number); return new Date(y, (m || 1) - 1, 1).toLocaleDateString('en-GB', { month: 'short' }) + (m === 1 ? ' ' + String(y).slice(2) : '') }
export function whenLabel(ms) { if (!ms) return '\u2014'; return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) }
/** 12,500 shows as 12.5K, 1,200,000 as 1.2M (today's _mktFmtNum). */
export function fmtNum(n) {
  if (n == null) return '\u2014'
  if (n >= 1e6) return (Math.round(n / 1e5) / 10) + 'M'
  if (n >= 1e4) return (Math.round(n / 100) / 10) + 'K'
  return Number(n).toLocaleString('en-US')
}
export function fmtPct(r) { return r == null ? '\u2014' : (Math.round(r * 1000) / 10) + '%' }
/** PKR 12,000 (today's _mktPKR). */
export function pkr(n) { return n == null || !isFinite(n) ? '\u2014' : 'PKR ' + Math.round(n).toLocaleString('en-US') }
export function statusLabel(k) { const s = MKT_STATUSES.find(x => x.k === k); return s ? s.label : 'Active' }
export function dispStatusLabel(k) { const x = MKT_DISPATCH_STATUSES.find(s => s.k === k); return x ? x.label : '\u2014' }
export function prStatusLabel(k) { const x = MKT_PR_STATUSES.find(s => s.k === k); return x ? x.label : '\u2014' }
export function pageCount(total, per = MKT_PAGE_SIZE) { return Math.max(1, Math.ceil(total / per)) }

// ── Permissions: pure functions of the signed-in user ({role, canApprovePaidPR, canEditScoring, uid}) ──────────────
export function canAccessMarketing(user) { return !!(user && (user.role === 'owner' || user.role === MKT_LEAD_ROLE)) }
export function canApprovePaidPR(user) { return !!(user && user.canApprovePaidPR === true) }
export function canEditScoring(user) { return !!(user && user.canEditScoring === true) }
export function mktCanDeleteCreators(user) { return canAccessMarketing(user) }
export function mktCanDeleteDispatches(user) { return canAccessMarketing(user) }
/** A still-pending request can be withdrawn by an owner or by whoever raised it; never once decided. */
export function mktCanDeletePaidPR(r, user, uid) {
  if (!r || r.status !== 'pending') return false
  if (!canAccessMarketing(user)) return false
  const owner = !!(user && user.role === 'owner')
  return !!(owner || (uid && r.requested_by_user_id === uid))
}
/** Why this creator cannot be deleted, or '' when it can. */
export function mktCreatorDeleteBlock(creatorId, dispatches, paidPRs) {
  if (dispatches == null || paidPRs == null) return 'The dispatch log or Paid PR list did not load, so it cannot be checked that nothing refers to this creator. Reload and try again.'
  const d = dispatches.filter(x => x.creator_id === creatorId).length
  const p = paidPRs.filter(x => x.creator_id === creatorId).length
  if (!d && !p) return ''
  const parts = []
  if (d) parts.push(d + ' dispatch' + (d === 1 ? '' : 'es'))
  if (p) parts.push(p + ' Paid PR request' + (p === 1 ? '' : 's'))
  return 'This creator has ' + parts.join(' and ') + ', which would be left pointing at nothing. Set the status to "Do not use" instead.'
}
/** Why this dispatch cannot be deleted, or '' when it can. */
export function mktDispatchDeleteBlock(d, codesLoaded) {
  if (!d) return 'That dispatch is no longer in the list \u2014 refresh the page.'
  if ((d.type || 'organic') === 'paid_pr') return 'This dispatch belongs to an approved Paid PR request, which records the spend and links to it. It cannot be deleted.'
  if (!codesLoaded) return 'The discount codes did not load, so it cannot be checked whether a code points at this dispatch. Reload and try again.'
  if (d.has_discount_code || d.discount_code_id) return 'A discount code was created for this dispatch and counts its redemptions against it. Deleting the dispatch would leave that code pointing at nothing.'
  return ''
}

// ── Scoring and tier (today's _mktConfig / mktScore / mktScoreFields / mktMissingFields) ─────────────────────────────
/** The stored config with every gap filled from the defaults, bands sorted. */
export function mktConfig(raw) {
  const d = MKT_DEFAULT_SCORING
  const r = raw && typeof raw === 'object' ? raw : {}
  const reach = (Array.isArray(r.reach_bands) && r.reach_bands.length ? r.reach_bands : d.reach_bands)
    .map(b => ({ max_followers: b.max_followers == null ? null : finite(Number(b.max_followers), null), points: finite(Number(b.points), 0) }))
    .sort((a, b) => (a.max_followers == null ? Infinity : a.max_followers) - (b.max_followers == null ? Infinity : b.max_followers))
  const eng = (Array.isArray(r.engagement_bands) && r.engagement_bands.length ? r.engagement_bands : d.engagement_bands)
    .map(b => ({ min_rate: finite(Number(b.min_rate), 0), points: finite(Number(b.points), 0) }))
    .sort((a, b) => a.min_rate - b.min_rate)
  const vt = (Array.isArray(r.view_through_bands) && r.view_through_bands.length ? r.view_through_bands : d.view_through_bands)
    .map(b => ({ min_ratio: finite(Number(b.min_ratio), 0), points: finite(Number(b.points), 0) }))
    .sort((a, b) => a.min_ratio - b.min_ratio)
  const t = r.tier_thresholds || {}
  return {
    reach_bands: reach, engagement_bands: eng, view_through_bands: vt,
    tier_thresholds: { A: finite(Number(t.A), d.tier_thresholds.A), B: finite(Number(t.B), d.tier_thresholds.B), C: finite(Number(t.C), d.tier_thresholds.C) },
    engagement_floor_override: finite(Number(r.engagement_floor_override), d.engagement_floor_override),
  }
}

/** The 100-point weighted score and the tier it gives. Nulls (not a guessed tier) when the inputs are missing. */
export function mktScore(c, rawCfg) {
  const cfg = mktConfig(rawCfg)
  const f = mktNum(c && c.follower_count), l = mktNum(c && c.avg_likes), cm = mktNum(c && c.avg_comments), v = mktNum(c && c.avg_views)
  if (!(f > 0) || l == null || cm == null) return { score: null, tier: null, engagement_rate: null, view_through: null, parts: null }
  const er = Math.round((l + cm) / f * 1e6) / 1e6
  const vtRatio = v == null ? null : Math.round(v / f * 1e6) / 1e6
  const reachBand = cfg.reach_bands.find(b => b.max_followers == null || f < b.max_followers)
  const reach = reachBand ? reachBand.points : 0
  let eng = 0; cfg.engagement_bands.forEach(b => { if (er >= b.min_rate) eng = b.points })
  let vt = 0; if (vtRatio != null) cfg.view_through_bands.forEach(b => { if (vtRatio >= b.min_ratio) vt = b.points })
  const score = Math.max(0, Math.min(100, Math.round(reach + eng + vt)))
  const th = cfg.tier_thresholds
  let tier = score >= th.A ? 'A' : score >= th.B ? 'B' : score >= th.C ? 'C' : 'below_threshold'
  if (er < cfg.engagement_floor_override) tier = 'below_threshold'
  return { score, tier, engagement_rate: er, view_through: vtRatio, parts: { reach, engagement: eng, view_through: vt }, floored: er < cfg.engagement_floor_override }
}

/** The computed fields a creator would carry. A manual override keeps its tier. (`now` is passed in.) */
export function mktScoreFields(c, cfg, now) {
  const r = mktScore(c, cfg)
  return {
    engagement_rate: r.engagement_rate,
    score: r.score,
    tier_formula: r.tier,
    tier: c && c.tier_is_override ? (c.tier || null) : r.tier,
    tier_calculated_at: now,
  }
}

/** Which fields a creator is still missing (the "Needs completion" queue). */
export function mktMissingFields(c) {
  return COMPLETION_FIELDS.filter(([k]) => {
    const v = c ? c[k] : null
    if (TIERING_FIELDS.indexOf(k) >= 0) return mktNum(v) == null
    return !trim(v, 500)
  }).map(([, label]) => label)
}

/** How a tier chip reads: label, css key, and the manual-override note. */
export function tierChip(c) {
  const t = c && c.tier
  const label = t === 'below_threshold' ? 'Below' : t || 'Unscored'
  const cls = t === 'A' ? 'a' : t === 'B' ? 'b' : t === 'C' ? 'c' : t === 'below_threshold' ? 'low' : 'none'
  const manual = !!(c && c.tier_is_override)
  return { label, cls, manual, formula: manual ? (c.tier_formula === 'below_threshold' ? 'Below' : c.tier_formula || 'unscored') : '', reason: manual ? (c.tier_override_reason || '') : '' }
}

// ── Creator Database ─────────────────────────────────────────────────────────────────────────────────────────
/** The list as the filters see it. flt = {q, view:'all'|'incomplete', tier, status}. Sorted by tier, then score, then handle. */
export function mktFilteredCreators(list, flt) {
  const f = flt || {}
  const q = String(f.q || '').trim().toLowerCase().replace(/^@/, '')
  return (list || []).filter(c => {
    if (f.view === 'incomplete' && !mktMissingFields(c).length) return false
    if (f.status && f.status !== 'all' && (c.status || 'active') !== f.status) return false
    if (f.tier && f.tier !== 'all') {
      if (f.tier === 'unscored') { if (c.tier) return false } else if (c.tier !== f.tier) return false
    }
    if (q) {
      const hay = [c.name, c.ig_handle, c.tiktok_handle, c.city, (c.niche || []).join(' ')].join(' ').toLowerCase()
      if (hay.indexOf(q) < 0) return false
    }
    return true
  }).sort((a, b) => {
    const ta = a.tier ? MKT_TIERS.indexOf(a.tier) : 9, tb = b.tier ? MKT_TIERS.indexOf(b.tier) : 9
    if (ta !== tb) return ta - tb
    const sa = a.score == null ? -1 : a.score, sb = b.score == null ? -1 : b.score
    if (sa !== sb) return sb - sa
    return String(a.ig_handle || '').localeCompare(String(b.ig_handle || ''))
  })
}

/** The four tiles of the Creator Database (today's _mktStatsHTML). */
export function creatorStats(creators) {
  const all = creators || []
  const n = t => all.filter(c => c.tier === t).length
  return {
    total: all.length,
    active: all.filter(c => (c.status || 'active') === 'active').length,
    tierA: n('A'), tierB: n('B'), tierC: n('C'), belowThreshold: n('below_threshold'),
    unscored: all.filter(c => !c.tier).length,
    incomplete: all.filter(c => mktMissingFields(c).length).length,
  }
}

/** One page of the filtered list, exactly as the old table cuts it. page is clamped into 1..pages. */
export function creatorPage(creators, flt, per = MKT_PAGE_SIZE) {
  const rows = mktFilteredCreators(creators, flt)
  const pages = pageCount(rows.length, per)
  const page = Math.min(Math.max(1, (flt && flt.page) || 1), pages)
  return { total: (creators || []).length, matched: rows.length, pages, page, rows: rows.slice((page - 1) * per, page * per) }
}

/** A creator's rollups, recomputed from every dispatch and (when given) every Paid PR request. lifetime_pkr_spent is APPROVED spend. */
export function mktCreatorRollups(creatorId, dispatches, requests) {
  const mine = (dispatches || []).filter(d => d.creator_id === creatorId)
  const days = mine.map(d => isoDay(d.date_of_dispatch)).filter(Boolean).sort()
  const delivered = mine.filter(d => String(d.link_to_post || '').trim()).length
  const out = {
    lifetime_organic_dispatches: mine.filter(d => (d.type || 'organic') === 'organic').length,
    lifetime_content_delivered: delivered,
    lifetime_fulfillment_rate: mine.length ? Math.round(delivered / mine.length * 1000) / 1000 : null,
    first_dispatch_date: days[0] || null,
    last_dispatch_date: days[days.length - 1] || null,
  }
  if (Array.isArray(requests)) {
    const approved = requests.filter(r => r.creator_id === creatorId && r.status === 'approved')
    out.lifetime_paid_prs = approved.length
    out.lifetime_pkr_spent = approved.reduce((n, r) => n + (Number(r.proposed_amount_pkr) || 0), 0)
  }
  return out
}

// ── Dispatch Log ─────────────────────────────────────────────────────────────────────────────────────────────
/** The Day-7 state of a dispatch: captured / none / waiting / due, with the due time and what it was counted from. */
export function mktDay7(d, nowMs) {
  if (!d) return { state: 'none' }
  if (d.performance_captured_at) return { state: 'captured' }
  const posted = d.status === 'content_received' || !!String(d.link_to_post || '').trim()
  if (!posted) return { state: 'none' }
  const cr = mktMs(d.content_received_at), sh = mktMs(d.shipped_at)
  const anchor = cr != null ? cr : sh
  if (anchor == null) return { state: 'none' }
  const due = anchor + 7 * DAY_MS
  return { state: nowMs >= due ? 'due' : 'waiting', due, basis: cr != null ? 'content_received' : 'shipped' }
}

/** What the Day 7 column shows: kind, text, and whether it is counted from shipping (the old "Due *"). */
export function day7Chip(d, nowMs) {
  const r = mktDay7(d, nowMs)
  if (r.state === 'captured') return { kind: 'captured', text: 'Captured', fromShipping: false }
  if (r.state === 'due') return { kind: 'due', text: 'Due' + (r.basis === 'shipped' ? ' *' : ''), fromShipping: r.basis === 'shipped' }
  if (r.state === 'waiting') return { kind: 'waiting', text: dayLabel(dayStr(r.due)), fromShipping: false }
  return { kind: 'none', text: '\u2014', fromShipping: false }
}

/** The start of "last 7 days, today included". */
export function weekStart(nowMs) { return dayStr(nowMs - 6 * DAY_MS) }

/** The list as the filters see it. flt = {q, status ('all'|status|'awaiting'|'day7'), month ('all'|'YYYY-MM'), since, now}. Newest dispatch first. */
export function mktFilteredDispatches(list, creators, flt) {
  const f = flt || {}
  const byId = new Map((creators || []).map(c => [c.id, c]))
  const q = String(f.q || '').trim().toLowerCase().replace(/^@/, '')
  const now = f.now
  return (list || []).filter(d => {
    if (f.status && f.status !== 'all') {
      if (f.status === 'day7') { if (mktDay7(d, now).state !== 'due') return false }
      else if (f.status === 'awaiting') { if (d.status !== 'shipped' && d.status !== 'in_transit') return false }
      else if (d.status !== f.status) return false
    }
    if (f.month && f.month !== 'all' && String(d.date_of_dispatch || '').slice(0, 7) !== f.month) return false
    if (f.since && !(String(d.date_of_dispatch || '') >= f.since)) return false
    if (q) {
      const c = byId.get(d.creator_id) || {}
      const hay = [c.name, c.ig_handle, d.collection_sent, d.products_note, (d.products || []).map(p => p.product_title + ' ' + p.variant_title).join(' ')].join(' ').toLowerCase()
      if (hay.indexOf(q) < 0) return false
    }
    return true
  }).sort((a, b) => {
    const da = a.date_of_dispatch || '', db2 = b.date_of_dispatch || ''
    if (da !== db2) { if (!da) return 1; if (!db2) return -1; return da < db2 ? 1 : -1 }
    return (mktMs(b.created_at) || 0) - (mktMs(a.created_at) || 0)
  })
}

/** The five tiles of the Dispatch Log (today's _mktDispStatsHTML). */
export function dispatchStats(dispatches, nowMs) {
  const all = dispatches || []
  const since = weekStart(nowMs)
  return {
    total: all.length,
    thisWeek: all.filter(d => (d.date_of_dispatch || '') >= since).length,
    awaiting: all.filter(d => d.status === 'shipped' || d.status === 'in_transit').length,
    day7Due: all.filter(d => mktDay7(d, nowMs).state === 'due').length,
    received: all.filter(d => d.status === 'content_received').length,
    onHold: all.filter(d => d.status === 'on_hold_stock').length,
  }
}

/** The months in the month filter: every YYYY-MM that has a dispatch, newest first. */
export function dispatchMonths(dispatches) {
  return Array.from(new Set((dispatches || []).map(d => String(d.date_of_dispatch || '').slice(0, 7)).filter(Boolean))).sort().reverse().map(k => ({ key: k, label: monthLabel(k) }))
}

/** One page of the filtered dispatches. flt as above (page included). */
export function dispatchPage(dispatches, creators, flt, per = MKT_PAGE_SIZE) {
  const rows = mktFilteredDispatches(dispatches, creators, flt)
  const pages = pageCount(rows.length, per)
  const page = Math.min(Math.max(1, (flt && flt.page) || 1), pages)
  return { total: (dispatches || []).length, matched: rows.length, pages, page, rows: rows.slice((page - 1) * per, page * per) }
}

/** The products cell: the first two, "+N more", else the free-text note. */
export function dispatchProductsText(d) {
  const prods = d.products || []
  return prods.length ? prods.slice(0, 2).map(p => p.product_title + (p.variant_title ? ' \u2014 ' + p.variant_title : '')).join(', ') + (prods.length > 2 ? ' +' + (prods.length - 2) + ' more' : '') : (d.products_note || '\u2014')
}

// ── Paid PR Approvals ────────────────────────────────────────────────────────────────────────────────────────
/** The list as the filters see it. flt = {q, status: 'pending'|'approved'|'unpaid'|'rejected'|'all'}. Pending first (oldest first), then newest decision first. */
export function mktFilteredPaidPRs(list, creators, flt) {
  const f = flt || {}
  const byId = new Map((creators || []).map(c => [c.id, c]))
  const q = String(f.q || '').trim().toLowerCase().replace(/^@/, '')
  return (list || []).filter(r => {
    if (f.status && f.status !== 'all') {
      if (f.status === 'unpaid') { if (!(r.status === 'approved' && r.payment_status !== 'paid')) return false }
      else if (r.status !== f.status) return false
    }
    if (q) {
      const c = byId.get(r.creator_id) || {}
      if ([c.name, c.ig_handle, r.deliverable, r.rationale].join(' ').toLowerCase().indexOf(q) < 0) return false
    }
    return true
  }).sort((a, b) => {
    const pa = a.status === 'pending' ? 0 : 1, pb = b.status === 'pending' ? 0 : 1
    if (pa !== pb) return pa - pb
    if (pa === 0) return (mktMs(a.created_at) || 0) - (mktMs(b.created_at) || 0)
    return (mktMs(b.decided_at) || 0) - (mktMs(a.decided_at) || 0)
  })
}

/** Approved spend for the calendar month `nowMs` falls in, by decision date. */
export function mktApprovedInMonth(list, nowMs) {
  const d = new Date(nowMs)
  return (list || []).filter(r => {
    if (r.status !== 'approved') return false
    const t = mktMs(r.decided_at); if (t == null) return false
    const x = new Date(t); return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth()
  }).reduce((n, r) => n + (Number(r.proposed_amount_pkr) || 0), 0)
}

/** The four tiles of Paid PR Approvals (today's _mktPrStatsHTML) and the count on each tab. */
export function paidPrStats(list, nowMs) {
  const all = list || []
  const amt = a => a.reduce((n, r) => n + (Number(r.proposed_amount_pkr) || 0), 0)
  const pending = all.filter(r => r.status === 'pending')
  const unpaid = all.filter(r => r.status === 'approved' && r.payment_status !== 'paid')
  return {
    total: all.length,
    pendingCount: pending.length, pendingPkr: amt(pending),
    monthName: new Date(nowMs).toLocaleDateString('en-GB', { month: 'long' }), approvedInMonthPkr: mktApprovedInMonth(all, nowMs),
    unpaidCount: unpaid.length, unpaidPkr: amt(unpaid),
    rejectedCount: all.filter(r => r.status === 'rejected').length,
    tabs: { pending: pending.length, approved: all.filter(r => r.status === 'approved').length, unpaid: unpaid.length, rejected: all.filter(r => r.status === 'rejected').length, all: all.length },
  }
}

// ── Reports ──────────────────────────────────────────────────────────────────────────────────────────────────
/** Approved requests grouped by the month they were decided in, newest month first. */
export function mktMonthlySpend(requests) {
  const byMonth = new Map();
  (requests || []).forEach(r => {
    if (r.status !== 'approved') return
    const t = mktMs(r.decided_at); if (t == null) return
    const key = dayStr(t).slice(0, 7)
    const m = byMonth.get(key) || { month: key, count: 0, approved: 0, paid: 0, unpaid: 0 }
    const amt = Number(r.proposed_amount_pkr) || 0
    m.count++; m.approved += amt
    if (r.payment_status === 'paid') m.paid += amt; else m.unpaid += amt
    byMonth.set(key, m)
  })
  return Array.from(byMonth.values()).sort((a, b) => (a.month < b.month ? 1 : -1))
}

/** Paid PR creators with spend and, once codes exist, attributed revenue and ROI. revenueByCreator null = ranked by spend. */
export function mktPaidRoi(requests, creators, revenueByCreator) {
  const byId = new Map((creators || []).map(c => [c.id, c]))
  const rows = new Map();
  (requests || []).forEach(r => {
    if (r.status !== 'approved') return
    const row = rows.get(r.creator_id) || { creator_id: r.creator_id, creator: byId.get(r.creator_id) || null, paidPrs: 0, spend: 0, revenue: null, roi: null }
    row.paidPrs++; row.spend += Number(r.proposed_amount_pkr) || 0
    rows.set(r.creator_id, row)
  })
  const list = Array.from(rows.values())
  if (revenueByCreator) {
    list.forEach(x => { x.revenue = Number(revenueByCreator[x.creator_id]) || 0; x.roi = x.spend > 0 ? Math.round(x.revenue / x.spend * 100) / 100 : null })
    return list.sort((a, b) => (b.roi == null ? -1 : b.roi) - (a.roi == null ? -1 : a.roi))
  }
  return list.sort((a, b) => b.spend - a.spend)
}

/** Organic creators ranked from their Day-7 captures. sortBy 'views' (default) or 'engagement'. */
export function mktOrganicPerformance(dispatches, creators, sortBy) {
  const byId = new Map((creators || []).map(c => [c.id, c]))
  const rows = new Map();
  (dispatches || []).forEach(d => {
    if ((d.type || 'organic') !== 'organic' || !d.performance_captured_at) return
    const v = Number(d.performance_views)
    if (!isFinite(v) || v <= 0) return
    const eng = (Number(d.performance_likes) || 0) + (Number(d.performance_comments) || 0) + (Number(d.performance_saves) || 0)
    const row = rows.get(d.creator_id) || { creator_id: d.creator_id, creator: byId.get(d.creator_id) || null, posts: 0, views: 0, engagements: 0 }
    row.posts++; row.views += v; row.engagements += eng
    rows.set(d.creator_id, row)
  })
  const list = Array.from(rows.values()).map(r => Object.assign(r, {
    avgViews: Math.round(r.views / r.posts),
    engagementRate: Math.round(r.engagements / r.views * 10000) / 10000,
  }))
  return list.sort(sortBy === 'engagement'
    ? (a, b) => b.engagementRate - a.engagementRate || b.avgViews - a.avgViews
    : (a, b) => b.avgViews - a.avgViews || b.engagementRate - a.engagementRate)
}

/** A line item as the lift report needs it (today's mktLineItemFromDoc). */
export function mktLineItemFromDoc(o) {
  const d = o || {}
  return { sku: String(d.sku || '').trim(), quantity: Number(d.quantity) || 0, created: mktMs(d.order_created_at), refunded: /refund|void/i.test(String(d.financial_status || '')) }
}

/** Directional lift for UNCODED dispatches: units sold N days after the dispatch date against N days before. */
export function mktSalesLift(dispatches, lineItems, skuByVariant, days, nowMs, creators) {
  const N = days || 14
  const byId = new Map((creators || []).map(c => [c.id, c]))
  const bySku = new Map();
  (lineItems || []).forEach(li => {
    if (!li.sku || li.refunded || li.created == null) return
    (bySku.get(li.sku) || bySku.set(li.sku, []).get(li.sku)).push(li)
  })
  const rows = [];
  (dispatches || []).forEach(d => {
    if (d.has_discount_code) return
    const day = isoDay(d.date_of_dispatch)
    if (!day) return
    const [y, m, dd] = day.split('-').map(Number)
    const start = new Date(y, m - 1, dd).getTime()
    const before = start - N * DAY_MS, after = start + N * DAY_MS;
    (d.products || []).forEach(p => {
      const sku = String(p.sku || (skuByVariant && skuByVariant[p.variant_id]) || '').trim()
      const row = { dispatch_id: d.id, creator: byId.get(d.creator_id) || null, date: day, product: p.product_title + (p.variant_title ? ' \u2014 ' + p.variant_title : ''), sku, before: null, after: null, change: null, open: nowMs < after }
      if (sku) {
        const items = bySku.get(sku) || []
        row.before = items.filter(li => li.created >= before && li.created < start).reduce((n, li) => n + li.quantity, 0)
        row.after = items.filter(li => li.created >= start && li.created < Math.min(after, nowMs)).reduce((n, li) => n + li.quantity, 0)
        row.change = row.after - row.before
      }
      rows.push(row)
    })
  })
  return rows.sort((a, b) => (a.date < b.date ? 1 : -1))
}

/** Dispatches per month for the last `months` months (oldest first): organic, Paid PR and how many came back with a post. */
export function mktDispatchActivity(dispatches, months, nowMs) {
  const n = Math.max(1, months || 6)
  const keys = []
  const d0 = new Date(nowMs)
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(d0.getFullYear(), d0.getMonth() - i, 1)
    keys.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'))
  }
  const by = new Map(keys.map(k => [k, { month: k, organic: 0, paid: 0, delivered: 0 }]));
  (dispatches || []).forEach(d => {
    const key = String(d.date_of_dispatch || '').slice(0, 7)
    const row = by.get(key)
    if (!row) return
    if ((d.type || 'organic') === 'paid_pr') row.paid++; else row.organic++
    if (d.status === 'content_received' || String(d.link_to_post || '').trim()) row.delivered++
  })
  return keys.map(k => by.get(k))
}

/** How many creators sit in each tier, in the order the app lists them. */
export function mktTierDistribution(creators) {
  const order = MKT_TIERS.concat(['unscored'])
  const counts = new Map(order.map(k => [k, 0]));
  (creators || []).forEach(c => {
    const t = c && c.tier && counts.has(c.tier) ? c.tier : 'unscored'
    counts.set(t, counts.get(t) + 1)
  })
  return order.map(k => ({ tier: k, label: k === 'unscored' ? 'Unscored' : k === 'below_threshold' ? 'Below threshold' : 'Tier ' + k, count: counts.get(k) }))
}

/** Codes live now, and PKR redeemed in the current calendar month. */
export function mktCodesSummary(codes, nowMs) {
  const d = new Date(nowMs)
  const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
  const live = (codes || []).filter(c => c.status !== 'expired' && !(Number(c.expires_at) && nowMs >= Number(c.expires_at))).length
  const redeemedPkr = (codes || []).reduce((n, c) => n + (Number(c.revenue_by_month && c.revenue_by_month[key]) || 0), 0)
  return { live, redeemedPkr: Math.round(redeemedPkr) }
}
/** Attributed revenue per creator from the codes on one kind of dispatch ('paid_pr' or 'organic'; falsy = all). */
export function mktRevenueByCreator(codes, type) {
  const out = {};
  (codes || []).forEach(c => { if (type && c.dispatch_type !== type) return; out[c.creator_id] = (out[c.creator_id] || 0) + (Number(c.revenue_attributed_pkr) || 0) })
  return out
}
/** Code uses (redemptions) per creator, over all of the creator's codes. */
export function codeUsesByCreator(codes) {
  const out = {};
  (codes || []).forEach(c => { out[c.creator_id] = (out[c.creator_id] || 0) + (Number(c.redemption_count) || 0) })
  return out
}
/** The attributed sales-lift line: one row per coded dispatch, biggest revenue first. */
export function mktAttributedRows(codes, dispatches, creators) {
  const dById = new Map((dispatches || []).map(d => [d.id, d]))
  const cById = new Map((creators || []).map(c => [c.id, c]))
  return (codes || []).map(c => ({
    code: c.code, dispatch: dById.get(c.dispatch_id) || null, creator: cById.get(c.creator_id) || null,
    type: c.dispatch_type, redemptions: Number(c.redemption_count) || 0, revenue: Number(c.revenue_attributed_pkr) || 0,
    expires: Number(c.expires_at) || null, status: c.status,
  })).sort((a, b) => b.revenue - a.revenue || b.redemptions - a.redemptions)
}

/** Everything the Reports page shows that is a function of the loaded data, for one choice of months / organic sort / lift days. */
export function reportsData({ dispatches, creators, requests, codes, codesLoaded, lineItems, skuByVariant, months = 6, organicSort = 'views', liftDays = 14, now }) {
  const haveCodes = !!(codesLoaded && (codes || []).some(c => c.dispatch_type === 'paid_pr'))
  return {
    activity: mktDispatchActivity(dispatches, months, now),
    undated: (dispatches || []).filter(d => !String(d.date_of_dispatch || '').trim()).length,
    spend: mktMonthlySpend(requests),
    haveCodes,
    roi: mktPaidRoi(requests, creators, haveCodes ? mktRevenueByCreator(codes, 'paid_pr') : null),
    organic: mktOrganicPerformance(dispatches, creators, organicSort),
    tiers: mktTierDistribution(creators),
    attributed: codesLoaded ? mktAttributedRows(codes, dispatches, creators) : null,
    lift: lineItems ? mktSalesLift(dispatches, lineItems, skuByVariant, liftDays, now, creators) : null,
  }
}

// ── Chart axis helpers (today's mktChartTick / mktChartScale / mktAxisScale) ────────────────────────────────────────
/** A short axis number: 45,000 gives 45k, 1,200,000 gives 1.2m. */
export function mktChartTick(n) {
  const v = Number(n) || 0, a = Math.abs(v)
  if (a >= 1e6) return (Math.round(v / 1e5) / 10) + 'm'
  if (a >= 1e3) return (Math.round(v / 100) / 10) + 'k'
  return String(Math.round(v))
}
/** A top value and a number of gridlines chosen together, so every tick lands on a round number. */
export function mktChartScale(values, opts) {
  const o = opts || {}
  const m = Math.max(0, ...(values || []).map(v => Number(v) || 0))
  if (m <= 0) return { max: 1, step: 1, count: 1 }
  const ladder = o.integer ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10]
  let mag = Math.pow(10, Math.floor(Math.log10(m / 5)))
  if (o.integer) mag = Math.max(1, mag)
  for (let pass = 0; pass < 4; pass++) {
    for (const n of ladder) {
      const step = n * mag
      if (o.integer && step < 1) continue
      const count = Math.ceil(m / step)
      if (count >= 1 && count <= 6) return { max: step * count, step, count }
    }
    mag *= 10
  }
  return { max: m, step: m, count: 1 }
}
/** The scale to draw with: a whole-number one when the formatter would print two ticks the same. */
export function mktAxisScale(values, opts, fmt) {
  const f = fmt || mktChartTick
  const distinct = sc => {
    const seen = new Set()
    for (let i = 0; i <= sc.count; i++) { const k = String(f(sc.step * i)); if (seen.has(k)) return false; seen.add(k) }
    return true
  }
  const first = mktChartScale(values, opts)
  if (distinct(first)) return first
  const whole = mktChartScale(values, Object.assign({}, opts, { integer: true }))
  return distinct(whole) ? whole : { max: first.max, step: first.max, count: 1 }
}
