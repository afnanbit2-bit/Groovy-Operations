// QC Disposition, Packing (Ready to Barcode, STN booking), B-stock and the Data check of the new kit: the plain logic. No React, no DOM, no Firebase
// (tests/kit-qc-pack.test.js imports this under node and runs today's window.qcRecord / qcResolveRework / bookTransfer / bstockAssign over the shared
// in-memory store of tests/qc-m0-kit.js, then compares the documents they stored with the rows built here; the data check is compared with qcdcCompare).
// js/production.js reads the PO INSIDE a transaction and re-checks the remainder there; this file computes the same remainders on the data it is given
// (the screen's copy), so the form can say "only N left" before the writer is called. The writer stays the authority: nothing here writes.
// Where the old code is ambiguous it is mirrored, and noted.

export const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL']                       // PO_FLOW_SIZES
export const BUCKETS = [                                                      // QC_BUCKETS
  { key: 'passed', label: 'QC Passed' }, { key: 'rafu', label: 'Rafu' }, { key: 'washing', label: 'Washing' },
  { key: 'alteration', label: 'Alteration' }, { key: 'bstock', label: 'B-stock' },
]
export const REWORK_BUCKETS = ['rafu', 'washing', 'alteration']              // _QC_RW_BUCKETS
const n0 = v => Number(v) || 0

/** _qcRowStamp: u + at on the rows of a new-style PO only; legacy rows keep today's exact keys. */
export function rowStamp(po, user, now) { return po && po.flow === 2 ? { u: user || '', at: now } : {} }
/** _qcLastBy: " Last entry: <by> at HH:MM PKT." from the last row that has a `by` (PKT = UTC+5). */
export function lastBy(arr) {
  const e = (Array.isArray(arr) ? arr : []).filter(x => x && x.by).slice(-1)[0]
  if (!e) return ''
  const ms = typeof e.ts === 'string' && e.ts.length >= 16 ? Date.parse(e.ts) : NaN
  const t = isFinite(ms) ? new Date(ms + 5 * 3600000).toISOString().slice(11, 16) : ''
  return ' Last entry: ' + e.by + (t ? ' at ' + t + ' PKT' : '') + '.'
}
export const mapTotal = m => Object.values(m || {}).reduce((a, n) => a + (Number(n) || 0), 0)

// ── per-size pools of a PO (js/pos.js, js/production.js) ──
function sumBySize(entries) { const out = {}; (entries || []).forEach(e => { if (!e || !e.size) return; out[e.size] = (out[e.size] || 0) + (Number(e.qty) || 0) }); return out }
function dispSum(po) {
  const m = {}
  ;((po && po.qcDispositions) || []).forEach(e => { if (!e || !e.size || !e.kind) return; (m[e.size] = m[e.size] || {})[e.kind] = (m[e.size][e.kind] || 0) + (Number(e.qty) || 0) })
  return m
}
const z = (m, size, kind) => (m[size] && m[size][kind]) || 0
export const receivedBySize = po => sumBySize(po && po.packingReceipts)
export const transferredBySize = po => sumBySize(po && po.stockTransfers)
export function doneBySize(po) {
  const m = dispSum(po), out = {}
  SIZES.forEach(sz => { const v = z(m, sz, 'passed') + z(m, sz, 'rafu') + z(m, sz, 'washing') + z(m, sz, 'alteration') + z(m, sz, 'bstock'); if (v) out[sz] = v })
  return out
}
/** Pieces per size received and not yet sorted: what a disposition can still take. A flow:2 lot is mirrored into po.packingReceipts by the receiving writer (ph-qc-write.js), so the same sum serves both kinds. */
export function pendingBySize(po) {
  const rec = receivedBySize(po), done = doneBySize(po), out = {}
  SIZES.forEach(sz => { const v = Math.max(0, (rec[sz] || 0) - (done[sz] || 0)); if (v) out[sz] = v })
  return out
}
export function barcodeReadyBySize(po) {
  const m = dispSum(po), out = {}
  SIZES.forEach(sz => { const v = z(m, sz, 'passed') + z(m, sz, 'rework_to_barcode'); if (v) out[sz] = v })
  return out
}
export function bstockMadeBySize(po) {
  const m = dispSum(po), out = {}
  SIZES.forEach(sz => { const v = z(m, sz, 'bstock') + z(m, sz, 'rework_to_bstock'); if (v) out[sz] = v })
  return out
}
export function inReworkBySize(po) {
  const m = dispSum(po), out = {}
  SIZES.forEach(sz => { const init = z(m, sz, 'rafu') + z(m, sz, 'washing') + z(m, sz, 'alteration'), res = z(m, sz, 'rework_to_barcode') + z(m, sz, 'rework_to_bstock'); const v = Math.max(0, init - res); if (v) out[sz] = v })
  return out
}
/** poToBarcodeBySize: QC-passed pieces not yet booked on a stock transfer. */
export function toBarcodeBySize(po) {
  const ready = barcodeReadyBySize(po), tr = transferredBySize(po), out = {}
  SIZES.forEach(sz => { const v = Math.max(0, (ready[sz] || 0) - (tr[sz] || 0)); if (v) out[sz] = v })
  return out
}

