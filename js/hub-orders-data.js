/* Hub Today, the orders: the data adapter (EMULATOR ONLY today, like js/hub-data.js). ui-kit/src/logic/hub-orders.js holds every rule; this file only READS the
   few documents Today needs from the app's MAIN database through the app's existing Firebase handle, and writes ONE thing: order_holds/{key} ("Add a reason").

   WHAT IT READS, once per page session (cached; "Tap to retry" or a hold being saved is the only thing that asks again):
     shopify_orders   created_at >= 45 days ago (a STRING: shopify-order-sync.js stores Shopify's created_at as it comes, "2026-12-26T11:00:00+05:00"; the query is a
                      string range, the same one js/order-lookup.js uses), only the fields Today uses
     postex_orders    transactionDate >= the same day (a string too), only the fields Today uses
     order_holds      the 500 newest (olk reads 100)
     hrm_policy_public/leave.leaveHolidays, shopify_sync_meta/order_sync.last_success_at, postex_sync_meta/last_run.lastSuccessAt  (the freshness stamps)
   and, only when an order's sheet is opened, that one order's lines (shopify_line_items where order_id == the order id) for the garment tiles.
   No customer field exists in the lists below, so none can be read, stored or shown.

   READ COST (a known concern, NOT solved here): the late list reads about 16,800 documents cold (8,800 orders + 8,000 PostEx documents in 45 days). Today reads the
   same window, so it costs the same, once per page session. js/order-lookup.js olkLoadWindow (REST runQuery with a field mask, 3 s warm) is used when it is on the page,
   otherwise this file pages through the SDK (about 20 s cold in the emulator-sized tests, measured by olk live at 19-25 s).
   THE HOOK: hubordersSetSummary(fn). fn() -> Promise<{orders, postex}|null> (the SAME raw shape). When a summary function is set and answers, the two big windows
   are NOT read. The planned summary document is order_lookup_summary (see docs/claude/support-lookup.md "Option (c)"); it does not exist, no rule for it exists, and nothing sets this hook.

   "Add a reason": the exact document of olkHoldBuild / olkSaveHold, order_holds/{order name without #}: {order, reason, expectedDate, note, setBy, setAt}. firestore.rules
   (order_holds) lets owners, Mustafa and Umair (isFulfil) create and update; everybody signed in reads. No rules change. Names are prefixed hubord / HUBORD_. */
const HUBORD_DAYS = 45;
const HUBORD_PAGE = 1000;
const HUBORD_CEILING = 20000;
const HUBORD_HOLDS = 500;
const HUBORD_ORDER_FIELDS = ['created_at', 'cancelled_at', 'order_number', 'name', 'exchange_of', 'tags', 'fulfillments', 'financial_status', 'payment_gateway_names'];
const HUBORD_PX_FIELDS = ['orderRefNumber', 'statusCategory', 'status', 'transactionDate', 'orderPickupDate', 'trackingNumber'];
const HUBORD_PKT_MS = 5 * 3600000;
/* Who may write a hold (same list as ui-kit/src/logic/hub-orders.js hubCanHold, which this classic script cannot import; the rule at firestore.rules order_holds is the real gate). */
const HUBORD_HOLD_USERS = ['afnan', 'ammar', 'mustafa', 'umair'];

const hubordPad = (n) => (n < 10 ? '0' : '') + n;
function hubordCutoff(nowMs) {
  const d = new Date(nowMs + HUBORD_PKT_MS - HUBORD_DAYS * 86400000);
  return d.getUTCFullYear() + '-' + hubordPad(d.getUTCMonth() + 1) + '-' + hubordPad(d.getUTCDate());
}
function hubordMs(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (typeof v === 'string') { const t = Date.parse(v); return isNaN(t) ? null : t; }
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.toDate === 'function') return v.toDate().getTime();
  return v.seconds != null ? Number(v.seconds) * 1000 : null;
}

/* A summary function can be set later, once the summary document exists (see the header). Nothing sets it today. */
let _hubordSummary = null;
function hubordersSetSummary(fn) { _hubordSummary = typeof fn === 'function' ? fn : null; }

/* Pages through a window by KEY with >= (olkPageAll's rule: repeats dropped by id, so ties on a page boundary lose nothing). */
async function hubordPageAll(fetchPage) {
  const items = [], seen = new Set();
  let after = null, truncated = false, pages = 0;
  for (;;) {
    const got = await fetchPage(after, HUBORD_PAGE);
    pages++;
    let fresh = 0;
    got.forEach((it) => { if (!seen.has(it.id)) { seen.add(it.id); items.push(it); fresh++; } });
    if (got.length < HUBORD_PAGE) break;
    if (!fresh) { truncated = true; break; }
    if (items.length >= HUBORD_CEILING) { truncated = true; break; }
    after = got[got.length - 1].key;
  }
  return { items, truncated, pages };
}

/* deps = { db (the app's main handle), fs ({collection, doc, getDoc, getDocs, setDoc, query, orderBy, where, limit}), now, thread (me, key) -> backend|null, loadWindow (optional) }.
   Returns the source the screen is given. Nothing here touches the page. */
