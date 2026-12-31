/* bridge-core: Bridge courier (oyeah.pk) booking, cancel, label, cities, tracking sync. SERVER SIDE ONLY.
 *
 * Required by netlify/functions/bridge-{book,cancel,label,cities}.js and bridge-sync-background.js. Lives OUTSIDE
 * netlify/functions so Netlify does not treat it as a function; esbuild bundles it into each caller.
 *
 * TWO MODES. Stand-in (the default): book, cancel, label and shipper advice NEVER touch the network; they return fake
 * `TEST-` tracking numbers and a fake label. Live: only when BRIDGE_BOOKING_LIVE === 'live' (exactly that string).
 * Reads (cities, tracking) use the real API when BRIDGE_CLIENT_ID and BRIDGE_API_TOKEN exist, else the stand-in fixtures.
 *
 * Env (Netlify only, never in code): BRIDGE_CLIENT_ID, BRIDGE_API_TOKEN, BRIDGE_API_BASE (default https://oyeah.pk),
 * BRIDGE_BOOKING_LIVE, BRIDGE_SYNC_WRITE ('live' lets the poller write), BRIDGE_SHIPMENT_SERVICE (the `shipment_services`
 * value for Bridge itself; UNKNOWN, a live booking is refused without it so it cannot route through another courier),
 * BRIDGE_TU_BOOKING_OFF ('yes' = the owner confirms Trade Unleashed no longer books Bridge; a live booking is refused without it).
 *
 * Request field names come from the public Postman collection (bookingapi, cancelapi, trackingapi, ...). UNVERIFIED: every
 * response shape (the collection has none except shipperadvise) and the `shipment_services` value for Bridge itself. Responses are parsed defensively (first matching key, any depth), the raw
 * response is kept (secret and consignee keys removed) and anything unrecognised fails CLOSED. Edit the tables below once
 * a real response has been seen: BRG_PATHS, BRG_KEYS. BRG_STATUS_MAP holds the words seen in the portal UI (not API-verified).
 *
 * Firestore (Admin SDK only, no client rule can write): bridge_parcels/{orderNumber}, bridge_audit/{id} (every action,
 * also refusals), bridge_sync_meta/last_run. The token is never logged, stored or returned (scrub()).
 */
"use strict";

// ── tables to edit once real responses are seen ─────────────────────────────────────────────
const BRG_PATHS = {
  book: "/bookingapi", cities: "/citiesapi", track: "/trackingapi", bulk: "/bulktrackingapi",
  cancel: "/cancelapi", label: "/pdfapi", charges: "/charges", advise: "/shipperadvise",
};
// Same stage keys as _POSTEX_PIPELINE in js/fulfillment.js, plus 'unknown' (a status nobody mapped yet).
const BRG_STAGES = ["unbooked", "booked", "warehouse", "transit", "ofd", "attempted", "delivered", "ofr", "returned", "cancelled", "unknown"];
// Bridge status text -> stage. WORDS VERIFIED FROM THE PORTAL UI (read-only look, Dec 2026), NOT from API responses: whether the
// API sends these same words is UNVERIFIED. Portal order statuses: Pending, Booked, Dispatched, Shipped, Out for delivery,
// Attempted, Re-Attempted, Delivered, Returned Confirmed; the dashboard also shows Returned and Cancelled. Keys are in
// normalised form (see normStatus: lower case, underscores/dashes/spaces collapsed to one space, "Dated: ..." tail cut off).
// Choices (ours, not Bridge's): Pending -> unbooked (an order not yet booked, like PostEx "pending"); Dispatched and Shipped ->
// transit (_POSTEX_PIPELINE also puts "dispatch" in transit; 'warehouse' means picked up / at warehouse, which Bridge never says).
const BRG_STATUS_MAP = {
  "pending": "unbooked",
  "booked": "booked", "consignment booked no tracking": "booked",
  "dispatched": "transit", "shipped": "transit",
  "out for delivery": "ofd",
  "attempted": "attempted", "re attempted": "attempted", "reattempted": "attempted",
  "delivered": "delivered",
  "returned": "returned", "returned confirmed": "returned",
  "cancelled": "cancelled", "canceled": "cancelled",
};
// Statuses after which nothing more happens. "Returned" alone is NOT final: only "Returned Confirmed" is.
const BRG_FINAL_STATUS = ["delivered", "returned confirmed", "cancelled", "canceled"];
// Tracking number shapes seen in the portal: city prefix + digits (KHI10535824) or 12 digits. SOFT check only: logs, never rejects.
const BRG_TRACKING_SHAPES = [/^[A-Za-z]{2,5}\d{6,}$/, /^\d{12}$/];
// Key names tried (any depth) when reading a response.
const BRG_KEYS = {
  orderId: ["order_id", "orderid", "orderId", "id"],   // Bridge's own order id in a booking answer (UNVERIFIED which key it uses)
  tracking: ["tracking_number", "trackingNumber", "tracking_no", "tracking", "cn_number", "cn", "consignment_number", "consignment_no"],
  status: ["status", "current_status", "currentStatus", "shipment_status", "order_status", "tracking_status"],
  city: ["id", "city_id", "cityId"], cityName: ["name", "city_name", "cityName", "city"],
};
const CANCELABLE = ["unbooked", "booked"];                       // before pickup
const TERMINAL = ["cancelled", "failed", "delivered", "returned"]; // no longer open (the poller skips them)
const REBOOKABLE = ["cancelled", "failed"];                      // a new booking may replace these
// The ONE allow-list: may book, cancel, print a label and read cities. Adding a person = one line here + the same email in the bridge_parcels read rule.
const BRIDGE_USERS = ["afnan@groovy.op", "ammar@groovy.op", "mustafa@groovy.op", "umair@groovy.op", "sami@groovy.op"];
const AUDIT_CAP = 200, RAW_CAP = 8000, FETCH_MS = 25000, BULK_CHUNK = 50, SYNC_LIMIT = 500;
// The QA account (claude@groovy.op) may call ONLY `ping`. Same email + uid pin as netlify/lib/hrm-gate.mjs (QA_EMAIL, QA_UID); a test keeps them equal.
const QA_EMAIL = "claude@groovy.op", QA_UID = "8TKOO3GKhBb0NSEEK15LFTIAshI2";
// Parcels the poller and the webhook may move (anything else is booking/cancelling/failed/final).
const SYNCABLE_STAGES = ["booked", "unbooked", "warehouse", "transit", "ofd", "attempted", "ofr", "returned", "unknown"];
const ADVISABLE_STAGES = ["warehouse", "transit", "ofd", "attempted", "ofr"];          // + "booked" in stand-in mode so the team can practise
const ADVICE_CAP = 20, ADVICE_DUP_MS = 10 * 60 * 1000, ADVICE_TEXT = 200;
// Webhook limits.
const WEBHOOK_MAX_BYTES = 64 * 1024, WEBHOOK_MAX_CANDIDATES = 20, WEBHOOK_PER_MINUTE = 30, WEBHOOK_MIN_SECRET = 24;

const STAND_IN_CITIES = [{ id: "1", name: "Karachi" }, { id: "2", name: "Lahore" }, { id: "3", name: "Islamabad" }, { id: "4", name: "Rawalpindi" }, { id: "5", name: "Peshawar" }];
const STAND_IN_PDF = "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";

