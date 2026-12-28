// QC Department, Live POs list and PO detail, of the new kit: the plain logic. No React, no DOM, no Firebase
// (tests/kit-qc.test.js imports this under node and compares it with today's js/qc-dept.js, js/qc-shared.js and js/ph-qc-write.js on the same data).
// Today's screen reads everything and decides each PO's phase / verdict with phQcReconcile (js/ph-core.js); this file takes that result
// (a "tile" of phqcModel) as data. It mirrors the rules of qcdRowOf / qcdBuild / qcdMatches / qcdBundleTable / qcdOverWarn / qcdCloseMath /
// qcdClosePlan / the void and reopen gates, the 2 % tolerance (phQcTolerance), and describes each write as a CALL to the existing window.* writer
// (phQcAddLot, phQcClose, phQcVoidLot, qcwVoidEntry, phQcReopen). Writes are NOT reimplemented here: the writer re-checks everything itself.
// Afnan's QC design stays identical: where the old code is ambiguous it is mirrored, and the note says so.

export const QC_TOL_PCT = 2                 // PHQC_TOL_PCT: 2 in every 100 of the PO total
export const QC_EXACT_BELOW = 40            // PHQC_TOTAL_EXACT_BELOW: under 40 units the quantities must match exactly
export const QC_REASON_MIN = 5              // PHQC_REASON_MIN: close short / reopen
export const QC_VOID_REASON_MIN = 3         // void a receipt / an entry
export const QC_VOID_WINDOW_MS = 86400000   // own receipt / entry: 24 h; a manager any time
export const QC_PCS_MAX = 100000            // qcdReceiveSave's upper bound

export const QC_TABS = ['live', 'barcode', 'bstock', 'disposition', 'older']
export const QC_TAB_LABELS = { live: 'Live POs', barcode: 'Ready to Barcode', bstock: 'B-Stock', disposition: 'Disposition', older: 'Older POs' }
export const QC_GROUPS = [
  { id: 'ready', label: 'Ready to close' },
  { id: 'receiving', label: 'Receiving' },
  { id: 'toReceive', label: 'To receive' },
  { id: 'short', label: 'Short or over' },
  { id: 'closed', label: 'Closed last 7 days' },
]
const FULL = { tabs: QC_TABS, receive: true, dispRecord: true }
const VIEW = { tabs: QC_TABS, receive: false, dispRecord: false }
// by USERNAME, fails closed (QCD_USERS in js/qc-dept.js); managers = _PH_MANAGE_USERS, owners = phIsOwner
const USERS = { afnan: FULL, ammar: FULL, mustafa: FULL, faizan: FULL, haris: FULL, claude: VIEW }
const MANAGERS = ['afnan', 'ammar', 'mustafa']
const OWNERS = ['afnan', 'ammar']

const who = u => (typeof u === 'string' ? u : '')
export function qcAccess(u) { const w = who(u); return w && Object.prototype.hasOwnProperty.call(USERS, w) ? USERS[w] : null }
export function qcCanSee(u) { return qcAccess(u) !== null }
/** 'tab:<id>' | 'receive' | 'disposition-record' (same as qcdCan). */
export function qcCan(action, u) {
  const a = qcAccess(u)
  if (!a) return false
  const s = String(action)
  if (s === 'receive') return a.receive === true
  if (s === 'disposition-record') return a.dispRecord === true
  if (s.indexOf('tab:') === 0) return a.tabs.indexOf(s.slice(4)) > -1
  return false
}
export const qcIsManager = u => MANAGERS.indexOf(who(u)) > -1
export const qcIsOwner = u => OWNERS.indexOf(who(u)) > -1

const num = v => (typeof v === 'number' && isFinite(v) ? v : 0)