// ── Ready to Barcode list ──
/** _bcOpenPOs + _barcodeListHTML: the POs with pieces to book, the search (PO, name, code, fabric) and the totals line. */
export function barcodeList(pos, q) {
  const all = (Array.isArray(pos) ? pos : []).filter(p => mapTotal(toBarcodeBySize(p)) > 0)
  const s = String(q == null ? '' : q).trim().toLowerCase()
  const list = s ? all.filter(p => [p.id, p.name, p.code, p.fabric].some(v => (v || '').toLowerCase().includes(s))) : all
  return { list, count: all.length, pieces: all.reduce((a, p) => a + mapTotal(toBarcodeBySize(p)), 0) }
}

// ── Disposition (window.qcRecord) ──
/** The entries typed in the five bucket boxes: [{kind, qty}] for each box above 0 (parseInt, as the page), and their sum. */
export function dispositionEntries(boxes) {
  const entries = []; let sum = 0
  BUCKETS.forEach(b => { const q = parseInt(boxes && boxes[b.key]) || 0; if (q > 0) { entries.push({ kind: b.key, qty: q }); sum += q } })
  return { entries, sum }
}
/** qcCalcRemain: what is still unassigned and whether the Record button is on (off at 0 pieces or over the pending). */
export function dispositionRemain(pending, boxes) {
  const sum = dispositionEntries(boxes).sum, rem = pending - sum
  return { sum, rem, canRecord: !(sum <= 0 || rem < 0), tone: rem < 0 ? 'over' : rem === 0 ? 'done' : 'open' }
}
/** The refusal text of the live check (null = fine). */
export function dispositionProblem(live, size, sum) {
  const pend = pendingBySize(live)[size] || 0
  return sum > pend ? 'Only ' + pend + ' pcs of size ' + size + ' are waiting for QC now (you entered ' + sum + ').' + lastBy(live.qcDispositions) + ' Your numbers are kept: change them and save again.' : null
}
/** The rows qcRecord appends to po.qcDispositions. ctx = {dispId, ts, by, stamp}. */
export function dispositionRows(entries, size, ctx) {
  return entries.map(e => Object.assign({ id: ctx.dispId + '-' + e.kind, dispId: ctx.dispId, size, kind: e.kind, qty: e.qty, ts: ctx.ts, by: ctx.by }, ctx.stamp || {}))
}
/** The validation order of qcRecord before the writer: a message or null. */
export function dispositionInput(size, boxes) {
  if (!size) return 'Pick a size.'
  if (!dispositionEntries(boxes).sum) return 'Enter at least one quantity.'
  return null
}

