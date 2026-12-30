/* bridge-sync-background: poll Bridge for the status of open parcels (bulktrackingapi), every 30 minutes (netlify.toml).
 * Writes ONLY when BRIDGE_SYNC_WRITE === 'live'; otherwise it logs a dry summary and changes nothing. Read-only towards Bridge.
 * Background function: returns nothing. See docs/claude/bridge-courier.md. */
const core = require("../lib/bridge-core.js");

const handler = async function () {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) { console.error("[bridge-sync] Missing FIREBASE_SERVICE_ACCOUNT"); return; }
  try {
    const bridge = core.makeBridge({ env: process.env, db: core.getAdmin().firestore() });
    const s = await bridge.sync();
    console.log("[bridge-sync] " + (s.write ? "wrote" : "dry run") + " " + JSON.stringify({ considered: s.considered, changed: s.changed, unchanged: s.unchanged, skipped: s.skipped, unmapped: s.unmapped, errors: s.errors, returns: s.returns, newReturns: s.newReturns }));
  } catch (e) {
    console.error("[bridge-sync] failed", String((e && e.message) || e).slice(0, 300));
  }
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
