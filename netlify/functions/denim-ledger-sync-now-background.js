/* denim-ledger-sync-now-background — owners' ON-DEMAND run of the Project Denim projection (the human checklist's "run the sync once").
 * POST { idToken }. The caller's Firebase ID token is verified and checked against OWNER_EMAILS (mirrors isOwner() in firestore.rules, like shopify-order-refresh-now-background).
 * Netlify answers a background function 202 at once; the counts-only result is in shopify_sync_meta/denim_ledger. Writes ONLY when DENIM_LEDGER_WRITE is "1" (else a dry run).
 */
"use strict";
const admin = require("firebase-admin");
const { byToken } = require("../lib/role-access.js");
const { getDb } = require("../lib/postex-core");
const core = require("../lib/denim-ledger-core");

const OWNER_EMAILS = ["afnan@groovy.op", "ammar@groovy.op"]; // mirrors firestore.rules isOwner()
const json = (statusCode, obj) => ({ statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(obj) });

const handler = async function (event) {
  if (event && event.httpMethod && event.httpMethod !== "POST") return json(405, { error: "POST only" });
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) return json(500, { error: "Missing env var FIREBASE_SERVICE_ACCOUNT" });
  let body;
  try { body = JSON.parse((event && event.body) || "{}"); } catch { return json(400, { error: "Invalid JSON body" }); }
  if (!body.idToken) return json(400, { error: "idToken is required" });
  let caller;
  try {
    const db0 = getDb(); void db0; // initialises the admin app
    caller = await admin.auth().verifyIdToken(body.idToken);
  } catch { return json(401, { error: "Could not verify who you are - sign in again and retry." }); }
  let email = String(caller.email || "").toLowerCase();
  if (!OWNER_EMAILS.includes(email) && !(email = await byToken(admin, caller, "own"))) return json(403, { error: "Only an owner can run the Denim ledger sync." });
  try {
    const db = getDb();
    const rep = await core.runSync({ db, write: process.env.DENIM_LEDGER_WRITE === "1", log: console.log });
    await db.collection("shopify_sync_meta").doc("denim_ledger").set(Object.assign({ triggeredBy: email }, rep), { merge: true });
    return json(200, Object.assign({ ran_by: email }, rep));
  } catch (err) {
    return json(500, { error: err.message });
  }
};
exports.OWNER_EMAILS = OWNER_EMAILS;

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
