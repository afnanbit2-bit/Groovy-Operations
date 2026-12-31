/* Hub Today, the orders: the data adapter (EMULATOR ONLY today, like js/hub-data.js). ui-kit/src/logic/hub-orders.js holds every rule; this file only READS two small things
   from the app's MAIN database through the app's existing Firebase handle, and writes ONE thing: order_holds/{key} ("Add a reason").

   WHAT IT READS, once per page session (cached; "Tap to retry" or a hold being saved is the only thing that asks again):
     order_lookup_summary/today   ONE document: the open orders' compact board input, the parcels, the holds known at the last sync, the holidays and the freshness stamps.
                                  Written by the sync (netlify/lib/hub-summary.js, after the 4-hourly order refresh and PostEx sync). No customer field exists in it.
     order_holds                  the live overlay: holds with setAt NEWER than the summary's generatedAt (bounded: limit 100), so a reason added after the last sync shows at once.
   and, only when an order's sheet is opened, that one order's lines (shopify_line_items where order_id == the order id) for the garment tiles.
   READS: 1 + the overlay (0 to 100, usually a handful); the screen turns the two into the board (hubSummaryToData in logic/hub-orders.js: merge, and the calm "out of date"
   text when the summary is missing or older than 12 hours). There is NO fallback to the old 45-day windows (about 16,800 reads): a missing summary shows a calm notice.
   The rule for the summary document is a PATCH candidate, rules-candidates/order-lookup-summary/README.md (read: isQaRead() || signedIn(); write: false). It is NOT published.

   "Add a reason": the exact document of olkHoldBuild / olkSaveHold, order_holds/{order name without #}: {order, reason, expectedDate, note, setBy, setAt}. firestore.rules
   (order_holds) lets owners, Mustafa and Umair (isFulfil) create and update; everybody signed in reads. No rules change. Names are prefixed hubord / HUBORD_. */
const HUBORD_OVERLAY = 100;
const HUBORD_SUMMARY = ['order_lookup_summary', 'today'];
/* Who may write a hold (same list as ui-kit/src/logic/hub-orders.js hubCanHold, which this classic script cannot import; the rule at firestore.rules order_holds is the real gate). */
const HUBORD_HOLD_USERS = ['afnan', 'ammar', 'mustafa', 'umair'];

function hubordMs(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (typeof v === 'string') { const t = Date.parse(v); return isNaN(t) ? null : t; }
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.toDate === 'function') return v.toDate().getTime();
  return v.seconds != null ? Number(v.seconds) * 1000 : null;
}

/* deps = { db (the app's main handle), fs ({collection, doc, getDoc, getDocs, setDoc, query, orderBy, where, limit}), now, thread (me, key) -> backend|null }.
   Returns the source the screen is given. Nothing here touches the page. load() answers { summary, overlay, now }: the raw document (or null) and the newer holds. */
function hubordersMake(deps, me) {
  const mdb = deps.db, fs = deps.fs, now = deps.now || Date.now;
  let cache = null, inflight = null;

  async function readAll() {
    const t = now();
    /* A failed read of the summary REJECTS (the screen says "Tap to retry"); only a document that does not exist is "missing". */
    const snap = await fs.getDoc(fs.doc(mdb, HUBORD_SUMMARY[0], HUBORD_SUMMARY[1]));
    const summary = snap && snap.exists() ? snap.data() : null;
    const gen = summary ? hubordMs(summary.generatedAt) : null;
    let overlay = {};
    if (gen != null) {
      /* A failed overlay read is quiet: the summary still shows, only holds saved since the last sync are missing until the next load. */
      overlay = await fs.getDocs(fs.query(fs.collection(mdb, 'order_holds'), fs.where('setAt', '>', gen), fs.orderBy('setAt', 'desc'), fs.limit(HUBORD_OVERLAY)))
        .then((s) => { const m = {}; s.forEach((d) => { m[d.id] = d.data(); }); return m; }, () => ({}));
    }
    return { summary, overlay, now: t };
  }
  return {
    /** The summary and the overlay, once per page session. force = a retry or Refresh: read again. A failed read is NOT cached. */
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
      if (cache) cache = Object.assign({}, cache, { overlay: Object.assign({}, cache.overlay, { [b.id]: b.doc }) });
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
    return hubordersMake({ readOnly: !!readOnly, db, fs: need, now: Date.now, thread: typeof hubdbOrderThread === 'function' ? hubdbOrderThread : null }, me);
  } catch (e) { return null; }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { HUBORD_HOLD_USERS, HUBORD_OVERLAY, HUBORD_SUMMARY, hubordersMake, hubordersForPage };