// ── Rework (window.qcResolveRework) ──
/** _qcReworkGroups: what is still open in rework for one size, group by group, oldest first. */
export function reworkGroups(po, size) {
  const rows = Array.isArray(po && po.qcDispositions) ? po.qcDispositions : []
  const groups = []
  rows.forEach(e => { if (e && e.size === size && REWORK_BUCKETS.indexOf(e.kind) > -1 && (Number(e.qty) || 0) >= 0) groups.push({ id: e.id, from: e.kind, qty: Number(e.qty) || 0, tagged: 0, open: 0 }) })
  rows.forEach(e => { if (e && e.size === size && REWORK_BUCKETS.indexOf(e.kind) > -1 && (Number(e.qty) || 0) < 0 && typeof e.src === 'string') { const g = groups.find(x => x.id === e.src); if (g) g.qty += Number(e.qty) } })
  let untagged = 0
  rows.forEach(e => {
    if (!e || e.size !== size || (e.kind !== 'rework_to_barcode' && e.kind !== 'rework_to_bstock')) return
    const q = Number(e.qty) || 0, g = typeof e.src === 'string' ? groups.find(x => x.id === e.src) : null
    if (g) g.tagged += q; else untagged += q
  })
  groups.forEach(g => { g.open = Math.max(0, g.qty - g.tagged); g.openTagged = g.open })
  groups.forEach(g => { const t = Math.min(g.open, untagged); g.open -= t; untagged -= t })
  return groups
}
/** _qcReworkRows: the rows one resolution writes (oldest open group first, fixed pieces first, then failed). */
export function reworkRows(groups, from, fixed, failed, entryId, size, ts, by, stamp) {
  const use = groups.filter(g => !from || g.from === from)
  const rows = []; let n = 0
  const take = (kind, qty) => {
    for (const g of use) {
      if (qty <= 0) break
      const t = Math.min(qty, from ? g.openTagged : g.open); if (t <= 0) continue
      qty -= t; if (from) g.openTagged -= t; else g.open -= t
      n++; rows.push(Object.assign({ id: n === 1 ? entryId : entryId + '-' + n, dispId: entryId, size, kind, qty: t, from: g.from, src: g.id, ts, by }, stamp))
    }
  }
  take('rework_to_barcode', fixed); take('rework_to_bstock', failed)
  return rows
}
/** The quantities of a rework entry as the page reads them: opts.fixed / opts.failed, or one quantity to a destination ('barcode' | 'bstock'). */
export function reworkQty(opts, dest, typedQty) {
  opts = opts || {}
  let fixed = 0, failed = 0
  if (opts.fixed !== undefined || opts.failed !== undefined) { fixed = Math.max(0, parseInt(opts.fixed) || 0); failed = Math.max(0, parseInt(opts.failed) || 0) }
  else { const q = parseInt(opts.qty != null ? opts.qty : typedQty) || 0; if (dest === 'barcode') fixed = q; else failed = q }
  return { fixed, failed, qty: fixed + failed }
}
/** The refusal of the live check of a rework entry (null = fine). */
export function reworkProblem(live, size, from, qty) {
  const groups = reworkGroups(live, size)
  const bucketOpen = from ? groups.filter(g => g.from === from).reduce((a, g) => a + g.openTagged, 0) : groups.reduce((a, g) => a + g.open, 0)
  const avail = Math.min(bucketOpen, inReworkBySize(live)[size] || 0)
  return qty > avail ? 'Only ' + avail + ' pcs of size ' + size + (from ? ' (' + from + ')' : '') + ' are in rework now (you entered ' + qty + ').' + lastBy(live.qcDispositions) : null
}

// ── Stock transfer booking (window.bookTransfer) ──
/** 'STN-012' <-> 12 (_stnIdFor / _stnNumberOf). */
export const stnIdFor = n => 'STN-' + String(n).padStart(3, '0')
export function stnNumberOf(id) { const m = /^STN-0*(\d+)$/i.exec(String(id == null ? '' : id).trim()); return m ? parseInt(m[1], 10) : null }
/** The sizes typed in the boxes: [{size, qty}] for each box above 0, in size order. */
export function transferEntries(boxes) {
  const out = []
  SIZES.forEach(sz => { const q = parseInt(boxes && boxes[sz]) || 0; if (q > 0) out.push({ size: sz, qty: q }) })
  return out
}
/** Booking above the remainder is refused, with the writer's text (null = fine). `live` = the PO as it is now. */
export function transferProblem(live, entries) {
  const avail = toBarcodeBySize(live)
  const over = entries.find(e => e.qty > (avail[e.size] || 0))
  return over ? 'Only ' + (avail[over.size] || 0) + ' pcs of size ' + over.size + ' are ready to transfer now (you entered ' + over.qty + ').' + lastBy(live.stockTransfers) + ' Nothing was booked and no transfer number was used.' : null
}
/** The two things bookTransfer writes: the stock_transfers document and the entries appended to po.stockTransfers. ctx = {id (STN-nnn), ts, by, stamp}. */
export function transferDocs(po, entries, ctx) {
  const total = entries.reduce((a, e) => a + e.qty, 0)
  return {
    doc: { id: ctx.id, poId: po.id, poName: po.name || '', productCode: po.code || '', items: entries, total, by: ctx.by, ts: ctx.ts, status: 'booked' },
    rows: entries.map(e => Object.assign({ id: ctx.id + '-' + e.size, transferId: ctx.id, size: e.size, qty: e.qty, ts: ctx.ts, by: ctx.by }, ctx.stamp || {})),
    total,
  }
}
/** The message line the page shows before the write: null = fine. */
export function transferInput(entries) { return entries.length ? null : 'Enter at least one quantity.' }