// ── small helpers ───────────────────────────────────────────────────────────────────────────
const str = (v, n) => String(v === undefined || v === null ? "" : v).slice(0, n || 200);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// "BOOKED Dated: 27-Dec-2026" -> "booked"; "Re-Attempted" -> "re attempted"; "OUT_FOR_DELIVERY" -> "out for delivery".
function normStatus(raw) {
  let t = String(raw === undefined || raw === null ? "" : raw).toLowerCase();
  t = t.replace(/\bdated\b.*$/, "").replace(/[_\-\s]+/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  return t;
}
function mapStatus(raw) {
  const k = normStatus(raw), text = String(raw === undefined || raw === null ? "" : raw).trim();
  const stage = Object.prototype.hasOwnProperty.call(BRG_STATUS_MAP, k) ? BRG_STATUS_MAP[k] : null;
  return stage ? { stage, mapped: true, raw: text, final: BRG_FINAL_STATUS.indexOf(k) >= 0 } : { stage: "unknown", mapped: false, raw: text, final: false };
}
// Soft validator: true when the number has a shape seen in the portal or is a stand-in TEST- number. Logs a warning otherwise; never rejects.
function trackingShapeOk(tn, log) {
  const t = String(tn === undefined || tn === null ? "" : tn).trim();
  const ok = /^TEST-/.test(t) || BRG_TRACKING_SHAPES.some((re) => re.test(t));
  if (!ok && t) (log || console.warn)("[bridge] tracking number with an unfamiliar shape (kept as is): " + t.slice(0, 40));
  return ok;
}

// First value (string or number) under any of `names`, breadth first, at most 4 levels deep. Never throws.
function findFirst(obj, names) {
  let level = [obj];
  for (let d = 0; d < 4 && level.length; d++) {
    const next = [];
    for (const o of level) {
      if (Array.isArray(o)) { o.slice(0, 50).forEach((x) => next.push(x)); continue; }
      if (!isObj(o)) continue;
      for (const n of names) {
        const v = o[n];
        if ((typeof v === "string" && v.trim()) || typeof v === "number") return String(v).trim();
      }
      Object.keys(o).forEach((k) => { if (o[k] && typeof o[k] === "object") next.push(o[k]); });
    }
    level = next;
  }
  return "";
}
// First usable value among the object's OWN keys (no descent).
function findFirstOwn(o, names) { for (const n of names) { const v = o[n]; if ((typeof v === "string" && v.trim()) || typeof v === "number") return v; } return ""; }
// Every object under `obj` that holds a tracking number: [{tn, status}], for bulk answers of unknown shape.
function findParcels(obj) {
  const out = [];
  const walk = (o, d) => {
    if (d > 5 || out.length > 5000) return;
    if (Array.isArray(o)) return o.forEach((x) => walk(x, d + 1));
    if (!isObj(o)) return;
    const tn = findFirstOwn(o, BRG_KEYS.tracking);
    if (tn) { out.push({ tn: String(tn).trim(), status: findFirst(o, BRG_KEYS.status) }); return; }
    Object.keys(o).forEach((k) => walk(o[k], d + 1));
  };
  walk(obj, 0);
  return out;
}
function looksFailed(data) {
  if (!isObj(data)) return false;
  if (data.success === false || data.error) return true;
  const s = String(data.status === undefined ? "" : data.status).toLowerCase();
  return s === "error" || s === "failed" || s === "fail" || s === "false" || s === "0";
}

// Remove secrets and consignee details from anything that is stored or returned; cap the size.
const SECRET_KEY = /token|secret|password|authorization|api[_-]?key/i;
const PII_KEY = /^(consignee|customer|receiver)[_-]?(name|phone|mobile|address|email|cnic)$/i;
function scrub(value, secret) {
  let text;
  try { text = JSON.stringify(value, (k, v) => (k && (SECRET_KEY.test(k) || PII_KEY.test(k)) ? undefined : v)); } catch (e) { return null; }
  if (text === undefined) return null;
  if (secret && String(secret).length >= 4) text = text.split(String(secret)).join("[removed]");
  if (text.length > RAW_CAP) return { truncated: true, text: text.slice(0, RAW_CAP) };
  return JSON.parse(text);
}
const scrubText = (s, secret) => { let t = String(s === undefined || s === null ? "" : s); if (secret && String(secret).length >= 4) t = t.split(String(secret)).join("[removed]"); return t.slice(0, 300); };

function orderKey(v) {
  const s = String(v === undefined || v === null ? "" : v).replace(/^#/, "").trim();
  return /^[A-Za-z0-9_-]{1,40}$/.test(s) ? s : "";
}

// ── configuration ───────────────────────────────────────────────────────────────────────────
function readConfig(env) {
  const e = env || {};
  const base = String(e.BRIDGE_API_BASE || "https://oyeah.pk").trim().replace(/\/+$/, "");
  return {
    clientId: String(e.BRIDGE_CLIENT_ID || "").trim(),
    token: String(e.BRIDGE_API_TOKEN || "").trim(),
    base: /^https:\/\//.test(base) ? base : "https://oyeah.pk",
    live: e.BRIDGE_BOOKING_LIVE === "live",
    syncWrite: e.BRIDGE_SYNC_WRITE === "live",
    service: String(e.BRIDGE_SHIPMENT_SERVICE || "").trim(),
    tuOff: e.BRIDGE_TU_BOOKING_OFF === "yes",
    hasCreds: !!(String(e.BRIDGE_CLIENT_ID || "").trim() && String(e.BRIDGE_API_TOKEN || "").trim()),
  };
}

// ── the API, one POST ───────────────────────────────────────────────────────────────────────
// Returns {ok, httpStatus, data, raw, contentType, base64, error}; never throws; the token only ever leaves in the request body.
async function callApi(cfg, fetchFn, key, fields, wantPdf) {
  const url = cfg.base + BRG_PATHS[key];
  const body = JSON.stringify(Object.assign({ clients: cfg.clientId, token: cfg.token }, fields || {}));
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), FETCH_MS) : null;
  try {
    const res = await fetchFn(url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body, signal: ctrl ? ctrl.signal : undefined });
    const ct = String((res.headers && res.headers.get && res.headers.get("content-type")) || "").toLowerCase();
    if (wantPdf && ct.indexOf("pdf") >= 0) {
      const buf = Buffer.from(await res.arrayBuffer());
      return { ok: !!res.ok, httpStatus: res.status, data: null, raw: null, contentType: "application/pdf", base64: buf.toString("base64") };
    }
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch (e) { data = { _nonJson: true, text: String(text).slice(0, 500) }; }
    return { ok: !!res.ok, httpStatus: res.status, data, raw: scrub(data, cfg.token), contentType: ct };
  } catch (e) {
    return { ok: false, httpStatus: 0, data: null, raw: null, error: scrubText((e && e.message) || e, cfg.token), networkError: true };
  } finally { if (timer) clearTimeout(timer); }
}

