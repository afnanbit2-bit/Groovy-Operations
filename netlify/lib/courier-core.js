/* courier-core: the nightly courier count, PostEx and Bridge side by side. Pure: no database, no clock of its own. Prefix crc.
   Read by netlify/functions/courier-count-background.js; runs in a browser too (after js/parcel-stage.js). Rules in words: docs/claude/courier-performance.md.

   A parcel has ONE outcome:
     delivered  the courier says so
     later      delivered, and the order had a refund after that (sent back later)
     refused    the courier says Return; or never delivered, the order not cancelled, and refunded after the parcel was sent
     back       on the way back
     moving     everything else that was sent
   Unbooked and cancelled are not parcels. */
"use strict";
const _crcStage = typeof psStage === "function" ? psStage : require("../../js/parcel-stage.js").psStage;

const CRC_DAY_MS = 86400000, CRC_PKT_MS = 5 * 3600000;
const CRC_READ = 80;         // days read each night. A month's last parcels are then 35 days old (settled) when the month is counted for the last time
const CRC_READ_FIRST = 140;  // the first time: 90 settled days, and the margin
const CRC_MARGIN = 14;       // an order can be sent some days after it was placed: the first 14 days read are not complete, so they are not counted
const CRC_QUIET = 14;        // no update for this many days = on the "No update" list
const CRC_KEEP = 400;        // days kept
const CRC_STILL_MAX = 600;
const CRC_MAX_BYTES = 800000;
// one day of one courier: [sent, delivered, refused, later, back, moving, no update, then parcels delivered after 0, 1, ... 20 or more days]
const CRC_OUT = ["sent", "delivered", "refused", "later", "back", "moving", "still"], CRC_TIMES = 21;