// ── B-stock boxing (window.bstockAssign) ──
/** _bstockBoxedMap: boxed per size, the larger of the server's items and the PO's running count. */
export function boxedMap(live, freshItems) {
  const m = {}
  ;(freshItems || []).forEach(it => { if (it && it.size && !it.voided) m[it.size] = (m[it.size] || 0) + (Number(it.qty) || 0) })
  const c = live && live.bsBoxed && typeof live.bsBoxed === 'object' ? live.bsBoxed : {}
  Object.keys(c).forEach(k => { m[k] = Math.max(m[k] || 0, Number(c[k]) || 0) })
  return m
}
/** B-stock made by QC less what is already boxed, for one size. */
export function unboxed(live, freshItems, size) { return Math.max(0, (bstockMadeBySize(live)[size] || 0) - (boxedMap(live, freshItems)[size] || 0)) }
export function boxProblem(live, freshItems, size, qty) {
  const unas = unboxed(live, freshItems, size)
  return qty > unas ? 'Only ' + unas + ' pcs of size ' + size + ' are waiting to be boxed now (you entered ' + qty + '). Someone else may have just boxed some; nothing was saved.' : null
}
/** The bsBoxed map after boxing qty more of size. */
export function boxedNext(live, freshItems, size, qty) { const b = Object.assign({}, boxedMap(live, freshItems)); b[size] = (b[size] || 0) + qty; return b }
export const ctnIdFor = n => 'CTN-' + String(n).padStart(3, '0')
/** The bstock_items document. ctx = {itemId, cartonId, by, now, stampIso, stamp}. */
export function boxItem(po, size, qty, ctx) {
  return Object.assign({ id: ctx.itemId, poId: po.id, poName: po.name || '', productCode: po.code || '', article: po.code || '', size, qty, cartonId: ctx.cartonId, cartonNo: ctx.cartonId, assignedBy: ctx.by, assignedAt: ctx.stampIso, transferred: false, ts: ctx.now }, ctx.stamp || {})
}
export function boxInput(qty, cartonSel) {
  if (!(qty > 0)) return 'Enter a quantity.'
  if (!cartonSel) return 'Choose or create a carton.'
  return null
}

