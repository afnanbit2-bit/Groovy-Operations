// Warehouse Sales: the plain money logic of js/warehouse-sales.js, as pure functions.
// No React, no DOM, no Firebase, no module globals: everything the old file read from its state (the confirmations Raees has made,
// whether they loaded) is an ARGUMENT here. tests/kit-warehouse-sales.test.js loads the real old file and this one and compares them on the same sales.
// Arithmetic is copied exactly: whole rupees, the discount held at 20% of the subtotal. Nothing here reads or writes anything.

/** @typedef {{variantId?:string,sku?:string,code?:string,title?:string,variant?:string,price?:any,catalogPrice?:any,qty?:any,manual?:boolean}} FormLine */
/** @typedef {{status?:string,terms?:'paid'|'later',paidVia?:string,total?:number,date?:string,dueDate?:string,collectedAt?:any,collectedVia?:string,collectedDate?:string,orderNo?:string,_id?:string,priorVoids?:any[],needsReview?:boolean,customerName?:string,customerPhone?:string,note?:string,lines?:any[]}} Sale */
/** @typedef {{loaded:boolean,err:any,confs:any[]}} ConfState  What the old file kept in whsConfLoaded / _whsConfErr / whsConfirmations. */

export const WHS_MAX_DISCOUNT_PCT = 20
export const WHS_MAX_QTY = 9999
export const WHS_PAID_VIA = [{ key: 'cash', label: 'Cash' }, { key: 'bank', label: 'Bank transfer' }]
/** Where the money lands in Raees's Store Accounts: cash in the drawer, a bank transfer in MCB. */
export const WHS_ACCT_OF = { cash: 'cash', bank: 'mcb' }
export const WHS_FILTERS = [['all', 'All sales'], ['paid', 'Paid'], ['later', 'Pay later — to collect'], ['collected', 'Pay later — collected'], ['overdue', 'Overdue'], ['handover', 'Not with Raees yet'], ['review', 'Needs review'], ['void', 'Void']]
const SKU_RE = /^([A-Z]{2,3}\d{3,}(?:-[TB])?)(?:-([A-Z0-9]+))?$/

