// Hub Today, the orders: plain logic (no React, no DOM, no Firebase, no globals). tests/kit-hub-orders.test.js imports this under node.
// Input = raw documents as the data adapter (js/hub-orders-data.js) hands them over: shopify_orders {id, d}, postex_orders {id, x}, order_holds {key: doc},
// the holidays, the clock and the freshness stamps. Output = the three columns, the headline, the per-person views and the quiet bank-payment line.
//
// SOURCES OF EACH RULE (copied from js/order-lookup.js on purpose, the kit may not read the old app's globals; tests/kit-hub-orders.test.js loads both and
// makes them agree on a table): the due day (olkDueOf, OLK_CUTOFF_MIN, OLK_FIXED_HOLIDAYS), the order model and the exchange test
// (olkOrderModel isEx), the PostEx stage (olkPostexStage, olkIsUnbooked), the Shopify fulfilment stage (olkShipStage, olkCourierOf), what counts as a live parcel
// (olkParcels), the order stage (olkOrderStage), the exchange rename from a PostEx ref (olkNameFromParcels), the hold key and the hold document (olkHoldKey, olkHoldBuild).
// Tone: targets are "ideal", never deadlines; no blaming words (BLAME_WORDS in hub-today.js is checked against everything this file says); no red state exists.

export const HUB_DAY_MS = 86400000
export const HUB_PKT_MS = 5 * 3600000               // Pakistan time, UTC+5, no daylight saving
export const HUB_CUTOFF_MIN = 14 * 60                // 14:00: at or after = the later due day
export const HUB_SETTING = ['settings', 'hub_today']   // { from: 'YYYY-MM-DD' }: the board starts at orders placed on this day. Missing or not a real past date = hubFromDay's default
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

/** The first day the board looks at ('YYYY-MM-DD'): the owners' setting when it is a real day up to today, else the 1st of the previous month (Pakistan clock). */
export function hubFromDay(setting, now) {
  const t = hubPkt(Number(now) || Date.now())
  const s = String(setting || ''), ms = dayMsOf(s)
  if (ms != null && ymdOf(ms) === s && ms <= t.dayMs) return s
  return ymdOf(Date.UTC(t.y, t.m - 2, 1))
}
const fromMs = (setting, now) => dayMsOf(hubFromDay(setting, now)) - HUB_PKT_MS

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
  const courier = courierOf(f) || 'Courier'
  return { source: 'shopify', courier, stage: best, bookedMs: hubMs(f.created_at), untracked: courier === 'Bridge' }   // Bridge: Shopify's word is all we have, and it does not follow the parcel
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
    main: hubMainItem(d.main_item),     // Hub Today: the first line item (kind, tone, title), null for a document written before the field existed
    lineCount: Math.max(0, Number(d.line_item_count) || 0) || (d.main_item ? 1 : 0),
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

const shownRank = (p) => (p.untracked ? RANK.Booked + 0.5 : RANK[p.stage])   // an untracked parcel is never taken as further along than Booked

/** The whole board from raw documents. input = { orders:[{id,d}], postex:[{id,x}], holds:{key:doc}, holidays:[], now:ms, stamps:{orderSyncMs, postexMs},
 *  from:'YYYY-MM-DD' (the setting), older:{n, atLeast} }. Returns rows (every order that belongs on the page) and the counts that never reach the UI. */