/** phQcTolerance: whole pieces allowed either way. 2 % of the total, half up; none under 40 units; junk gives {pieces:0, exact:true}. */
export function tolerance(total, pct) {
  const n = typeof total === 'number' && isFinite(total) ? total : null
  const p = pct === undefined || pct === null ? QC_TOL_PCT : (typeof pct === 'number' && isFinite(pct) ? pct : null)
  if (n === null || n <= 0 || Math.floor(n) !== n || p === null || p < 0 || p > 100) return { pieces: 0, exact: true, pct: QC_TOL_PCT, total: n === null ? 0 : n }
  if (n < QC_EXACT_BELOW) return { pieces: 0, exact: true, pct: p, total: n }
  return { pieces: Math.floor((n * p + 50) / 100), exact: false, pct: p, total: n }
}
/** The state of a total against its cut (phQcState with over allowed): exact | within | short | over | over_refused | unexpected. */
export function totalState(cut, recv, allow) {
  if (cut === 0 && recv > 0) return 'unexpected'
  const d = recv - cut
  if (d === 0) return 'exact'
  if (d < 0) return -d <= allow ? 'within' : 'short'
  return d <= allow ? 'over' : 'over_refused'
}
/** The total line of phQcVerdict on the TOTAL basis (new-style flow:2 POs): {cut, recv, diff, allow, state}. */
export function totalVerdict(cut, recv, pct) {
  const allow = tolerance(cut, pct).pieces
  return { cut, recv, diff: recv - cut, allow, state: totalState(cut, recv, allow) }
}
/** Can this PO close as Ready (inside the tolerance) or only short / over (beyond it)? Same test as phQcCloseVerdictProblem on the total basis. */
export function closeKind(cut, recv, pct) {
  const t = tolerance(cut, pct).pieces
  return Math.abs(recv - cut) <= t ? 'ready' : 'short'
}

/** phQcCloseVerdictProblem for a TOTAL-basis snapshot (phQcVerdictSnap): the reason a close would be refused, '' = fine.
 *  lots = the PO's lot rows (live ones are added up). Mirrors the old text. Note: a lot with unreadable sizes is a "could not be added up" here
 *  as there; the old code uses phQcReceived, whose size-model checks are NOT reimplemented (only whole non-negative sizes are checked). */
export function closeVerdictProblem(snap, action, lots) {
  if (!snap || !snap.total || typeof snap.total !== 'object') return 'The close verdict could not be built from the received lots. Nothing was saved.'
  const t = snap.total
  if (!Array.isArray(lots)) return 'The received lots could not be read for the close verdict. Nothing was saved.'
  let sum = 0, bad = false
  lots.forEach(l => {
    if (!l || typeof l !== 'object') { bad = true; return }
    if (l.status === 'void') return
    if (l.status !== 'live') { bad = true; return }
    const s = l.sizes && typeof l.sizes === 'object' && !Array.isArray(l.sizes) ? l.sizes : null
    if (!s) { bad = true; return }
    let tot = 0
    Object.keys(s).forEach(k => { const v = s[k]; if (!(typeof v === 'number' && Number.isInteger(v) && v >= 0)) bad = true; else tot += v })
    if (l.total !== undefined && l.total !== tot) bad = true
    sum += tot
  })
  if (bad) return 'The received lots could not be added up for the close verdict. Nothing was saved.'
  if (t.recv !== sum) return 'The close verdict says ' + t.recv + ' received but the committed lots add up to ' + sum + '. Nothing was saved; reload and try again.'
  if (!(Number.isInteger(t.cut) && Number.isInteger(t.recv) && t.diff === t.recv - t.cut)) return 'The close verdict does not add up (received ' + t.recv + ', cut ' + t.cut + ', difference ' + t.diff + '). Nothing was saved.'
  if (action === 'close' && (snap.phase !== 'ready' || ['exact', 'within', 'over'].indexOf(snap.state) < 0)) return 'The numbers do not allow a plain close (phase ' + snap.phase + ', state ' + snap.state + '). Nothing was saved.'
  if (snap.tolBasis === 'total') {
    const tol = tolerance(t.cut, snap.tolPct).pieces
    if (t.allow !== tol) return 'The close verdict tolerance (' + t.allow + ') is not the tolerance of ' + t.cut + ' pieces (' + tol + '). Nothing was saved.'
    const inside = Math.abs(t.diff) <= tol
    if (action === 'close' && !inside) return 'Received ' + t.recv + ' of ' + t.cut + ' is outside the tolerance of ' + tol + ' piece' + (tol === 1 ? '' : 's') + ', so this PO cannot be closed as Ready. Nothing was saved.'
    if (action === 'close_short' && inside) return 'Received ' + t.recv + ' of ' + t.cut + ' is inside the tolerance of ' + tol + ', so this is a plain close, not a short close. Nothing was saved.'
  }
  return ''
}

