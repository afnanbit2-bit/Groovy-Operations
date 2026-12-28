// Hub Today, the orders: plain logic (no React, no DOM, no Firebase, no globals). tests/kit-hub-orders.test.js imports this under node.
// Input = raw documents as the data adapter (js/hub-orders-data.js) hands them over: shopify_orders {id, d}, postex_orders {id, x}, order_holds {key: doc},
// the holidays, the clock and the freshness stamps. Output = the three columns, the headline, the per-person views and the quiet bank-payment line.
//
// SOURCES OF EACH RULE (copied from js/order-lookup.js on purpose, the kit may not read the old app's globals; tests/kit-hub-orders.test.js loads both and
// makes them agree on a table): the due day (olkDueOf, OLK_CUTOFF_MIN, OLK_FIXED_HOLIDAYS), the window (OLK_LATE_DAYS), the order model and the exchange test
// (olkOrderModel isEx), the PostEx stage (olkPostexStage, olkIsUnbooked), the Shopify fulfilment stage (olkShipStage, olkCourierOf), what counts as a live parcel
// (olkParcels), the order stage (olkOrderStage), the exchange rename from a PostEx ref (olkNameFromParcels), the hold key and the hold document (olkHoldKey, olkHoldBuild).
// Tone: targets are "ideal", never deadlines; no blaming words (BLAME_WORDS in hub-today.js is checked against everything this file says); no red state exists.

export const HUB_DAY_MS = 86400000
export const HUB_PKT_MS = 5 * 3600000               // Pakistan time, UTC+5, no daylight saving
export const HUB_CUTOFF_MIN = 14 * 60                // 14:00: at or after = the later due day
export const HUB_WINDOW_DAYS = 45                    // OLK_LATE_DAYS
export const HUB_FIXED_HOLIDAYS = ['2026-12-25', '2027-02-05', '2027-03-23', '2027-05-01', '2027-08-14', '2027-12-25']   // OLK_FIXED_HOLIDAYS
export const HUB_REASONS = ['Waiting stock', 'In production', 'Address or confirmation', 'Other']   // the STORED values (OLK_REASONS); the screen says "Waiting for stock"
export const HUB_REASON_LABEL = { 'Waiting stock': 'Waiting for stock', 'In production': 'In production', 'Address or confirmation': 'Address or confirmation', 'Other': 'Other' }
export const HUB_HOLD_USERS = ['mustafa', 'umair']   // plus the owners: the rule at firestore.rules (order_holds) is isOwner() || isMustafa() || isFulfil() (Umair)
export const HUB_OWNERS = ['afnan', 'ammar']
export const HUB_REFRESH_NOTE = 'Refreshes about every 4 hours'
export const HUB_NO_REASON = 'No reason added yet. Umair or Mustafa can add one.'
export const HUB_LOAD_ERROR = "Order data can't be loaded right now. Tap to retry."
export const HUB_PACKING_NOTE = 'Packing steps arrive when a live packing feed exists.'
export const HUB_UPDATED_UNKNOWN = 'Updated --:--'

const pad = (n) => (n < 10 ? '0' : '') + n
const DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Any stored time -> ms since epoch, or null (olkMs). Naive 'YYYY-MM-DDTHH:mm:ss' and bare dates are Pakistan time; Firestore Timestamps work. */
export function hubMs(v) {
  if (v == null || v === '') return null
  if (typeof v === 'number') return isFinite(v) ? v : null
  if (v instanceof Date) { const t = v.getTime(); return isNaN(t) ? null : t }
  if (typeof v === 'string') {
    const s = v.trim()
    const m = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d))?)?$/.exec(s)
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) - HUB_PKT_MS
    const t = Date.parse(s)
    return isNaN(t) ? null : t
  }
  if (typeof v.toDate === 'function') { try { return hubMs(v.toDate()) } catch { return null } }
  const sec = v.seconds != null ? v.seconds : v._seconds
  if (sec != null && isFinite(sec)) return Number(sec) * 1000
  return null
}

