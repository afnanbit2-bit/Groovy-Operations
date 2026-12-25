/* postex-reconcile-background — SCHEDULED daily status reconciler.
 *
 * Re-fetches the 5-day windows that hold our still-open parcels and refreshes
 * their PostEx status (see netlify/lib/postex-reconcile.js). Writes to
 * postex_orders ONLY when the Netlify env var POSTEX_RECONCILE_WRITE is exactly
 * "1"; otherwise it runs dry and records what it would change in
 * postex_sync_meta/reconcile_report. Result and health: postex_sync_meta/
 * reconcile_report and /health (read via postex-status?reconcile=1).
 *
 * Netlify answers a direct HTTP call to a scheduled function with 403; the
 * owners' on-demand twin is postex-reconcile-now-background.
 *
 * Env: POSTEX_API_TOKEN, FIREBASE_SERVICE_ACCOUNT, POSTEX_RECONCILE_WRITE.
 */
const { getDb } = require("../lib/postex-core");
const { runReconcile } = require("../lib/postex-reconcile");

const handler = async function () {
  const token = process.env.POSTEX_API_TOKEN;
  if (!token || !process.env.FIREBASE_SERVICE_ACCOUNT) {
    console.error("[postex-reconcile] Missing POSTEX_API_TOKEN or FIREBASE_SERVICE_ACCOUNT");
    return;
  }
  try {
    const rep = await runReconcile({ db: getDb(), token, writeEnabled: process.env.POSTEX_RECONCILE_WRITE === "1",
      dry: false, mode: "daily", triggeredBy: "schedule" });
    console.log("[postex-reconcile] done", JSON.stringify({ state: rep.state, dry: rep.dry, due: rep.due, changed: rep.changed, refused: rep.refusedByGuard }));
  } catch (e) {
    console.error("[postex-reconcile] failed", String((e && e.message) || e));
  }
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