// ── Live POs list ──────────────────────────────────────────────────────────────────────────────────────────────────────────

function bundleIds(lots) {
  const out = []
  ;(Array.isArray(lots) ? lots : []).forEach(l => {
    if (!l || l.status === 'void' || !Array.isArray(l.bundles)) return
    l.bundles.forEach(b => { if (b && b.id !== undefined && b.id !== null) out.push(String(b.id)) })
  })
  return out
}

/** One tile of phqcModel -> a plain row, or null when it is not for this list (not at QC, not closed lately). Same as qcdRowOf.
 *  imgSrc = what phqcImage(po).src gives ('' when none). */
export function liveRow(t, imgSrc) {
  if (!t || !t.po || !t.rec) return null
  const isClosed = t.group === 'closed'
  if (!isClosed && t.stage !== 'qc') return null
  const r = t.rec, po = t.po
  const cut = r.ok && r.cut ? num(r.cut.total) : 0, recv = r.ok && r.recv ? num(r.recv.total) : 0
  const v = r.ok ? r.verdict : null, tot = v && v.total ? v.total : null
  let group, chip
  const started = typeof po.qcStartedAt === 'number'
  if (!r.ok) {
    group = 'toReceive'
    chip = { tone: 'unread', glyph: '?', text: 'Could not be read: ' + (r.why || 'unknown') }
  } else if (isClosed) {
    group = 'closed'
    if (tot && tot.state === 'short') chip = { tone: 'short', glyph: '\u2715', text: 'Closed short (' + recv + ' of ' + cut + ')' }
    else if (tot && tot.diff > 0 && tot.state !== 'over') chip = { tone: 'warn', glyph: '\u25B2', text: 'Closed over: over by ' + tot.diff + ' pcs (' + recv + ' of ' + cut + ')' }
    else if (tot && tot.state === 'over') chip = { tone: 'warn', glyph: '\u25B2', text: 'Closed ready, over by ' + tot.diff + ' pcs (' + recv + ' of ' + cut + ')' }
    else chip = { tone: 'ok', glyph: '\u2713', text: 'Closed ready (' + (tot && tot.state === 'exact' ? 'exact' : recv + ' of ' + cut) + ')' }
  } else if (r.phase === 'ready') {
    group = 'ready'
    if (tot && tot.state === 'exact') chip = { tone: 'ok', glyph: '\u2713', text: 'Exact match: ' + recv + ' of ' + cut }
    else if (tot && tot.state === 'over') chip = { tone: 'warn', glyph: '\u25B2', text: 'Over by ' + Math.max(0, recv - cut) + ' pcs: ' + recv + ' of ' + cut + ' (inside the tolerance)' }
    else chip = { tone: 'ok', glyph: '\u2713', text: 'Within tolerance: ' + recv + ' of ' + cut }
  } else if (r.phase === 'short') {
    group = 'short'
    const gap = Math.max(0, cut - recv), ov = Math.max(0, recv - cut)
    if (ov > 0) chip = { tone: 'warn', glyph: '\u25B2', text: 'Over by ' + ov + ' pcs (limit ' + (tot ? num(tot.allow) : 0) + '). Owner closes.' }
    else chip = { tone: 'short', glyph: '\u2715', text: gap > 0 ? 'Short by ' + gap + ' (limit ' + (tot ? num(tot.allow) : 0) + '). Owner closes.' : 'Sizes are off, the total is in. Owner closes.' }
  } else if (r.phase === 'receiving' || (r.phase === 'awaiting_qc' && started)) {
    group = 'receiving'
    chip = { tone: 'recv', glyph: '\u25CF', text: 'Receiving: ' + Math.max(0, cut - recv) + ' still to come' }
  } else {
    group = 'toReceive'
    chip = { tone: 'wait', glyph: '\u25CB', text: tolerance(cut).exact ? 'Not started: under 40, exact match' : 'Not started' }
  }
  return { id: t.id, key: t.key, code: t.code, name: t.name, cut, recv, pct: typeof r.progressPct === 'number' ? r.progressPct : (cut > 0 ? Math.min(100, Math.floor(recv * 100 / cut)) : 0),
    phase: r.ok ? r.phase : null, group, chip, started, img: imgSrc || '', bundles: bundleIds(t.lots), readable: r.ok === true }
}