// ── Data check (js/qc-datacheck.js qcdcParseActivity / qcdcCompare), mirrored; the loading and the export stay in the old file ──
export const CHECK_USERS = ['afnan', 'ammar', 'mustafa', 'claude']
export const CHECK_WINDOW_MS = 15 * 60 * 1000
const ACTIONS = { 'Packing receipt': 'receipt', 'Stock transfer': 'transfer', 'QC disposition': 'disposition', 'QC rework resolved': 'rework', 'B-stock boxed': 'bstock', 'B-stock carton transferred': 'carton' }
const LABEL = { receipt: 'Packing receipt', transfer: 'Stock transfer', disposition: 'QC disposition', rework: 'QC rework resolved', bstock: 'B-stock boxed' }
export function checkCan(u) { return CHECK_USERS.indexOf(String(typeof u === 'string' ? u : '').trim().toLowerCase()) > -1 }
function ms(v) {
  if (typeof v === 'number' && isFinite(v)) return v
  if (typeof v === 'string' && v) { const t = Date.parse(v); if (isFinite(t)) return t }
  if (v && typeof v === 'object') { if (typeof v.toMillis === 'function') { try { return v.toMillis() } catch (e) { /* none */ } } if (typeof v.seconds === 'number') return v.seconds * 1000 }
  return null
}
function entryTime(e) {
  const t = ms(e && e.ts); if (t !== null) return t
  const m = /^(?:RCV|QCD|RWR|BSI)-(\d{12,})/.exec(String(e && (e.dispId || e.receiptId || e.id) || ''))
  return m ? Number(m[1]) : null
}
function items(txt) {
  const out = []; const parts = String(txt).split(', ')
  for (let i = 0; i < parts.length; i++) { const m = /^(.+?)×(\d+)$/.exec(parts[i].trim()); if (!m) return null; out.push({ a: m[1], qty: Number(m[2]) }) }
  return out.length ? out : null
}
export function parseActivity(row) {
  const action = String(row && row.action || '')
  const kind = ACTIONS[action]
  if (!kind) return { ignore: true }
  if (kind === 'carton') return { skip: true, kind }
  const detail = String(row.detail || '')
  const bi = detail.indexOf(' by ')
  if (bi < 0) return { ok: false, kind, why: 'the detail has no "by <name>" ending' }
  const by = detail.slice(bi + 4).trim(); let body = detail.slice(0, bi)
  const bad = why => ({ ok: false, kind, why })
  if (kind === 'receipt') {
    body = body.replace(/\s+received$/, '')
    const m = /^(\S+) — (.+)$/.exec(body); if (!m) return bad('the receipt text does not match the writer\'s template')
    const it = items(m[2]); if (!it) return bad('the sizes and quantities could not be read')
    return { ok: true, kind, po: m[1], by, expected: it.map(x => ({ store: 'packingReceipts', size: x.a, kind: '', qty: x.qty })) }
  }
  if (kind === 'transfer') {
    const m = /^(\S+) — (\S+) (.+)$/.exec(body); if (!m) return bad('the transfer text does not match the writer\'s template')
    const it = items(m[3]); if (!it) return bad('the sizes and quantities could not be read')
    return { ok: true, kind, po: m[2], by, expected: it.map(x => ({ store: 'stockTransfers', size: x.a, kind: '', qty: x.qty, transferId: m[1] })) }
  }
  if (kind === 'disposition') {
    const m = /^(\S+) (.+?) — (.+)$/.exec(body); if (!m) return bad('the disposition text does not match the writer\'s template')
    const parts = m[3].split(', '), exp = []
    for (let i = 0; i < parts.length; i++) { const k = /^([a-z_]+)×(\d+)$/.exec(parts[i].trim()); if (!k) return bad('a bucket and quantity could not be read'); exp.push({ store: 'qcDispositions', size: m[2], kind: k[1], qty: Number(k[2]) }) }
    return { ok: true, kind, po: m[1], by, expected: exp }
  }
  if (kind === 'rework') {
    const m = /^(\S+) (.+?) — (.+)$/.exec(body); if (!m) return bad('the rework text does not match the writer\'s template')
    const a = /^fixed (\d+), failed (\d+)(?: \([^)]*\))?$/.exec(m[3])
    if (a) return { ok: true, kind, po: m[1], by, expected: [{ store: 'qcDispositions', size: m[2], kind: 'rework_to_barcode', qty: Number(a[1]) }, { store: 'qcDispositions', size: m[2], kind: 'rework_to_bstock', qty: Number(a[2]) }].filter(x => x.qty > 0) }
    const b = /^(\d+) → (barcode|bstock)$/.exec(m[3])
    if (b) return { ok: true, kind, po: m[1], by, expected: [{ store: 'qcDispositions', size: m[2], kind: b[2] === 'barcode' ? 'rework_to_barcode' : 'rework_to_bstock', qty: Number(b[1]) }] }
    return bad('the rework outcome could not be read')
  }
  const m = /^(\S+) (.+?)×(\d+) → (\S+)$/.exec(body)
  if (!m) return bad('the B-stock text does not match the writer\'s template')
  return { ok: true, kind, po: m[1], by, expected: [{ store: 'bstock', size: m[2], kind: '', qty: Number(m[3]) }] }
}
const isVoidRow = e => !!e && (!!e.voidOf || !!e.voided || (Number(e.qty) || 0) < 0)
/** qcdcCompare: Activity Log rows against the PO arrays and bstock items. -> {perPo:[{po,suspected,matched,unparsed,voidRows}], totals}. */
export function compareActivity(activityRows, pos, bstockItems, opts) {
  const win = opts && typeof opts.window === 'number' ? opts.window : CHECK_WINDOW_MS
  const byPo = {}
  ;(Array.isArray(pos) ? pos : []).forEach(p => {
    if (!p || !p.id) return
    const pools = { packingReceipts: [], stockTransfers: [], qcDispositions: [], bstock: [] }; let voids = 0
    ;['packingReceipts', 'stockTransfers', 'qcDispositions'].forEach(k => {
      ;(Array.isArray(p[k]) ? p[k] : []).forEach(e => { if (!e || typeof e !== 'object') return; if (isVoidRow(e)) { voids++; return } pools[k].push({ e, t: entryTime(e), used: false, qty: Number(e.qty) || 0 }) })
    })
    byPo[p.id] = { pools, voids }
  })
  ;(Array.isArray(bstockItems) ? bstockItems : []).forEach(it => {
    if (!it || !it.poId || !byPo[it.poId]) return
    if (isVoidRow(it)) return
    byPo[it.poId].pools.bstock.push({ e: it, t: entryTime(it), used: false, qty: Number(it.qty) || 0 })
  })
  const rows = (Array.isArray(activityRows) ? activityRows : []).map(r => ({ r, t: ms(r && r.ts) })).sort((a, b) => (a.t || 0) - (b.t || 0))
  const out = {}; const T = { rows: 0, checkedRows: 0, matched: 0, suspected: 0, unparsed: 0, unknownPo: 0, skipped: 0 }
  const slot = po => out[po] || (out[po] = { po, suspected: [], matched: 0, unparsed: [], voidRows: byPo[po] ? byPo[po].voids : 0 })
  rows.forEach(x => {
    const r = x.r, P = parseActivity(r)
    if (P.ignore) return
    T.rows++
    if (P.skip) { T.skipped++; return }
    const text = String(r.detail || '')
    const who = String(r.user || '')
    if (!P.ok) { T.unparsed++; slot('(unreadable rows)').unparsed.push({ kind: P.kind, at: x.t, by: who, activityText: text, why: P.why }); return }
    if (!byPo[P.po]) { T.unknownPo++; slot(P.po).unparsed.push({ kind: P.kind, at: x.t, by: P.by, activityText: text, why: 'this PO is not in the loaded PO list, so its arrays could not be read' }); return }
    T.checkedRows++
    const rec = slot(P.po)
    P.expected.forEach(ex => {
      const pool = byPo[P.po].pools[ex.store]
      const cands = pool.filter(c => !c.used && String(c.e.size) === String(ex.size) && (ex.kind ? c.e.kind === ex.kind : true) && (ex.transferId ? c.e.transferId === ex.transferId : true) && (ex.transferId || x.t === null || c.t === null || Math.abs(c.t - x.t) <= win))
      cands.sort((a, b) => Math.abs((a.t === null ? 0 : a.t) - (x.t || 0)) - Math.abs((b.t === null ? 0 : b.t) - (x.t || 0)))
      let pick = null
      const exact = cands.find(c => c.qty === ex.qty)
      if (exact) pick = [exact]
      else { let sum = 0; const acc = []; for (let i = 0; i < cands.length && sum < ex.qty; i++) { if (sum + cands[i].qty > ex.qty) continue; acc.push(cands[i]); sum += cands[i].qty } if (sum === ex.qty && acc.length) pick = acc }
      if (pick) { pick.forEach(c => { c.used = true }); rec.matched++; T.matched++; return }
      const have = cands.reduce((a, c) => a + c.qty, 0)
      T.suspected++
      rec.suspected.push({ kind: LABEL[P.kind], size: ex.size, bucket: ex.kind || '', qty: ex.qty, at: x.t, by: P.by || who, activityText: text,
        why: cands.length ? ('entries of that size' + (ex.kind ? ' and bucket' : '') + ' exist near that time but add up to ' + have + ', not ' + ex.qty) : ('no ' + (ex.kind ? ex.kind + ' ' : '') + 'entry for size ' + ex.size + (ex.transferId ? ' on ' + ex.transferId : ' near that time') + ' is on the PO') })
    })
  })
  const perPo = Object.keys(out).sort().map(k => out[k])
  T.poCount = perPo.length; T.poWithSuspected = perPo.filter(p => p.suspected.length).length; T.couldNotCheck = T.unparsed + T.unknownPo
  return { perPo, totals: T }
}
