/* shopify-fulfil: the ONE definition of the courier/identity fields a shopify_orders document carries for the
 * Support order lookup (js/order-lookup.js). Added Dec 2026, additive only: a document that lacks these fields keeps
 * working, and nothing here rewrites or deletes an existing field.
 *
 *   name          Shopify order name: "#48213" or "EX224118" (exchange orders).
 *   tags          the order's tags as a list (at most 20, 40 characters each).
 *   exchange_of   "#48102" when this is an exchange order against that order, else "". Parsed from the
 *                 "Associated order:#n" tag, so the free-text note is never stored.
 *   fulfillments  small objects: {id, status, shipment_status, tracking_company, tracking_number, tracking_url,
 *                 created_at, updated_at, events:[{status, at}]}. No address, no customer field.
 *   main_item     Hub Today (Dec 2026): {title (80), product_type (40), qty} of the FIRST line item, product fields only; absent when the payload has no line items.
 *   fulfil_open   server-side helper: true while the order is not cancelled and has a live fulfilment that is not yet
 *                 delivered. The 4-hourly refresh uses it to pick the orders whose parcels need a re-read.
 *
 * "fulfilled" in Shopify (order.fulfillment_status) says nothing about pickup: it is NOT used here. The app decides
 * the stage from the courier data (js/order-lookup.js).
 *
 * Pure functions (no I/O) except refreshOpenFulfilments, which only READS Shopify (GET) and writes Firestore.
 * Shopify is never written to. The REST field names are modelled on the Shopify REST fulfillment object and the
 * fulfillment events endpoint; they were NOT checked against a live payload (no credentials in the build sandbox).
 */
"use strict";

const MAX_FULFILMENTS = 12;
const MAX_EVENTS = 12;

const str = (v, n) => (v == null ? "" : String(v).slice(0, n));

function parseTags(tags) {
  const list = Array.isArray(tags) ? tags : String(tags || "").split(",");
  return list.map((t) => str(t, 40).trim()).filter(Boolean).slice(0, 20);
}

// "Associated order:#48102" (any case, optional space and hash) -> "#48102"; else "".
function exchangeOf(tagList) {
  for (const t of tagList || []) {
    const m = /^associated order\s*:\s*#?\s*(\d{1,10})\s*$/i.exec(String(t));
    if (m) return "#" + m[1];
  }
  return "";
}

function mapEvents(rows) {
  const out = [];
  for (const e of rows || []) {
    const status = str(e && e.status, 40).toLowerCase();
    const at = str(e && (e.happened_at || e.created_at || e.at), 40);
    if (status) out.push({ status, at });
  }
  out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return out.slice(-MAX_EVENTS);
}

function mapFulfilment(f, prev) {
  const own = Array.isArray(f && f.events) ? mapEvents(f.events) : [];
  const kept = prev && Array.isArray(prev.events) ? prev.events : [];
  return {
    id: str(f && f.id, 30),
    status: str(f && f.status, 20).toLowerCase(),
    shipment_status: str((f && f.shipment_status) || "", 40).toLowerCase(),
    tracking_company: str(f && f.tracking_company, 60),
    tracking_number: str((f && f.tracking_number) || ((f && f.tracking_numbers) || [])[0], 80),
    tracking_url: str((f && f.tracking_url) || ((f && f.tracking_urls) || [])[0], 300),
    created_at: str(f && f.created_at, 40),
    updated_at: str(f && f.updated_at, 40),
    events: own.length ? own : kept,
  };
}

// Same stage rule the app uses, reduced to "is this fulfilment delivered?" for the fulfil_open helper.
function isDelivered(f) {
  if (f.shipment_status === "delivered") return true;
  return (f.events || []).some((e) => e.status === "delivered");
}

/* order: a REST orders.json order. prevFulfillments: the list already stored (so events fetched earlier are not lost
 * when a payload carries none). Returns the additive fields. */
/* Hub Today (Dec 2026): the first line item by position, product fields only (no customer data): {title (80), product_type (40), qty}. opts.itemOf(li) may
 * return {title, product_type} from a better source (the sync's product map, or the stored shopify_line_items doc in the refresh); else the payload's own
 * title is used and product_type is "". Returns null when the payload carries no line items (a narrow read, or an order with none), so nothing is ever wiped. */
function mainItemOf(order, opts) {
  const lines = order && order.line_items;
  if (!Array.isArray(lines) || !lines.length || !lines[0]) return null;
  const li = lines[0];
  const alt = (opts && typeof opts.itemOf === "function" && opts.itemOf(li)) || {};
  const title = str(alt.title || li.title || li.name, 80);
  const qty = parseInt(li.quantity, 10);
  return { title, product_type: str(alt.product_type, 40), qty: qty > 0 ? qty : 0 };
}