/** qcdBuild: rows from the tiles of phqcModel, grouped, and the live count (closed ones are not counted). imgOf(tile) gives the image src. */
export function buildLive(tiles, imgOf) {
  const out = { rows: [], groups: {}, count: 0 }
  QC_GROUPS.forEach(g => { out.groups[g.id] = [] })
  ;(Array.isArray(tiles) ? tiles : []).forEach(t => {
    const row = liveRow(t, typeof imgOf === 'function' ? imgOf(t) : '')
    if (!row) return
    out.rows.push(row); out.groups[row.group].push(row)
  })
  out.count = out.rows.length - out.groups.closed.length
  return out
}

/** Which bundle number made this PO match the search ('' = none): exact on a cut bundle, then substring on a received one, then prefix on a cut one
 *  (qcdBundleMatch). cutNos = the PO's own cut bundle numbers (strings) when they were read, else null. */
export function bundleMatch(row, q, cutNos) {
  const s = String(q == null ? '' : q).trim().toLowerCase()
  if (!s || !row) return ''
  const cut = Array.isArray(cutNos) ? cutNos : null
  if (cut) { const exact = cut.filter(b => b.toLowerCase() === s)[0]; if (exact) return exact }
  const lot = (Array.isArray(row.bundles) ? row.bundles : []).filter(b => b.toLowerCase().indexOf(s) > -1)[0]
  if (lot) return lot
  if (cut) { const pre = cut.filter(b => b.toLowerCase().indexOf(s) === 0)[0]; if (pre) return pre }
  return ''
}
/** qcdMatches: PO number (with or without "PO-"), article code or name, a bundle number. Case-insensitive. */
export function liveMatches(row, q, cutNos) {
  const s = String(q == null ? '' : q).trim().toLowerCase()
  if (!s) return true
  const hay = [row.id, row.code, row.name].map(x => String(x || '').toLowerCase())
  if (hay.some(h => h.indexOf(s) > -1)) return true
  return bundleMatch(row, q, cutNos) !== ''
}
/** The list the screen draws: the rows that match the search, per group, with the group counts (the chips). */
export function liveView(built, q, cutNosOf) {
  const get = typeof cutNosOf === 'function' ? cutNosOf : () => null
  const groups = QC_GROUPS.map(g => ({ id: g.id, label: g.label, rows: (built.groups[g.id] || []).filter(r => liveMatches(r, q, get(r.id))) }))
  return { groups, shown: groups.reduce((a, g) => a + g.rows.length, 0) }
}

