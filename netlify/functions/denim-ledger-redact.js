/* denim-ledger-redact — owners remove a WRONGLY CAPTURED customer name (the "delete path for this field only", plan-v2 s7).
 * POST { idToken, orderId } or { idToken, cn }. Owner-only (afnan, ammar; mirrors firestore.rules isOwner()). Replaces project_denim_names/{orderId} with a tombstone
 * (so a later sync never brings the name back) and blanks customerName on that order's project_denim_ledger documents. Nothing else is touched; no other field, no other order.
 */
"use strict";
const admin = require("firebase-admin");
const { getDb } = require("../lib/postex-core");
const { byRecords } = require("../lib/role-access.js");
const core = require("../lib/denim-ledger-core");

const OWNER_EMAILS = ["afnan@groovy.op", "ammar@groovy.op"]; // mirrors firestore.rules isOwner()
const json = (statusCode, obj) => ({ statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(obj) });

const handler = async function (event) {
  if (event && event.httpMethod && event.httpMethod !== "POST") return json(405, { error: "POST only" });
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) return json(500, { error: "Missing env var FIREBASE_SERVICE_ACCOUNT" });
  let body;
  try { body = JSON.parse((event && event.body) || "{}"); } catch { return json(400, { error: "Invalid JSON body" }); }
  if (!body.idToken) return json(400, { error: "idToken is required" });
  const orderId = body.orderId == null ? "" : String(body.orderId).trim(), cn = body.cn == null ? "" : String(body.cn).trim();
  if (!/^\d{1,20}$/.test(orderId) && !/^[A-Za-z0-9-]{4,40}$/.test(cn)) return json(400, { error: "Give orderId (digits) or cn." });
  let caller;
  try { getDb(); caller = await admin.auth().verifyIdToken(body.idToken); } catch { return json(401, { error: "Could not verify who you are - sign in again and retry." }); }
  let email = String(caller.email || "").toLowerCase();
  if (!OWNER_EMAILS.includes(email) && !(email = await byRecords(admin, caller, "own"))) return json(403, { error: "Only an owner can redact a customer name." });
  try {
    const r = await core.redactName({ db: getDb(), orderId: /^\d{1,20}$/.test(orderId) ? orderId : "", cn: /^\d{1,20}$/.test(orderId) ? "" : cn, by: email });
    return json(r.ok ? 200 : 404, r);
  } catch (err) {
    return json(500, { error: err.message });
  }
};
exports.OWNER_EMAILS = OWNER_EMAILS;

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
