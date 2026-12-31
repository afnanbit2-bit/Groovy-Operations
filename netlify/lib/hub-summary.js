/* hub-summary: writes order_lookup_summary/today, the small precomputed document Hub Today reads with ONE read instead of ~16,800 (docs/claude/support-lookup.md "Option (c)").
 * Called at the end of the 4-hourly order refresh (shopify-order-refresh.js) and of the PostEx sync (postex-core.js syncRange), Admin SDK (bypasses rules). Whichever runs
 * last leaves the current document; both rebuild it from the stored order and parcel documents, so a run never depends on the other.
 *
 * WHAT IT READS (a run, steady state, about 800 open orders; test/hub-summary.test.js counts it with a fake and prints the number):
 *   1  the previous summary (to carry its order ids forward)
 *   shopify_orders with fulfil_open == true (orders whose parcel is still on its way; single-field equality, no index)
 *   shopify_orders created since the previous summary minus 12 h (a day-string range on created_at, the same string range js/order-lookup.js uses)
 *   shopify_orders by id for the carried ids not already read (getAll, one read each)
 *   postex_orders by orderRefNumber in [..30 refs..] for every order that could still be open (6 refs per order)
 *   settings/hub_today (the owners' first day for the board; see core.hubFromDay)
 *   ONCE A DAY: shopify_orders whose stored fulfillments list is empty (single-field equality, at most LIMITS.unbooked, oldest document ids first). Those on or after the first day
 *   join the board (a rebuild alone would miss the ones older than 14 days); those before it are only COUNTED (`older`), a number and nothing else.
 *   `older` always says "at least": the order sync only loads new orders, so older ones may never have been stored, and orders stored before the fulfillments field existed are not found.
 *   order_holds, the 300 newest; hrm_policy_public/leave (holidays); the two sync stamps
 * With no usable previous summary (missing, wrong version, older than 24 h) it rebuilds from the last 14 days of orders instead of the carried ids (about 2,700 orders).
 * It never scans the whole period (thousands of orders and parcels).
 *
 * SAFE: safeWriteTodaySummary never throws; a failure is logged and the sync's own result is untouched. A build that would replace a summary of 50+ orders with none is refused.
 * The rules (hubBoard, slimming, the byte cap) are netlify/lib/hub-orders-core.js, generated from ui-kit/src/logic/hub-orders.js: one definition for the sync and the screen. */
"use strict";
const core = require("./hub-orders-core.js");

const COL = core.HUB_SUMMARY_COLLECTION;
const DOC = core.HUB_SUMMARY_DOC;
const CARRY_MAX_MS = 24 * 3600000;       // a previous summary older than this is not trusted: rebuild
const OVERLAP_MS = 12 * 3600000;         // orders created this long before the previous summary are read again (the order sync lags its orders by up to 4 h)
const REBUILD_DAYS = 14;
const LIMITS = { fulfilOpen: 1500, recent: 6000, carry: 1500, holds: 300, unbooked: 1500 };
const OLDER_EVERY_MS = 24 * 3600000;     // the once-a-day read above
const IN_MAX = 30;                       // Firestore's limit on the values of one `in`
const GETALL_CHUNK = 300;
const PKT_MS = 5 * 3600000;

const pad = (n) => (n < 10 ? "0" : "") + n;
function pktDay(ms) { const d = new Date(ms + PKT_MS); return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); }
function ms(v) { return core.hubMs(v); }

async function pool(items, size, fn) {
  const out = []; let i = 0;
  const run = async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run));
  return out;
}