// ── PO detail ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** qcdBundleTable: each cut bundle against what the live lots received on it. bundles = `bundles` documents, lots = the PO's lots. */
export function bundleTable(bundles, lots) {
  const got = Object.create(null)
  let loose = 0, looseLots = 0
  ;(Array.isArray(lots) ? lots : []).forEach(l => {
    if (!l || l.status !== 'live') return
    if (Array.isArray(l.bundles) && l.bundles.length) {
      l.bundles.forEach(b => { if (b && b.id !== undefined && b.id !== null) { const k = String(b.id); got[k] = (got[k] || 0) + num(b.qty) } })
    } else { loose += num(l.total); looseLots++ }
  })
  const seen = Object.create(null)
  const rows = (Array.isArray(bundles) ? bundles : []).map(b => {
    if (!b) return null
    const id = String(b.bundleNumber !== undefined && b.bundleNumber !== null ? b.bundleNumber : (b.bundleId !== undefined ? b.bundleId : b.fbKey || ''))
    const exp = num(b.units), recv = got[id] || 0
    seen[id] = true
    let status
    if (recv === 0) status = { tone: 'wait', glyph: '\u25CB', text: 'Not received yet' }
    else if (recv === exp) status = { tone: 'ok', glyph: '\u2713', text: 'Received' }
    else if (recv < exp) status = { tone: 'warn', glyph: '\u25B2', text: (exp - recv) + ' short' }
    else status = { tone: 'warn', glyph: '\u25B2', text: 'Over by ' + (recv - exp) + ' pcs' }
    return { id, size: String(b.size || ''), exp, recv, gap: recv - exp, status }
  }).filter(Boolean).sort((a, b) => { const x = +a.id, y = +b.id; return isFinite(x) && isFinite(y) && x !== y ? x - y : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) })
  const unknown = Object.keys(got).filter(k => !seen[k])
  return { rows, loose, looseLots, unknown }
}

/** qcdOverWarn: the over-receiving sentences for a receipt being typed (never blocks). rc = phQcReconcile result, pick = {bundle, size, pcs}. */
export function overWarn(rc, bundleRows, pick) {
  const out = []
  const raw = pick && pick.pcs !== undefined && pick.pcs !== null ? String(pick.pcs).trim() : ''
  if (!/^\d+$/.test(raw)) return out
  const n = Number(raw)
  if (!(n >= 1) || !rc || !rc.ok || !rc.verdict || !rc.verdict.total) return out
  let size = pick.size || ''
  if (pick.bundle) {
    const r = (bundleRows || []).filter(x => x.id === String(pick.bundle))[0]
    if (r) { size = r.size; const o = r.recv + n - r.exp; if (o > 0) out.push('Over by ' + o + ' pcs on bundle #' + r.id + ' (expected ' + r.exp + ', ' + r.recv + ' received so far)') }
  }
  if (size && rc.verdict.sizes && Object.prototype.hasOwnProperty.call(rc.verdict.sizes, size)) {
    const s = rc.verdict.sizes[size], o = s.recv + n - s.cut; if (o > 0) out.push('Over by ' + o + ' pcs on size ' + size + ' (' + s.cut + ' cut)')
  } else if (size) { out.push('Over by ' + n + ' pcs on size ' + size + ': nothing was cut in this size') }
  const t = rc.verdict.total, o = t.recv + n - t.cut
  if (o > 0) out.push('Over by ' + o + ' pcs on the PO total (' + t.cut + ' cut)' + (o > t.allow ? ', beyond the tolerance: an owner or Mustafa will have to close it with a reason' : ', inside the tolerance'))
  return out
}

/** qcdCloseMath: the numbers of the close dialogs. */
export function closeMath(rc) {
  if (!rc || !rc.ok || !rc.verdict || !rc.verdict.total) return null
  const t = rc.verdict.total
  const pctOf = rc.tolBasis === 'total' && typeof rc.verdict.tolPct === 'number' ? rc.verdict.tolPct : undefined
  const tol = tolerance(t.cut, pctOf)
  return { total: t.cut, recv: t.recv, tol, allow: t.allow, missing: Math.max(0, t.cut - t.recv), over: Math.max(0, t.recv - t.cut), readyFrom: t.cut - t.allow, state: t.state, phase: rc.phase,
    pct: rc.tolBasis === 'total' && typeof rc.verdict.tolPct === 'number' ? rc.verdict.tolPct : 2, totalBasis: rc.tolBasis === 'total' }
}