/** The Pakistan wall clock of an instant (olkPkt). */
export function hubPkt(ms) {
  const d = new Date(ms + HUB_PKT_MS)
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate(), h = d.getUTCHours(), mi = d.getUTCMinutes()
  return { y, m, d: day, h, mi, dow: d.getUTCDay(), min: h * 60 + mi, ymd: y + '-' + pad(m) + '-' + pad(day), dayMs: Date.UTC(y, m - 1, day) }
}
const ymdOf = (dayMs) => { const d = new Date(dayMs); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) }
const dayMsOf = (ymd) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(ymd || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null }
const fmtDay = (dayMs) => { const d = new Date(dayMs); return DN[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MN[d.getUTCMonth()] }
/** 'Mon 28 Dec, 15:41 Karachi' for the headline's small date line. */
export const hubDateLabel = (ms) => fmtStamp(ms) + ' Karachi'
/** 'HH:MM' on the Pakistan clock. */
export const hubClock = (ms) => { const p = hubPkt(ms); return pad(p.h) + ':' + pad(p.mi) }
const fmtStamp = (ms) => { const p = hubPkt(ms); return fmtDay(p.dayMs) + ', ' + pad(p.h) + ':' + pad(p.mi) }

function holSet(list) {
  const out = new Set()
  const arr = list instanceof Set ? Array.from(list) : (Array.isArray(list) ? list : [])
  arr.forEach((x) => { const s = typeof x === 'string' ? x : (x && x.date); if (dayMsOf(s) != null) out.add(String(s)) })
  HUB_FIXED_HOLIDAYS.forEach((x) => out.add(x))
  return out
}

/** The ideal handover day of an order placed at `ms` (olkDueOf): Mon-Sat before 14:00 = next working day, at or after 14:00 = the day after; a Sunday counts as
 *  Monday morning; Sundays and holidays are skipped. Returns {ymd, dayMs, label, kind}. */
export function hubDueOf(ms, holidays) {
  const set = holSet(holidays)
  const p = hubPkt(ms)
  let day = p.dayMs, minutes = p.min, kind = minutes < HUB_CUTOFF_MIN ? 'before' : 'after'
  if (p.dow === 0) { day += HUB_DAY_MS; minutes = 0; kind = 'sunday' }
  let n = minutes < HUB_CUTOFF_MIN ? 1 : 2, x = day
  while (n > 0) {
    x += HUB_DAY_MS
    const dow = new Date(x).getUTCDay(), y = ymdOf(x)
    if (dow === 0) continue
    if (set.has(y)) continue
    n--
  }
  return { ymd: ymdOf(x), dayMs: x, label: fmtDay(x), kind }
}

/** The id an order's hold is stored under: the order name without the hash ("48213", "EX224118") (olkHoldKey). */
export const hubHoldKey = (name) => String(name == null ? '' : name).trim().replace(/^#/, '').toUpperCase()
const baseRef = (ref) => String(ref == null ? '' : ref).trim().replace(/_\d{1,2}$/, '')

// ---- parcels and stages (olkPostexStage and friends) ----
const RANK = { 'Not booked': 0, 'Booked': 1, 'Picked up': 2, 'In transit': 3, 'Out for delivery': 4, 'Delivered': 5, 'Returned': 5 }
export function hubPostexStage(x) {
  x = x || {}
  const cat = String(x.statusCategory || '').toLowerCase()
  const st = String(x.status || '').toLowerCase()
  if (cat === 'cancelled') return 'Cancelled'
  if (cat === 'delivered') return 'Delivered'
  if (cat === 'returned') return 'Returned'
  if (cat === 'pending' || /unbooked/.test(st)) return 'Not booked'
  if (/out for delivery/.test(st)) return 'Out for delivery'
  if (/en-?route|warehouse|attempt|under review|transit|arriv|dispatch|transfer|in stock|verif/.test(st)) return 'In transit'
  if (x.orderPickupDate || /pick/.test(st)) {
    if (cat === 'in_transit' && st && !/pick|book/.test(st)) return 'In transit'
    return 'Picked up'
  }
  return x.transactionDate || cat === 'in_transit' ? 'Booked' : 'Not booked'
}
const isUnbooked = (x) => { x = x || {}; return String(x.statusCategory || '').toLowerCase() === 'pending' || /unbooked/i.test(String(x.status || '')) }
function shipStage(word) {
  const s = String(word || '').toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '')
  if (!s) return null
  if (s === 'delivered') return 'Delivered'
  if (s === 'out_for_delivery') return 'Out for delivery'
  if (/return/.test(s)) return 'Returned'
  if (s === 'carrier_picked_up' || s === 'picked_up') return 'Picked up'
  if (s === 'in_transit' || s === 'attempted_delivery' || s === 'ready_for_pickup' || s === 'failure' || s === 'delayed') return 'In transit'
  if (s === 'confirmed' || s === 'label_printed' || s === 'label_purchased') return 'Booked'
  return null
}
const courierOf = (f) => {
  const co = String((f && f.tracking_company) || '').trim()
  if (co) return /bridge/i.test(co) ? 'Bridge' : co
  return /bridgecourier/i.test(String((f && f.tracking_url) || '')) ? 'Bridge' : ''
}
function shopifyParcel(f) {
  f = f || {}
  let best = 'Booked'
  const take = (stage) => { if (!stage || stage === 'Cancelled') return; if (RANK[stage] > RANK[best] || (stage === 'Returned' && best !== 'Returned')) best = stage }
  ;(Array.isArray(f.events) ? f.events : []).forEach((e) => take(shipStage(e && e.status)))
  take(shipStage(f.shipment_status))
  return { source: 'shopify', courier: courierOf(f) || 'Courier', stage: best, bookedMs: hubMs(f.created_at) }
}
/** The live parcels of an order (olkParcels): cancelled and unbooked PostEx documents and cancelled or empty Shopify fulfilments are not parcels. */
export function hubParcels(order, px) {
  const live = []
  const pxCn = new Set()
  ;(px || []).forEach((d) => {
    const x = d.x || {}
    pxCn.add(String(x.trackingNumber || d.id))
    const stage = hubPostexStage(x)
    if (stage === 'Cancelled' || isUnbooked(x)) return
    live.push({ source: 'postex', courier: 'PostEx', stage, bookedMs: hubMs(x.transactionDate) })
  })
  ;((order && order.fulfillments) || []).forEach((f) => {
    if (String(f.status || '').toLowerCase() === 'cancelled') return
    if (f.tracking_number && pxCn.has(String(f.tracking_number))) return
    if (!f.tracking_number && !f.tracking_url && !courierOf(f)) return
    live.push(shopifyParcel(f))
  })
  return live
}
/** The order's own stage (olkOrderStage): the LEAST advanced open parcel; none = Not booked. */
export function hubOrderStage(order, parcels) {
  if (order && order.cancelledMs != null) return 'Cancelled'
  const live = parcels || []
  if (!live.length) return 'Not booked'
  const open = live.filter((p) => p.stage !== 'Delivered' && p.stage !== 'Returned')
  if (!open.length) return live.some((p) => p.stage === 'Returned') ? 'Returned' : 'Delivered'
  let low = open[0].stage
  open.forEach((p) => { if (RANK[p.stage] < RANK[low]) low = p.stage })
  return low
}

/** A shopify_orders document -> the small model (olkOrderModel). */
export function hubOrderModel(id, d) {
  d = d || {}
  const number = d.order_number != null ? String(d.order_number) : ''
  const name = String(d.name || (number ? '#' + number : ''))
  const exOf = String(d.exchange_of || '')
  const isEx = /^ex/i.test(name) || (Array.isArray(d.tags) && d.tags.some((t) => /^exchange_order$/i.test(String(t)))) || !!exOf
  const gw = Array.isArray(d.payment_gateway_names) ? d.payment_gateway_names.map((g) => String(g || '').trim()).filter(Boolean) : null
  return {
    id: String(id), number, name, isEx, hasName: !!d.name,
    createdMs: hubMs(d.created_at), cancelledMs: d.cancelled_at ? hubMs(d.cancelled_at) : null,
    fulfillments: Array.isArray(d.fulfillments) ? d.fulfillments : [],
    courierKnown: Array.isArray(d.fulfillments),
    financial: String(d.financial_status || '').toLowerCase(),
    gateways: gw,                       // null = the document was written before the field existed
    items: Array.isArray(d.lines) ? d.lines.slice(0, 6).map((l) => ({ title: String((l && l.title) || '').slice(0, 80) })) : [],   // only when the synced document carries lines (the real one does not: the sheet reads them)
    confirmed: d.confirmed === false ? false : true,   // HOOK: the sync stores no confirmation field today (verified), so this is true for every real order
  }
}
const nameFromParcels = (o, px) => {
  if (!o.hasName && o.number && (px || []).some((d) => /^ex/i.test(baseRef(d && d.x && d.x.orderRefNumber)))) { o.name = 'EX' + o.number; o.isEx = true }
  return o
}
const parcelsOf = (byRef, o) => {
  const keys = []; [o.name, o.number ? '#' + o.number : '', o.number ? 'EX' + o.number : ''].forEach((k) => { if (k && keys.indexOf(k) < 0) keys.push(k) })
  let out = []; keys.forEach((k) => { out = out.concat(byRef.get(k) || []) })
  return out
}

/** How the order is paid. cod = Pay on delivery, online = Paid online, pending = waiting for a bank payment (a gateway that is not Cash on Delivery and
 *  not yet paid). Rule: financial_status pending/authorized AND a recorded gateway that is not Cash on Delivery = pending. No gateway recorded, or a document written
 *  before the field existed, is treated as COD / ready to ship (the safe way to be wrong: an order is never hidden). */
export function hubPayment(o) {
  const open = o.financial === 'pending' || o.financial === 'authorized'
  if (!open) return 'online'
  const g = o.gateways
  if (!g || !g.length) return 'cod'
  return g.some((x) => /cash\s*on\s*delivery|^cod$/i.test(x)) ? 'cod' : 'pending'
}
export const HUB_PAY_LABEL = { cod: 'Pay on delivery', online: 'Paid online', pending: 'Payment pending' }

const closedFinancial = (f) => f === 'voided' || f === 'refunded'

/** The whole board from raw documents. input = { orders:[{id,d}], postex:[{id,x}], holds:{key:doc}, holidays:[], now:ms, stamps:{orderSyncMs, postexMs} }.
 *  Returns rows (every order that belongs on the page) and the counts that never reach the UI. */
export function hubBoard(input) {
  const now = Number(input && input.now) || Date.now()
  const holds = (input && input.holds) || {}
  const holidays = (input && input.holidays) || []
  const t0 = hubPkt(now)
  const cutoffMs = t0.dayMs - HUB_WINDOW_DAYS * HUB_DAY_MS - HUB_PKT_MS
  const byRef = new Map()
  ;((input && input.postex) || []).forEach((it) => {
    const k = baseRef(it && it.x && it.x.orderRefNumber); if (!k) return
    if (!byRef.has(k)) byRef.set(k, [])
    byRef.get(k).push({ id: it.id, x: it.x })
  })
  const rows = []
  const diag = { gatewayMissing: 0, courierUnknown: 0, windowOrders: 0, excluded: 0 }
  const rank = (r) => (r.due === 'today' ? 0 : r.due === 'past' ? 1 : 2)
  ;((input && input.orders) || []).forEach((it) => {
    const o = hubOrderModel(it.id, it.d)
    if (o.createdMs == null || o.createdMs < cutoffMs) return
    diag.windowOrders++
    if (o.cancelledMs != null || closedFinancial(o.financial)) { diag.excluded++; return }
    const px = parcelsOf(byRef, o)
    nameFromParcels(o, px)
    if (o.isEx) { diag.excluded++; return }
    const parcels = hubParcels(o, px)
    const stage = hubOrderStage(o, parcels)
    if (stage === 'Delivered' || stage === 'Returned' || stage === 'Cancelled') return
    const key = hubHoldKey(o.name)
    const hold = holds[key] || null
    const due = hubDueOf(o.createdMs, holidays)
    const pay = hubPayment(o)
    if (o.gateways == null) diag.gatewayMissing++
    const r = {
      key, id: o.id, name: o.name, items: o.items, number: o.number, createdMs: o.createdMs, pay, payText: HUB_PAY_LABEL[pay], confirmed: o.confirmed,
      due: due.ymd === t0.ymd ? 'today' : due.ymd < t0.ymd ? 'past' : 'none', dueYmd: due.ymd, dueLabel: due.label,
      reason: null, expected: '', note: '', by: '', holdMs: null, col: 'wait', courier: '', ship: '', bookedMs: null, stage,
    }
    if (stage !== 'Not booked') {
      r.col = 'courier'
      const open = parcels.filter((p) => p.stage !== 'Delivered' && p.stage !== 'Returned')
      const p = open.slice().sort((a, b) => RANK[a.stage] - RANK[b.stage])[0] || parcels[0]
      r.courier = p.courier; r.ship = p.stage; r.bookedMs = p.bookedMs
      r.due = 'none'
    } else {
      if (!o.courierKnown) diag.courierUnknown++
      if (hold) {
        r.col = 'hold'
        r.reason = HUB_REASONS.indexOf(hold.reason) > -1 ? hold.reason : (hold.reason ? 'Other' : '')
        r.expected = String(hold.expectedDate || ''); r.note = String(hold.note || ''); r.by = String(hold.setBy || ''); r.holdMs = hubMs(hold.setAt)
      } else if (pay === 'pending') r.col = 'bank'
    }
    rows.push(r)
  })
  rows.sort((a, b) => rank(a) - rank(b) || a.createdMs - b.createdMs || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  return { rows, diag, now, stamps: (input && input.stamps) || {}, todayYmd: t0.ymd }
}

/** Does the order wait on a customer (an address-or-confirmation hold, or no confirmation)? Orders already with the courier never do. */
export const hubNeedsCustomer = (r) => r.col !== 'courier' && r.col !== 'bank' && (r.reason === 'Address or confirmation' || r.confirmed === false)
const outToday = (r) => (r.col === 'wait' || r.col === 'hold') && r.due === 'today'

/** 'Updated 12:20' for a stamp in ms; 'Updated --:--' until it is known. */
export const hubUpdated = (ms) => (ms == null || !isFinite(ms) ? HUB_UPDATED_UNKNOWN : 'Updated ' + hubClock(ms))
/** The courier column is only as fresh as the older of the two syncs. */
export function hubStampMs(stamps, which) {
  const s = stamps || {}
  const a = s.orderSyncMs == null ? null : Number(s.orderSyncMs), b = s.postexMs == null ? null : Number(s.postexMs)
  if (which === 'courier') return a != null && b != null ? Math.min(a, b) : null   // not known until BOTH are known
  return a
}

const n = (x, one, many) => x + ' ' + (x === 1 ? one : many)

export const HUB_VIEWS = ['all', 'sami', 'umair']
export const HUB_VIEW_LABEL = { all: 'Everything', sami: 'Sami', umair: 'Umair' }
/** The view a person opens on: owners and everybody else see Everything (only owners get the switch), Sami (csr_lead) and Umair (fulfilment) their own. */
export function hubDefaultView(me, role) {
  const u = String(me || '').toLowerCase()
  if (HUB_OWNERS.indexOf(u) > -1) return 'all'
  if (role === 'csr_lead' || u === 'sami') return 'sami'
  if (u === 'umair' || role === 'fulfillment' || role === 'fulfilment') return 'umair'
  return 'all'
}
export const hubCanSwitch = (me) => HUB_OWNERS.indexOf(String(me || '').toLowerCase()) > -1
/** May this person add or change a hold reason? Owners, Mustafa, Umair; never the read-only (QA) login. */
export const hubCanHold = (me, readOnly) => !readOnly && (HUB_OWNERS.indexOf(String(me || '').toLowerCase()) > -1 || HUB_HOLD_USERS.indexOf(String(me || '').toLowerCase()) > -1)

/** The page for one view. board = hubBoard(...). Returns { view, h1, h2, cols:[{k,title,sub,count,updated,rows}], restNote, bank:{n,rows,text}, flow:[...] }. */
export function hubToday(board, view) {
  const rows = board.rows
  const st = board.stamps
  const v = HUB_VIEWS.indexOf(view) > -1 ? view : 'all'
  const wait = rows.filter((r) => r.col === 'wait'), hold = rows.filter((r) => r.col === 'hold'), courier = rows.filter((r) => r.col === 'courier'), bank = rows.filter((r) => r.col === 'bank')
  const due = rows.filter(outToday)
  const cust = rows.filter(hubNeedsCustomer)
  const custToday = cust.filter((r) => r.due === 'today')
  const ordersUpd = hubUpdated(hubStampMs(st, 'orders')), courierUpd = hubUpdated(hubStampMs(st, 'courier'))
  let h1, h2, cols, restNote = ''
  if (v === 'sami') {
    h1 = cust.length ? n(cust.length, 'order is', 'orders are') + ' waiting on a customer.' : 'Nothing is waiting on a customer.'
    h2 = !cust.length ? 'Nice.' : custToday.length ? `${custToday.length} of them ${custToday.length === 1 ? 'is' : 'are'} due today.` : 'None of them are due today.'
    cols = [{ k: 'cust', title: 'Waiting on a customer', sub: 'Address, confirmation', count: cust.length, updated: ordersUpd, rows: cust }]
    const rest = rows.filter((r) => !hubNeedsCustomer(r))
    const restWait = wait.filter((r) => !hubNeedsCustomer(r)).length, restHold = hold.filter((r) => !hubNeedsCustomer(r)).length
    restNote = `The other ${rest.length} orders: ${restWait} waiting to go out, ${restHold} on hold for stock or production, ${courier.length} with the courier. Umair has these.`
  } else if (v === 'umair') {
    const leave = due.filter((r) => !hubNeedsCustomer(r))
    const wc = due.length - leave.length
    h1 = leave.length ? n(leave.length, 'order has', 'orders have') + ' to leave today.' : 'Nothing has to leave today.'
    h2 = !leave.length && !wc ? 'Nice.' : wc ? `${n(wc, 'more is', 'more are')} due today but waiting on a customer.` : 'None are waiting on a customer.'
    cols = [
      { k: 'wait', title: 'Has to leave', sub: 'Due today first', count: wait.filter((r) => !hubNeedsCustomer(r)).length, updated: ordersUpd, rows: wait.filter((r) => !hubNeedsCustomer(r)) },
      { k: 'hold', title: 'On hold', sub: 'Stock or production', count: hold.filter((r) => !hubNeedsCustomer(r)).length, updated: ordersUpd, rows: hold.filter((r) => !hubNeedsCustomer(r)) },
      { k: 'courier', title: 'With the courier', sub: '', count: courier.length, updated: courierUpd, rows: courier },
    ]
  } else {
    h1 = due.length ? n(due.length, 'order', 'orders') + ' due today, not yet out.' : 'Nothing due today is waiting.'
    h2 = !due.length ? 'Nice.' : custToday.length ? `${custToday.length} ${custToday.length === 1 ? 'is' : 'are'} waiting on a customer.` : 'None are waiting on a customer.'
    cols = [
      { k: 'wait', title: 'Waiting to go out', sub: '', count: wait.length, updated: ordersUpd, rows: wait },
      { k: 'hold', title: 'On hold', sub: '', count: hold.length, updated: ordersUpd, rows: hold },
      { k: 'courier', title: 'With the courier', sub: '', count: courier.length, updated: courierUpd, rows: courier },
    ]
  }
  return { view: v, h1, h2, cols, restNote, bank: { n: bank.length, rows: bank, text: bank.length ? n(bank.length, 'order is', 'orders are') + ' waiting for a bank payment' : '' }, total: rows.length }
}

/** What an order's sheet says in plain words. */
export function hubDueLine(r) {
  if (r.col === 'courier') return 'Handed over'
  if (r.col === 'bank') return `Ideal handover ${r.dueLabel}, once the payment is in`
  if (r.due === 'today') return 'Due today (ideal handover is today)'
  if (r.due === 'past') return `Past ideal time (ideal handover was ${r.dueLabel})`
  return `Ideal handover ${r.dueLabel}`
}
export const hubShipLine = (r) => (r.col === 'courier' ? `${r.courier} · ${r.ship}${r.bookedMs != null ? ', booked ' + fmtStamp(r.bookedMs) : ''}` : 'Not booked with a courier yet')
export const hubHoldLine = (r) => {
  const bits = []
  if (r.expected) { const t = dayMsOf(r.expected); bits.push('expected ' + (t == null ? r.expected : fmtDay(t))) }
  if (r.note) bits.push(r.note)
  return bits.join(', ')
}

/** The hold document exactly as js/order-lookup.js olkHoldBuild writes it (order_holds/{key}: order, reason, expectedDate, note, setBy, setAt).
 *  orderName "#48190", reason one of HUB_REASONS (the stored value). Returns {ok, id, doc} or {ok:false, error}. */
export function hubHoldBuild(orderName, reason, expected, note, by, now) {
  const s = String(orderName == null ? '' : orderName).trim().replace(/^#/, '').replace(/\s+/g, '')
  const m = /^(\d{1,10})(?:_\d{1,2})?$/.exec(s), e = /^ex(\d{1,10})(?:_\d{1,2})?$/i.exec(s)
  if (!m && !e) return { ok: false, error: 'Enter an order number like 48213 or EX224118.' }
  if (HUB_REASONS.indexOf(reason) < 0) return { ok: false, error: 'Pick a reason from the list.' }
  const ex = String(expected || '').trim()
  if (ex) { const t = dayMsOf(ex); if (t == null || ymdOf(t) !== ex) return { ok: false, error: 'Expected date must be a real date.' } }
  const nt = String(note || '').trim()
  if (nt.length > 200) return { ok: false, error: 'Keep the note under 200 characters.' }
  const id = hubHoldKey(m ? '#' + m[1] : 'EX' + e[1])
  return { ok: true, id, doc: { order: id, reason, expectedDate: ex, note: nt, setBy: String(by || '').slice(0, 60), setAt: now } }
}

/** The garment of a line item for its tile: from the product title, else generic. */
export function hubGarment(title) {
  const t = String(title || '').toLowerCase()
  const kind = /hood/.test(t) ? 'hoodie' : /cargo|trouser|pant|jean|denim/.test(t) ? 'cargo' : /jacket|coat|puffer|bomber/.test(t) ? 'jacket' : /tee|t-shirt|tshirt|shirt|polo/.test(t) ? 'tee' : 'generic'
  const tone = /navy|blue/.test(t) ? 'navy' : /olive|green/.test(t) ? 'olive' : /grey|gray/.test(t) ? 'grey' : /white|cream|ivory/.test(t) ? 'white' : 'black'
  return { kind, tone }
}