/* opts: { db, now (ms, default Date.now()), counters (optional object that receives {reads}) } -> { ok:true, written, open, bytes, trimmed, reads, mode } */
async function writeTodaySummary(opts) {
  const db = opts.db;
  const now = opts.now || Date.now();
  const reads = { n: 0 };
  const count = (n) => { reads.n += n; };
  const one = async (col, id) => { const s = await db.collection(col).doc(id).get(); count(1); return s && s.exists ? s.data() : null; };
  const q = async (query) => { const s = await query.get(); const rows = []; s.forEach((d) => rows.push({ id: d.id, data: d.data() || {} })); count(Math.max(1, rows.length)); return rows; };

  // 1 the previous summary
  const prevRaw = await one(COL, DOC);
  const prevGen = prevRaw ? ms(prevRaw.generatedAt) : null;
  const prev = prevRaw && prevRaw.version === core.HUB_SUMMARY_VERSION && Array.isArray(prevRaw.orders) && prevGen != null && now - prevGen <= CARRY_MAX_MS ? prevRaw : null;

  const setting = await one(core.HUB_SETTING[0], core.HUB_SETTING[1]);
  const from = core.hubFromDay(setting && setting.from, now);
  const fromMs = ms(from);

  // 2 candidate orders
  const orders = new Map();
  const addAll = (rows) => rows.forEach((r) => { if (!orders.has(r.id)) orders.set(r.id, r.data); });
  addAll(await q(db.collection("shopify_orders").where("fulfil_open", "==", true).limit(LIMITS.fulfilOpen)));
  const fromDay = pktDay(prev ? prevGen - OVERLAP_MS : now - REBUILD_DAYS * 86400000);
  addAll(await q(db.collection("shopify_orders").where("created_at", ">=", fromDay).limit(LIMITS.recent)));
  if (prev) {
    const carry = prev.orders.slice(0, LIMITS.carry).map((o) => String(o.id)).filter((id) => !orders.has(id));
    for (let i = 0; i < carry.length; i += GETALL_CHUNK) {
      const refs = carry.slice(i, i + GETALL_CHUNK).map((id) => db.collection("shopify_orders").doc(id));
      const snaps = await db.getAll(...refs);
      count(refs.length);
      snaps.forEach((s) => { if (s && s.exists) orders.set(s.id, s.data() || {}); });
    }
  }
  let older = prev && prev.from === from && prev.older && now - Number(prev.older.ms) < OLDER_EVERY_MS ? prev.older : null;
  const old = [];
  if (!older) {
    (await q(db.collection("shopify_orders").where("fulfillments", "==", []).limit(LIMITS.unbooked))).forEach((r) => {
      const o = core.hubOrderModel(r.id, r.data);
      if (o.createdMs == null) return;
      if (o.createdMs >= fromMs) { if (!orders.has(r.id)) orders.set(r.id, r.data); return; }
      if (o.cancelledMs == null && !o.isEx && o.financial !== "voided" && o.financial !== "refunded") old.push(o);
    });
  }
  const orderList = [];
  const open = [];
  orders.forEach((d, id) => { orderList.push({ id, d }); if (core.hubMayBeOpen(id, d, now, from)) open.push({ id, d }); });

  // 3 their parcels, by reference
  const refToOrder = [];
  const seenRef = new Set();
  open.forEach((it) => { const o = core.hubOrderModel(it.id, it.d); core.hubPostexRefs(o.name, o.number).forEach((r) => { if (!seenRef.has(r)) { seenRef.add(r); refToOrder.push(r); } }); });
  const readParcels = async (all) => {
    const batches = [], out = new Map();
    for (let i = 0; i < all.length; i += IN_MAX) batches.push(all.slice(i, i + IN_MAX));
    await pool(batches, 6, async (refs) => {
      const rows = await q(db.collection("postex_orders").where("orderRefNumber", "in", refs));
      rows.forEach((r) => out.set(r.id, r.data));
    });
    return out;
  };
  const parcels = await readParcels(refToOrder);
  if (!older) {
    // an old order with a live parcel, or with an exchange's parcel, is not an unbooked order
    const oldPx = await readParcels(Array.from(new Set(old.flatMap((o) => core.hubPostexRefs(o.name, o.number)))));
    const taken = new Set();
    oldPx.forEach((x, id) => { if (core.hubParcels(null, [{ id, x }]).length || /^ex/i.test(String(x.orderRefNumber || ""))) taken.add(String(x.orderRefNumber || "").trim().replace(/_\d{1,2}$/, "")); });
    older = { n: old.filter((o) => !core.hubPostexRefs(o.name, o.number).some((r) => taken.has(r))).length, atLeast: true, ms: now };
  }

  // 4 holds, holidays, stamps
  const holds = {};
  (await q(db.collection("order_holds").orderBy("setAt", "desc").limit(LIMITS.holds))).forEach((r) => { holds[r.id] = r.data; });
  const leave = await one("hrm_policy_public", "leave");
  const shMeta = await one("shopify_sync_meta", "order_sync");
  const pxMeta = await one("postex_sync_meta", "last_run");

  const built = core.hubSummaryBuild({
    orders: open,
    postex: Array.from(parcels, ([id, x]) => ({ id, x })),
    holds,
    holidays: leave && Array.isArray(leave.leaveHolidays) ? leave.leaveHolidays : [],
    now, from, older,
    stamps: { orderSyncMs: shMeta ? ms(shMeta.last_success_at) : null, postexMs: pxMeta ? ms(pxMeta.lastSuccessAt) : null },
  });
  if (prev && prev.orders.length >= 50 && !built.doc.orders.length) throw new Error("refused: the new summary has no orders while the previous one had " + prev.orders.length);
  await db.collection(COL).doc(DOC).set(built.doc);
  return { ok: true, mode: prev ? "incremental" : "rebuild", open: built.doc.orders.length, parcels: built.doc.postex.length, bytes: built.bytes, trimmed: built.trimmed, reads: reads.n, candidates: orderList.length };
}

/* Never throws: the sync that called it must not fail because the summary did. */
async function safeWriteTodaySummary(opts) {
  try {
    const r = await writeTodaySummary(opts);
    console.log("[hub-summary] written", JSON.stringify(r));
    return r;
  } catch (e) {
    console.error("[hub-summary] failed (the sync is unaffected)", String((e && e.message) || e).slice(0, 300));
    return { ok: false, error: String((e && e.message) || e).slice(0, 300) };
  }
}

module.exports = { writeTodaySummary, safeWriteTodaySummary, LIMITS, CARRY_MAX_MS, OVERLAP_MS, REBUILD_DAYS };