/** qcdClosePlan: what the close button does for this person: {kind:'none'|'ready'|'short'|'blocked', why}. Faizan (not a manager) is blocked from a short / over close. */
export function closePlan(rc, u) {
  const a = qcAccess(u)
  if (!a || !a.receive) return { kind: 'none', why: 'View only.' }
  if (!rc || !rc.ok) return { kind: 'none', why: 'The reconciliation could not be read.' }
  if (rc.phase === 'closed') return { kind: 'none', why: 'Already closed.' }
  if (rc.phase === 'awaiting_qc' || rc.phase === 'awaiting_cut') return { kind: 'none', why: 'Nothing has been received yet.' }
  if (rc.phase === 'ready') return { kind: 'ready', why: '' }
  const ov = rc.verdict && rc.verdict.total && rc.verdict.total.diff > 0
  return qcIsManager(u) ? { kind: 'short', why: '' } : { kind: 'blocked', why: ov ? 'Close over: ask an owner or Mustafa' : 'Close short: ask an owner or Mustafa' }
}

/** _qcdCanVoid: a receipt (lot) may be voided by anyone who receives while it is live and a manager any time, else its own author within 24 h. */
export function canVoidLot(l, u, now) {
  const a = qcAccess(u)
  if (!a || !a.receive || l.status !== 'live') return false
  if (qcIsManager(u)) return true
  return l.by === who(u) && now - (typeof l.at === 'number' ? l.at : 0) <= QC_VOID_WINDOW_MS
}
/** _qcdCanVoidEntry: a log entry; a receive entry of a CLOSED reconciliation cannot be voided (reopen first). */
export function canVoidEntry(e, closed, u, now) {
  const a = qcAccess(u)
  if (!a || !a.receive || e.status !== 'live') return false
  if (e.type === 'receive' && closed) return false
  if (qcIsManager(u)) return true
  return e.by === who(u) && now - (typeof e.at === 'number' ? e.at : 0) <= QC_VOID_WINDOW_MS
}
/** Only an owner (Afnan, Ammar) reopens a closed reconciliation. */
export function canReopen(u) { return qcIsOwner(u) }
/** _qcdEntryWhat: how an entry of the log reads. */
export function entryWhat(e) {
  if (e.type === 'receive') {
    const sz = Object.keys(e.sizes || {}).map(k => k + ' ' + e.sizes[k]).join(' \u00b7 ')
    return 'Received ' + num(e.total) + ' pcs' + (sz ? ' (' + sz + ')' : '')
  }
  const bk = Object.keys(e.buckets || {}).map(k => k + ' ' + e.buckets[k]).join(', ')
  return 'Sorted ' + num(e.total) + ' pcs of ' + (e.size || '?') + (bk ? ' (' + bk + ')' : '')
}

// ── the writes, described as calls ─────────────────────────────────────────────────────────────────────────────────────────
// Each returns {ok:false, code, message?} (the screen shows `message` and writes nothing) or {ok:true, fn, args}: the screen calls window[fn](...args).
// Validation text and order are those of qcdReceiveSave / qcdCloseSave / qcdVoidSave / qcdVoidEntrySave / qcdReopenSave. The writers check everything again.

/** The lot id parts are fixed ONCE per open sheet (so a double press finds the same lot): the screen calls this when the sheet opens. */
export function newOpIds(now, rand) { return { opNow: now, opRand: String(rand).slice(2, 6).padEnd(4, '0') } }

