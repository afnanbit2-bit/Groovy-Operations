/* order-lookup (Dec 2026): the Support order lookup. READ ONLY for support.
 * Three tabs: Order lookup, Late orders, Hold reasons. Docs: docs/claude/support-lookup.md.
 *
 * Global prefix: olk / OLK_ / .olk- (unique in the repo; classic script, one shared scope).
 *
 * PART 1 is pure: no DOM, no Firestore, no clock unless it is passed in, so tests/order-lookup.test.js runs it in node.
 * PART 2 reads Firestore (the bridged window.getDocs etc.) and draws the page. PART 3 is the audience / flag.
 *
 * Rules this file holds (settled with the owner):
 *   - Due date: PKT (UTC+5, no DST). Placed Mon-Sat before 14:00 = next working day; at or after 14:00 = the working day
 *     after that. A Sunday order counts as Monday morning. Working days skip Sundays and holidays.
 *   - "Fulfilled" in Shopify NEVER means picked up. The stage comes from courier data only (postex_orders, or the Shopify
 *     fulfilment's shipment status / events for Bridge). No live parcel = Not booked.
 *   - No customer name, phone or address is read or shown: none is stored in the source collections.
 *   - The only write is order_holds (owners, Mustafa, Umair), and only when the flag is on.
 */

/* ======================================================================================================================
   PART 1: pure logic
   ====================================================================================================================== */
const OLK_DAY_MS = 86400000;
const OLK_PKT_MS = 5 * 3600000;                 // Pakistan Standard Time, UTC+5, no daylight saving
const OLK_CUTOFF_MIN = 14 * 60;                 // 14:00: at or after = the later due date
const OLK_DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const OLK_MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* Fallback holiday list: used together with the live list HRM mirrors to hrm_policy_public/leave (leaveHolidays), so a
   missing or empty mirror still skips these. Fixed-date public holidays only: 25 Dec 2026, then 2027's 5 Feb, 23 Mar,
   1 May, 14 Aug and 25 Dec. Eid and Muharram dates move with the moon, so they are NOT listed here: HRM's holiday list
   (Policy Engine) is the place for them, and this screen reads it. */
const OLK_FIXED_HOLIDAYS = ['2026-12-25', '2027-02-05', '2027-03-23', '2027-05-01', '2027-08-14', '2027-12-25'];

const OLK_STAGES = ['Not booked', 'Booked', 'Picked up', 'In transit', 'Out for delivery', 'Delivered', 'Returned', 'On the way back', 'Cancelled'];
const OLK_RANK = { 'Not booked': 0, 'Booked': 1, 'Picked up': 2, 'In transit': 3, 'Out for delivery': 4, 'Delivered': 5, 'Returned': 5, 'On the way back': 5 };
const OLK_REASONS = ['Waiting stock', 'In production', 'Address or confirmation', 'Other'];

const olkPad = n => (n < 10 ? '0' : '') + n;

/* Any stored time -> ms since epoch, or null. Strings with an offset or Z are exact; a naive 'YYYY-MM-DDTHH:mm:ss' (PostEx)
   and a bare date are read as Pakistan time. Numbers are ms. Firestore Timestamps ({seconds} / toDate) work too. */
function olkMs(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (v instanceof Date) { const t = v.getTime(); return isNaN(t) ? null : t; }
  if (typeof v === 'string') {
    const s = v.trim();
    const m = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d))?)?$/.exec(s);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) - OLK_PKT_MS;
    const t = Date.parse(s);
    return isNaN(t) ? null : t;
  }
  if (typeof v.toDate === 'function') { try { return olkMs(v.toDate()); } catch (e) { return null; } }
  const sec = v.seconds != null ? v.seconds : v._seconds;
  if (sec != null && isFinite(sec)) return Number(sec) * 1000;
  return null;
}