export function hubBoard(input) {
  const now = Number(input && input.now) || Date.now()
  const holds = (input && input.holds) || {}
  const holidays = (input && input.holidays) || []
  const t0 = hubPkt(now)
  const cutoffMs = fromMs(input && input.from, now)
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
      key, id: o.id, name: o.name, items: o.items, main: o.main, lineCount: o.lineCount, number: o.number, createdMs: o.createdMs, pay, payText: HUB_PAY_LABEL[pay], confirmed: o.confirmed,
      due: due.ymd === t0.ymd ? 'today' : due.ymd < t0.ymd ? 'past' : 'none', dueYmd: due.ymd, dueLabel: due.label,
      reason: null, expected: '', note: '', by: '', holdMs: null, col: 'wait', courier: '', ship: '', bookedMs: null, stage, tracked: true, moving: false,
    }
    if (stage !== 'Not booked') {
      r.col = 'courier'
      const open = parcels.filter((p) => p.stage !== 'Delivered' && p.stage !== 'Returned')
      const p = open.slice().sort((a, b) => shownRank(a) - shownRank(b))[0] || parcels[0]
      r.courier = p.courier; r.ship = p.untracked ? '' : p.stage; r.bookedMs = p.bookedMs; r.tracked = !p.untracked
      r.moving = r.tracked && p.stage !== 'Booked'   // the courier HAS it: picked up or later. Booked only means a label exists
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
  return { rows, diag, now, stamps: (input && input.stamps) || {}, todayYmd: t0.ymd, older: (input && input.older) || null }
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

/** The page for one view. board = hubBoard(...). Returns { view, h1, h2 ('' = no second line), cols:[{k,title,sub,count,updated,rows,more?:{title,count,rows},groups?:[{title,count,rows}]}], restNote, bank:{n,rows,text}, flow:[...] }. */
export function hubToday(board, view) {
  const rows = board.rows
  const st = board.stamps
  const v = HUB_VIEWS.indexOf(view) > -1 ? view : 'all'
  const wait = rows.filter((r) => r.col === 'wait'), hold = rows.filter((r) => r.col === 'hold'), moving = rows.filter((r) => r.moving), booked = rows.filter((r) => r.col === 'courier' && r.tracked && !r.moving), untracked = rows.filter((r) => r.col === 'courier' && !r.tracked), bank = rows.filter((r) => r.col === 'bank')
  const due = rows.filter(outToday)
  const cust = rows.filter(hubNeedsCustomer)
  const custToday = cust.filter((r) => r.due === 'today')
  const ordersUpd = hubUpdated(hubStampMs(st, 'orders')), courierUpd = hubUpdated(hubStampMs(st, 'courier'))
  // Only parcels the courier has are counted as "With the courier". Booked ones and Bridge (which nobody tracks for us) sit in their own groups under it.
  const courierCol = {
    k: 'courier', title: 'With the courier', sub: '', count: moving.length, updated: courierUpd, rows: moving,
    groups: [{ title: 'Booked, not picked up yet', count: booked.length, rows: booked }, { title: 'Bridge, status not tracked here', count: untracked.length, rows: untracked }].filter((g) => g.count),
  }
  let h1, h2, cols, restNote = ''
  if (v === 'sami') {
    // The tab count and the headline's first line are the same number: every order waiting on a customer.
    h1 = cust.length ? n(cust.length, 'order is', 'orders are') + ' waiting on a customer.' : 'Nothing is waiting on a customer.'
    h2 = !cust.length ? 'Nice.' : custToday.length ? `${custToday.length} of them ${custToday.length === 1 ? 'is' : 'are'} due today.` : ''
    cols = [{ k: 'cust', title: 'Waiting on a customer', sub: 'Address, confirmation', count: cust.length, updated: ordersUpd, rows: cust }]
    const rest = rows.filter((r) => !hubNeedsCustomer(r))
    const restWait = wait.filter((r) => !hubNeedsCustomer(r)).length, restHold = hold.filter((r) => !hubNeedsCustomer(r)).length
    restNote = `The other ${rest.length} orders: ${restWait} waiting to go out, ${restHold} on hold for stock or production, ${booked.length ? booked.length + ' booked but not picked up yet, ' : ''}${untracked.length ? untracked.length + ' with Bridge (status not tracked here), ' : ''}${moving.length} with the courier. Umair has these.`
  } else if (v === 'umair') {
    // "Has to leave" = Waiting-to-go-out orders whose ideal handover is today and that are not waiting on a customer. The headline's first line and the tab count are
    // that SAME number. The rest of the unbooked list stays inside the column as a second group, "Not due today", with its own count.
    const waitFree = wait.filter((r) => !hubNeedsCustomer(r))
    const leave = waitFree.filter((r) => r.due === 'today')
    const notToday = waitFree.filter((r) => r.due !== 'today')
    const wc = due.filter(hubNeedsCustomer).length
    h1 = leave.length ? n(leave.length, 'order has', 'orders have') + ' to leave today.' : 'Nothing has to leave today.'
    h2 = !leave.length && !wc ? 'Nice.' : wc ? `${n(wc, 'more is', 'more are')} due today but waiting on a customer.` : ''
    cols = [
      { k: 'wait', title: 'Has to leave', sub: 'Due today first', count: leave.length, updated: ordersUpd, rows: leave, more: { title: 'Not due today', count: notToday.length, rows: notToday } },
      { k: 'hold', title: 'On hold', sub: 'Stock or production', count: hold.filter((r) => !hubNeedsCustomer(r)).length, updated: ordersUpd, rows: hold.filter((r) => !hubNeedsCustomer(r)) },
      courierCol,
    ]
  } else {
    h1 = due.length ? n(due.length, 'order', 'orders') + ' due today, not booked yet.' : 'Nothing due today is waiting to be booked.'
    h2 = !due.length ? 'Nice.' : custToday.length ? `${custToday.length} ${custToday.length === 1 ? 'is' : 'are'} waiting on a customer.` : ''
    cols = [
      { k: 'wait', title: 'Waiting to go out', sub: '', count: wait.length, updated: ordersUpd, rows: wait },
      { k: 'hold', title: 'On hold', sub: '', count: hold.length, updated: ordersUpd, rows: hold },
      courierCol,
    ]
  }
  return { view: v, h1, h2, cols, restNote, bank: { n: bank.length, rows: bank, text: bank.length ? n(bank.length, 'order is', 'orders are') + ' waiting for a bank payment' : '' }, olderText: hubOlderText(board.older), total: rows.length }
}

/** The quiet line for open orders placed before the board's first day; '' when there are none. */
export function hubOlderText(older) {
  const k = Number(older && older.n) || 0
  if (k <= 0) return ''
  return `${older.atLeast ? 'At least ' : ''}${n(k, 'older order is', 'older orders are')} still open in Shopify. ${k === 1 && !older.atLeast ? 'It is' : 'They are'} not in these columns.`
}

/** What an order's sheet says in plain words. */
export function hubDueLine(r) {
  if (r.col === 'courier') return !r.tracked ? 'Booked with Bridge. Its status is not tracked here.' : r.moving ? 'Handed over' : 'Booked, waiting for the courier to collect it'
  if (r.col === 'bank') return `Ideal handover ${r.dueLabel}, once the payment is in`
  if (r.due === 'today') return 'Due today (ideal handover is today)'
  if (r.due === 'past') return `Past ideal time (ideal handover was ${r.dueLabel})`
  return `Ideal handover ${r.dueLabel}`
}
/** The courier and the stage in a few words. Booked never reads as gone, and Bridge never gets a stage we do not know. */
export const hubShipShort = (r) => (!r.tracked ? `${r.courier}, status not tracked here` : `${r.courier} · ${r.moving ? r.ship : 'Booked, not picked up yet'}`)
export const hubShipLine = (r) => (r.col === 'courier' ? hubShipShort(r) + (r.bookedMs != null ? `, booked ${fmtStamp(r.bookedMs)}` : '') : 'Not booked with a courier yet')
/** 'expected Tue 29 Dec' for a hold with a date, else ''. */
export const hubExpected = (r) => { if (!r.expected) return ''; const t = dayMsOf(r.expected); return 'expected ' + (t == null ? r.expected : fmtDay(t)) }
export const hubHoldLine = (r) => {
  const bits = []
  if (r.expected) bits.push(hubExpected(r))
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

/** The garment KIND of a product, for the tile: the product type is looked at first, then the title; case-insensitive; anything unknown is 'generic' (the folded-garment tile). */
const HUB_KIND_RULES = [['hoodie', /hood|sweatshirt/], ['cargo', /cargo|trouser|pant|jean|denim|jogger/], ['jacket', /jacket|coat|puffer|bomber|outerwear/], ['tee', /\btees?\b|t-shirt|tshirt|shirt|polo/]]
const hubKindOfText = (text) => { const t = String(text || '').toLowerCase(); for (const [k, re] of HUB_KIND_RULES) if (re.test(t)) return k; return null }
export function hubGarmentKind(productType, title) { return hubKindOfText(productType) || hubKindOfText(title) || 'generic' }
/** One byte per kind for the summary record. */
export const HUB_KIND_CODE = { hoodie: 'h', cargo: 'c', jacket: 'j', tee: 't', generic: 'g' }
export const hubKindFromCode = (c) => { for (const k in HUB_KIND_CODE) if (HUB_KIND_CODE[k] === c) return k; return 'generic' }

/** The garment of a line item for its tile: from the product type, then the product title, else generic. */
export function hubGarment(title, productType) {
  const t = String(title || '').toLowerCase()
  const kind = hubGarmentKind(productType, title)
  const tone = /navy|blue/.test(t) ? 'navy' : /olive|green/.test(t) ? 'olive' : /grey|gray/.test(t) ? 'grey' : /white|cream|ivory/.test(t) ? 'white' : 'black'
  return { kind, tone }
}

/** The main item of a synced order document -> { kind, tone, title } for the card tile, or null when the document has none (it shows the generic tile).
 *  Reads the full form {title, product_type, qty} (shopify_orders) and the compact form {k, t} (the summary record). */
export function hubMainItem(m) {
  if (!m || typeof m !== 'object') return null
  const title = String(m.title != null ? m.title : m.t || '').slice(0, 80)
  const g = m.k ? { kind: hubKindFromCode(m.k), tone: hubGarment(title).tone } : hubGarment(title, m.product_type)
  return { kind: g.kind, tone: g.tone, title }
}
/** The compact form kept in the summary record: one-byte kind code + the title cut to 40 characters. */
export const hubMainItemCompact = (m) => { const mi = hubMainItem(m); return mi ? { k: HUB_KIND_CODE[mi.kind], t: mi.title.slice(0, 40) } : null }

// ---- the summary record: order_lookup_summary/today (written by the sync, read by Today with ONE read) ----
// The sync (netlify/lib/hub-summary.js) and the screen share THIS file: netlify/lib/hub-orders-core.js is generated from it (scripts/gen-hub-orders-core.mjs, a test fails when
// it is stale), so the summary is built by hubBoard itself and read back through hubBoard. The document holds the board's raw INPUT for the open orders only, in the same
// {id, d} / {id, x} shape the board already takes, with every field the board does not use left out. No customer field exists in it.
export const HUB_SUMMARY_COLLECTION = 'order_lookup_summary'
export const HUB_SUMMARY_DOC = 'today'
export const HUB_SUMMARY_VERSION = 1
export const HUB_SUMMARY_STALE_MS = 12 * 3600000            // older than this: Today says so calmly and still shows the last update
export const HUB_SUMMARY_MAX_BYTES = 700000                 // Firestore's limit is 1 MiB (1,048,576); above this the courier column is trimmed, oldest first
export const HUB_OVERLAY_LIMIT = 100                        // holds newer than the summary that the screen reads live
export const HUB_SUMMARY_MISSING = 'Order data is out of date. No update has been saved yet.'
export const hubSummaryStaleText = (generatedMs) => 'Order data is out of date. Showing the last update from ' + hubClock(generatedMs) + '.'

/** Firestore's documented stored size of a value (field name = bytes + 1, string = bytes + 1, number 8, boolean/null 1, map/array = sum of its parts). Used to keep the summary under the cap. */
export function hubBytes(v) {
  if (v == null) return 1
  if (typeof v === 'string') return new TextEncoder().encode(v).length + 1
  if (typeof v === 'number') return 8
  if (typeof v === 'boolean') return 1
  if (Array.isArray(v)) return v.reduce((a, x) => a + hubBytes(x), 0)
  return Object.keys(v).reduce((a, k) => a + (v[k] === undefined ? 0 : new TextEncoder().encode(k).length + 1 + hubBytes(v[k])), 0)
}

const slimFulfilment = (f) => {
  f = f || {}
  const seen = new Set(), ev = []
  ;(Array.isArray(f.events) ? f.events : []).forEach((e) => { const st = String((e && e.status) || ''); if (st && !seen.has(st)) { seen.add(st); ev.push({ status: st }) } })
  const url = String(f.tracking_url || '')
  const out = { status: String(f.status || ''), shipment_status: String(f.shipment_status || ''), tracking_company: String(f.tracking_company || ''), tracking_number: String(f.tracking_number || '') }
  if (url) out.tracking_url = /bridgecourier/i.test(url) ? 'bridgecourier' : 'link'   // the board only asks "is there a link" and "is it Bridge": the address itself is not kept
  const ms = hubMs(f.created_at); if (ms != null) out.created_at = ms
  if (ev.length) out.events = ev
  return out
}
const slimPostex = (x) => {
  x = x || {}
  const out = {}
  ;['orderRefNumber', 'statusCategory', 'status', 'trackingNumber'].forEach((k) => { if (x[k] != null && x[k] !== '') out[k] = String(x[k]) })
  ;['transactionDate', 'orderPickupDate'].forEach((k) => { if (x[k] == null || x[k] === '') return; const ms = hubMs(x[k]); out[k] = ms != null ? ms : String(x[k]) })   // an unreadable but present date stays "present": the stage rule only asks whether it exists
  return out
}

/** Cheap pre-filter for the sync: could this shopify_orders document be a row of the board? False for orders before the board's first day, cancelled, voided or refunded, and the exchanges that
 *  say so themselves (name, tag, exchange_of). A nameless exchange is only known from its parcel: hubBoard drops it later. Saves PostEx look-ups. */
export function hubMayBeOpen(id, d, now, from) {
  const o = hubOrderModel(id, d)
  const cutoffMs = fromMs(from, now)
  return o.createdMs != null && o.createdMs >= cutoffMs && o.cancelledMs == null && !closedFinancial(o.financial) && !o.isEx
}
/** The PostEx references an order can carry (#N, EXN and the split parcels _1, _2): the sync asks for exactly these. */
export function hubPostexRefs(name, number) {
  const out = []
  const add = (b) => { if (b && out.indexOf(b) < 0) { out.push(b); out.push(b + '_1'); out.push(b + '_2') } }
  add(number ? '#' + number : '')
  add(number ? 'EX' + number : '')
  add(name)
  return out
}

/** Builds the summary document from the board's raw input (same shape as hubBoard). Returns { doc, bytes, trimmed, board }. doc = { version, generatedAt, orders:[{id,d}], postex:[{id,x}],
 *  holds:{key:doc}, holidays:[], stamps:{orderSyncMs, postexMs}, counts:{open, trimmed} }. Only orders that hubBoard puts on a column are kept (delivered, returned, cancelled, refunded,
 *  voided, exchanges and orders older than the window are not), so reading the summary through hubBoard gives the same rows. */
export function hubSummaryBuild(input, opts) {
  const o = opts || {}
  const board = hubBoard(input)
  const rawById = new Map(); ;((input && input.orders) || []).forEach((it) => rawById.set(String(it.id), it.d || {}))
  const pxByRef = new Map()
  ;((input && input.postex) || []).forEach((it) => { const k = baseRef(it && it.x && it.x.orderRefNumber); if (!k) return; if (!pxByRef.has(k)) pxByRef.set(k, []); pxByRef.get(k).push(it) })
  const maxBytes = o.maxBytes || HUB_SUMMARY_MAX_BYTES
  let kept = board.rows.slice()
  const pack = (rows) => {
    const orders = [], postex = [], holds = {}, seenPx = new Set()
    rows.forEach((r) => {
      const d = rawById.get(String(r.id)) || {}
      const od = { order_number: Number(r.number) || r.number, name: r.name, created_at: r.createdMs, financial_status: String(d.financial_status || '') }
      if (Array.isArray(d.payment_gateway_names)) od.payment_gateway_names = d.payment_gateway_names.map((g) => String(g || '').trim()).filter(Boolean).slice(0, 5)
      if (Array.isArray(d.fulfillments)) od.fulfillments = d.fulfillments.map(slimFulfilment)
      const mc = hubMainItemCompact(d.main_item); if (mc) od.main_item = mc   // compact: kind code + title cut to 40
      if (Number(d.line_item_count) > 1) od.line_item_count = Math.min(99, Number(d.line_item_count))
      if (d.confirmed === false) od.confirmed = false
      orders.push({ id: String(r.id), d: od })
      ;[r.name, r.number ? '#' + r.number : '', r.number ? 'EX' + r.number : ''].forEach((k) => { if (!k) return; (pxByRef.get(k) || []).forEach((it) => { if (!seenPx.has(it.id)) { seenPx.add(it.id); postex.push({ id: String(it.id), x: slimPostex(it.x) }) } }) })
      const h = (input && input.holds && input.holds[r.key]) || null
      if (h) holds[r.key] = { order: String(h.order || r.key), reason: String(h.reason || ''), expectedDate: String(h.expectedDate || ''), note: String(h.note || ''), setBy: String(h.setBy || ''), setAt: hubMs(h.setAt) || 0 }
    })
    return { orders, postex, holds }
  }
  const stampsIn = (input && input.stamps) || {}
  const build = (rows, trimmed) => {
    const p = pack(rows)
    return {
      version: HUB_SUMMARY_VERSION, generatedAt: board.now, orders: p.orders, postex: p.postex, holds: p.holds,
      holidays: ((input && input.holidays) || []).map((x) => (typeof x === 'string' ? x : x && x.date)).filter((x) => typeof x === 'string').slice(0, 80),
      stamps: { orderSyncMs: stampsIn.orderSyncMs == null ? null : Number(stampsIn.orderSyncMs), postexMs: stampsIn.postexMs == null ? null : Number(stampsIn.postexMs) },
      counts: { open: rows.length, trimmed },
      from: hubFromDay(input && input.from, board.now), older: (input && input.older) || null,
    }
  }
  let doc = build(kept, 0), bytes = hubBytes(doc)
  let trimmed = 0
  if (bytes > maxBytes) {
    const courierOldest = kept.filter((r) => r.col === 'courier').sort((a, b) => a.createdMs - b.createdMs)
    const drop = new Set()
    const per = bytes / Math.max(1, kept.length)
    let need = Math.ceil((bytes - maxBytes) / per) + 1
    for (const r of courierOldest) { if (need <= 0) break; drop.add(r.key); need-- }
    for (;;) {
      kept = board.rows.filter((r) => !drop.has(r.key)); trimmed = drop.size
      doc = build(kept, trimmed); bytes = hubBytes(doc)
      if (bytes <= maxBytes || drop.size >= courierOldest.length) break
      for (const r of courierOldest) { if (!drop.has(r.key)) { drop.add(r.key); break } }
    }
  }
  return { doc, bytes, trimmed, board }
}

/** The summary document + the live overlay of newer holds -> the data the screen gives hubBoard. sum = the stored document or null (missing), overlay = { key: hold doc } of holds saved
 *  after the summary was generated (js/hub-orders-data.js reads at most HUB_OVERLAY_LIMIT of them), now = the clock. Adds `notice` (calm text) when the summary is missing or older than 12 hours. */
export function hubSummaryToData(sum, overlay, now) {
  const t = Number(now) || Date.now()
  if (!sum || sum.version !== HUB_SUMMARY_VERSION || !Array.isArray(sum.orders)) return { orders: [], postex: [], holds: {}, holidays: [], stamps: { orderSyncMs: null, postexMs: null }, now: t, notice: HUB_SUMMARY_MISSING, generatedAt: null }
  const gen = hubMs(sum.generatedAt)
  const holds = Object.assign({}, sum.holds || {})
  Object.keys(overlay || {}).forEach((k) => { const h = overlay[k]; const cur = holds[k]; if (!cur || (hubMs(h && h.setAt) || 0) >= (hubMs(cur.setAt) || 0)) holds[k] = h })
  const stale = gen == null || t - gen > HUB_SUMMARY_STALE_MS
  return {
    orders: sum.orders, postex: (sum.postex || []).map((p) => ({ id: p.id, x: p.x })), holds, holidays: Array.isArray(sum.holidays) ? sum.holidays : [],
    stamps: { orderSyncMs: sum.stamps && sum.stamps.orderSyncMs != null ? Number(sum.stamps.orderSyncMs) : null, postexMs: sum.stamps && sum.stamps.postexMs != null ? Number(sum.stamps.postexMs) : null },
    now: t, generatedAt: gen, notice: stale ? (gen == null ? HUB_SUMMARY_MISSING : hubSummaryStaleText(gen)) : '',
    trimmed: sum.counts && sum.counts.trimmed ? Number(sum.counts.trimmed) : 0,
    from: sum.from, older: sum.older || null,
  }
}