/** qcdReceiveSave. sheet = {pcs, size, bundle, note, opNow, opRand}; detail = {loaded, bundles:{state,rows}, lots, recon:{rev}}. */
export function receiveCall(poId, sheet, detail, u) {
  if (!qcCan('receive', u)) return { ok: false, code: 'forbidden' }
  if (!sheet) return { ok: false, code: 'closed' }
  const bad = message => ({ ok: false, code: 'invalid', message })
  const raw = String(sheet.pcs).trim(), n = Number(raw)
  if (!/^\d+$/.test(raw) || !(n >= 1) || n > QC_PCS_MAX) return bad('Enter the pieces received as a whole number of at least 1.')
  const d = detail
  if (!d || !d.loaded) return { ok: false, code: 'unread', message: 'This PO is not loaded.' }
  let size = sheet.size, bundles
  if (sheet.bundle) {
    const rows = d.bundles && d.bundles.state === 'ok' ? bundleTable(d.bundles.rows, d.lots).rows : []
    const r = rows.filter(x => x.id === sheet.bundle)[0]
    if (!r) return bad('Bundle #' + sheet.bundle + ' is not on this PO.')
    size = r.size; bundles = [{ id: r.id, size: r.size, qty: n }]
  }
  if (!size) return bad('Choose a size.')
  const sizes = {}; sizes[size] = n
  const input = { sizes }
  if (bundles) input.bundles = bundles
  if (String(sheet.note || '').trim()) input.note = String(sheet.note).trim().slice(0, 200)
  return { ok: true, fn: 'phQcAddLot', args: [poId, input, { expectedRev: d.recon && typeof d.recon.rev === 'number' ? d.recon.rev : 0, now: sheet.opNow, rand: sheet.opRand }] }
}
/** qcdCloseSave. dlg = {reason, cause}; plan = closePlan(rc, u). A short / over close needs a reason of 5+ characters and a cause. */
export function closeCall(poId, plan, dlg, recon, u) {
  if (!qcCan('receive', u)) return { ok: false, code: 'forbidden' }
  if (!recon) return { ok: false, code: 'unread' }
  if (plan.kind === 'none' || plan.kind === 'blocked') return { ok: false, code: 'forbidden', message: plan.why }
  const D = dlg || {}
  const o = { expectedRev: recon.rev }
  if (plan.kind === 'short') {
    const reason = String(D.reason || '').trim()
    if (reason.length < QC_REASON_MIN) return { ok: false, code: 'invalid', message: 'Enter a reason of at least ' + QC_REASON_MIN + ' characters.' }
    if (!D.cause) return { ok: false, code: 'invalid', message: 'Choose a cause.' }
    o.reason = reason; o.cause = D.cause
  }
  return { ok: true, fn: 'phQcClose', args: [poId, o] }
}
/** qcdVoidSave: void one receipt (lot). */
export function voidLotCall(lotId, dlg, recon, u) {
  if (!qcCan('receive', u)) return { ok: false, code: 'forbidden' }
  if (!recon) return { ok: false, code: 'unread' }
  const reason = String((dlg && dlg.reason) || '').trim()
  if (reason.length < QC_VOID_REASON_MIN) return { ok: false, code: 'invalid', message: 'Enter a reason of at least ' + QC_VOID_REASON_MIN + ' characters.' }
  return { ok: true, fn: 'phQcVoidLot', args: [lotId, reason, { expectedRev: recon.rev }] }
}
/** qcdVoidEntrySave: void one log entry. */
export function voidEntryCall(entryId, dlg, recon, u) {
  if (!qcCan('receive', u)) return { ok: false, code: 'forbidden' }
  if (!recon) return { ok: false, code: 'unread' }
  const reason = String((dlg && dlg.reason) || '').trim()
  if (reason.length < QC_VOID_REASON_MIN) return { ok: false, code: 'invalid', message: 'Enter a reason of at least ' + QC_VOID_REASON_MIN + ' characters.' }
  return { ok: true, fn: 'qcwVoidEntry', args: [entryId, reason, { expectedRev: recon.rev }] }
}
/** qcdReopenSave: owners only. */
export function reopenCall(poId, dlg, recon, u) {
  if (!qcIsOwner(u)) return { ok: false, code: 'forbidden', message: 'Only an owner can reopen.' }
  if (!recon) return { ok: false, code: 'unread' }
  const reason = String((dlg && dlg.reason) || '').trim()
  if (reason.length < QC_REASON_MIN) return { ok: false, code: 'invalid', message: 'Enter a reason of at least ' + QC_REASON_MIN + ' characters.' }
  return { ok: true, fn: 'phQcReopen', args: [poId, { expectedRev: recon.rev, reason }] }
}