/* A date as the sources write it. Text without a zone is Pakistan time. null = no date. */
function crcMs(v) {
  if (typeof v === "number") return v > 0 ? v : null;
  const s = String(v || "").trim(), t = s ? Date.parse(/^\d{4}-\d\d-\d\d$/.test(s) ? s + "T00:00:00+05:00" : /(Z|[+-]\d\d:?\d\d)$/i.test(s) ? s : s.replace(" ", "T") + "+05:00") : NaN;
  return isNaN(t) ? null : t;
}
const crcDay = (ms) => new Date(ms + CRC_PKT_MS).toISOString().slice(0, 10);
const crcAdd = (day, n) => new Date(Date.parse(day + "T00:00:00Z") + n * CRC_DAY_MS).toISOString().slice(0, 10);
const crcGap = (a, b) => Math.round((Date.parse(crcDay(b)) - Date.parse(crcDay(a))) / CRC_DAY_MS);
/* "#215862_2", "EX224278", 215862 -> the order's number. One number is never both an order and an exchange. */
const crcNo = (ref) => String(ref == null ? "" : ref).trim().replace(/_\d{1,2}$/, "").replace(/\D/g, "");
const crcCity = (c) => String(c || "").trim().replace(/\s+/g, " ").toLowerCase().replace(/(^|[\s(.-])[a-z]/g, (x) => x.toUpperCase()).slice(0, 40) || "No city";

function crcPostex(d) {
  const stage = _crcStage(d), sent = crcMs(d.orderPickupDate) || crcMs(d.transactionDate);
  if (stage === "unbooked" || stage === "cancelled" || !sent) return null;
  // The first line of statusHistory is when WE first looked, not a change. PostEx also fills orderDeliveryDate on returned parcels: read only when delivered.
  const h = Array.isArray(d.statusHistory) && d.statusHistory.length > 1 ? crcMs(d.statusHistory[d.statusHistory.length - 1].at) : null;
  return { c: "PostEx", n: String(d.trackingNumber || d.id), o: String(d.orderRefNumber || ""), sent, city: crcCity(d.cityName), last: Math.max(h || 0, sent),
    out: stage === "delivered" ? "delivered" : stage === "returned" ? "refused" : stage === "out_for_return" ? "back" : "moving",
    done: stage === "delivered" ? crcMs(d.orderDeliveryDate) || h : null };
}
function crcFulfilment(f, o) {   // a Bridge parcel as Shopify has it
  const ev = (f.events || []).map((e) => ({ s: e.status, at: crcMs(e.at) })).filter((e) => e.at), sent = crcMs(f.created_at);
  const end = ev.find((e) => e.s === "delivered"), delivered = !!end || f.shipment_status === "delivered";
  if (!sent || (o.cancelled_at && !delivered)) return null;
  return { c: "Bridge", n: String(f.tracking_number || f.id), o: String(o.name || "#" + o.order_number), sent, last: ev.reduce((m, e) => Math.max(m, e.at), sent),
    out: delivered ? "delivered" : "moving", done: delivered ? (end && end.at) || crcMs(f.updated_at) : null };
}
function crcBridge(d) {   // a Bridge parcel booked in this app (bridge_parcels)
  const sent = crcMs(d.bookedAt), ch = (d.audit || []).filter((a) => / -> /.test(a.detail || "")).pop(), last = Math.max((ch && ch.at) || 0, sent || 0);
  if (!sent || !d.trackingNumber || ["unbooked", "booking", "failed", "cancelled"].includes(d.stage)) return null;
  return { c: "Bridge", n: String(d.trackingNumber), o: "#" + String(d.orderNumber || d.id).replace(/^#/, ""), sent, last,
    out: d.stage === "delivered" ? "delivered" : d.stage === "returned" ? "refused" : d.stage === "ofr" ? "back" : "moving", done: d.stage === "delivered" ? last : null };
}

/* {postex, orders, bridge}: documents with their id. -> {list, noCourier, missing} */
function crcParcels(x) {
  const all = new Map(), px = new Set(), since = crcMs(x.start), byNo = new Map();
  let noCourier = 0, missing = 0;
  x.postex.forEach((d) => { const p = crcPostex(d), n = String(d.trackingNumber || d.id); px.add(n); if (p) all.set(n, p); });
  x.orders.forEach((o) => {
    byNo.set(crcNo(o.order_number || o.name), o);
    if (!Array.isArray(o.fulfillments)) { if (!o.cancelled_at) noCourier++; return; }   // not known, which is not "none"
    o.fulfillments.forEach((f) => {
      const n = String(f.tracking_number || f.id), who = f.tracking_company + " " + f.tracking_url;
      if (f.status === "cancelled" || px.has(n)) return;
      if (/postex/i.test(who)) { missing++; return; }   // Shopify names a PostEx parcel that our PostEx copy does not have
      const p = /bridge/i.test(who) ? crcFulfilment(f, o) : null;
      if (p) all.set(n, p);
    });
  });
  x.bridge.forEach((d) => {
    const n = String(d.trackingNumber || ""), p = crcBridge(d), had = all.get(n);
    if (!p) { if (d.stage === "cancelled" && had && had.out !== "delivered") all.delete(n); return; }
    if (had) { if (had.out !== "delivered") Object.assign(had, { out: p.out, done: p.done, last: Math.max(had.last, p.last) }); } else if (p.sent >= since) all.set(n, p);
  });
  // Refunds. A refund does not say which parcel it is for, so one order's refund explains ONE parcel: the one the courier already says came back;
  // else one that was never delivered (on the way back first, then the newest); else the last one delivered.
  const groups = new Map(), list = [...all.values()];
  list.forEach((p) => { const k = crcNo(p.o); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); });
  groups.forEach((ps, k) => {
    const o = byNo.get(k), at = o && !o.cancelled_at && crcMs(o.refunded_at);
    if (!at || ps.some((p) => p.out === "refused")) return;
    const open = ps.filter((p) => p.out !== "delivered" && at > p.sent).sort((a, b) => (b.out === "back") - (a.out === "back") || b.sent - a.sent)[0];
    if (open) { open.out = "refused"; return; }
    const got = ps.filter((p) => p.out === "delivered" && at > (p.done || p.last)).sort((a, b) => (b.done || b.last) - (a.done || a.last))[0];
    if (got) got.out = "later";
  });
  return { list, noCourier, missing };
}

/* One night's count. x: {now, start (the first day read), postex, orders, bridge} */
function crcCount(x) {
  const from = crcAdd(x.start, CRC_MARGIN), days = {}, cities = {}, still = [], r = crcParcels(x);
  r.list.forEach((p) => {
    const day = crcDay(p.sent), quiet = (p.out === "moving" || p.out === "back") && x.now - p.last >= CRC_QUIET * CRC_DAY_MS;
    if (quiet) still.push({ c: p.c, n: p.n, o: p.o, city: p.city || "", s: day, u: crcDay(p.last), b: p.out === "back" ? 1 : 0 });
    if (day < from) return;
    const d = (days[day] = days[day] || {}), a = (d[p.c] = d[p.c] || new Array(CRC_OUT.length + CRC_TIMES).fill(0));
    a[0]++; a[CRC_OUT.indexOf(p.out)]++; if (quiet) a[6]++;
    if (p.done) a[CRC_OUT.length + Math.min(CRC_TIMES - 1, Math.max(0, crcGap(p.sent, p.done)))]++;
    if (p.c !== "PostEx") return;   // Bridge gives no city
    const m = (cities[day.slice(0, 7)] = cities[day.slice(0, 7)] || {}), c = (m[p.city] = m[p.city] || [0, 0, 0]);   // sent, delivered (later ones too), refused
    c[0]++; if (p.out === "delivered" || p.out === "later") c[1]++; else if (p.out === "refused") c[2]++;
  });
  still.sort((a, b) => (a.u < b.u ? -1 : a.u > b.u ? 1 : a.n < b.n ? -1 : 1));
  return { start: x.start, from, days, cities, still: still.slice(0, CRC_STILL_MAX), stillMore: Math.max(0, still.length - CRC_STILL_MAX), noCourier: r.noCourier, missing: r.missing };
}

/* The night's count over what was kept. Days and months that were read only in part keep their last count. */
function crcMerge(old, now, n) {
  const oldest = crcAdd(crcDay(now), -CRC_KEEP), days = {}, cities = {}, whole = (m) => m + "-01" >= n.from;
  const o = old || {};
  Object.keys(o.days || {}).forEach((d) => { if (d < n.from && d >= oldest) days[d] = o.days[d]; });
  Object.keys(o.cities || {}).forEach((m) => { if (!whole(m) && m >= oldest.slice(0, 7)) cities[m] = o.cities[m]; });
  Object.keys(n.cities).forEach((m) => { if (whole(m)) cities[m] = n.cities[m]; });
  return Object.assign({}, n, { days: Object.assign(days, n.days), cities });
}

/* The document. The count is one text: as fields, 400 days and the cities would pass Firestore's 40,000 index entries. */
function crcPack(now, r) {
  const data = JSON.stringify(r), size = new TextEncoder().encode(data).length;
  if (size > CRC_MAX_BYTES) throw new Error("the count is too big to save: " + size + " bytes");
  return { v: 1, at: now, data };
}
const crcUnpack = (d) => (d && d.data ? JSON.parse(d.data) : null);   // damaged text throws: a year of days is never replaced by an empty start

/* Exchanges -> {p: {exchange id: original id}, need: [order numbers not among these orders]} */
function crcPairs(orders, known) {
  const byNo = new Map(orders.map((o) => [crcNo(o.order_number || o.name), String(o.id)])), p = {}, need = new Set();
  orders.forEach((o) => {
    const k = o.exchange_of && crcNo(o.exchange_of);
    if (!k || (known && known[o.id])) return;
    if (byNo.has(k)) p[o.id] = byNo.get(k); else need.add(Number(k));
  });
  return { p, need: [...need] };
}
const CRC_PAIRS_MAX = 15000;   // each pair is two index entries; the limit is 40,000. Order ids grow, so the oldest go first
function crcPairsKeep(a, b) {
  const all = Object.assign({}, a, b), ids = Object.keys(all).sort((x, y) => x - y).slice(-CRC_PAIRS_MAX);
  return Object.fromEntries(ids.map((id) => [id, all[id]]));
}

if (typeof module !== "undefined" && module.exports) module.exports = { CRC_READ, CRC_READ_FIRST, CRC_MARGIN, CRC_KEEP, CRC_STILL_MAX, CRC_PAIRS_MAX, CRC_MAX_BYTES, crcMs, crcDay, crcAdd, crcNo, crcCity, crcParcels, crcCount, crcMerge, crcPack, crcUnpack, crcPairs, crcPairsKeep };
