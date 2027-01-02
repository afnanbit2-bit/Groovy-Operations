/* shopify-sync-repair-background — the owners' one repair tool of the Shopify live sync: "the counting is wrong since this day".
 * POST { idToken, from: "YYYY-MM-DD" } (PKT day). Refuses unless env SX_RUN is "1". The caller's Firebase ID token is checked
 * against OWNER_EMAILS, like shopify-order-refresh-now-background. It only sets the marker: the next 15-minute run and the next
 * night job do the work. Netlify answers 202 at once; success shows as `redo` in shopify_sync_meta/sync until the night job ends.
 */
"use strict";
const admin = require("firebase-admin");
const { byToken } = require("../lib/role-access.js");
const sync = require("../lib/sx-sync.js");
const { getDb } = require("../lib/shopify-order-refresh.js");
const { dayOf, dayStart } = require("../lib/sx-count.js");

const OWNER_EMAILS = ["afnan@groovy.op", "ammar@groovy.op"]; // mirrors firestore.rules isOwner()
const json = (statusCode, obj) => ({ statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(obj) });

const handler = async function (event) {
  if (process.env.SX_RUN !== "1") return json(409, { error: "The live sync is switched off." });
  if (event && event.httpMethod && event.httpMethod !== "POST") return json(405, { error: "POST only" });
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) return json(500, { error: "Missing env var FIREBASE_SERVICE_ACCOUNT" });
  let body;
  try { body = JSON.parse((event && event.body) || "{}"); } catch { return json(400, { error: "Invalid JSON body" }); }
  if (!body.idToken) return json(400, { error: "idToken is required" });

  let caller;
  try { getDb(); caller = await admin.auth().verifyIdToken(body.idToken); }
  catch { return json(401, { error: "Could not verify who you are — sign in again and retry." }); }
  if (!OWNER_EMAILS.includes(String(caller.email || "").toLowerCase()) && !(await byToken(admin, caller, "own"))) return json(403, { error: "Only an owner can repair the live sync." });

  const from = String(body.from || "");
  if (!/^\d{4}-\d\d-\d\d$/.test(from) || !(dayStart(from) < Date.now() / 1000) || dayOf(dayStart(from)) !== from) return json(400, { error: "from must be a past day, YYYY-MM-DD" });
  for (let i = 0; ; i++) {
    try { return json(200, await sync.repair({ fs: sync.store(getDb()) }, dayStart(from))); }
    catch (e) { // 9 = a run saved in between: read the marker again
      if (e.code === 9 && i < 5) continue;
      console.error("[shopify-sync repair]", e.message);
      return json(500, { error: e.message });
    }
  }
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