function hubordersMake(deps, me) {
  const mdb = deps.db, fs = deps.fs, now = deps.now || Date.now;
  let cache = null, inflight = null;
  const sdkWindow = (col, field, cutoff) => hubordPageAll((after, size) =>
    fs.getDocs(fs.query(fs.collection(mdb, col), fs.where(field, '>=', after == null ? cutoff : after), fs.orderBy(field, 'asc'), fs.limit(size)))
      .then((s) => { const out = []; s.forEach((d) => { const x = d.data() || {}; out.push({ id: d.id, key: x[field], d: x }); }); return out; }));
  const readWindow = (col, field, cutoff, fields) => (deps.loadWindow ? deps.loadWindow(col, field, cutoff, now(), fields, HUBORD_CEILING) : sdkWindow(col, field, cutoff));

  async function readAll() {
    const t = now();
    const cutoff = hubordCutoff(t);
    let sum = null;
    if (_hubordSummary) { try { sum = await _hubordSummary(); } catch (e) { sum = null; } }
    const one = (col, id) => fs.getDoc(fs.doc(mdb, col, id)).then((s) => (s && s.exists() ? s.data() : null), () => null);
    const [os, ps, hs, leave, shMeta, pxMeta] = await Promise.all([
      sum && sum.orders ? Promise.resolve({ items: sum.orders.map((o) => ({ id: o.id, d: o.d })) }) : readWindow('shopify_orders', 'created_at', cutoff, HUBORD_ORDER_FIELDS),
      sum && sum.postex ? Promise.resolve({ items: sum.postex.map((p) => ({ id: p.id, d: p.x })) }) : readWindow('postex_orders', 'transactionDate', cutoff, HUBORD_PX_FIELDS),
      fs.getDocs(fs.query(fs.collection(mdb, 'order_holds'), fs.orderBy('setAt', 'desc'), fs.limit(HUBORD_HOLDS))).then((s) => { const m = {}; s.forEach((d) => { m[d.id] = d.data(); }); return m; }, () => ({})),
      one('hrm_policy_public', 'leave'), one('shopify_sync_meta', 'order_sync'), one('postex_sync_meta', 'last_run'),
    ]);
    return {
      orders: os.items.map((it) => ({ id: it.id, d: it.d })),
      postex: ps.items.map((it) => ({ id: it.id, x: it.d })),
      holds: hs,
      holidays: leave && Array.isArray(leave.leaveHolidays) ? leave.leaveHolidays.slice(0, 80) : [],
      stamps: { orderSyncMs: shMeta ? hubordMs(shMeta.last_success_at) : null, postexMs: pxMeta ? hubordMs(pxMeta.lastSuccessAt) : null },
      now: t, cut: !!(os.truncated || ps.truncated),
    };
  }
  return {
    /** The window, once per page session. force = a retry or Refresh: read again. A failed read is NOT cached. */
    load(force) {
      if (!force && cache) return Promise.resolve(cache);
      if (!force && inflight) return inflight;
      inflight = readAll().then((r) => { cache = r; inflight = null; return r; }, (e) => { inflight = null; throw e; });
      return inflight;
    },
    /** b = { id, doc } built by the screen's logic (same shape as olkHoldBuild). Writes order_holds/{id}; the cache learns it so the order moves at once. */
    async saveHold(b) {
      if (deps.readOnly || HUBORD_HOLD_USERS.indexOf(String(me || '').toLowerCase()) < 0) throw new Error('Only owners, Mustafa and Umair can add a reason.');
      await fs.setDoc(fs.doc(mdb, 'order_holds', b.id), b.doc);
      if (cache) cache = Object.assign({}, cache, { holds: Object.assign({}, cache.holds, { [b.id]: b.doc }) });
      return true;
    },
    /** Lines of one order for the garment tiles (title, sku, quantity only). An empty list when none or when the read fails: the sheet shows a generic tile. */
    async loadLines(orderId) {
      try {
        const s = await fs.getDocs(fs.query(fs.collection(mdb, 'shopify_line_items'), fs.where('order_id', '==', Number(orderId))));
        const out = []; s.forEach((d) => { const x = d.data() || {}; out.push({ title: String(x.product_title || ''), sku: String(x.sku || ''), qty: Number(x.quantity) || 1 }); });
        return out.slice(0, 20);
      } catch (e) { return []; }
    },
    /** The order's chat (hub-db collection hub_order_threads): a backend for the kit's store, or null when hub-db may not be used. */
    thread(key) { return deps.thread ? deps.thread(me, key) : null; },
  };
}

/* What the page asks for: a source for the signed-in person, or null (Today then shows its labelled sample data). The same gate as the chat: only where hub-db may be
   used (the emulator, js/hub-data.js hubdbForPage), so there is no path to live order data in this phase. The old app's globals are only touched here. */
function hubordersForPage(me, readOnly) {
  try {
    if (!me || typeof hubdbAvailable !== 'function' || !hubdbAvailable()) return null;
    if (typeof db === 'undefined' || !db) return null;
    const need = { collection, doc, getDoc, getDocs, setDoc, query, orderBy, where, limit };
    if (Object.keys(need).some((k) => typeof need[k] !== 'function')) return null;
    return hubordersMake({ readOnly: !!readOnly, db, fs: need, now: Date.now, loadWindow: typeof olkLoadWindow === 'function' ? olkLoadWindow : null, thread: typeof hubdbOrderThread === 'function' ? hubdbOrderThread : null }, me);
  } catch (e) { return null; }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { HUBORD_HOLD_USERS, hubordersMake, hubordersForPage, hubordersSetSummary, hubordCutoff, HUBORD_ORDER_FIELDS, HUBORD_PX_FIELDS };
