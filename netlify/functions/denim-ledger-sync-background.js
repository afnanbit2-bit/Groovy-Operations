/* denim-ledger-sync-background — SCHEDULED (every 6 h) Project Denim partner-safe projection.
 *
 * Rebuilds project_denim_ledger/{CN} (one parcel per Babar order, with the customer name captured so far) and project_denim_stock/main (variants, stock, sold events) with the admin SDK.
 * These two collections are what Babar's master login, the accounts login and the restock login read INSTEAD of the raw order / courier collections (firestore.rules).
 * Neither carries Groovy's revenue share or any cost. See netlify/lib/denim-ledger-core.js.
 *
 * SAFE BY DEFAULT: writes ONLY when the Netlify env var DENIM_LEDGER_WRITE is exactly "1" (the same pattern as POSTEX_RECONCILE_WRITE). Otherwise it reads, builds and
 * records COUNTS ONLY (no names) in shopify_sync_meta/denim_ledger. Additive: it only sets documents in the two projection collections; it never deletes and never touches
 * any other collection. A missing FIREBASE_SERVICE_ACCOUNT logs and returns (no crash loop). It needs no PostEx or Shopify API credentials: it reads Firestore.
 *
 * Netlify answers a direct HTTP call to a scheduled function with 403; the owners' on-demand twin is denim-ledger-sync-now-background.
 * Env: FIREBASE_SERVICE_ACCOUNT, DENIM_LEDGER_WRITE.
 */
"use strict";
const { getDb } = require("../lib/postex-core");
const core = require("../lib/denim-ledger-core");

const handler = async function () {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) { console.error("[denim-ledger] Missing FIREBASE_SERVICE_ACCOUNT"); return; }
  try {
    const db = getDb();
    const rep = await core.runSync({ db, write: process.env.DENIM_LEDGER_WRITE === "1", log: console.log });
    await db.collection("shopify_sync_meta").doc("denim_ledger").set(Object.assign({ triggeredBy: "schedule" }, rep), { merge: true });
    console.log("[denim-ledger] done", JSON.stringify({ state: rep.state, write: rep.write, parcels: rep.parcels, written: rep.written, named: rep.named }));
  } catch (e) {
    console.error("[denim-ledger] failed", String((e && e.message) || e));
  }
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
