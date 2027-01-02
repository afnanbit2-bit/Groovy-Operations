/* courier-count-background: SCHEDULED every night (netlify.toml). Counts the parcels of PostEx and Bridge and pairs the exchange orders.
 * Reads postex_orders, shopify_orders and bridge_parcels; writes only postex_sync_meta/couriers and shopify_sync_meta/exchanges, both or none.
 * A failed or short read writes the error and nothing else: the last good count stays. Rules: netlify/lib/courier-core.js, docs/claude/courier-performance.md.
 * Env: FIREBASE_SERVICE_ACCOUNT. */
const core = require("../lib/courier-core");

const PAGE = 5000;
const PX = ["trackingNumber", "orderRefNumber", "status", "statusCategory", "transactionDate", "orderPickupDate", "orderDeliveryDate", "cityName", "statusHistory"];
const ORD = ["created_at", "order_number", "name", "cancelled_at", "refunded_at", "exchange_of", "fulfillments"];

// Everything from `start` on, page by page. Fewer than the database counts = a short read.
async function readAll(db, col, field, start, fields) {
  const q = db.collection(col).where(field, ">=", start), want = (await q.count().get()).data().count, out = [];
  for (let last = null; ;) {
    let p = q.orderBy(field).select(...fields).limit(PAGE);
    if (last) p = p.startAfter(last);
    const s = await p.get();
    s.docs.forEach((d) => out.push(Object.assign({}, d.data(), { id: d.id })));
    if (s.docs.length < PAGE) break;
    last = s.docs[s.docs.length - 1];
  }
  if (!out.length || out.length < want) throw new Error("short read of " + col + ": " + out.length + " of " + want);
  return out;
}

async function run(db, now) {
  const ref = db.collection("postex_sync_meta").doc("couriers"), exRef = db.collection("shopify_sync_meta").doc("exchanges");
  try {
    const old = core.crcUnpack((await ref.get()).data()), known = ((await exRef.get()).data() || {}).p || {};
    const start = core.crcAdd(core.crcDay(now), -(old ? core.CRC_READ : core.CRC_READ_FIRST));
    const postex = await readAll(db, "postex_orders", "transactionDate", start, PX);
    const orders = await readAll(db, "shopify_orders", "created_at", start, ORD);
    const bridge = (await db.collection("bridge_parcels").where("mode", "==", "live").select("trackingNumber", "orderNumber", "stage", "bookedAt", "audit").get()).docs.map((d) => Object.assign({}, d.data(), { id: d.id }));
    const pairs = core.crcPairs(orders, known), far = [];   // originals older than the window
    for (let i = 0; i < pairs.need.length; i += 30)
      (await db.collection("shopify_orders").where("order_number", "in", pairs.need.slice(i, i + 30)).select("order_number").get()).docs.forEach((d) => far.push({ id: d.id, order_number: d.data().order_number }));
    const p = core.crcPairsKeep(known, core.crcPairs(orders.concat(far), known).p);
    const res = core.crcMerge(old, now, core.crcCount({ now, start, postex, orders, bridge }));
    const b = db.batch();
    b.set(ref, core.crcPack(now, res));
    b.set(exRef, { at: now, p });
    await b.commit();
    return { ok: true, start, read: { postex: postex.length, orders: orders.length, bridge: bridge.length, originals: far.length }, still: res.still.length + res.stillMore, pairs: Object.keys(p).length };
  } catch (e) {
    const error = String((e && e.message) || e).slice(0, 300);
    await ref.set({ error, errorAt: now }, { merge: true });
    return { ok: false, error };
  }
}

const handler = async function () {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) { console.error("[courier-count] FIREBASE_SERVICE_ACCOUNT is missing"); return; }
  try {
    const r = await run(require("../lib/postex-core").getDb(), Date.now());
    console[r.ok ? "log" : "error"]("[courier-count]", JSON.stringify(r));
  } catch (e) { console.error("[courier-count] failed", String((e && e.message) || e)); }
};
exports._test = { run };

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