// ── Dates and formatting ─────────────────────────────────────────────────
const pad = n => String(n).padStart(2, '0')
/** LOCAL day, never the UTC ISO string. */
export function dayStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) }
export function whsToday() { return dayStr(new Date()) }
export function isDay(s) {
  const v = String(s || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(v + 'T00:00:00')
  return !isNaN(d) && dayStr(d) === v
}
export function fmtDay(iso) {
  if (!isDay(iso)) return iso || ''
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
export function daysBetween(a, b) { return Math.round((new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime()) / 86400000) }
export function fmtRs(n) { const v = Math.round(Number(n) || 0); return (v < 0 ? '−' : '') + 'Rs ' + Math.abs(v).toLocaleString('en-US') }

// ── Normalisers ──────────────────────────────────────────────────────────
export function whsOrderId(raw) {
  const s = String(raw == null ? '' : raw).trim().toUpperCase().replace(/\s+/g, '')
  return /^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(s) ? s : ''
}
export function whsPhone(raw) {
  let d = String(raw == null ? '' : raw).replace(/\D/g, '')
  if (/^0092\d{10}$/.test(d)) d = '0' + d.slice(4)
  else if (/^92\d{10}$/.test(d)) d = '0' + d.slice(2)
  else if (/^3\d{9}$/.test(d)) d = '0' + d
  if (/^03/.test(d)) return /^03\d{9}$/.test(d) ? d : ''
  return /^0[1-9]\d{8,9}$/.test(d) ? d : ''
}
export function phoneQuery(q) {
  const raw = String(q == null ? '' : q).trim()
  if (!raw || !/^[\d\s()+.\-]+$/.test(raw)) return ''
  let d = raw.replace(/\D/g, '')
  if (/^0092/.test(d)) d = '0' + d.slice(4)
  else if (/^\+/.test(raw) && /^92/.test(d)) d = '0' + d.slice(2)
  else if (/^92\d{10}$/.test(d)) d = '0' + d.slice(2)
  return d.length >= 4 ? d : ''
}
export function whsBillUrl(u) { return typeof u === 'string' && /^https:\/\/res\.cloudinary\.com\/[^\s"'<>\\]+$/.test(u) }
export function whsArticleCode(sku) { const m = SKU_RE.exec(String(sku || '').trim().toUpperCase()); return m ? m[1] : '' }

// ── Money ────────────────────────────────────────────────────────────────
/** The discount on a subtotal. mode 'none' | 'pct' | 'rs'. Whole rupees, never more than 20% of the subtotal. @returns {{amount:number,pct:number,max:number,error?:string}} */
export function whsDiscount(subtotal, mode, value) {
  const sub = Math.max(0, Math.round(Number(subtotal) || 0))
  const max = Math.floor(sub * WHS_MAX_DISCOUNT_PCT / 100)
  if (mode !== 'pct' && mode !== 'rs') return { amount: 0, pct: 0, max }
  const raw = String(value == null ? '' : value).trim()
  if (raw === '') return { amount: 0, pct: 0, max }
  const v = Number(raw)
  if (!isFinite(v) || v < 0) return { amount: 0, pct: 0, max, error: 'The discount must be a number, 0 or more.' }
  let amount
  if (mode === 'pct') {
    if (v > WHS_MAX_DISCOUNT_PCT) return { amount: 0, pct: 0, max, error: `The discount can be at most ${WHS_MAX_DISCOUNT_PCT}%.` }
    amount = Math.min(Math.round(sub * v / 100), max)
  } else {
    amount = Math.round(v)
    if (amount > max) return { amount: 0, pct: 0, max, error: `The discount can be at most ${WHS_MAX_DISCOUNT_PCT}% — ${fmtRs(max)} on this bill.` }
  }
  const pct = sub ? Math.round(amount * 10000 / sub) / 100 : 0
  return { amount, pct, max }
}

/** Totals of the lines as they stand in the form: tolerant of half-typed input. @param {FormLine[]} lines */
export function whsLineTotals(lines) {
  let qty = 0, subtotal = 0
  for (const l of lines || []) {
    const q = Number(l && l.qty), p = Math.round(Number(l && l.price))
    const okQ = Number.isInteger(q) && q > 0 && q <= WHS_MAX_QTY
    if (okQ) qty += q
    if (okQ && isFinite(p) && p >= 1) subtotal += p * q
  }
  return { qty, subtotal }
}

/** Turns the form into the document that would be written (it writes nothing). ctx = {today, uid, name, u, now}. @returns {{error:string}|{id:string,data:object}} */
export function whsBuildSale(f, ctx) {
  f = f || {}; ctx = ctx || {}
  const today = ctx.today || whsToday()
  const bill = f.bill || {}
  if (!whsBillUrl(bill.url)) return { error: 'Attach the bill — a photo of it, or the PDF from the ERP. Every sale needs one.' }
  const id = whsOrderId(f.orderNo)
  if (!id) return { error: 'Type the order number exactly as it is printed on the bill (e.g. SO0334).' }
  const date = String(f.date || '')
  if (!isDay(date)) return { error: 'Pick the date of the sale.' }
  if (date > today) return { error: 'The sale date cannot be in the future.' }
  const name = String(f.customerName || '').trim().replace(/\s+/g, ' ')
  if (!name) return { error: 'Type the customer\'s name.' }
  if (name.length > 80) return { error: 'The customer\'s name is too long — 80 characters at most.' }
  const phone = whsPhone(f.customerPhone)
  if (!phone) return { error: 'Type the customer\'s phone number — 11 digits, e.g. 0300 1234567.' }
  const src = Array.isArray(f.lines) ? f.lines : []
  if (!src.length) return { error: 'Add at least one article.' }
  const lines = []; let qtyTotal = 0, subtotal = 0, edited = 0, manual = 0
  for (let i = 0; i < src.length; i++) {
    const l = src[i] || {}
    const title = String(l.title || '').trim().replace(/\s+/g, ' ')
    const label = title || ('line ' + (i + 1))
    if (l.manual && !title) return { error: 'Type the name of the article that is not in the list (line ' + (i + 1) + ').' }
    if (!l.manual && !l.variantId) return { error: '"' + label + '" is not linked to the catalog — remove it and pick it again.' }
    const qtyRaw = String(l.qty == null ? '' : l.qty).trim()
    const qty = Number(qtyRaw)
    if (qtyRaw === '' || !Number.isInteger(qty) || qty < 1 || qty > WHS_MAX_QTY) return { error: 'The quantity for "' + label + '" must be a whole number from 1 to ' + WHS_MAX_QTY.toLocaleString('en-US') + '.' }
    const priceRaw = String(l.price == null ? '' : l.price).trim()
    const price = Number(priceRaw)
    const p = isFinite(price) ? Math.round(price) : NaN
    if (priceRaw === '' || !isFinite(p) || p < 1) return { error: 'The price for "' + label + '" must be at least Rs 1.' }
    const cat = l.manual || l.catalogPrice == null || l.catalogPrice === '' ? null : Math.round(Number(l.catalogPrice))
    const priceEdited = cat != null && isFinite(cat) && cat > 0 && p !== cat
    /** @type {any} */
    const line = {
      title: title.slice(0, 160),
      variant: String(l.variant || '').trim().slice(0, 80),
      sku: String(l.sku || '').trim().slice(0, 40),
      code: String(l.code || whsArticleCode(l.sku) || ''),
      variantId: String(l.variantId || ''),
      qty, price: p, total: p * qty,
    }
    if (l.manual) { line.manual = true; manual++ }
    if (cat != null && isFinite(cat) && cat > 0) line.catalogPrice = cat
    if (priceEdited) { line.priceEdited = true; edited++ }
    lines.push(line); qtyTotal += qty; subtotal += p * qty
  }
  const d = whsDiscount(subtotal, f.discMode, f.discVal)
  if (d.error) return { error: d.error }
  const terms = f.terms === 'later' ? 'later' : f.terms === 'paid' ? 'paid' : ''
  if (!terms) return { error: 'Choose how the customer is paying — paid now, or pay later.' }
  let paidVia = null, dueDate = null
  if (terms === 'paid') {
    paidVia = WHS_PAID_VIA.some(v => v.key === f.paidVia) ? f.paidVia : ''
    if (!paidVia) return { error: 'Choose how it was paid — cash or bank transfer.' }
  } else {
    dueDate = String(f.dueDate || '')
    if (!isDay(dueDate)) return { error: 'Pay later needs a due date — when the customer has promised to pay.' }
    if (dueDate < date) return { error: 'The due date cannot be before the date of the sale.' }
  }
  const note = String(f.note || '').trim().slice(0, 300)
  const flags = []
  if (edited) flags.push(edited === 1 ? 'price changed on 1 article' : 'price changed on ' + edited + ' articles')
  if (manual) flags.push(manual === 1 ? '1 article not in the catalog' : manual + ' articles not in the catalog')
  return {
    id, data: {
      orderNo: id, date, month: date.slice(0, 7),
      customerName: name, customerPhone: phone,
      lines, qtyTotal, subtotal, discount: d.amount, discountPct: d.pct, total: subtotal - d.amount,
      terms, paidVia, dueDate, note,
      billUrl: bill.url, billKind: bill.kind === 'pdf' ? 'pdf' : 'image', billName: String(bill.name || '').slice(0, 120),
      needsReview: flags.length > 0, reviewFlags: flags,
      status: 'active',
      createdBy: String(ctx.uid || ''), createdByName: String(ctx.name || ''), createdByU: String(ctx.u || ''),
      createdAt: ctx.now || Date.now(),
    },
  }
}

// ── Reading the ledger ───────────────────────────────────────────────────
export function whsLive(s) { return s && s.status !== 'void' }
export function whsCollected(s) { return !!(s && s.terms === 'later' && s.collectedAt && WHS_ACCT_OF[s.collectedVia]) }
export function whsIsOverdue(s, today) { return whsLive(s) && s.terms === 'later' && !whsCollected(s) && isDay(s.dueDate) && s.dueDate < (today || whsToday()) }

// ── The handover to Raees ────────────────────────────────────────────────
export function whsVersion(s) { return Array.isArray(s && s.priorVoids) ? s.priorVoids.length : 0 }
export function whsHandKey(s) { return String((s && (s.orderNo || s._id)) || '') + '#' + whsVersion(s) }
export function whsOrderOf(s) { return String((s && (s.orderNo || s._id)) || '') }
/** The order a confirmation belongs to. */
export function whsConfOrder(e) { return String((e && (e.whOrder || String(e.whSale || '').split('#')[0])) || '') }
/** What money this sale put in someone's hand, or null. */
export function whsMoneyIn(s) {
  if (!whsLive(s)) return null
  const amount = Math.round(Number(s.total) || 0)
  if (amount <= 0) return null
  const day = isDay(s.date) ? s.date : ''
  if (s.terms === 'paid' && WHS_ACCT_OF[s.paidVia]) return { via: s.paidVia, account: WHS_ACCT_OF[s.paidVia], date: day, amount, kind: 'paid' }
  if (whsCollected(s)) return { via: s.collectedVia, account: WHS_ACCT_OF[s.collectedVia], date: isDay(s.collectedDate) ? s.collectedDate : day, amount, kind: 'collected' }
  return null
}
/** Does a live confirmation no longer describe the sale? */
export function whsConfChanged(e, m) {
  return Math.round(Number(e && e.whSaleTotal) || 0) !== m.amount || String(e && e.account || '') !== m.account
}
/** The sales against Raees's confirmations: items, pending, changed, orphans, outside. opts.truncated = the sales read hit its cap. */
export function whsHandovers(sales, confs, opts) {
  opts = opts || {}
  const byOrder = new Map()
  for (const e of confs || []) {
    if (!e || e.status === 'void' || !e.whSale) continue
    const o = whsConfOrder(e); if (!o) continue
    if (!byOrder.has(o)) byOrder.set(o, [])
    byOrder.get(o).push(e)
  }
  const items = [], seen = new Set(), present = new Set()
  for (const s of sales || []) {
    const o = whsOrderOf(s); present.add(o)
    const m = whsMoneyIn(s); if (!m) continue
    seen.add(o)
    const got = byOrder.get(o) || []
    const key = whsHandKey(s)
    items.push({
      key, sale: s, money: m, confs: got, received: got.reduce((t, e) => t + Math.round(Number(e.amount) || 0), 0),
      earlier: got.some(e => e.whSale !== key), changed: got.some(e => whsConfChanged(e, m)),
    })
  }
  const orphans = [], outside = []
  for (const [o, list] of byOrder) if (!seen.has(o)) for (const e of list) (opts.truncated && !present.has(o) ? outside : orphans).push(e)
  return { items, pending: items.filter(i => !i.confs.length), changed: items.filter(i => i.confs.length && i.changed), orphans, outside }
}
/** The live confirmations of each order, as the old file's _whsConfMap built them. */
export function whsConfMap(confs) {
  const m = new Map()
  for (const e of confs || []) { if (!e || e.status === 'void' || !e.whSale) continue; const o = whsConfOrder(e); if (!m.has(o)) m.set(o, []); m.get(o).push(e) }
  return m
}
/** Where one sale stands with Raees, for the warehouse side. conf = {loaded, err, confs}: the old module globals, passed in. @param {ConfState} conf */
export function whsHandStatus(s, conf) {
  const m = whsMoneyIn(s); if (!m) return null
  if (!conf || !conf.loaded || conf.err) return { state: 'unknown', money: m }
  const got = whsConfMap(conf.confs).get(whsOrderOf(s)) || []
  if (!got.length) return { state: 'waiting', money: m }
  const received = got.reduce((t, e) => t + Math.round(Number(e.amount) || 0), 0)
  return { state: 'received', money: m, received, entry: got[0], changed: got.some(e => whsConfChanged(e, m)) }
}

/** The page's summary tiles. @param {ConfState} conf */
export function whsSummary(sales, today, conf) {
  const t = today || whsToday(), m = t.slice(0, 7)
  const r = { todayTotal: 0, todayCount: 0, monthTotal: 0, monthCount: 0, laterTotal: 0, laterCount: 0, laterCustomers: 0, overdueTotal: 0, overdueCount: 0, reviewCount: 0, withMeTotal: 0, withMeCount: 0 }
  const who = new Set()
  const map = whsConfMap(conf && conf.confs)
  const known = !!(conf && conf.loaded && !conf.err)
  for (const s of sales || []) {
    if (!whsLive(s)) continue
    const amt = Number(s.total) || 0
    if (s.date === t) { r.todayTotal += amt; r.todayCount++ }
    if (String(s.date || '').slice(0, 7) === m) { r.monthTotal += amt; r.monthCount++ }
    if (s.terms === 'later' && !whsCollected(s)) { r.laterTotal += amt; r.laterCount++; who.add(s.customerPhone || s.customerName) }
    const mi = whsMoneyIn(s)
    if (mi && known && !(map.get(whsOrderOf(s)) || []).length) { r.withMeTotal += mi.amount; r.withMeCount++ }
    if (whsIsOverdue(s, t)) { r.overdueTotal += amt; r.overdueCount++ }
    if (s.needsReview) r.reviewCount++
  }
  r.laterCustomers = who.size
  return r
}

/** The ledger list: filter chip plus search words (or a phone number). @param {ConfState} conf */
export function whsFilterSales(sales, filter, q, today, conf) {
  const t = today || whsToday()
  const words = String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  const digits = phoneQuery(q)
  return (sales || []).filter(s => {
    if (filter === 'void') { if (s.status !== 'void') return false }
    else if (filter && filter !== 'all') {
      if (!whsLive(s)) return false
      if (filter === 'paid' && s.terms !== 'paid') return false
      if (filter === 'later' && (s.terms !== 'later' || whsCollected(s))) return false
      if (filter === 'collected' && !whsCollected(s)) return false
      if (filter === 'handover') { const h = whsHandStatus(s, conf); if (!h || h.state !== 'waiting') return false }
      if (filter === 'overdue' && !whsIsOverdue(s, t)) return false
      if (filter === 'review' && !s.needsReview) return false
    }
    if (!words.length) return true
    const hay = [s.orderNo, s._id, s.customerName, s.customerPhone, s.note].concat((s.lines || []).map(l => (l.title || '') + ' ' + (l.variant || '') + ' ' + (l.sku || ''))).join(' ').toLowerCase()
    if (words.every(w => hay.indexOf(w) >= 0)) return true
    return !!digits && String(s.customerPhone || '').indexOf(digits) >= 0
  })
}

/** The patch a collection would write, or {error}. Collected in full. ctx = {today, now, u, name}. It writes nothing. */
export function whsCollectPatch(s, f, ctx) {
  f = f || {}; ctx = ctx || {}
  if (!s || !whsLive(s) || s.terms !== 'later') return { error: 'Only a live pay-later bill can be collected.' }
  if (whsCollected(s)) return { error: 'This bill is already marked collected.' }
  const via = WHS_ACCT_OF[f.via] ? f.via : ''
  if (!via) return { error: 'Choose how the customer paid — cash or bank transfer.' }
  const date = String(f.date || '')
  const today = ctx.today || whsToday()
  if (!isDay(date)) return { error: 'Pick the date the customer paid.' }
  if (date > today) return { error: 'The date cannot be in the future.' }
  if (date < (s.date || '')) return { error: 'The customer cannot have paid before the sale (' + fmtDay(s.date) + ').' }
  return { patch: { collectedAt: ctx.now || Date.now(), collectedBy: String(ctx.u || ''), collectedByName: String(ctx.name || ''), collectedVia: via, collectedDate: date } }
}