/* The Pakistan wall clock of an instant. */
function olkPkt(ms) {
  const d = new Date(ms + OLK_PKT_MS);
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate(), h = d.getUTCHours(), mi = d.getUTCMinutes();
  return { y, m, d: day, h, mi, dow: d.getUTCDay(), min: h * 60 + mi, ymd: y + '-' + olkPad(m) + '-' + olkPad(day), dayMs: Date.UTC(y, m - 1, day) };
}
const olkYmdOf = dayMs => { const d = new Date(dayMs); return d.getUTCFullYear() + '-' + olkPad(d.getUTCMonth() + 1) + '-' + olkPad(d.getUTCDate()); };
const olkDayMsOf = ymd => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(ymd || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; };
function olkFmtDay(dayMs) { const d = new Date(dayMs); return OLK_DN[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + OLK_MN[d.getUTCMonth()]; }
function olkFmtDayYmd(ymd) { const t = olkDayMsOf(ymd); return t == null ? '' : olkFmtDay(t); }
function olkFmtTime(ms) {
  if (ms == null) return '';
  const p = olkPkt(ms);
  return olkFmtDay(p.dayMs) + ', ' + olkPad(p.h) + ':' + olkPad(p.mi);
}
function olkAgo(ms, now) {
  const mins = Math.max(0, Math.round((now - ms) / 60000));
  if (mins < 60) return mins + 'm ago';
  if (mins < 48 * 60) return Math.round(mins / 60) + 'h ago';
  return Math.round(mins / 1440) + 'd ago';
}

/* holidays: an array of 'YYYY-MM-DD' (or a Set). Anything that is not a real day is ignored. */
function olkHolSet(list) {
  const out = new Set();
  const arr = list instanceof Set ? Array.from(list) : (Array.isArray(list) ? list : []);
  arr.forEach(x => { const s = typeof x === 'string' ? x : (x && x.date); if (olkDayMsOf(s) != null) out.add(String(s)); });
  OLK_FIXED_HOLIDAYS.forEach(x => out.add(x));
  return out;
}

/* The due date of an order placed at `ms` (Shopify created_at, any offset): see the file header. Returns
   {ymd, dayMs, label, why, placedDow, session}. `session` is 'before', 'after' or 'sunday'. */
function olkDueOf(ms, holidays) {
  const set = olkHolSet(holidays);
  const p = olkPkt(ms);
  let day = p.dayMs, minutes = p.min, kind = minutes < OLK_CUTOFF_MIN ? 'before' : 'after';
  if (p.dow === 0) { day += OLK_DAY_MS; minutes = 0; kind = 'sunday'; }      // Sunday counts as Monday morning
  let n = minutes < OLK_CUTOFF_MIN ? 1 : 2, x = day;
  const skipped = [];
  while (n > 0) {
    x += OLK_DAY_MS;
    const dow = new Date(x).getUTCDay(), y = olkYmdOf(x);
    if (dow === 0) { if (skipped.indexOf('Sunday') < 0) skipped.push('Sunday'); continue; }
    if (set.has(y)) { const l = olkFmtDay(x).slice(4) + ' holiday'; if (skipped.indexOf(l) < 0) skipped.push(l); continue; }
    n--;
  }
  const dueDow = OLK_DN[new Date(x).getUTCDay()];
  const placed = 'Placed ' + OLK_DN[p.dow] + ' ' + olkPad(p.h) + ':' + olkPad(p.mi);
  const how = kind === 'sunday' ? 'counted as Monday morning' : (kind === 'before' ? 'before 14:00' : 'after 14:00');
  const why = placed + ', ' + how + ', due ' + dueDow + (skipped.length ? ' (' + skipped.join(' and ') + ' skipped)' : '');
  return { ymd: olkYmdOf(x), dayMs: x, label: olkFmtDay(x), why, kind };
}

/* Whole calendar days between a due day and today's Pakistan day (positive = past due). */
function olkDaysLate(dueYmd, nowMs) {
  const due = olkDayMsOf(dueYmd);
  if (due == null) return 0;
  return Math.round((olkPkt(nowMs).dayMs - due) / OLK_DAY_MS);
}

/* "48213", "#48213", " ex224118 ", "#48213_1" -> {kind:'num', n:'48213', name:'#48213'} | {kind:'ex', n:'224118', name:'EX224118'} | null */
function olkParseOrder(input) {
  const s = String(input == null ? '' : input).trim().replace(/^#/, '').replace(/\s+/g, '');
  let m = /^(\d{1,10})(?:_\d{1,2})?$/.exec(s);
  if (m) return { kind: 'num', n: m[1], name: '#' + m[1] };
  m = /^ex(\d{1,10})(?:_\d{1,2})?$/i.exec(s);
  if (m) return { kind: 'ex', n: m[1], name: 'EX' + m[1] };
  return null;
}
/* The PostEx order refs an order can carry: the order itself and its split parcels _1 and _2. PostEx holds a normal order as
   "#222794" and an exchange as "EX224278" (verified live, Dec 2026). Both forms are always asked for, for EVERY order number: an
   order not yet synced has no `name`, so a number alone cannot say whether it is an exchange. One number is never both. */
function olkPostexRefs(parsed) {
  if (!parsed) return [];
  const base = ['#' + parsed.n, 'EX' + parsed.n];
  const out = [];
  base.forEach(b => { out.push(b, b + '_1', b + '_2'); });
  return out;
}
const olkBaseRef = ref => String(ref == null ? '' : ref).trim().replace(/_\d{1,2}$/, '');
/* The id an order's hold is stored under: the order name without the hash ("48213", "EX224118"). */
const olkHoldKey = name => String(name == null ? '' : name).trim().replace(/^#/, '').toUpperCase();

/* ---- stages ---- */
/* parcel-stage.js (the one PostEx stage truth): the page's global, or (node) required. */
const _olkPs = typeof psStage === 'function' ? { psStage: psStage } : require('./parcel-stage.js');
/* A postex_orders document -> the label this screen shows. The stage is psStage; this only names it in the screen's nine labels
   (a warehouse scan or an attempt is "In transit"; a parcel on its way back (Return In-Transit) is "On the way back", only status Return is "Returned"). Two screen rules sit on top: a booking
   with a pickup date is "Picked up", and a document PostEx gave no readable status shows what its dates say. */
const OLK_FROM_PS = { unbooked: 'Not booked', booked: 'Booked', picked_up: 'Picked up', at_warehouse: 'In transit', in_transit: 'In transit',
  out_for_delivery: 'Out for delivery', attempted: 'In transit', delivered: 'Delivered', out_for_return: 'On the way back', returned: 'Returned', cancelled: 'Cancelled' };
function olkStageOfPostex(x) {
  x = x || {};
  const k = _olkPs.psStage(x);
  if (k === 'booked' && x.orderPickupDate) return 'Picked up';
  if (OLK_FROM_PS[k]) return OLK_FROM_PS[k];
  return x.orderPickupDate ? 'Picked up' : x.transactionDate ? 'Booked' : 'Not booked';   // 'unknown'
}

/* One Shopify shipment status or event status word -> a stage name (or null when it says nothing about progress). */
function olkShipStage(word) {
  const s = String(word || '').toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '');
  if (!s) return null;
  if (s === 'delivered') return 'Delivered';
  if (s === 'out_for_delivery') return 'Out for delivery';
  if (/return/.test(s)) return 'Returned';
  if (s === 'carrier_picked_up' || s === 'picked_up') return 'Picked up';
  if (s === 'in_transit' || s === 'attempted_delivery' || s === 'ready_for_pickup' || s === 'failure' || s === 'delayed') return 'In transit';
  if (s === 'confirmed' || s === 'label_printed' || s === 'label_purchased') return 'Booked';
  return null;
}

const olkCourierOf = f => {
  const co = String((f && f.tracking_company) || '').trim();
  if (co) return /bridge/i.test(co) ? 'Bridge' : co;
  return /bridgecourier/i.test(String((f && f.tracking_url) || '')) ? 'Bridge' : '';
};
const olkTrackShown = f => {
  const url = String((f && f.tracking_url) || '').trim();
  if (url) return url.replace(/^https?:\/\//i, '').replace(/\/+$/, '').slice(0, 120);
  return String((f && f.tracking_number) || '').slice(0, 60);
};

const OLK_STEPS = ['Booked', 'Picked up', 'In transit', 'Out for delivery', 'Delivered'];

/* A PostEx document that is only a label: stage `unbooked` (status 'Unbooked' / un-assigned, or no readable status and category 'pending') (PostEx creates it when the order is sent
   and leaves it behind when the order is booked again under a split ref such as #215862_2). Verified live: 533 of 7,991 documents
   in 45 days; every order with a delivered parcel next to a pending one has the pending one as a leftover. It is never a live parcel. */
const olkIsUnbooked = x => _olkPs.psStage(x) === 'unbooked';   // by STAGE (parcel-stage.js), not the courier's category: it can never disagree with the stage shown

/* A parcel from a postex_orders document. */
function olkPostexParcel(id, x) {
  x = x || {};
  const stage = olkStageOfPostex(x);
  // PostEx also fills orderDeliveryDate on parcels that were never delivered (returned ones): it is a delivery only on a delivered parcel.
  const times = { 'Booked': olkMs(x.transactionDate), 'Picked up': olkMs(x.orderPickupDate), 'Delivered': stage === 'Delivered' ? olkMs(x.orderDeliveryDate) : null };
  return {
    source: 'postex', id: String(id), no: String(x.orderRefNumber || ''), courier: 'PostEx',
    tracking: String(x.trackingNumber || id || ''), stage, cancelled: stage === 'Cancelled',
    items: String(x.orderDetail || '').slice(0, 200), skus: olkParcelSkus(x.orderDetail), steps: olkSteps(stage, times, false), unknownDelivery: false,
    noPickupNote: false
  };
}

/* A parcel from a Shopify fulfilment object (see netlify/lib/shopify-fulfil.js). Stage = the furthest of the shipment status
   and every event; no event at all = Booked, with "No pickup update yet". */
function olkShopifyParcel(f, orderName) {
  f = f || {};
  const times = {};
  let best = 'Booked';
  const take = (stage, at) => {
    if (!stage || stage === 'Cancelled') return;
    if (OLK_RANK[stage] > OLK_RANK[best] || (stage === 'Returned' && best !== 'Returned')) best = stage;
    const t = olkMs(at);
    if (t != null && (times[stage] == null || t < times[stage])) times[stage] = t;
  };
  (Array.isArray(f.events) ? f.events : []).forEach(e => take(olkShipStage(e && e.status), e && e.at));
  take(olkShipStage(f.shipment_status), null);
  if (times['Booked'] == null) times['Booked'] = olkMs(f.created_at);
  const courier = olkCourierOf(f) || 'Courier';
  const noPickup = best === 'Booked';
  return {
    source: 'shopify', id: String(f.id || ''), no: orderName || '', courier, tracking: olkTrackShown(f), stage: best, cancelled: false,
    items: '', steps: olkSteps(best, times, noPickup), noPickupNote: noPickup,
    // a courier that never sends a delivered event reads as "unknown", never as a late delivery
    unknownDelivery: best !== 'Booked' && best !== 'Delivered' && best !== 'Returned' && best !== 'On the way back'
  };
}

/* The progress list shown under a parcel: [{label, done, text}]. `times` maps a stage to ms. */
function olkSteps(stage, times, noPickup) {
  const back = stage === 'Returned' || stage === 'On the way back';
  const labels = back ? OLK_STEPS.concat([stage]) : OLK_STEPS;
  const rank = back ? 3 : (OLK_RANK[stage] == null ? 0 : OLK_RANK[stage]);
  return labels.map(l => {
    const t = times[l] != null ? times[l] : null;
    const reached = t != null || ((l === 'Returned' || l === 'On the way back') ? stage === l : (OLK_RANK[l] <= rank && stage !== 'Not booked'));
    if (reached) return { label: l, done: true, text: t != null ? olkFmtTime(t) : 'Time not reported' };
    if (noPickup && l === 'Picked up') return { label: l, done: false, text: 'No pickup update yet' };
    return { label: l, done: false, text: 'Not yet' };
  });
}

/* All parcels of an order: {live:[parcel], hidden:[{courier, n}]}.
   order: the model from olkOrderModel. px: [{id, x}] the order's postex_orders documents.
   - cancelled PostEx documents and cancelled Shopify fulfilments are hidden (counted, never shown as parcels);
   - unbooked PostEx documents (status Unbooked, category pending) are hidden too: a label is not a parcel, so a leftover one never
     holds an order open next to a delivered parcel, and a lone one leaves the order "Not booked";
   - a Shopify fulfilment whose tracking number is a PostEx document is the same parcel and is not repeated;
   - a live Shopify fulfilment with no tracking number, no tracking URL and no courier is NOT a parcel (shops that
     auto-fulfil leave these within seconds of the order: "fulfilled" is not a booking). */
function olkParcels(order, px) {
  const live = [], hidden = [];
  const addHidden = (c, why) => { const kind = why || 'cancelled'; const h = hidden.filter(x => x.courier === c && x.kind === kind)[0]; if (h) h.n++; else hidden.push({ courier: c, n: 1, kind }); };
  const pxCn = new Set();
  (px || []).forEach(d => {
    const x = d.x || {};
    pxCn.add(String(x.trackingNumber || d.id));
    const p = olkPostexParcel(d.id, x);
    if (p.cancelled) addHidden('PostEx');
    else if (olkIsUnbooked(x)) addHidden('PostEx', 'unbooked');
    else live.push(p);
  });
  ((order && order.fulfillments) || []).forEach(f => {
    if (String(f.status || '').toLowerCase() === 'cancelled') { if (!pxCn.has(String(f.tracking_number || ''))) addHidden(olkCourierOf(f) || 'courier'); return; }
    if (f.tracking_number && pxCn.has(String(f.tracking_number))) return;
    if (!f.tracking_number && !f.tracking_url && !olkCourierOf(f)) return;
    live.push(olkShopifyParcel(f, order.name));
  });
  live.sort((a, b) => (a.no < b.no ? -1 : a.no > b.no ? 1 : 0));
  return { live, hidden };
}

/* ---- Items check: does a live PostEx parcel carry other items than the order? (Dec 2026, v1 rule, see docs/claude/support-lookup.md)
   SKUs are compared as a case-insensitive SET (whitespace removed). Quantity is ignored on purpose. The check is conservative:
   it only says "mismatch" when BOTH sides parsed to SKUs and a parcel names a SKU that is not on the order. A parcel that
   carries only some of the order's SKUs is normal (split parcels) and is not flagged. An unparsable side = "unknown", no flag.
   The parsing of PostEx's order text is copied from js/warehouse-returns.js (wrtItemsFromDetail) so this file stands alone. */
const olkSkuKey = s => String(s == null ? '' : s).replace(/\s+/g, '').toUpperCase();
const OLK_SKU_RE = /^[A-Z0-9]+(?:-[A-Z0-9]+)+$/;   // a PostEx-side SKU looks like GRV-TEE-BLK-M: letters/digits with at least one dash

/* PostEx order text -> [{sku, qty}] (sku normalised), or [] when any part is not a clear SKU. Two shapes:
   "Classic Hoodie | Mocha Brown / XL (GH052-XL), Qty=1" (several in a row) and a bare list "GST073-M" / "GRV-TEE x2, GRV-CAP-BLK-OS". */
function olkParcelSkus(detail) {
  const t = String(detail == null ? '' : detail).trim();
  if (!t) return [];
  const out = [];
  const add = (k, q) => { const e = out.filter(x => x.sku === k)[0]; if (e) e.qty += q; else out.push({ sku: k, qty: q }); };
  const re = /([^()]+?)\s*\(([^()]{1,40})\)\s*,?\s*Qty\s*=\s*(\d{1,4})/gi;
  let m, hits = 0;
  while ((m = re.exec(t))) {
    hits++;
    const k = olkSkuKey(m[2]);
    if (!OLK_SKU_RE.test(k)) return [];
    add(k, Math.max(1, Number(m[3]) || 1));
  }
  if (hits) return out;
  const parts = t.split(/[,;\n]+/).map(x => x.trim()).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    let q = 1;
    const piece = parts[i].replace(/\s*(?:[x\u00d7]\s*(\d{1,4})|\(?\s*qty\s*=\s*(\d{1,4})\s*\)?)\s*$/i, (all, a, b) => { q = Math.max(1, Number(a || b) || 1); return ''; });
    const k = olkSkuKey(piece);
    if (!OLK_SKU_RE.test(k)) return [];
    add(k, q);
  }
  return out;
}

/* shopify_line_items documents -> [{sku, qty}], or [] when there are none or any line has no SKU (then the order side is unparsable). */
function olkOrderSkus(lines) {
  const out = [];
  const list = Array.isArray(lines) ? lines : [];
  for (let i = 0; i < list.length; i++) {
    const l = list[i] || {};
    const q = Number(l.quantity);
    if (isFinite(q) && q <= 0) continue;
    const k = olkSkuKey(l.sku);
    if (!k) return [];
    const e = out.filter(x => x.sku === k)[0];
    if (e) e.qty += (isFinite(q) && q > 0 ? q : 1); else out.push({ sku: k, qty: isFinite(q) && q > 0 ? q : 1 });
  }
  return out;
}

/* {state: 'mismatch' | 'ok' | 'unknown', order:[{sku,qty}], sent:[{sku,qty}], extra:[sku]}.
   extra = SKUs named by a live PostEx parcel that the order does not have. Shopify (Bridge) parcels carry no item text and are ignored. */
function olkItemCheck(lines, parcels) {
  const unknown = { state: 'unknown', order: [], sent: [], extra: [] };
  const o = olkOrderSkus(lines);
  if (!o.length) return unknown;
  const have = {};
  o.forEach(x => { have[x.sku] = true; });
  const sent = [], extra = [];
  (parcels || []).forEach(p => {
    if (!p || p.source !== 'postex' || !p.skus || !p.skus.length) return;
    p.skus.forEach(x => {
      const e = sent.filter(y => y.sku === x.sku)[0];
      if (e) e.qty += x.qty; else sent.push({ sku: x.sku, qty: x.qty });
      if (!have[x.sku] && extra.indexOf(x.sku) < 0) extra.push(x.sku);
    });
  });
  if (!sent.length) return unknown;
  return { state: extra.length ? 'mismatch' : 'ok', order: o, sent, extra };
}
// the chip says "check before chasing it as late": it means nothing on an order that is already Delivered, Returned or Cancelled
function olkApplyItems(a, lines) { a.items = olkItemCheck(lines, a.parcels); a.diff = a.items.state === 'mismatch' && olkIsOpenStage(a.stage); return a; }

/* The order's own stage from its live parcels. A multi-parcel order shows its LEAST advanced open parcel, and it is open
   until every live parcel is delivered, returned or on its way back (all three are closed for lateness). When nothing is open the
   order shows the parcel state that is not yet settled: any 'On the way back' parcel wins (the box is not here, so the order must
   not read Delivered or Returned), else any Returned, else Delivered. */
function olkOrderStage(order, parcels) {
  if (order && order.cancelledMs != null) return 'Cancelled';
  const live = parcels || [];
  if (!live.length) return 'Not booked';
  const open = live.filter(p => olkIsOpenStage(p.stage));
  if (!open.length) return live.some(p => p.stage === 'On the way back') ? 'On the way back' : live.some(p => p.stage === 'Returned') ? 'Returned' : 'Delivered';
  let low = open[0].stage;
  open.forEach(p => { if (OLK_RANK[p.stage] < OLK_RANK[low]) low = p.stage; });
  return low;
}
const olkIsOpenStage = s => s !== 'Delivered' && s !== 'Returned' && s !== 'On the way back' && s !== 'Cancelled';

/* A shopify_orders document -> the small model this file works with. */
function olkOrderModel(id, d) {
  d = d || {};
  const number = d.order_number != null ? String(d.order_number) : '';
  const name = String(d.name || (number ? '#' + number : ''));
  const exOf = String(d.exchange_of || '');
  const isEx = /^ex/i.test(name) || (Array.isArray(d.tags) && d.tags.some(t => /^exchange_order$/i.test(String(t)))) || !!exOf;
  return {
    id: String(id), number, name, isEx, hasName: !!d.name, exchangeOf: exOf,
    createdMs: olkMs(d.created_at), cancelledMs: d.cancelled_at ? olkMs(d.cancelled_at) : null,
    fulfillments: Array.isArray(d.fulfillments) ? d.fulfillments : [],
    // false for a document written before the courier fields existed: Bridge parcels are then unknown, never "none"
    courierKnown: Array.isArray(d.fulfillments),
    shopifyFulfilled: String(d.fulfillment_status || '').toLowerCase() === 'fulfilled'
  };
}

/* An order not yet synced has no `name`, so it reads "#224278" even when it is an exchange. PostEx's ref ("EX224278") tells. */
function olkNameFromParcels(order, px) {
  if (order && !order.hasName && order.number && (px || []).some(d => /^ex/i.test(olkBaseRef(d && d.x && d.x.orderRefNumber)))) { order.name = 'EX' + order.number; order.isEx = true; }
  return order;
}
/* The parcels of one order out of a map of base ref -> [{id, x}]: its name, "#number" and "EXnumber" (a nameless order can be any). */
function olkParcelsOf(byRef, o) {
  const keys = []; [o.name, o.number ? '#' + o.number : '', o.number ? 'EX' + o.number : ''].forEach(k => { if (k && keys.indexOf(k) < 0) keys.push(k); });
  let out = []; keys.forEach(k => { out = out.concat(byRef.get(k) || []); });
  return out;
}

/* Everything the lookup card and a late row need about one order. */
function olkAssemble(order, px, holidays, nowMs, lines) {
  const parcelSet = olkParcels(order, px);
  const stage = olkOrderStage(order, parcelSet.live);
  const due = order.createdMs != null ? olkDueOf(order.createdMs, holidays) : null;
  const open = olkIsOpenStage(stage);
  const daysLate = due && open ? olkDaysLate(due.ymd, nowMs) : 0;
  const unverified = !order.courierKnown && !parcelSet.live.length && stage === 'Not booked';
  return olkApplyItems({ order, parcels: parcelSet.live, hidden: parcelSet.hidden, stage, due, open, daysLate, late: daysLate > 0, unverified }, lines);
}

/* "PostEx, Booked (not picked up)" and friends: the courier / stage cell of the late list. */
function olkCourierStageText(a) {
  if (a.unverified) return 'Unknown, courier data not synced yet';
  if (!a.parcels.length) return 'None yet, Not booked';
  return a.parcels.map(p => {
    let s = p.stage;
    if (p.stage === 'Booked') s = p.source === 'shopify' ? 'Booked (no pickup update yet)' : 'Booked (not picked up)';
    if (p.unknownDelivery) s += ', delivery not confirmed';
    return p.courier + ', ' + s;
  }).join('; ');
}

/* The late list: assembled orders that are open and past due, oldest order first. */
function olkLateRows(assembled) {
  return assembled.filter(a => a.open && a.late && a.order.createdMs != null)
    .sort((x, y) => x.order.createdMs - y.order.createdMs || (x.order.name < y.order.name ? -1 : 1));
}

/* Pages through a whole window, oldest first. fetchPage(after, size) must return at most `size` items {id, key, d}, ordered by key
   ascending, every key >= `after` (after = null on the first page, then the key of the last item read). Paging by KEY with >= (not a
   document cursor) means a page boundary that splits several documents with the same key loses none: the repeats are dropped by id.
   Stops on a short page (the end), when a full page brings nothing new (one key fills a whole page: it cannot move on, so it is
   reported as cut), or when `ceiling` items have been read (checked between pages, so up to one page past the ceiling is kept).
   Returns { items, truncated, pages }. truncated = more may exist than were read. */
async function olkPageAll(fetchPage, opts) {
  const size = Math.max(1, Math.floor(opts.pageSize));
  const ceiling = Math.max(size, Math.floor(opts.ceiling));
  const items = [], seen = new Set();
  let after = null, pages = 0, truncated = false;
  for (;;) {
    const got = (await fetchPage(after, size)) || [];
    pages++;
    let fresh = 0;
    for (let i = 0; i < got.length; i++) { if (seen.has(got[i].id)) continue; seen.add(got[i].id); items.push(got[i]); fresh++; }
    if (opts.onPage) opts.onPage(items.length, pages);
    if (got.length < size) break;
    if (!fresh || got[got.length - 1].key == null) { truncated = true; break; }
    if (items.length >= ceiling) { truncated = true; break; }
    after = got[got.length - 1].key;
  }
  return { items, truncated, pages };
}

/* "9,004" */
const olkNum = n => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/* Hold form -> {ok, id, doc} or {ok:false, error}. */
function olkHoldBuild(orderInput, reason, expected, note, by, now) {
  const p = olkParseOrder(orderInput);
  if (!p) return { ok: false, error: 'Enter an order number like 48213 or EX224118.' };
  if (OLK_REASONS.indexOf(reason) < 0) return { ok: false, error: 'Pick a reason from the list.' };
  const ex = String(expected || '').trim();
  if (ex) {
    const t = olkDayMsOf(ex);
    if (t == null || olkYmdOf(t) !== ex) return { ok: false, error: 'Expected date must be a real date.' };
  }
  const nt = String(note || '').trim();
  if (nt.length > 200) return { ok: false, error: 'Keep the note under 200 characters.' };
  const id = olkHoldKey(p.name);
  return { ok: true, id, doc: { order: id, reason, expectedDate: ex, note: nt, setBy: String(by || '').slice(0, 60), setAt: now } };
}

/* The older of the two sync times (PostEx last success, Shopify order sync last success), or null. */
function olkSyncMs(pxMeta, shMeta) {
  const a = pxMeta ? olkMs(pxMeta.lastSuccessAt) : null;
  const b = shMeta ? olkMs(shMeta.last_success_at) : null;
  if (a != null && b != null) return Math.min(a, b);
  return a != null ? a : b;
}

/* ======================================================================================================================
   PART 3 (declared before part 2 so the file reads top-down): who may use it, and the flag
   ====================================================================================================================== */
/* THE FLAG. Default OFF for everyone but the people below. To roll out, set OLK_ROLLOUT to true (a code change, so it
   ships with a CACHE_VERSION bump); the audience (olkAudience) then applies. While it is false, every other account sees
   no entry, gets no page and causes no extra Firestore read. Publish the order_holds rule BEFORE the rollout: holds
   write behind the same flag. */
const OLK_PILOT_USERS = ['afnan', 'ammar', 'claude'];   // claude = the QA account
const OLK_ROLLOUT = false;
const OLK_HOLD_USERS = ['mustafa', 'umair'];            // plus the owners
const OLK_PAGE = 'order-lookup';

const olkSess = () => { try { return typeof session !== 'undefined' && session ? session : null; } catch (e) { return null; } };
/* Who the screen is for: owners, Mustafa, Umair, the CSR lead, and the QA account. */
function olkAudience() {
  const s = olkSess();
  if (!s) return false;
  return s.role === 'owner' || s.role === 'csr_lead' || s.role === 'qa' || OLK_HOLD_USERS.indexOf(s.u) > -1;
}
function olkEnabled() {
  const s = olkSess();
  if (!s || !olkAudience()) return false;
  return OLK_ROLLOUT === true || OLK_PILOT_USERS.indexOf(s.u) > -1;
}
const olkCanSee = olkEnabled;   // the navigation predicate (js/shared.js, typeof-guarded)
function olkCanHold() {
  const s = olkSess();
  // the QA account is normalised to an owner-shaped session (qa:true), and the rules refuse it every write: no form for it
  return !!(s && s.qa !== true && s.role !== 'qa' && olkEnabled() && (s.role === 'owner' || OLK_HOLD_USERS.indexOf(s.u) > -1));
}

/* ======================================================================================================================
   PART 2: data and screen
   ====================================================================================================================== */
const OLK_LATE_DAYS = 45;          // the late list looks at orders placed in the last 45 days
const OLK_READ_PAGE = 1000;             // documents per read while paging the window
const OLK_LATE_LIMIT = 20000;      // safety ceiling: orders read in the window (oldest first). Shopify had about 8,800 in 45 days
const OLK_LINES_MAX = 600;         // order-line reads for the items check: at most this many late rows (10 per query)
const OLK_PX_LIMIT = 20000;        // safety ceiling: PostEx documents booked in the same window (about one a order plus splits)
const OLK_HOLDS_LIMIT = 100;

const _olk = { tab: 'lookup', q: '', result: null, late: null, holds: null, holdMsg: null, liveHolidays: null, holidaysTried: false, syncMs: null, syncTried: false, busy: false, lateBusy: false, lateProg: null, rootEl: null, kitOff: false, main: null, latePromise: null };

const olkEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const olkErr = e => String((e && (e.code || e.message)) || 'error').slice(0, 80);

async function olkHolidays() {
  if (!_olk.holidaysTried) {
    _olk.holidaysTried = true;
    try {
      const s = await getDoc(doc(db, 'hrm_policy_public', 'leave'));
      const d = s && s.exists() ? s.data() : null;
      _olk.liveHolidays = d && Array.isArray(d.leaveHolidays) ? d.leaveHolidays.slice(0, 80) : [];
    } catch (e) { _olk.liveHolidays = []; }
  }
  return _olk.liveHolidays || [];
}
async function olkSync() {
  try {
    const [a, b] = await Promise.all([
      getDoc(doc(db, 'postex_sync_meta', 'last_run')).catch(() => null),
      getDoc(doc(db, 'shopify_sync_meta', 'order_sync')).catch(() => null)
    ]);
    _olk.syncMs = olkSyncMs(a && a.exists() ? a.data() : null, b && b.exists() ? b.data() : null);
  } catch (e) { _olk.syncMs = null; }
  _olk.syncTried = true;
}
async function olkReadHold(key) {
  try { const s = await getDoc(doc(db, 'order_holds', key)); return { ok: true, hold: s && s.exists() ? s.data() : null }; }
  catch (e) { return { ok: false, hold: null, err: olkErr(e) }; }
}

async function olkFindOrder(parsed) {
  const col = collection(db, 'shopify_orders');
  let snap;
  if (parsed.kind === 'ex') {
    snap = await getDocs(query(col, where('name', '==', parsed.name), limit(3)));
    if (snap.empty) snap = await getDocs(query(col, where('order_number', '==', Number(parsed.n)), limit(3)));
  } else {
    snap = await getDocs(query(col, where('order_number', '==', Number(parsed.n)), limit(3)));
  }
  const rows = []; snap.forEach(d => rows.push({ id: d.id, d: d.data() }));
  return rows;
}

async function olkRunLookup(input) {
  const parsed = olkParseOrder(input);
  if (!parsed) return { kind: 'bad' };
  const rows = await olkFindOrder(parsed);
  if (!rows.length) return { kind: 'none', shown: parsed.name };
  if (rows.length > 1) return { kind: 'many', shown: parsed.name };
  const model = olkOrderModel(rows[0].id, rows[0].d);
  const refs = olkPostexRefs(model.number ? { kind: 'num', n: model.number } : parsed);   // both "#N" and "EXN", see olkPostexRefs
  const [holidays, ps, ls] = await Promise.all([
    olkHolidays(),
    getDocs(query(collection(db, 'postex_orders'), where('orderRefNumber', 'in', refs))),
    getDocs(query(collection(db, 'shopify_line_items'), where('order_id', '==', Number(model.id)))).catch(() => null),
    _olk.syncTried ? null : olkSync()
  ]);
  const px = []; ps.forEach(d => px.push({ id: d.id, x: d.data() }));
  olkNameFromParcels(model, px);
  const hold = await olkReadHold(olkHoldKey(model.name));   // after the name is settled: a nameless EX order is held under "EX..."
  const lines = []; if (ls) ls.forEach(d => lines.push(d.data()));
  return { kind: 'ok', model, px, lines, hold, holidays, bridgeDoc: rows[0].d };   // bridge hook: the stored order, for the booking panel
}

/* ---- window loader (Dec 2026 speed-up) ----
   Measured live as the QA account (8,819 orders + 7,991 PostEx documents in 45 days): the SDK path, 9 + 9 sequential pages of whole
   documents, took 19.5 s (one 3-day slice of 631 orders: 2.2 s through getDocs, 0.6 s through REST). The fast path asks the Firestore
   REST endpoint (runQuery, the signed-in user's own ID token, so the same rules apply) for ONLY the fields the screen uses, in 3-day
   slices run in parallel: whole window in about 3 s, same documents, same number of reads, same single-field range query (no index).
   Any failure (no token, HTTP error, emulator mode, a stub without auth) falls back to the SDK paging below, so the list is never
   worse than before. Both paths return {items:[{id,key,d}], truncated, pages, via}. */
const OLK_SLICE_DAYS = 3;
const OLK_ORDER_FIELDS = ['created_at', 'cancelled_at', 'order_number', 'name', 'exchange_of', 'tags', 'fulfillments', 'fulfillment_status'];
const OLK_PX_FIELDS = ['orderRefNumber', 'statusCategory', 'status', 'transactionDate', 'orderPickupDate', 'orderDeliveryDate', 'trackingNumber', 'orderDetail'];

/* A Firestore REST value -> the plain JS value the SDK would give. */
function olkFsValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return !!v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return ((v.arrayValue && v.arrayValue.values) || []).map(olkFsValue);
  if ('mapValue' in v) { const o = {}, f = (v.mapValue && v.mapValue.fields) || {}; Object.keys(f).forEach(k => { o[k] = olkFsValue(f[k]); }); return o; }
  return null;
}
/* A runQuery answer -> [{id, d}]. Throws on an error object so the caller can fall back. */
function olkFsDocs(json) {
  if (!Array.isArray(json)) throw new Error('rest-shape');
  const out = [];
  json.forEach(r => {
    if (r && r.error) throw new Error('rest-' + ((r.error.status || r.error.code || 'error')));
    if (!r || !r.document) return;
    const f = r.document.fields || {}, d = {};
    Object.keys(f).forEach(k => { d[k] = olkFsValue(f[k]); });
    out.push({ id: String(r.document.name || '').split('/').pop(), d });
  });
  return out;
}
/* The slices [from, to) in YYYY-MM-DD from the cutoff on; the last one has no upper bound (to = null). */
function olkSlices(cutoffYmd, nowMs, days) {
  const start = olkDayMsOf(cutoffYmd), out = [];
  const end = olkPkt(nowMs).dayMs + OLK_DAY_MS;      // tomorrow 00:00 PKT: the last slice runs open-ended past it
  for (let t = start; t < end; t += days * OLK_DAY_MS) out.push({ from: olkYmdOf(t), to: t + days * OLK_DAY_MS < end ? olkYmdOf(t + days * OLK_DAY_MS) : null });
  return out;
}
/* The REST documents base (host, project, database) comes from the app's own switch, window.__GV_ENV.restBase (js/env.js: live host,
   or the emulator when QA runs ?env=emulator), the same base js/store.js uses. No literal host here; no base = no REST = SDK paging. */
function olkRestBase() {
  try {
    const b = typeof window !== 'undefined' && window.__GV_ENV && window.__GV_ENV.restBase;
    return typeof b === 'string' && /^https?:\/\/.+\/documents$/.test(b) ? b : null;
  } catch (e) { return null; }
}
function olkRestAvailable() {
  try {
    return !!olkRestBase() && typeof fetch === 'function' && typeof auth !== 'undefined' && !!(auth && auth.currentUser && typeof auth.currentUser.getIdToken === 'function');
  } catch (e) { return false; }
}
/* One REST page: documents of `col` with field >= lower (and < upper when given), ordered by field ascending, at most `size`, only `fields`. */
async function olkRestPage(col, field, lower, upper, size, fields, token) {
  const flt = (op, v) => ({ fieldFilter: { field: { fieldPath: field }, op, value: { stringValue: v } } });
  const filters = [flt('GREATER_THAN_OR_EQUAL', lower)]; if (upper) filters.push(flt('LESS_THAN', upper));
  const body = { structuredQuery: { from: [{ collectionId: col }], select: { fields: fields.concat([field]).filter((f, i, a) => a.indexOf(f) === i).map(f => ({ fieldPath: f })) },
    where: filters.length > 1 ? { compositeFilter: { op: 'AND', filters } } : filters[0], orderBy: [{ field: { fieldPath: field }, direction: 'ASCENDING' }], limit: size } };
  const res = await fetch(olkRestBase() + ':runQuery',
    { method: 'POST', headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error('rest-http-' + res.status);
  return olkFsDocs(await res.json()).map(x => ({ id: x.id, key: x.d[field], d: x.d }));
}
async function olkRestWindow(col, field, cutoff, nowMs, fields, ceiling, onCount) {
  const token = await auth.currentUser.getIdToken();
  const slices = olkSlices(cutoff, nowMs, OLK_SLICE_DAYS), counts = slices.map(() => 0);
  const parts = await Promise.all(slices.map((sl, i) => olkPageAll(
    (after, size) => olkRestPage(col, field, after == null ? sl.from : after, sl.to, size, fields, token),
    { pageSize: OLK_READ_PAGE, ceiling, onPage: n => { counts[i] = n; if (onCount) onCount(counts.reduce((a, b) => a + b, 0)); } })));
  const seen = new Set(), items = [];
  parts.forEach(pt => pt.items.forEach(it => { if (!seen.has(it.id)) { seen.add(it.id); items.push(it); } }));
  items.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return { items, truncated: parts.some(pt => pt.truncated) || items.length > ceiling, pages: parts.reduce((a, pt) => a + pt.pages, 0), via: 'rest' };
}
async function olkSdkWindow(col, field, cutoff, ceiling, onCount) {
  const r = await olkPageAll((after, size) =>
    getDocs(query(collection(db, col), where(field, '>=', after == null ? cutoff : after), orderBy(field, 'asc'), limit(size)))
      .then(s => { const out = []; s.forEach(d => { const x = d.data() || {}; out.push({ id: d.id, key: x[field], d: x }); }); return out; }),
    { pageSize: OLK_READ_PAGE, ceiling, onPage: n => { if (onCount) onCount(n); } });
  r.via = 'sdk'; return r;
}
async function olkLoadWindow(col, field, cutoff, nowMs, fields, ceiling, onCount) {
  if (olkRestAvailable()) {
    try { return await olkRestWindow(col, field, cutoff, nowMs, fields, ceiling, onCount); }
    catch (e) { if (onCount) onCount(0); }       // fall back to the SDK path
  }
  return olkSdkWindow(col, field, cutoff, ceiling, onCount);
}

/* The late list: the WHOLE window of orders (oldest first), their PostEx documents, the holds.
   Never filters on Shopify fulfilment status. Cancelled orders are dropped right after the load; delivered and returned ones are
   dropped by olkLateRows, so only the late rows are kept in the session cache. */
async function olkRunLate(onProgress) {
  const now = Date.now();
  const cutoff = olkYmdOf(olkPkt(now).dayMs - OLK_LATE_DAYS * OLK_DAY_MS);
  const prog = { orders: 0, parcels: 0 };
  const tell = () => { if (onProgress) onProgress({ orders: prog.orders, parcels: prog.parcels }); };
  const [holidays, os, ps, hs] = await Promise.all([
    olkHolidays(),
    olkLoadWindow('shopify_orders', 'created_at', cutoff, now, OLK_ORDER_FIELDS, OLK_LATE_LIMIT, n => { prog.orders = n; tell(); }),
    olkLoadWindow('postex_orders', 'transactionDate', cutoff, now, OLK_PX_FIELDS, OLK_PX_LIMIT, n => { prog.parcels = n; tell(); }),
    olkReadHolds(),
    _olk.syncTried ? null : olkSync()
  ]);
  const orders = os.items.map(it => olkOrderModel(it.id, it.d));
  const byRef = new Map();
  ps.items.forEach(it => { const k = olkBaseRef(it.d.orderRefNumber); if (!k) return; if (!byRef.has(k)) byRef.set(k, []); byRef.get(k).push({ id: it.id, x: it.d }); });
  const assembled = orders.filter(o => o.cancelledMs == null).map(o => {
    const px = olkParcelsOf(byRef, o);
    olkNameFromParcels(o, px);
    return olkAssemble(o, px, holidays, now);
  });
  const lateRows = olkLateRows(assembled);
  await olkReadLateLines(lateRows);
  const lastKey = os.items.length ? os.items[os.items.length - 1].key : null;
  return { rows: lateRows, scanned: orders.length, parcels: ps.items.length, cutoff, pages: os.pages + ps.pages, via: os.via === ps.via ? os.via : 'mixed', loadMs: Date.now() - now,
    ordersCut: os.truncated, parcelsCut: ps.truncated, truncated: os.truncated || ps.truncated, lastPlacedMs: lastKey == null ? null : olkMs(lastKey), holds: hs, at: now };
}

/* Order lines for the late rows that have a PostEx parcel naming SKUs (so only those rows can ever be flagged). Read-only.
   Fast path: REST runQuery, 30 order ids a query (the `in` limit), only order_id, sku and quantity, all chunks in parallel (about 630
   rows live = 21 queries). Fallback per chunk: the SDK, 10 ids a query. Any failed chunk leaves its rows without lines = "unknown" = no flag. */
const OLK_LINE_FIELDS = ['order_id', 'sku', 'quantity'];
async function olkRestLines(ids, token) {
  const body = { structuredQuery: { from: [{ collectionId: 'shopify_line_items' }], select: { fields: OLK_LINE_FIELDS.map(f => ({ fieldPath: f })) },
    where: { fieldFilter: { field: { fieldPath: 'order_id' }, op: 'IN', value: { arrayValue: { values: ids.map(n => ({ integerValue: String(n) })) } } } } } };
  const res = await fetch(olkRestBase() + ':runQuery',
    { method: 'POST', headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error('rest-http-' + res.status);
  return olkFsDocs(await res.json()).map(x => x.d);
}
async function olkReadLateLines(rows) {
  const want = rows.filter(a => a.parcels.some(p => p.skus && p.skus.length)).slice(0, OLK_LINES_MAX);
  const by = {};
  const ids = want.map(a => Number(a.order.id)).filter(n => isFinite(n));
  const rest = olkRestAvailable();
  let token = null;
  if (rest) { try { token = await auth.currentUser.getIdToken(); } catch (e) { token = null; } }
  const take = x => { (by[x.order_id] = by[x.order_id] || []).push(x); };
  const sdkChunk = c => getDocs(query(collection(db, 'shopify_line_items'), where('order_id', 'in', c))).then(s => { s.forEach(d => take(d.data() || {})); }).catch(() => null);
  const jobs = [];
  if (token) {
    for (let i = 0; i < ids.length; i += 30) {
      const c = ids.slice(i, i + 30);
      jobs.push(olkRestLines(c, token).then(list => { list.forEach(take); }).catch(() => Promise.all(Array.from({ length: Math.ceil(c.length / 10) }, (_, k) => sdkChunk(c.slice(k * 10, k * 10 + 10))))));
    }
  } else {
    for (let i = 0; i < ids.length; i += 10) jobs.push(sdkChunk(ids.slice(i, i + 10)));
  }
  await Promise.all(jobs);
  want.forEach(a => { if (by[Number(a.order.id)]) olkApplyItems(a, by[Number(a.order.id)]); });
}

async function olkReadHolds() {
  try {
    const s = await getDocs(query(collection(db, 'order_holds'), orderBy('setAt', 'desc'), limit(OLK_HOLDS_LIMIT)));
    const list = []; s.forEach(d => list.push(Object.assign({ _id: d.id }, d.data())));
    return { ok: true, list };
  } catch (e) { return { ok: false, list: [], err: olkErr(e) }; }
}

/* ---- drawing ---- */
const OLK_DIFF_TEXT = 'Different items sent, check';
const olkWarn = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 15 14H1L8 1.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 6v4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="11.9" r=".9" fill="currentColor"/></svg>';
const olkStageCls = s => (s === 'Not booked' ? 'soft' : (s === 'Picked up' || s === 'In transit' || s === 'Out for delivery' ? 'hot' : ''));
const olkHoldWhen = h => (h && h.expectedDate ? olkFmtDayYmd(h.expectedDate) : '');

function olkParcelHtml(p) {
  let h = '<div class="olk-parcel"><div class="olk-head" style="margin-bottom:8px"><b>' + olkEsc(p.no) + '</b><span class="olk-stage">' + olkEsc(p.stage) + '</span></div><dl>';
  if (p.skus && p.skus.length) h += '<dt>Items</dt><dd>' + p.skus.map(x => '<span class="olk-mono">' + olkEsc(x.sku) + '</span> x' + x.qty).join('<br>') + '</dd>';
  else if (p.items) h += '<dt>Items</dt><dd>' + olkEsc(p.items) + '</dd>';
  h += '<dt>Courier</dt><dd>' + olkEsc(p.courier) + '</dd><dt>Tracking</dt><dd class="olk-mono">' + olkEsc(p.tracking || 'None') + '</dd></dl>';
  h += '<ul class="olk-tl" style="margin-top:12px">' + p.steps.map(t => '<li class="' + (t.done ? 'done' : '') + '"><b>' + olkEsc(t.label) + '</b><div class="olk-when">' + olkEsc(t.text) + '</div></li>').join('') + '</ul></div>';
  return h;
}

/* The quiet line for parcels the screen does not count ("2 unbooked PostEx labels hidden"); plain text, shared by the old page and the new look. */
function olkHiddenText(x) {
  return x.n + (x.kind === 'unbooked' ? ' unbooked ' : ' cancelled ') + x.courier + (x.kind === 'unbooked' ? (x.n === 1 ? ' label' : ' labels') : (x.n === 1 ? ' parcel' : ' parcels')) + ' hidden';
}

/* The notes under a looked-up order, in order, without repeats; plain text, shared by the old page and the new look. */
function olkNotesOf(a) {
  const o = a.order;
  const notes = [];
  if (a.diff) notes.push('The courier parcel lists ' + a.items.extra.join(', ') + ', which ' + (a.items.extra.length === 1 ? 'is' : 'are') + ' not on the order. It may be a swap that was not recorded. Check before chasing it as late. Nothing has been changed.');
  if (o.exchangeOf) notes.push('This is an exchange order against ' + o.exchangeOf + '.');
  if (a.stage === 'Cancelled') notes.push('Order cancelled' + (o.cancelledMs != null ? ' on ' + olkFmtTime(o.cancelledMs) : '') + '. It is not due and is not on the late list.');
  else if (a.stage === 'Not booked' && !a.unverified) notes.push('Not booked. There is no live courier booking for this order yet.');
  if (a.unverified) notes.push('Courier data for this order has not been synced yet, so a Bridge parcel would not show here. Check again after the next sync.');
  a.parcels.forEach(p => {
    if (p.noPickupNote) notes.push('No pickup update yet.' + (o.shopifyFulfilled ? ' Shopify shows this order as fulfilled, which does not count as picked up.' : ''));
    else if (p.stage === 'Booked' && p.source === 'postex') notes.push('Booked, not picked up. The courier has not collected this parcel yet.');
    if (p.unknownDelivery) notes.push(p.courier + ' has not sent a delivered update, so delivery is unknown.');
  });
  return notes.filter((n, i) => notes.indexOf(n) === i);
}

function olkLookupHtml(r, now) {
  if (!r) return '';
  if (r.kind === 'bad') return '<div class="olk-card"><div class="olk-empty">Enter an order number like 48213, #48213 or EX224118.</div></div>';
  if (r.kind === 'none') return '<div class="olk-card"><div class="olk-empty">No order found for ' + olkEsc(r.shown) + '. Check the number and try again.</div></div>';
  if (r.kind === 'many') return '<div class="olk-card"><div class="olk-empty">More than one order has the number ' + olkEsc(r.shown) + ', so nothing is shown. Ask Ops to check it.</div></div>';
  if (r.kind === 'error') return '<div class="olk-card"><div class="olk-empty" role="alert">The order could not be read (' + olkEsc(r.err) + '). Try again in a moment.</div></div>';
  const a = olkAssemble(r.model, r.px, r.holidays, now, r.lines), o = a.order;
  let h = '<div class="olk-card"><div class="olk-head"><div><div class="olk-ono">' + olkEsc(o.name) + '</div>';
  if (o.exchangeOf) h += '<div class="olk-meta">Exchange against ' + olkEsc(o.exchangeOf) + '</div>';
  if (o.createdMs != null) h += '<div class="olk-meta">Placed ' + olkEsc(olkFmtTime(o.createdMs)) + '</div>';
  h += '</div><span class="olk-stage ' + olkStageCls(a.stage) + '">' + olkEsc(a.stage) + '</span></div>';
  h += '<div class="olk-grid olk-two"><div><h3>Order</h3><dl>';
  if (r.lines && r.lines.length) {
    h += '<dt>Items</dt><dd>' + r.lines.map(l => {
      const q = Number(l.quantity) || 0, rf = Number(l.refunded_quantity) || 0;
      return '<span class="olk-mono">' + olkEsc(l.sku || l.product_title || 'Item') + '</span> x' + q + (rf ? ' (' + rf + ' refunded)' : '');
    }).join('<br>') + '</dd>';
  }
  if (a.due) h += '<dt>Due</dt><dd><b>' + olkEsc(a.due.label) + '</b><div class="olk-meta">' + olkEsc(a.due.why + (a.stage === 'Cancelled' ? '. Cancelled, no longer due' : '')) + '</div></dd>';
  h += '<dt>Stage</dt><dd>' + olkEsc(a.stage) + (a.diff ? ' <span class="olk-diff">' + OLK_DIFF_TEXT + '</span>' : '') + '</dd>';
  if (a.late) h += '<dt>Status</dt><dd><span class="olk-stage soft">' + a.daysLate + (a.daysLate === 1 ? ' day late' : ' days late') + '</span></dd>';
  const hd = r.hold && r.hold.hold;
  if (hd) h += '<dt>Hold</dt><dd><b>' + olkEsc(hd.reason) + '</b>' + (hd.expectedDate ? '<div class="olk-meta">Expected ' + olkEsc(olkHoldWhen(hd)) + '</div>' : '') + (hd.note ? '<div class="olk-meta">' + olkEsc(hd.note) + '</div>' : '') + '</dd>';
  h += '</dl></div><div><h3>Courier</h3>';
  if (a.parcels.length) h += a.parcels.map(olkParcelHtml).join('');
  else h += '<div class="olk-parcel"><div class="olk-head" style="margin-bottom:8px"><b>' + olkEsc(o.name) + '</b><span class="olk-stage">' + olkEsc(a.stage) + '</span></div><dl><dt>Courier</dt><dd>' + (a.stage === 'Cancelled' ? 'None, order cancelled' : 'None yet') + '</dd><dt>Tracking</dt><dd class="olk-mono">None</dd></dl></div>';
  a.hidden.forEach(x => { h += '<div class="olk-quiet">' + olkEsc(olkHiddenText(x)) + '</div>'; });
  if (typeof brgPanelHtml === 'function') h += brgPanelHtml(r, a);   // bridge hook: Book with Bridge panel (js/bridge.js)
  olkNotesOf(a).forEach(n => { h += '<div class="olk-note">' + olkEsc(n) + '</div>'; });
  h += '</div></div>' + olkSyncHtml(now) + '</div>';
  return h;
}

function olkSyncText(now) {
  if (_olk.syncMs == null) return 'Courier data last synced: not known';
  return 'Courier data last synced ' + olkFmtTime(_olk.syncMs) + ' (' + olkAgo(_olk.syncMs, now) + ')';
}
function olkSyncHtml(now) {
  return '<div class="olk-sync">' + olkEsc(olkSyncText(now)) + '</div>';
}

function olkLateHtml(L, now) {
  if (!L) {
    const p = _olk.lateProg;
    return '<div class="olk-card"><div class="olk-empty" role="status">Loading late orders...' + (p && p.orders ? ' ' + olkNum(p.orders) + ' orders read so far.' : '') + '</div></div>';
  }
  if (L.error) return '<div class="olk-card"><div class="olk-empty" role="alert">The late list could not be read (' + olkEsc(L.error) + '). Try again in a moment.</div><div class="olk-refresh"><button class="olk-btn olk-primary" type="button" data-act="refresh">' + (_olk.lateBusy ? 'Loading...' : 'Try again') + '</button></div></div>';
  const holdMap = {}; (L.holds.list || []).forEach(x => { holdMap[x._id] = x; });
  const rows = L.rows;
  const nDiff = rows.filter(a => a.diff).length;
  const noReason = L.holds.ok ? rows.filter(a => !holdMap[olkHoldKey(a.order.name)]).length : 0;
  let h = '<div class="olk-card"><h2>Late orders</h2><p class="olk-sub">Oldest first. Past due means the due date has passed and the order is not delivered, returned or cancelled. Booked orders the courier has not picked up stay on the list.</p>';
  h += '<div class="olk-summary"><span><b>' + rows.length + ' past due</b>' + (L.holds.ok ? ', <b>' + noReason + ' with no reason</b>' : '') + (nDiff ? ', ' + nDiff + ' with different items sent' : '') + '</span></div>';
  if (!L.holds.ok) h += '<div class="olk-note">Holds are not enabled yet, so hold reasons are not shown.</div>';
  h += '<div class="olk-window"><span>Orders placed in the last ' + OLK_LATE_DAYS + ' days (from ' + olkEsc(olkFmtDayYmd(L.cutoff) + ' ' + String(L.cutoff).slice(0, 4)) + '). <b>' + olkNum(L.scanned) + ' orders loaded.</b></span>'
    + '<span class="olk-loaded">Loaded ' + olkEsc(olkFmtTime(L.at)) + ' (' + olkAgo(L.at, now) + ')</span>'
    + '<button class="olk-btn" type="button" data-act="refresh"' + (_olk.lateBusy ? ' disabled' : '') + '>' + (_olk.lateBusy ? 'Refreshing...' : 'Refresh') + '</button></div>';
  if (L.refreshError) h += '<div class="olk-note" role="alert">The refresh failed (' + olkEsc(L.refreshError) + '). This is the list from the last successful load.</div>';
  if (L.ordersCut) h += '<div class="olk-note" role="alert">Safety limit reached: only ' + olkNum(L.scanned) + ' orders were read' + (L.lastPlacedMs != null ? ' (placed up to ' + olkEsc(olkFmtTime(L.lastPlacedMs)) + ')' : '') + '. Newer orders in the window are not on this list.</div>';
  if (L.parcelsCut) h += '<div class="olk-note" role="alert">Safety limit reached: only ' + olkNum(L.parcels) + ' courier records were read. Some orders may show as not booked when they are booked.</div>';
  if (!rows.length) h += '<div class="olk-empty">No late orders in the last ' + OLK_LATE_DAYS + ' days.</div>';
  else {
    h += '<table><thead><tr><th>Order</th><th>Placed</th><th>Due</th><th>Days late</th><th>Courier / stage</th><th>Hold reason</th><th>Expected</th></tr></thead><tbody>';
    rows.forEach(a => {
      const hd = holdMap[olkHoldKey(a.order.name)];
      const reason = hd ? olkEsc(hd.reason) : (L.holds.ok ? '<span class="olk-flag">' + olkWarn + 'No reason given</span>' : 'Not available');
      h += '<tr><td data-label="Order"><b>' + olkEsc(a.order.name) + '</b>' + (a.order.exchangeOf ? '<div class="olk-meta">Exchange against ' + olkEsc(a.order.exchangeOf) + '</div>' : '') + '</td>'
        + '<td data-label="Placed">' + olkEsc(olkFmtTime(a.order.createdMs)) + '</td><td data-label="Due">' + olkEsc(a.due.label) + '</td>'
        + '<td data-label="Days late" class="olk-latecell">' + a.daysLate + '</td><td data-label="Courier">' + olkEsc(olkCourierStageText(a)) + (a.diff ? '<div><span class="olk-diff">' + OLK_DIFF_TEXT + '</span></div><div class="olk-meta">Parcel has ' + olkEsc(a.items.extra.join(', ')) + ', not on the order</div>' : '') + '</td>'
        + '<td data-label="Hold reason">' + reason + '</td><td data-label="Expected">' + olkEsc(hd && hd.expectedDate ? olkHoldWhen(hd) : 'None') + '</td></tr>';
    });
    h += '</tbody></table>';
  }
  return h + '</div>' + olkSyncHtml(now);
}

function olkHoldsHtml() {
  const can = olkCanHold(), hs = _olk.holds;
  let h = '<div class="olk-card"><h2>Hold reasons</h2>';
  if (can) {
    h += '<p class="olk-sub">Set why an order is on hold and when it should move.</p>';
    h += '<form class="olk-form" id="olk-hold-form" novalidate><div><label for="olk-h-order">Order number</label><input type="text" id="olk-h-order" inputmode="text" autocomplete="off"></div>'
      + '<div><label for="olk-h-reason">Reason</label><select id="olk-h-reason">' + OLK_REASONS.map(r => '<option>' + olkEsc(r) + '</option>').join('') + '</select></div>'
      + '<div><label for="olk-h-date">Expected date</label><input type="date" id="olk-h-date"></div>'
      + '<div><label for="olk-h-note">Note (optional)</label><textarea id="olk-h-note" maxlength="200" placeholder="Short note for the team"></textarea></div>'
      + '<div><button class="olk-btn olk-primary" type="submit">Save</button><div class="olk-toast" id="olk-toast" role="status">' + olkEsc(_olk.holdMsg || '') + '</div></div></form>';
  } else {
    h += '<div class="olk-locked">Only Ops (Mustafa, Umair) can set hold reasons. You can see the recent list below.</div>';
  }
  h += '</div><div class="olk-card"><h3>Recent holds</h3>';
  if (!hs) h += '<div class="olk-empty">Loading holds...</div>';
  else if (!hs.ok) h += '<div class="olk-empty">Holds are not enabled yet.</div>';
  else if (!hs.list.length) h += '<div class="olk-empty">No holds have been set.</div>';
  else h += '<ul class="olk-hlist">' + hs.list.map(x => '<li><span><b>' + olkEsc(x.order || x._id) + '</b> ' + olkEsc(x.reason) + '<div class="olk-meta">' + (x.expectedDate ? 'Expected ' + olkEsc(olkHoldWhen(x)) : 'No expected date') + (x.note ? ' · ' + olkEsc(x.note) : '') + '</div></span><span class="olk-meta">' + olkEsc(String(x.setBy || '') + (x.setAt ? ', ' + olkFmtTime(olkMs(x.setAt)) : '')) + '</span></li>').join('') + '</ul>';
  return h + '</div>';
}

function olkLookupFormHtml() {
  return '<div class="olk-card"><h2>Order lookup</h2><p class="olk-sub">Enter an order number. No customer details are shown on this screen.</p>'
    + '<form class="olk-row" id="olk-search" novalidate><input type="search" id="olk-q" value="' + olkEsc(_olk.q) + '" aria-label="Order number" inputmode="text" autocomplete="off" placeholder="48213, #48213 or EX224118">'
    + '<button class="olk-btn olk-primary" type="submit">Search</button></form></div>';
}

function olkShellHtml() {
  const tabs = [['lookup', 'Order lookup'], ['late', 'Late orders'], ['hold', 'Hold reasons']];
  return '<div class="olk"><header class="olk-top"><div class="olk-brand">Support lookup<small>Read only</small></div></header>'
    + '<div class="olk-tabs" role="tablist">' + tabs.map(t => '<button type="button" role="tab" data-tab="' + t[0] + '" aria-selected="' + (_olk.tab === t[0]) + '">' + t[1] + '</button>').join('') + '</div>'
    + '<section id="olk-body"></section></div>';
}

function olkPaint() {
  const body = document.getElementById('olk-body');
  if (!body) return;
  const now = Date.now();
  let h = '';
  if (_olk.tab === 'lookup') {
    h = olkLookupFormHtml() + '<div id="olk-result">' + (_olk.busy ? '<div class="olk-card"><div class="olk-empty">Looking up...</div></div>' : olkLookupHtml(_olk.result, now)) + '</div>'
      + '<div class="olk-foot">Stage comes from courier events, never from Shopify \'fulfilled\'. Due dates: placed before 14:00 Mon to Sat is due the next working day, after 14:00 the working day after that. A Sunday order counts as Monday morning. Sundays and public holidays are skipped.</div>';
  } else if (_olk.tab === 'late') h = olkLateHtml(_olk.late, now);
  else h = olkHoldsHtml();
  body.innerHTML = h;
  if (typeof brgPanelMount === 'function') brgPanelMount();   // bridge hook: fills the panel (js/bridge.js)
  document.querySelectorAll('.olk-tabs button').forEach(b => b.setAttribute('aria-selected', String(b.getAttribute('data-tab') === _olk.tab)));
}

async function olkSearch() {
  const inp = document.getElementById('olk-q');
  _olk.q = inp ? inp.value : _olk.q;
  _olk.busy = true; olkPaint();
  try { _olk.result = await olkRunLookup(_olk.q); }
  catch (e) { _olk.result = { kind: 'error', err: olkErr(e) }; }
  _olk.busy = false; olkPaint();
}

/* Another screen opens one order here (js/courier-view.js). */
async function olkOpen(order) {
  _olk.tab = 'lookup'; _olk.q = order; _olk.result = null;
  await window.showPage('order-lookup');
  if (document.getElementById('olk-body')) return olkSearch();
  try { _olk.result = await olkRunLookup(order); } catch (e) { _olk.result = { kind: 'error', err: olkErr(e) }; }   // the new look: drawn again with the answer
  if (_olk.main && _olk.main.isConnected !== false) olkRenderPage(_olk.main);
}

/* Loads the late list once per session (cached in _olk.late, shown with its load time). force = the Refresh button. */
async function olkLoadLate(force) {
  if (_olk.lateBusy) return;
  if (_olk.late && !_olk.late.error && !force) return;
  const prev = _olk.late && !_olk.late.error ? _olk.late : null;
  _olk.lateBusy = true; _olk.lateProg = null;
  if (_olk.tab === 'late') olkPaint();
  try {
    _olk.late = await olkRunLate(p => { _olk.lateProg = p; if (!prev && _olk.tab === 'late') olkPaint(); });
  } catch (e) {
    _olk.late = prev ? Object.assign({}, prev, { refreshError: olkErr(e) }) : { error: olkErr(e) };
  }
  _olk.lateBusy = false;
  if (_olk.tab === 'late') olkPaint();
}

async function olkShowTab(t) {
  _olk.tab = t; olkPaint();
  if (t === 'late') await olkLoadLate(false);
  if (t === 'hold' && !_olk.holds) {
    _olk.holds = await olkReadHolds();
    if (_olk.tab === 'hold') olkPaint();
  }
}

async function olkSaveHold() {
  const g = id => { const e = document.getElementById(id); return e ? e.value : ''; };
  const msg = t => { _olk.holdMsg = t; const e = document.getElementById('olk-toast'); if (e) e.textContent = t; };
  if (!olkCanHold()) { msg('Only Ops can set hold reasons.'); return; }
  const s = olkSess();
  const b = olkHoldBuild(g('olk-h-order'), g('olk-h-reason'), g('olk-h-date'), g('olk-h-note'), s && s.name, Date.now());
  if (!b.ok) { msg(b.error); return; }
  // Unusual but possible, so it is asked, never refused: a date already past, or an order the app does not know (a failed read asks nothing).
  const ask = [];
  if (b.doc.expectedDate && b.doc.expectedDate < olkYmdOf(Date.now() + 5 * 3600000)) ask.push('The expected date ' + b.doc.expectedDate + ' is already past.');
  try { if (!(await olkFindOrder(olkParseOrder(g('olk-h-order')))).length) ask.push('Order ' + b.id + ' was not found in the app. Check the number.'); } catch (e) { /* not known: save as before */ }
  if (ask.length && !confirm(ask.join('\n') + '\n\nSave the hold anyway?')) { msg('Not saved. Nothing was changed.'); return; }
  try {
    await setDoc(doc(db, 'order_holds', b.id), b.doc);
    msg('Saved hold for ' + b.id + '.');
    _olk.holds = await olkReadHolds();
    if (_olk.late && !_olk.late.error) _olk.late.holds = _olk.holds;   // the cached late list picks up the new hold without re-reading the window
    olkPaint();
    const t = document.getElementById('olk-toast'); if (t) t.textContent = 'Saved hold for ' + b.id + '.';
  } catch (e) {
    msg(e && e.code === 'permission-denied' ? 'Holds are not enabled yet.' : 'The hold could not be saved (' + olkErr(e) + '). Nothing was changed.');
  }
}

function olkRenderPage(m) {
  if (!m) return;
  while (m.firstChild) m.removeChild(m.firstChild);
  if (!olkEnabled()) {
    const d = document.createElement('div');
    d.className = 'olk-card'; d.textContent = 'This page is not available for your account.';
    m.appendChild(d);
    return;
  }
  _olk.main = m;
  // New look (ui-kit/src/screens/OrderLookup.tsx), behind the per-user flag in js/kit-mount.js, ON TOP of this screen's own audience gate
  // (OLK_PILOT_USERS / olkEnabled, checked above, unchanged). Flag off (everyone today), the kit failing to load or throwing, or a hand-off
  // to the old screen (_olk.kitOff): olkRenderOld draws today's page, unchanged.
  if (!_olk.kitOff && typeof kitEnabled === 'function' && kitEnabled()) { olkRenderKit(m); return; }
  olkRenderOld(m);
}

function olkRenderOld(m) {
  while (m.firstChild) m.removeChild(m.firstChild);
  m.innerHTML = olkShellHtml();
  const root = m.firstChild;
  if (_olk.kitOff) root.insertAdjacentHTML('afterbegin', '<div class="olk-note"><button class="olk-btn" type="button" data-act="newlook">Back to the new look</button></div>');
  root.addEventListener('click', e => {
    const nl = e.target && e.target.closest ? e.target.closest('[data-act="newlook"]') : null;
    if (nl) { _olk.kitOff = false; olkRenderPage(m); return; }
    const b = e.target && e.target.closest ? e.target.closest('.olk-tabs button') : null;
    if (b) { olkShowTab(b.getAttribute('data-tab')); return; }
    const r = e.target && e.target.closest ? e.target.closest('[data-act="refresh"]') : null;
    if (r) olkLoadLate(true);
  });
  root.addEventListener('submit', e => {
    e.preventDefault();
    const id = e.target && e.target.id;
    if (id === 'olk-search') olkSearch();
    else if (id === 'olk-hold-form') olkSaveHold();
  });
  olkShowTab(_olk.tab);
}

/* ======================================================================================================================
   PART 4: the new look (ui-kit/src/screens/OrderLookup.tsx). READ ONLY.
   The kit screen is a view. Every read goes through THIS file's own functions (olkRunLookup, olkRunLate, olkReadHolds: the same queries,
   the same stage / due-date / late rules, the same session cache _olk.late), and every row it draws is made from the objects those return.
   There is NO write path here: hold reasons stay on the old screen, and "Set a hold" hands the page over to olkRenderOld (the old form,
   olkSaveHold and its one write are unchanged). Plain data in and out: the kit gets strings and numbers, never a document.
   ====================================================================================================================== */
const OLK_KIT_PAGE = 50;   // late rows drawn per part; "Show more" adds this many (the whole list is never drawn at once)

function olkKitHold(hd) { return hd ? { reason: hd.reason || '', expected: hd.expectedDate ? olkHoldWhen(hd) : '', note: hd.note || '' } : null; }

/* One late row, as plain strings. Same fields the old late table prints. */
function olkKitLateRow(a, holdMap) {
  const hd = holdMap[olkHoldKey(a.order.name)];
  return { name: a.order.name, exchangeOf: a.order.exchangeOf || '', placed: olkFmtTime(a.order.createdMs), due: a.due.label, daysLate: a.daysLate,
    courier: olkCourierStageText(a), stage: a.stage, diff: !!a.diff, diffExtra: a.diff ? a.items.extra.join(', ') : '', hold: olkKitHold(hd) };
}

/* The late list as the kit shows it: rows + the window facts the old card prints. The counts (past due / no reason / different items) are
   counted by the kit's logic from these rows; tests/kit-order-lookup.test.js proves they equal the numbers olkLateHtml prints. */
function olkKitLateModel(L, now) {
  const holdMap = {}; ((L.holds && L.holds.list) || []).forEach(x => { holdMap[x._id] = x; });
  const cut = L.cutoff ? olkFmtDayYmd(L.cutoff) + ' ' + String(L.cutoff).slice(0, 4) : '';
  return { rows: L.rows.map(a => olkKitLateRow(a, holdMap)), holdsOk: !!(L.holds && L.holds.ok), scanned: L.scanned, scannedText: olkNum(L.scanned), parcels: L.parcels, days: OLK_LATE_DAYS, from: cut,
    loadedText: olkFmtTime(L.at), loadedAgo: olkAgo(L.at, now), refreshError: L.refreshError || '', via: L.via, loadMs: L.loadMs,
    ordersCut: L.ordersCut ? 'Safety limit reached: only ' + olkNum(L.scanned) + ' orders were read' + (L.lastPlacedMs != null ? ' (placed up to ' + olkFmtTime(L.lastPlacedMs) + ')' : '') + '. Newer orders in the window are not on this list.' : '',
    parcelsCut: L.parcelsCut ? 'Safety limit reached: only ' + olkNum(L.parcels) + ' courier records were read. Some orders may show as not booked when they are booked.' : '',
    sync: olkSyncText(now) };
}

function olkKitHoldsModel(hs) {
  return { ok: !!(hs && hs.ok), list: ((hs && hs.list) || []).map(x => ({ order: x.order || x._id, reason: x.reason || '', expected: x.expectedDate ? olkHoldWhen(x) : '', note: x.note || '' })) };
}

/* A looked-up order (the old olkLookupHtml, as data). kind bad / none / many / error carry the same words as the old card. */
function olkKitLookupModel(r, now) {
  if (!r) return null;
  if (r.kind !== 'ok') return { kind: r.kind, shown: r.shown || '', err: r.err || '' };
  const a = olkAssemble(r.model, r.px, r.holidays, now, r.lines), o = a.order;
  const hd = r.hold && r.hold.hold;
  return { kind: 'ok', name: o.name, exchangeOf: o.exchangeOf || '', placed: o.createdMs != null ? olkFmtTime(o.createdMs) : '', stage: a.stage, late: !!a.late, daysLate: a.daysLate || 0,
    items: (r.lines || []).map(l => ({ label: String(l.sku || l.product_title || 'Item'), qty: Number(l.quantity) || 0, refunded: Number(l.refunded_quantity) || 0 })),
    due: a.due ? { label: a.due.label, why: a.due.why + (a.stage === 'Cancelled' ? '. Cancelled, no longer due' : '') } : null,
    diff: !!a.diff, diffText: OLK_DIFF_TEXT, hold: olkKitHold(hd),
    parcels: a.parcels.map(p => ({ no: p.no, stage: p.stage, courier: p.courier, tracking: p.tracking || '', skus: (p.skus || []).map(x => ({ sku: x.sku, qty: x.qty })), itemsText: p.skus && p.skus.length ? '' : (p.items || ''),
      steps: p.steps.map(t => ({ label: t.label, text: t.text, done: !!t.done })) })),
    noParcel: a.parcels.length ? null : { courier: a.stage === 'Cancelled' ? 'None, order cancelled' : 'None yet' },
    hidden: a.hidden.map(olkHiddenText), notes: olkNotesOf(a), sync: olkSyncText(now) };
}

function olkKitVm() {
  const now = Date.now();
  return { canHold: olkCanHold(), tab: _olk.tab, q: _olk.q, page: OLK_KIT_PAGE, days: OLK_LATE_DAYS,
    lookup: _olk.result ? olkKitLookupModel(_olk.result, now) : null,
    late: _olk.late && !_olk.late.error ? olkKitLateModel(_olk.late, now) : null,
    holds: _olk.holds ? olkKitHoldsModel(_olk.holds) : null };
}

/* What the kit may call. Reads only; openOld is the one hand-off to today's screen (which owns the hold form and its write). */
function olkKitActions() {
  return {
    setTab(t) { _olk.tab = t; },
    async lookup(q) {
      _olk.q = q;
      try { _olk.result = await olkRunLookup(q); } catch (e) { _olk.result = { kind: 'error', err: olkErr(e) }; }
      return olkKitLookupModel(_olk.result, Date.now());
    },
    /* The late list, once per page session (the same _olk.late cache the old tab fills); force = Refresh. Resolves {model} or {error}. */
    loadLate(force, onProgress) {
      if (_olk.late && !_olk.late.error && !force) return Promise.resolve({ model: olkKitLateModel(_olk.late, Date.now()) });
      if (_olk.latePromise) return _olk.latePromise;
      const prev = _olk.late && !_olk.late.error ? _olk.late : null;
      const p = olkRunLate(pr => { if (onProgress) onProgress(pr); }).then(L => { _olk.late = L; return { model: olkKitLateModel(L, Date.now()) }; }).catch(e => {
        if (prev) { _olk.late = Object.assign({}, prev, { refreshError: olkErr(e) }); return { model: olkKitLateModel(_olk.late, Date.now()) }; }
        _olk.late = { error: olkErr(e) };
        return { error: olkErr(e) };
      }).then(x => { _olk.latePromise = null; return x; });
      _olk.latePromise = p;
      return p;
    },
    async loadHolds() { _olk.holds = await olkReadHolds(); return olkKitHoldsModel(_olk.holds); },
    openOld(tab) { _olk.tab = tab || 'hold'; _olk.kitOff = true; const m = _olk.main; if (m && m.isConnected !== false) { kitUnmount(m.firstChild); olkRenderOld(m); } }
  };
}

function olkRenderKit(m) {
  m.innerHTML = '<div id="olk-kit-host"></div>';
  const host = document.getElementById('olk-kit-host');
  kitMount(host, 'OrderLookup', { vm: olkKitVm(), actions: olkKitActions() }, () => { if (host.isConnected !== false) olkRenderOld(m); });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { olkPageAll, olkNum, olkParcelSkus, olkOrderSkus, olkItemCheck, olkApplyItems, olkSkuKey, olkMs, olkPkt, olkDueOf, olkDaysLate, olkParseOrder, olkPostexRefs, olkBaseRef, olkHoldKey, olkStageOfPostex, OLK_FROM_PS, olkShipStage, olkPostexParcel, olkShopifyParcel, olkParcels, olkOrderStage, olkOrderModel, olkNameFromParcels, olkParcelsOf, olkFsValue, olkFsDocs, olkSlices, olkAssemble, olkCourierStageText, olkLateRows, olkHoldBuild, olkSyncMs, olkFmtTime, olkHolSet, OLK_FIXED_HOLIDAYS, OLK_REASONS };
}