// ── the engine ──────────────────────────────────────────────────────────────────────────────
// deps: {env, fetchFn, db, now}. Every one is injectable; tests pass fakes.
function makeBridge(deps) {
  const cfg = readConfig(deps.env || process.env);
  const fetchFn = deps.fetchFn || (typeof fetch === "function" ? fetch : null);
  const now = deps.now || (() => Date.now());
  const db = () => deps.db;
  const mode = () => (cfg.live ? "live" : "test");
  const api = (key, fields, pdf) => {
    if (!fetchFn) return Promise.resolve({ ok: false, httpStatus: 0, error: "no fetch available", networkError: true });
    return callApi(cfg, fetchFn, key, fields, pdf);
  };
  let seq = 0;

  const publicParcel = (id, p) => ({
    orderNumber: id, stage: p.stage, rawStatus: p.rawStatus || "", trackingNumber: p.trackingNumber || "", mode: p.mode, cod: p.cod,
    cityId: p.cityId || "", cityName: p.cityName || "", bookedBy: p.bookedBy || "", bookedAt: p.bookedAt || 0,
    cancel: p.cancel || null, lastSyncAt: p.lastSyncAt || 0, open: !!p.open, message: p.message || "",
    returnState: p.returnState || "", charges: p.charges || null,
  });
  const refuse = (code, message, extra) => Object.assign({ ok: false, refused: true, code, message }, extra || {});

  // One audit line, outside any transaction, best effort: it must never undo or hide the action itself.
  async function audit(by, action, orderNumber, result, detail) {
    const at = now();
    const entry = { at, by: str(by, 80), action, orderNumber: str(orderNumber, 40), mode: mode(), result: str(result, 40), detail: str(detail, 300) };
    try { await db().collection("bridge_audit").doc(at + "-" + (++seq) + "-" + Math.random().toString(36).slice(2, 7)).set(entry); } catch (e) { /* audit is best effort */ }
    return entry;
  }
  const line = (by, action, result, detail) => ({ at: now(), by: str(by, 80), action, mode: mode(), result: str(result, 40), detail: str(detail, 300) });
  const appendAudit = (list, l) => (Array.isArray(list) ? list : []).concat([l]).slice(-AUDIT_CAP);

  // ── cities (read) ─────────────────────────────────────────────────────────────────────────
  async function cities(by) {
    if (!cfg.hasCreds) { await audit(by, "cities", "", "ok", "stand-in"); return { ok: true, mode: "test", cities: STAND_IN_CITIES.slice() }; }
    const r = await api("cities", {});
    if (!r.ok) { await audit(by, "cities", "", "error", r.error || "HTTP " + r.httpStatus); return { ok: false, error: "Bridge did not answer the city list." }; }
    const list = [];
    const walk = (o, d) => {
      if (d > 4 || list.length > 5000) return;
      if (Array.isArray(o)) return o.forEach((x) => walk(x, d + 1));
      if (!isObj(o)) return;
      const id = findFirstOwn(o, BRG_KEYS.city), name = findFirstOwn(o, BRG_KEYS.cityName);
      if (id && name && typeof name === "string" && isNaN(Number(name))) { list.push({ id: String(id), name: String(name).slice(0, 80) }); return; }
      Object.keys(o).forEach((k) => walk(o[k], d + 1));
    };
    walk(r.data, 0);
    await audit(by, "cities", "", list.length ? "ok" : "empty", "live read");
    return { ok: true, mode: "live-read", cities: list, raw: list.length ? undefined : r.raw };
  }

  // ── tracking (read) ───────────────────────────────────────────────────────────────────────
  // Stand-in history, by age: Booked, Dispatched, Shipped, Out for delivery, Delivered (portal words).
  const standInStatus = (bookedAt) => {
    const h = (now() - Number(bookedAt || 0)) / 3600000;
    return h < 1 ? "Booked" : h < 6 ? "Dispatched" : h < 24 ? "Shipped" : h < 48 ? "Out for delivery" : "Delivered";
  };
  // parcels: [{tn, mode, bookedAt}] -> {ok, byTn: {tn: rawStatus}, error}
  async function trackMany(parcels) {
    const byTn = {};
    const real = [];
    for (const p of parcels) {
      if (p.mode === "test" || /^TEST-/.test(p.tn)) byTn[p.tn] = standInStatus(p.bookedAt);
      else real.push(p.tn);
    }
    if (real.length && !cfg.hasCreds) return { ok: false, byTn, error: "No Bridge credentials: live parcels cannot be read." };
    for (let i = 0; i < real.length; i += BULK_CHUNK) {
      const chunk = real.slice(i, i + BULK_CHUNK);
      const r = await api("bulk", { shipped_ref: chunk });                 // Postman: bulktrackingapi { shipped_ref: [tracking numbers] }
      if (!r.ok) return { ok: false, byTn, error: r.error || "HTTP " + r.httpStatus };
      findParcels(r.data).forEach((x) => { if (chunk.indexOf(x.tn) >= 0 && x.status) byTn[x.tn] = x.status; });
    }
    return { ok: true, byTn };
  }
  async function trackOne(p) {
    if (p.mode === "test" || /^TEST-/.test(p.tn)) return { ok: true, status: standInStatus(p.bookedAt) };
    if (!cfg.hasCreds) return { ok: false, error: "No Bridge credentials." };
    const r = await api("track", p.id ? { shipped_ref: p.tn, id: String(p.id) } : { shipped_ref: p.tn });   // Postman: trackingapi { shipped_ref (mandatory), id (optional order id) }
    if (!r.ok) return { ok: false, error: r.error || "HTTP " + r.httpStatus };
    const s = findFirst(r.data, BRG_KEYS.status);
    // The order id is taken from the answer only under an explicit order-id key (never a bare `id`, which could be anything).
    return s ? { ok: true, status: s, orderId: findFirst(r.data, ["order_id", "orderid", "orderId"]) } : { ok: false, error: "No status found in Bridge's answer." };
  }

  // ── booking guards ────────────────────────────────────────────────────────────────────────
  // Does ANOTHER courier already hold this order? Mirrors js/order-lookup.js (olkParcels, olkPostexRefs, olkIsUnbooked) with Admin reads:
  // a Shopify fulfilment that is not cancelled and has a tracking number, tracking URL or courier name is a live parcel; a postex_orders
  // document whose orderRefNumber is #N / EXN (or _1, _2) is live unless PostEx cancelled it or it is only an "Unbooked" label.
  // An order doc without a `fulfillments` array (courier info not synced) cannot be judged and is let through. A failed PostEx read refuses.
  async function otherCourierHolds(o, key) {
    const live = [];
    (Array.isArray(o.fulfillments) ? o.fulfillments : []).forEach((f) => {
      if (!isObj(f) || String(f.status || "").toLowerCase() === "cancelled") return;
      if (f.tracking_number || f.tracking_url || String(f.tracking_company || "").trim()) live.push("Shopify fulfilment " + str(f.tracking_company || f.tracking_number || f.tracking_url, 60));
    });
    if (live.length) return { held: true, why: live[0] };
    const n = String(o.order_number || "").replace(/\D/g, "") || key.replace(/\D/g, "");
    if (!n) return { held: false };
    const refs = []; ["#" + n, "EX" + n].forEach((b) => refs.push(b, b + "_1", b + "_2"));
    let snap;
    try { snap = await db().collection("postex_orders").where("orderRefNumber", "in", refs).get(); } catch (e) { return { held: true, unreadable: true, why: "PostEx parcels could not be read" }; }
    let hit = "";
    snap.forEach((d) => {
      const x = d.data() || {}, cat = String(x.statusCategory || "").toLowerCase();
      if (cat === "cancelled" || cat === "pending" || /unbooked/i.test(String(x.status || ""))) return;
      if (!hit) hit = "PostEx parcel " + str(x.trackingNumber || d.id, 40);
    });
    return hit ? { held: true, why: hit } : { held: false };
  }
  // ── book ──────────────────────────────────────────────────────────────────────────────────
  async function book(by, input) {
    const i = isObj(input) ? input : {};
    const orderId = str(i.orderId, 40).trim();
    const consignee = isObj(i.consignee) ? i.consignee : {};
    const cod = Number(i.cod), cityId = str(i.cityId, 40).trim();
    const pieces = Math.max(1, Math.min(50, parseInt(i.pieces, 10) || 1)), weight = Math.max(0.1, Math.min(100, Number(i.weight) || 0.5));
    if (!/^\d{1,20}$/.test(orderId)) return refuse("bad_request", "orderId (the Shopify order id) is required.");
    if (!isFinite(cod) || cod < 0) return refuse("bad_request", "cod must be a number, 0 or more.");
    if (!cityId) return refuse("bad_request", "A Bridge city must be picked.");
    const cn = str(consignee.name, 120).trim(), cp = str(consignee.phone, 40).trim(), ca = str(consignee.address, 300).trim();
    if (!cn || !cp || !ca) return refuse("bad_request", "Consignee name, phone and address are required.");

    if (cfg.live && (!cfg.hasCreds || !cfg.service)) {
      await audit(by, "book", orderId, "refused", "live mode without credentials or shipment service");
      return refuse("not_configured", "Live booking is on but the Bridge credentials or BRIDGE_SHIPMENT_SERVICE are not set.");
    }
    // Owner acknowledgement: nothing here can see or stop a booking Trade Unleashed makes, so a live booking needs the owner to have
    // switched Trade Unleashed's Bridge booking off and said so in Netlify (BRIDGE_TU_BOOKING_OFF=yes).
    if (cfg.live && !cfg.tuOff) {
      await audit(by, "book", orderId, "refused", "BRIDGE_TU_BOOKING_OFF is not yes");
      return refuse("tu_still_booking", "Live booking is not allowed yet: Trade Unleashed may still book Bridge parcels, and a second booking would collect the cash twice. Once Trade Unleashed no longer books Bridge, the owner sets BRIDGE_TU_BOOKING_OFF to yes in Netlify.");
    }

    // COD is re-read from the stored Shopify order; what the screen sent must match it.
    const oSnap = await db().collection("shopify_orders").doc(orderId).get();
    if (!oSnap.exists) { await audit(by, "book", orderId, "refused", "order not found"); return refuse("order_not_found", "That order is not in the synced Shopify orders."); }
    const o = oSnap.data() || {};
    const key = orderKey(o.name || o.order_number);
    if (!key) return refuse("bad_order", "The stored order has no usable number.");
    if (o.cancelled_at) { await audit(by, "book", key, "refused", "order cancelled in Shopify"); return refuse("order_cancelled", "This order is cancelled in Shopify."); }
    const fin = String(o.financial_status || "").toLowerCase();
    if (fin === "partially_paid" || fin === "partially_refunded") { await audit(by, "book", key, "refused", "part paid, COD unknown"); return refuse("cod_unknown", "The order is part paid: its cash to collect cannot be worked out here."); }
    const expected = fin === "paid" ? 0 : Number(o.total_price);
    if (!isFinite(expected)) { await audit(by, "book", key, "refused", "stored total unreadable"); return refuse("cod_unknown", "The stored order total could not be read."); }
    if (Math.abs(expected - cod) > 0.005) {
      await audit(by, "book", key, "refused", "cod mismatch: screen " + cod + ", stored " + expected);
      return refuse("cod_mismatch", "The cash to collect (" + cod + ") does not match the stored order (" + expected + "). Reload the order.", { expected });
    }

    // Guard against a second courier (and our own record, below). Nothing can stop Trade Unleashed from booking Bridge AFTER us.
    const oc = await otherCourierHolds(o, key);
    if (oc.held) {
      await audit(by, "book", key, "refused", "other courier: " + oc.why);
      return refuse(oc.unreadable ? "courier_check_failed" : "other_courier", oc.unreadable ? "Could not check whether another courier already holds this order, so it was not booked." : "This order already has a parcel with a courier (" + oc.why + "). It was not booked with Bridge.");
    }

    // One parcel per order: reserve inside a transaction.
    const ref = db().collection("bridge_parcels").doc(key);
    const t0 = now();
    const reserved = await db().runTransaction(async (tx) => {
      const s = await tx.get(ref);
      const old = s.exists ? s.data() : null;
      if (old && REBOOKABLE.indexOf(old.stage) < 0) return { refused: true, stage: old.stage, tracking: old.trackingNumber || "", audit: appendAudit(old.audit, line(by, "book", "refused", "already " + old.stage)), old };
      const doc = {
        orderNumber: key, orderId, stage: "booking", rawStatus: "", trackingNumber: "", mode: mode(), cod: expected, cityId, cityName: str(i.cityName, 80),
        bookedBy: str(by, 80), bookedAt: t0, open: true, cancel: null, lastSyncAt: 0, message: "Booking in progress",
        previousBookings: old ? (Number(old.previousBookings) || 0) + 1 : 0,
        audit: appendAudit(old && old.audit, line(by, "book", "started", "cod " + expected)),
      };
      tx.set(ref, doc);
      return { refused: false, doc };
    });
    if (reserved.refused) {
      try { await ref.update({ audit: reserved.audit }); } catch (e) { /* best effort */ }
      await audit(by, "book", key, "refused", "double booking, stage " + reserved.stage);
      return refuse("already_booked", "This order already has a Bridge parcel (" + reserved.stage + (reserved.tracking ? ", " + reserved.tracking : "") + ").", { parcel: publicParcel(key, reserved.old) });
    }

    // The booking itself.
    let tracking = "", rawStatus = "", raw = null, stage = "booked", message = "", failedFor = "", bridgeOrderId = "";
    if (!cfg.live) {
      tracking = "TEST-" + key + "-" + t0.toString(36);
      rawStatus = "Booked"; raw = { standIn: true };
    } else {
      // Field names exactly as in the Postman collection (bookingapi). `clients` and `token` are added by callApi.
      const r = await api("book", {
        name: cn, email: "", mobile: cp, city: cityId, address: ca, instructions: str(i.remarks, 200),
        details: str(i.details, 200).trim() || "Order " + key, qty: String(pieces), weight: String(weight), total: String(expected),
        source: "GRVY Ops", open_allow: i.openParcel ? "1" : "0", shipment_services: cfg.service,
        client_order_id: key, shopify_order_id: "gid://shopify/Order/" + orderId,
      });
      raw = r.raw;
      tracking = r.ok && !looksFailed(r.data) ? findFirst(r.data, BRG_KEYS.tracking) : "";
      if (tracking) { rawStatus = findFirst(r.data, BRG_KEYS.status); trackingShapeOk(tracking); bridgeOrderId = findFirst(r.data, BRG_KEYS.orderId); }
      else if (!r.networkError && r.httpStatus >= 400 && r.httpStatus < 500) { stage = "failed"; failedFor = "Bridge refused the booking (HTTP " + r.httpStatus + ")."; }
      else if (!r.networkError && r.ok && looksFailed(r.data)) { stage = "failed"; failedFor = "Bridge refused the booking."; }
      else { stage = "check_needed"; message = "Bridge's answer could not be read (" + (r.error || "HTTP " + r.httpStatus) + "). Check the Bridge portal before booking again."; }
    }
    const patch = {
      stage, trackingNumber: tracking, bridgeOrderId, rawStatus, raw, open: TERMINAL.indexOf(stage) < 0, message: failedFor || message,
      audit: appendAudit(reserved.doc.audit, line(by, "book", stage === "booked" ? "ok" : stage, tracking || failedFor || message)),
    };
    await ref.update(patch);
    await audit(by, "book", key, stage === "booked" ? "ok" : stage, tracking);
    const parcel = publicParcel(key, Object.assign({}, reserved.doc, patch));
    if (stage === "booked") return { ok: true, mode: mode(), parcel };
    return Object.assign(refuse(stage === "failed" ? "bridge_refused" : "check_needed", failedFor || message), { parcel });
  }

  // ── cancel ────────────────────────────────────────────────────────────────────────────────
  async function cancel(by, input) {
    const key = orderKey(isObj(input) ? input.orderNumber : "");
    if (!key) return refuse("bad_request", "orderNumber is required.");
    const ref = db().collection("bridge_parcels").doc(key);
    const snap = await ref.get();
    if (!snap.exists) { await audit(by, "cancel", key, "refused", "no parcel"); return refuse("not_found", "There is no Bridge parcel for this order."); }
    const p = snap.data();
    if (p.stage === "cancelled") return refuse("already_cancelled", "This parcel is already cancelled.", { parcel: publicParcel(key, p) });
    if (CANCELABLE.indexOf(p.stage) < 0) {
      await audit(by, "cancel", key, "refused", "stage " + p.stage);
      return refuse(p.stage === "check_needed" || p.stage === "booking" ? "check_needed" : "too_late", p.stage === "check_needed" || p.stage === "booking" ? "This parcel needs a manual check in the Bridge portal first." : "This parcel has already been picked up or is not in a state that can be cancelled (" + (p.rawStatus || p.stage) + ").", { parcel: publicParcel(key, p) });
    }
    if (p.mode === "live" && !cfg.live) { await audit(by, "cancel", key, "refused", "live parcel in stand-in mode"); return refuse("not_configured", "This is a real Bridge parcel but live mode is off: it cannot be cancelled from here."); }
    if (p.mode === "live" && !cfg.hasCreds) return refuse("not_configured", "Bridge credentials are not set.");

    // Live: ask Bridge again right now, the stored status can be hours old. Unreadable = refuse.
    let bridgeId = p.bridgeOrderId ? String(p.bridgeOrderId) : "";
    if (p.mode === "live") {
      const t = await trackOne({ tn: p.trackingNumber, mode: "live", id: p.bridgeOrderId });
      if (!t.ok) { await audit(by, "cancel", key, "refused", "could not confirm status: " + t.error); return refuse("status_unconfirmed", "Bridge's current status could not be confirmed, so the parcel was not cancelled."); }
      const m = mapStatus(t.status);
      if (CANCELABLE.indexOf(m.stage) < 0) {
        await ref.update({ stage: m.stage === "unknown" ? p.stage : m.stage, rawStatus: m.raw, lastSyncAt: now(), audit: appendAudit(p.audit, line(by, "cancel", "refused", "Bridge says " + m.raw)) });
        await audit(by, "cancel", key, "refused", "Bridge says " + m.raw);
        return refuse("too_late", "Bridge says this parcel is now \"" + m.raw + "\": it can no longer be cancelled.");
      }
      // Bridge cancels by ITS OWN order id (`id`). Use the stored one, else what the tracking answer says; never a guess.
      if (!bridgeId) bridgeId = t.orderId || "";
      if (!bridgeId) {
        await audit(by, "cancel", key, "refused", "no Bridge order id on record or in the tracking answer");
        return refuse("no_bridge_id", "This parcel has no Bridge order id on record, so it cannot be cancelled from here. Cancel it in the Bridge portal: https://beta.bridgecourier.com/dashboard", { parcel: publicParcel(key, p) });
      }
    }

    // Mark it cancelling inside a transaction, so two presses cannot both go to Bridge.
    const mark = await db().runTransaction(async (tx) => {
      const s = await tx.get(ref);
      const cur = s.exists ? s.data() : null;
      if (!cur || CANCELABLE.indexOf(cur.stage) < 0) return { refused: true, stage: cur && cur.stage };
      tx.update(ref, { stage: "cancelling", message: "Cancelling", audit: appendAudit(cur.audit, line(by, "cancel", "started", "from " + cur.stage)) });
      return { refused: false, cur };
    });
    if (mark.refused) { await audit(by, "cancel", key, "refused", "state changed to " + mark.stage); return refuse("too_late", "The parcel changed while cancelling (" + mark.stage + ")."); }

    let ok = true, errText = "";
    if (p.mode === "live") {
      const r = await api("cancel", { id: bridgeId });                  // Postman: cancelapi { id = Bridge order id (mandatory) }
      if (!r.ok || looksFailed(r.data)) {
        ok = false; errText = r.error || "HTTP " + r.httpStatus;
        const definite = !r.networkError && r.httpStatus >= 400 && r.httpStatus < 500;
        await ref.update({ stage: definite ? mark.cur.stage : "check_needed", message: definite ? "Bridge refused the cancel." : "Cancel answer unreadable: check the Bridge portal.", cancelRaw: r.raw, audit: appendAudit(appendAudit(mark.cur.audit, line(by, "cancel", "started", "from " + mark.cur.stage)), line(by, "cancel", definite ? "refused" : "check_needed", errText)) });
        await audit(by, "cancel", key, definite ? "refused" : "check_needed", errText);
        return refuse(definite ? "bridge_refused" : "check_needed", definite ? "Bridge refused the cancel." : "Bridge's answer could not be read. Check the Bridge portal.");
      }
    }
    const patch = {
      stage: "cancelled", open: false, message: "Cancelled", bridgeOrderId: bridgeId || p.bridgeOrderId || "", cancel: { by: str(by, 80), at: now(), mode: p.mode, confirmed: p.mode === "test" },
      audit: appendAudit(appendAudit(mark.cur.audit, line(by, "cancel", "started", "from " + mark.cur.stage)), line(by, "cancel", "ok", p.mode)),
    };
    await ref.update(patch);
    await audit(by, "cancel", key, "ok", p.mode);
    return { ok: true, mode: p.mode, parcel: publicParcel(key, Object.assign({}, p, patch)) };
  }

  // ── label ─────────────────────────────────────────────────────────────────────────────────
  async function label(by, input) {
    const key = orderKey(isObj(input) ? input.orderNumber : "");
    if (!key) return refuse("bad_request", "orderNumber is required.");
    const snap = await db().collection("bridge_parcels").doc(key).get();
    if (!snap.exists) return refuse("not_found", "There is no Bridge parcel for this order.");
    const p = snap.data();
    if (!p.trackingNumber) return refuse("no_tracking", "This parcel has no tracking number yet.");
    if (p.mode === "test") {
      await audit(by, "label", key, "ok", "stand-in");
      return { ok: true, mode: "test", contentType: "application/pdf", pdfBase64: Buffer.from(STAND_IN_PDF + "% TEST label " + p.trackingNumber + "\n").toString("base64") };
    }
    if (!cfg.hasCreds) return refuse("not_configured", "Bridge credentials are not set, so a real label cannot be fetched.");
    const r = await api("label", { trackingnos: p.trackingNumber }, true); // Postman: pdfapi { trackingnos: comma separated }
    if (!r.ok) { await audit(by, "label", key, "error", r.error || "HTTP " + r.httpStatus); return refuse("bridge_error", "Bridge did not return a label."); }
    let b64 = r.base64 || "", url = "";
    if (!b64 && r.data) {
      const f = findFirst(r.data, ["pdf", "base64", "pdf_base64", "label", "file", "data"]);
      if (/^https:\/\//.test(f)) url = f; else if (f.length > 100) b64 = f.replace(/^data:application\/pdf;base64,/, "");
      else { const u = findFirst(r.data, ["url", "pdf_url", "link", "label_url"]); if (/^https:\/\//.test(u)) url = u; }
    }
    if (!b64 && !url) { await audit(by, "label", key, "unreadable", "no pdf in answer"); return refuse("label_unreadable", "Bridge answered but no label could be read from it.", { raw: r.raw }); }
    await audit(by, "label", key, "ok", url ? "url" : "pdf");
    return { ok: true, mode: "live", contentType: "application/pdf", pdfBase64: b64 || undefined, url: url || undefined };
  }

  // ── ping (read-only connection proof) ─────────────────────────────────────────────────────
  // ONE citiesapi call. Returns only counts and KEY NAMES, never a value, the token or the client id. See brgPing below.
  async function ping(by) {
    const out = await brgPing(cfg, fetchFn, now);
    await audit(by, "ping", "", out.ok ? "ok" : (out.credsConfigured ? "error" : "no_creds"), "http " + out.httpStatus);
    return out;
  }

  // ── charges per parcel (read-only) ────────────────────────────────────────────────────────
  // Postman: POST /charges { clients, token, shipped_ref }. The answer's shape is UNVERIFIED: the scrubbed answer is kept as-is on the
  // parcel (`charges.raw`) and `charges.amount` is a best-effort first number found under a few likely key names (hypothesis, unverified).
  const CHARGE_KEYS = ["total_charges", "totalCharges", "shipping_charges", "delivery_charges", "charges", "total", "amount", "charge"];
  async function charges(by, input) {
    const key = orderKey(isObj(input) ? input.orderNumber : "");
    if (!key) return refuse("bad_request", "orderNumber is required.");
    const ref = db().collection("bridge_parcels").doc(key);
    const snap = await ref.get();
    if (!snap.exists) return refuse("not_found", "There is no Bridge parcel for this order.");
    const p = snap.data();
    if (!p.trackingNumber) return refuse("no_tracking", "This parcel has no tracking number yet.");
    if (p.mode === "test" || /^TEST-/.test(p.trackingNumber)) {
      const c = { at: now(), mode: "test", standIn: true, amount: null, raw: { standIn: true } };
      await ref.update({ charges: c });
      await audit(by, "charges", key, "ok", "stand-in");
      return { ok: true, mode: "test", charges: c };
    }
    if (!cfg.hasCreds) return refuse("not_configured", "Bridge credentials are not set, so charges cannot be read.");
    const r = await api("charges", { shipped_ref: p.trackingNumber });
    if (!r.ok || looksFailed(r.data) || (isObj(r.data) && r.data._nonJson)) { await audit(by, "charges", key, "error", r.error || "HTTP " + r.httpStatus); return refuse("bridge_error", "Bridge did not return the charges."); }
    const found = findFirst(r.data, CHARGE_KEYS), n = Number(String(found).replace(/,/g, ""));
    const c = { at: now(), mode: "live", amount: found && isFinite(n) ? n : null, raw: r.raw };
    await ref.update({ charges: c });
    await audit(by, "charges", key, "ok", c.amount === null ? "no amount found" : "amount found");
    return { ok: true, mode: "live-read", charges: c };
  }

  // ── shipper advice: re-attempt (1) or return (2) for ONE parcel ───────────────────────────
  // Postman: POST /shipperadvise { clients, token, shipped_ref, request_type "1"|"2", request_description } -> { success, "Complaint Id", tracking }.
  // A WRITE to the courier. Never real unless BRIDGE_BOOKING_LIVE === "live": otherwise a stand-in OK and no network call. Audited every time.
  async function advise(by, input) {
    const i = isObj(input) ? input : {};
    const key = orderKey(i.orderNumber);
    const type = String(i.requestType === undefined ? "" : i.requestType).trim();
    const text = str(i.description, ADVICE_TEXT).trim();
    if (!key) return refuse("bad_request", "orderNumber is required.");
    if (type !== "1" && type !== "2") return refuse("bad_request", "requestType must be 1 (re-attempt) or 2 (return).");
    if (!text) return refuse("bad_request", "A short description is required.");
    const ref = db().collection("bridge_parcels").doc(key);
    const snap = await ref.get();
    if (!snap.exists) { await audit(by, "advise", key, "refused", "no parcel"); return refuse("not_found", "There is no Bridge parcel for this order."); }
    const p0 = snap.data();
    if (!p0.trackingNumber) { await audit(by, "advise", key, "refused", "no tracking number"); return refuse("no_tracking", "This parcel has no tracking number yet."); }
    const okStages = cfg.live ? ADVISABLE_STAGES : ADVISABLE_STAGES.concat(["booked"]);
    if (okStages.indexOf(p0.stage) < 0) { await audit(by, "advise", key, "refused", "stage " + p0.stage); return refuse("not_adviseable", "Advice can only be sent for a parcel that is on its way (this one is \"" + (p0.rawStatus || p0.stage) + "\")."); }
    const standIn = !cfg.live || p0.mode === "test";                        // a TEST- number never goes to the real API
    if (!standIn && !cfg.hasCreds) { await audit(by, "advise", key, "refused", "no credentials"); return refuse("not_configured", "Bridge credentials are not set."); }

    // Reserve inside a transaction: the same advice twice within ten minutes is refused (a double click must not file two complaints).
    const at = now();
    const res = await db().runTransaction(async (tx) => {
      const s2 = await tx.get(ref), cur = s2.exists ? s2.data() : null;
      if (!cur) return { refused: "not_found" };
      const list = Array.isArray(cur.advice) ? cur.advice : [];
      if (list.some((a) => a && a.type === type && a.result !== "failed" && at - Number(a.at || 0) < ADVICE_DUP_MS && !!a.standIn === standIn)) return { refused: "duplicate_advice" };
      const entry = { at, by: str(by, 80), type, description: text, mode: standIn ? "test" : "live", standIn, result: "started", complaintId: "" };
      tx.update(ref, { advice: list.concat([entry]).slice(-ADVICE_CAP) });
      return { entry };
    });
    if (res.refused) { await audit(by, "advise", key, "refused", res.refused); return refuse(res.refused, res.refused === "duplicate_advice" ? "The same advice was already sent for this parcel in the last 10 minutes." : "There is no Bridge parcel for this order."); }

    const finish = async (result, complaintId, extra) => {
      const fresh = (await ref.get()).data() || {};
      const list = (Array.isArray(fresh.advice) ? fresh.advice : []).map((a) => (a && a.at === at && a.by === str(by, 80) && a.type === type ? Object.assign({}, a, { result, complaintId: str(complaintId, 80) }) : a));
      const patch = { advice: list, audit: appendAudit(fresh.audit, line(by, "advise", result, "type " + type + (standIn ? " (stand-in)" : ""))) };
      if (type === "2" && result === "ok" && !/^(returned|confirmed)$/.test(String(fresh.returnState || ""))) patch.returnState = "requested";
      await ref.update(patch);
      await audit(by, "advise", key, result, "type " + type + (standIn ? " stand-in" : "") + (complaintId ? " complaint " + str(complaintId, 40) : ""));
      return Object.assign({ ok: result === "ok", mode: standIn ? "test" : "live", standIn, requestType: Number(type), complaintId: str(complaintId, 80) }, extra || {});
    };
    if (standIn) return finish("ok", "TEST-ADV-" + at.toString(36), {});
    const r = await api("advise", { shipped_ref: p0.trackingNumber, request_type: type, request_description: text });
    const sf = isObj(r.data) ? String(r.data.success === undefined ? "" : r.data.success).toLowerCase() : "";
    const failed = looksFailed(r.data) || sf === "false" || sf === "0" || sf === "failed" || sf === "error";
    if (r.ok && !failed && !(isObj(r.data) && r.data._nonJson)) {
      const cid = findFirst(r.data, ["Complaint Id", "complaint_id", "complaintId", "complaint"]);
      return finish("ok", cid, cid ? {} : { warning: "Bridge answered OK but gave no complaint id: check the Bridge portal." });
    }
    const definite = !r.networkError && r.httpStatus >= 400 && r.httpStatus < 500 || (r.ok && failed);
    const out = await finish(definite ? "failed" : "unconfirmed", "", {});
    return Object.assign(refuse(definite ? "bridge_refused" : "advice_unconfirmed", definite ? "Bridge refused the advice." : "Bridge's answer could not be read: check the Bridge portal before sending it again."), { mode: out.mode });
  }

  // ── applying a status (shared by the poller and the webhook) ──────────────────────────────
  // MERGE-ONLY and no downgrade from a final state: a parcel that is delivered, cancelled, failed or Returned Confirmed is never touched.
  // An unmapped status never moves the stage (the raw text is kept). Idempotent: the same status twice is "unchanged".
  const isFinalParcel = (p) => !!p && (["delivered", "cancelled", "failed"].indexOf(p.stage) >= 0 || (p.stage === "returned" && normStatus(p.rawStatus) === "returned confirmed"));
  const returnStateFor = (stage, rawNorm, prev) => (stage === "returned" ? (rawNorm === "returned confirmed" ? "confirmed" : "returned") : prev === "requested" ? "requested" : "");
  function planStatus(p, rawStatus, who) {
    if (isFinalParcel(p)) return { kind: "final" };
    const m = mapStatus(rawStatus);
    const stage = m.mapped ? m.stage : p.stage;                       // an unmapped status never moves the stage
    const rs = m.mapped ? returnStateFor(stage, normStatus(m.raw), p.returnState) : (p.returnState || "");
    if (stage === p.stage && m.raw === p.rawStatus && rs === (p.returnState || "")) return { kind: "unchanged", m, stage, rs };
    return {
      kind: "changed", m, stage, rs, from: p.stage,
      patch: {
        stage, rawStatus: m.raw, lastSyncAt: now(), open: !(m.mapped && m.final), statusMapped: m.mapped, returnState: rs,
        audit: appendAudit(p.audit, line(who, who, "ok", p.stage + " -> " + stage + " (" + m.raw + ")")),
      },
    };
  }

  // ── webhook: candidate tracking numbers in, re-read from Bridge, apply what Bridge itself says ──
  // The payload is NEVER trusted: only the tracking numbers are taken from it (already shape-checked by the caller); every status
  // comes from a fresh bulk tracking read. Writes only when BRIDGE_SYNC_WRITE === "live"; otherwise counts only.
  async function applyTracking(who, tns) {
    const out = { candidates: tns.length, matched: 0, changed: 0, unchanged: 0, final: 0, skipped: 0, errors: 0, newReturns: 0, write: cfg.syncWrite };
    if (!tns.length) return out;
    const snap = await db().collection("bridge_parcels").where("trackingNumber", "in", tns).get();
    const parcels = [];
    snap.docs.forEach((d) => {
      const p = d.data() || {};
      if (p.mode !== "live" || /^TEST-/.test(String(p.trackingNumber || ""))) { out.skipped++; return; }   // Bridge does not know stand-in parcels
      out.matched++;
      if (isFinalParcel(p)) { out.final++; return; }
      if (SYNCABLE_STAGES.indexOf(p.stage) < 0) { out.skipped++; return; }
      parcels.push({ id: d.id, p });
    });
    if (!parcels.length) return out;
    const t = await trackMany(parcels.map((x) => ({ tn: x.p.trackingNumber, mode: x.p.mode, bookedAt: x.p.bookedAt })));
    if (!t.ok) out.errors++;
    for (const x of parcels) {
      const rawStatus = t.byTn[x.p.trackingNumber];
      if (!rawStatus) { out.skipped++; continue; }
      const plan = planStatus(x.p, rawStatus, who);
      if (plan.kind === "unchanged") { out.unchanged++; continue; }
      if (plan.kind !== "changed") { out.final++; continue; }
      out.changed++; if (plan.stage === "returned" && x.p.stage !== "returned") out.newReturns++;
      if (cfg.syncWrite) await db().collection("bridge_parcels").doc(x.id).update(plan.patch);
    }
    return out;
  }

  // ── status sync (poller) ──────────────────────────────────────────────────────────────────
  // Dry unless cfg.syncWrite. Returns a summary either way.
  async function sync() {
    const write = cfg.syncWrite;
    const sum = { write, considered: 0, changed: 0, unchanged: 0, skipped: 0, unmapped: [], errors: [], at: now() };
    const snap = await db().collection("bridge_parcels").where("open", "==", true).get();
    const parcels = [];
    snap.docs.slice(0, SYNC_LIMIT).forEach((d) => { const p = d.data(); if (p.trackingNumber && SYNCABLE_STAGES.indexOf(p.stage) >= 0) parcels.push({ id: d.id, p }); else sum.skipped++; });
    sum.considered = parcels.length;
    const t = await trackMany(parcels.map((x) => ({ tn: x.p.trackingNumber, mode: x.p.mode, bookedAt: x.p.bookedAt })));
    if (!t.ok) sum.errors.push(t.error);
    const seen = {};
    sum.returns = { returned: 0, confirmed: 0, requested: 0 }; sum.newReturns = 0;
    for (const x of parcels) {
      const rawStatus = t.byTn[x.p.trackingNumber];
      if (!rawStatus) { sum.skipped++; if (x.p.returnState === "requested") sum.returns.requested++; continue; }
      const plan = planStatus(x.p, rawStatus, "sync");
      if (plan.kind === "final") { sum.skipped++; continue; }
      if (!plan.m.mapped && sum.unmapped.indexOf(plan.m.raw) < 0) sum.unmapped.push(plan.m.raw);
      if (plan.stage === "returned") sum.returns[plan.rs === "confirmed" ? "confirmed" : "returned"]++; else if (plan.rs === "requested") sum.returns.requested++;
      if (plan.kind === "unchanged") { sum.unchanged++; continue; }
      sum.changed++; seen[x.id] = { from: x.p.stage, to: plan.stage };
      if (plan.stage === "returned" && x.p.stage !== "returned") sum.newReturns++;
      if (write) await db().collection("bridge_parcels").doc(x.id).update(plan.patch);
    }
    if (write) { try { await db().collection("bridge_sync_meta").doc("last_run").set({ at: sum.at, considered: sum.considered, changed: sum.changed, unmapped: sum.unmapped.slice(0, 50), errors: sum.errors.slice(0, 5), returns: sum.returns, newReturns: sum.newReturns }); } catch (e) { /* meta is best effort */ } }
    sum.changes = seen;
    return sum;
  }

  return { cfg, mode, cities, ping, trackOne, trackMany, book, cancel, label, charges, advise, applyTracking, sync, audit };
}

// ── brgPing: read-only connection proof ────────────────────────────────────────────────────
// ONE citiesapi call (never booking, cancel or label). Returns ONLY: ok, HTTP status, latency, number of cities, the TOP-LEVEL KEY NAMES of the
// answer and of its first city item, and whether credentials / live booking are configured. Never a value, never the token or client id.
// Key names are cut to a safe alphabet and length, so a key that is really data (an id used as a key) cannot leak whole: it shows as "(odd key)".
function brgKeyNames(o, secrets) {
  if (!isObj(o)) return [];
  return Object.keys(o).slice(0, 40).map((k) => {
    // A field-name shape only: letters first, at most two words, no run of 5+ digits (ids, phones and tracking numbers are not field names).
    if (k.length > 40 || !/^[A-Za-z][A-Za-z0-9_.-]*( [A-Za-z][A-Za-z0-9_.-]*)?$/.test(k) || /\d{5,}/.test(k) || (secrets || []).some((x) => x && k.indexOf(x) >= 0)) return "(odd key)";
    return k;
  });
}
async function brgPing(cfg, fetchFn, nowFn) {
  const now = nowFn || (() => Date.now());
  const out = { ok: false, credsConfigured: !!cfg.hasCreds, bookingLive: !!cfg.live, httpStatus: 0, latencyMs: 0, cityCount: 0, responseType: "none", responseKeys: [], cityListAt: "", firstCityKeys: [] };
  if (!cfg.hasCreds) return out;                                  // nothing configured: nothing is called
  if (!fetchFn) return out;
  const t0 = now();
  const r = await callApi(cfg, fetchFn, "cities", {});
  out.latencyMs = Math.max(0, now() - t0);
  out.httpStatus = r.httpStatus || 0;
  if (r.networkError || r.data === null || r.data === undefined) { out.responseType = "none"; return out; }
  const d = r.data, secrets = [cfg.token, cfg.clientId];
  if (isObj(d) && d._nonJson) { out.responseType = "non-json"; return out; }     // the text of such an answer is never returned
  let list = null;
  if (Array.isArray(d)) { out.responseType = "array"; list = d; out.cityListAt = "(top level)"; }
  else if (isObj(d)) {
    out.responseType = "object"; out.responseKeys = brgKeyNames(d, secrets);
    const k = Object.keys(d).find((x) => Array.isArray(d[x]));
    if (k !== undefined) { list = d[k]; out.cityListAt = brgKeyNames({ [k]: 1 }, secrets)[0]; }
  } else out.responseType = typeof d;
  if (list) { out.cityCount = list.length; if (isObj(list[0])) out.firstCityKeys = brgKeyNames(list[0], secrets); }
  out.ok = !!r.ok && !looksFailed(d);
  return out;
}

// ── webhook (Bridge Profile > Webhook URL) ──────────────────────────────────────────────────
// The Postman docs describe NO payload and NO signature, so this is built for the unknown: a secret path segment, a size cap, and a payload that
// is never believed. URL: https://<site>/.netlify/functions/bridge-webhook/<BRIDGE_WEBHOOK_SECRET>. Wrong/missing secret, or the env var unset
// (or shorter than 24 characters) = a bare 404. Only POST. Only tracking numbers are taken from the body; each status comes from a fresh read of
// Bridge's tracking API. Repeats (same body hash) are ignored; Firestore is written only when BRIDGE_SYNC_WRITE === "live".
const _whRate = { minute: 0, n: 0 };
const brgWebhookResetRate = () => { _whRate.minute = 0; _whRate.n = 0; };
function safeEqual(a, b) {
  const c = require("crypto"), x = c.createHash("sha256").update(String(a)).digest(), y = c.createHash("sha256").update(String(b)).digest();
  return c.timingSafeEqual(x, y);                                 // equal-length digests: constant time whatever the lengths
}
// SIGNATURE CHECK GOES HERE if a real delivery turns out to be signed (header name and algorithm unknown today): verify event.headers against
// the raw body and BRIDGE_WEBHOOK_SECRET (or a separate BRIDGE_WEBHOOK_SIGNING_KEY) and return false to answer the same bare 404.
function brgWebhookSignatureOk(event, rawBody, env) { void event; void rawBody; void env; return true; }
// Shape-checked candidate tracking numbers from ANY body (JSON values at any depth, else whitespace/punctuation-split text), at most 20.
function brgCandidates(text) {
  const out = [];
  const add = (v) => {
    const t = String(v === undefined || v === null ? "" : v).trim();
    if (t.length > 40 || out.length >= WEBHOOK_MAX_CANDIDATES || out.indexOf(t) >= 0) return;
    if (BRG_TRACKING_SHAPES.some((re) => re.test(t))) out.push(t);
  };
  let json, parsed = true;
  try { json = JSON.parse(text); } catch (e) { parsed = false; }
  if (!parsed) { String(text).split(/[^A-Za-z0-9]+/).slice(0, 2000).forEach(add); return out; }
  let nodes = 0;
  const walk = (o, d) => {
    if (d > 6 || nodes++ > 3000) return;
    if (typeof o === "string" || typeof o === "number") return add(o);
    if (Array.isArray(o)) return o.forEach((x) => walk(x, d + 1));
    if (isObj(o)) Object.keys(o).forEach((k) => walk(o[k], d + 1));
  };
  walk(json, 0);
  return out;
}
async function webhookHttp(event, deps) {
  const d = deps || {}, env = d.env || process.env, nowFn = d.now || (() => Date.now()), log = d.log || ((m) => console.log(m));
  const notFound = { statusCode: 404, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" }, body: "Not found" };   // the ONLY answer to a wrong secret: no detail
  const json = (statusCode, obj) => ({ statusCode, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(obj) });
  const secret = String(env.BRIDGE_WEBHOOK_SECRET || "");
  if (secret.length < WEBHOOK_MIN_SECRET) return notFound;        // unset or weak = the endpoint does not exist
  const m = /\/bridge-webhook\/([^/?#]+)\/?$/.exec(String(event.path || ""));
  let seg = ""; try { seg = m ? decodeURIComponent(m[1]) : ""; } catch (e) { seg = ""; }
  if (!seg || !safeEqual(seg, secret)) return notFound;
  if (event.httpMethod !== "POST") return json(405, { ok: false });
  const raw = event.body ? (event.isBase64Encoded ? Buffer.from(event.body, "base64") : Buffer.from(String(event.body), "utf8")) : Buffer.alloc(0);
  const declared = Number((event.headers || {})["content-length"]);
  if (raw.length > WEBHOOK_MAX_BYTES || (isFinite(declared) && declared > WEBHOOK_MAX_BYTES)) return json(413, { ok: false });
  if (!brgWebhookSignatureOk(event, raw, env)) return notFound;
  const cfg = readConfig(env), at = nowFn();
  const hash = require("crypto").createHash("sha256").update(raw).digest("hex");
  try {
    const admin = d.admin || getAdmin(), db = admin.firestore();
    // Per-minute cap (all valid-secret deliveries): memory per instance, plus a shared counter doc when writes are live. Over the cap = 200, no work;
    // the 30-minute poller is the backup.
    const minute = Math.floor(at / 60000);
    if (_whRate.minute !== minute) { _whRate.minute = minute; _whRate.n = 0; }
    let over = ++_whRate.n > WEBHOOK_PER_MINUTE;
    if (!over && cfg.syncWrite) {
      try {
        const rref = db.collection("bridge_webhook_events").doc("rate_" + minute);
        over = await db.runTransaction(async (tx) => { const s = await tx.get(rref), n = (s.exists ? Number(s.data().n) || 0 : 0) + 1; tx.set(rref, { n, at }); return n > WEBHOOK_PER_MINUTE; });
      } catch (e) { /* the memory cap still holds */ }
    }
    if (over) { log("[bridge-webhook] throttled"); return json(200, { ok: true, throttled: true }); }
    const evRef = db.collection("bridge_webhook_events").doc(hash);
    if ((await evRef.get()).exists) { log("[bridge-webhook] repeat ignored"); return json(200, { ok: true, repeat: true }); }
    const cands = brgCandidates(raw.toString("utf8"));
    const bridge = makeBridge({ env, fetchFn: d.fetchFn, db, now: nowFn });
    const out = await bridge.applyTracking("webhook", cands);
    if (cfg.syncWrite) { try { await evRef.create({ at }); } catch (e) { /* a concurrent twin already recorded it: application is idempotent */ } }
    log("[bridge-webhook] " + (out.write ? "applied " : "dry run ") + JSON.stringify({ candidates: out.candidates, matched: out.matched, changed: out.changed, unchanged: out.unchanged, final: out.final, skipped: out.skipped, errors: out.errors, newReturns: out.newReturns }));
    return json(200, { ok: true, write: out.write, candidates: out.candidates, matched: out.matched, changed: out.changed });
  } catch (e) {
    console.error("[bridge-webhook] failed: " + scrubText((e && e.message) || e, cfg.token));
    return json(500, { ok: false });                                // a 5xx makes Bridge retry, which is what we want here
  }
}

// ── who may do what ────────────────────────────────────────────────────────────────────────
const BRIDGE_ACTIONS = ["book", "cancel", "label", "cities", "advise", "charges", "ping"];

// The one HTTP shell for the four synchronous functions. deps: {admin, env, fetchFn, now} (all optional; tests inject).
async function http(action, event, deps) {
  const d = deps || {};
  const json = (statusCode, obj) => ({ statusCode, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(obj) });
  if (BRIDGE_ACTIONS.indexOf(action) < 0) return json(404, { error: "unknown action" });
  if (event.httpMethod !== "POST") return json(405, { error: "POST only" });
  let body;
  try { body = JSON.parse(event.body || "{}"); } catch (e) { return json(400, { error: "Invalid JSON body" }); }
  if (!isObj(body)) return json(400, { error: "Invalid JSON body" });
  if (!body.idToken || typeof body.idToken !== "string") return json(400, { error: "idToken is required" });

  const admin = d.admin || getAdmin();
  let caller;
  try { caller = await admin.auth().verifyIdToken(body.idToken); } catch (e) { return json(401, { error: "Could not verify caller identity: sign in again and retry." }); }
  const blocked = require("./actas-core.js").actAsRefusal(caller);      // never from an owner's act-as session
  if (blocked) return json(blocked.status, { error: blocked.error });
  let email = String(caller.email || "").toLowerCase();
  // The QA account (email AND pinned uid) may call ping and nothing else; everyone else needs the allow-list or a role (the codes of the bridge_parcels read rule).
  const qaPing = action === "ping" && email === QA_EMAIL && caller.uid === QA_UID;
  if (BRIDGE_USERS.indexOf(email) < 0 && !qaPing && !(email = await require("./role-access.js").byToken(admin, caller, "own", "opm", "ffl", "csl"))) return json(403, { error: "You are not allowed to use Bridge." });

  let out;
  const secret = readConfig(d.env || process.env).token;
  try {
    const bridge = makeBridge({ env: d.env || process.env, fetchFn: d.fetchFn, db: admin.firestore(), now: d.now });
    const arg = Object.assign({}, body); delete arg.idToken;
    out = await bridge[action](email, arg);
  } catch (e) {
    console.error("[bridge] " + action + " failed: " + scrubText((e && e.message) || e, secret));
    return json(500, { error: "Bridge " + action + " failed unexpectedly. Check the parcel before trying again." });
  }
  if (action === "ping") return json(200, out);                  // a failed connection is a normal answer, not a gateway error
  if (out && out.refused) return json({ bad_request: 400, not_found: 404, order_not_found: 404, not_configured: 503 }[out.code] || 409, out);
  if (out && out.ok === false) return json(502, out);
  return json(200, out);
}

let _admin;
function getAdmin() {
  if (!_admin) {
    const admin = require("firebase-admin");
    if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
    _admin = admin;
  }
  return _admin;
}

module.exports = {
  BRG_PATHS, BRG_STAGES, BRG_STATUS_MAP, BRG_KEYS, CANCELABLE, BRIDGE_USERS, STAND_IN_CITIES,
  mapStatus, normStatus, trackingShapeOk, findFirst, findParcels, looksFailed, scrub, orderKey, readConfig, callApi, makeBridge, http, getAdmin,
  brgPing, brgKeyNames, brgCandidates, webhookHttp, brgWebhookResetRate, QA_EMAIL, QA_UID, WEBHOOK_MAX_BYTES, WEBHOOK_PER_MINUTE, WEBHOOK_MIN_SECRET,
};