function orderFulfilFields(order, prevFulfillments, opts) {
  const o = order || {};
  const prevById = new Map((prevFulfillments || []).map((p) => [String(p.id), p]));
  const list = (Array.isArray(o.fulfillments) ? o.fulfillments : [])
    .slice(0, MAX_FULFILMENTS)
    .map((f) => mapFulfilment(f, prevById.get(String(f && f.id))));
  const tags = parseTags(o.tags);
  const live = list.filter((f) => f.status !== "cancelled");
  const out = {
    name: o.name ? str(o.name, 40) : "",
    tags,
    exchange_of: exchangeOf(tags),
    fulfillments: list,
    fulfil_open: !o.cancelled_at && live.some((f) => !isDelivered(f)),
  };
  // Hub Today (Dec 2026): how the order is paid ("Cash on Delivery", "Bank Deposit", ...), gateway NAMES only, no personal data. Present only when the
  // payload carries the field: the narrow open-order read (NARROW_FIELDS) has none, and must never overwrite the stored list with an empty one.
  if (Array.isArray(o.payment_gateway_names)) out.payment_gateway_names = o.payment_gateway_names.map((g) => str(g, 60)).filter(Boolean).slice(0, 5);
  const mi = mainItemOf(o, opts);
  if (mi) out.main_item = mi;
  return out;
}

// Empty values count as "missing" so an order with nothing to say is not rewritten on every refresh.
const norm = (v) => {
  if (v === undefined || v === null || v === "" || v === false) return null;
  if (Array.isArray(v) && !v.length) return null;
  return JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.keys(x).sort().reduce((a, key) => { a[key] = x[key]; return a; }, {}) : x));   // key order never counts (Firestore returns map keys sorted)
};
function diffFulfil(existing, next) {
  const out = {};
  for (const k of Object.keys(next)) if (norm(existing && existing[k]) !== norm(next[k])) out[k] = next[k];
  return out;
}

/* ---- the open-order pass of the scheduled refresh (read-only against Shopify) ---------------------------------
 * Selects shopify_orders.fulfil_open == true (a single-field equality: no index to publish), re-reads those orders
 * from Shopify in batches by id with a narrow `fields` list, and for each live, undelivered fulfilment of a courier
 * that is not PostEx fetches its events: GET /orders/{id}/fulfillments/{fid}/events.json (read_orders scope, the
 * same one the order sync already uses). Capped per run so the schedule stays inside its budget. */
const NARROW_FIELDS = "id,name,tags,cancelled_at,fulfillments";
const BATCH = 50;

async function refreshOpenFulfilments(opts) {
  const { db, token, store, apiVersion } = opts;
  const fetchFn = opts.fetchFn || fetch;
  const maxOrders = opts.maxOrders || 400;
  const maxEventCalls = opts.maxEventCalls || 60;
  const leftMs = opts.leftMs || (() => 1e9);
  const TS = opts.ts;
  const c = { open_seen: 0, open_changed: 0, event_calls: 0, event_calls_failed: 0, stopped: null };
  const hdr = { headers: { "X-Shopify-Access-Token": token } };

  const snap = await db.collection("shopify_orders").where("fulfil_open", "==", true).limit(maxOrders).get();
  const docs = [];
  snap.forEach((d) => docs.push({ id: d.id, data: d.data() || {} }));
  c.open_seen = docs.length;
  const writer = db.bulkWriter();

  for (let i = 0; i < docs.length; i += BATCH) {
    if (leftMs() < 4000) { c.stopped = "time_budget"; break; }
    const slice = docs.slice(i, i + BATCH);
    const url = `https://${store}/admin/api/${apiVersion}/orders.json?status=any&limit=${BATCH}&ids=${slice.map((d) => d.id).join(",")}&fields=${NARROW_FIELDS}`;
    const res = await fetchFn(url, hdr);
    if (!res.ok) { c.stopped = "shopify_" + res.status; break; }
    const orders = (await res.json()).orders || [];
    const byId = new Map(orders.map((o) => [String(o.id), o]));
    for (const d of slice) {
      const o = byId.get(d.id);
      if (!o) continue;
      for (const f of o.fulfillments || []) {
        const co = String(f.tracking_company || "") + " " + String(f.tracking_url || "");
        const wanted = f.status !== "cancelled" && f.shipment_status !== "delivered" && !/postex/i.test(co);
        if (!wanted || c.event_calls >= maxEventCalls || leftMs() < 4000) continue;
        c.event_calls++;
        try {
          const er = await fetchFn(`https://${store}/admin/api/${apiVersion}/orders/${o.id}/fulfillments/${f.id}/events.json`, hdr);
          if (er.ok) f.events = (await er.json()).fulfillment_events || [];
          else c.event_calls_failed++;
        } catch (_) { c.event_calls_failed++; }
      }
      const next = orderFulfilFields(o, d.data.fulfillments);
      const diff = diffFulfil(d.data, next);
      // never replace a stored name with an empty one (a narrow payload that lacked it)
      if (!next.name) delete diff.name;
      if (Object.keys(diff).length) {
        writer.update(db.collection("shopify_orders").doc(d.id), Object.assign(diff, { fulfil_synced_at: TS }));
        c.open_changed++;
      }
    }
  }
  await writer.close();
  return c;
}

module.exports = { orderFulfilFields, mainItemOf, diffFulfil, parseTags, exchangeOf, mapEvents, mapFulfilment, isDelivered, refreshOpenFulfilments, NARROW_FIELDS };
