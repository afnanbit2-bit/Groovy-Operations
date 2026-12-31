/* postex-reconcile-now-background — run the status reconciler ON DEMAND
 * (owners only: afnan and ammar).
 *
 * POST { idToken | Authorization: Bearer <token>, mode?: 'daily'|'backfill',
 *        fromDate?, toDate?, dry? }. The caller's Firebase ID token is verified
 * server-side and the email compared EXACTLY against OWNER_EMAILS. DRY BY
 * DEFAULT: it writes to postex_orders only when the body says dry:false AND
 * the env var POSTEX_RECONCILE_WRITE is exactly "1". Backfill needs fromDate
 * and toDate (YYYY-MM-DD) and re-checks every open parcel in that range
 * regardless of tier. A BACKGROUND function: Netlify answers 202 and ignores
 * the return value, so read the result in postex_sync_meta/reconcile_report.
 */
const admin = require("firebase-admin");
const { byToken } = require("../lib/role-access.js");
const { runReconcile } = require("../lib/postex-reconcile");

const OWNER_EMAILS = ["afnan@groovy.op", "ammar@groovy.op"];
const json = (statusCode, obj) => ({ statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(obj) });
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const handler = async function (event) {
  if (event && event.httpMethod && event.httpMethod !== "POST") return json(405, { error: "POST only" });
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) return json(500, { error: "Missing FIREBASE_SERVICE_ACCOUNT" });
  let body;
  try { body = JSON.parse((event && event.body) || "{}"); } catch (e) { return json(400, { error: "Invalid JSON body" }); }
  const h = (event && event.headers) || {};
  const auth = String(h.authorization || h.Authorization || "");
  const idToken = body.idToken || (auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "");
  if (!idToken) return json(401, { error: "Sign in again - this request carried no sign-in token." });

  let caller;
  try {
    if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
    caller = await admin.auth().verifyIdToken(idToken, true);
  } catch (e) { return json(401, { error: "Could not verify who you are - sign in again and retry." }); }
  let email = caller && typeof caller.email === "string" ? caller.email : "";
  if (OWNER_EMAILS.indexOf(email) < 0 && !(email = await byToken(admin, caller, "own"))) return json(403, { error: "Only the owners can run the PostEx reconciler." });

  const mode = body.mode === "backfill" ? "backfill" : "daily";
  if (mode === "backfill" && !(DAY_RE.test(String(body.fromDate || "")) && DAY_RE.test(String(body.toDate || "")) && body.fromDate <= body.toDate)) {
    return json(400, { error: "backfill needs fromDate and toDate as YYYY-MM-DD, fromDate <= toDate." });
  }
  const token = process.env.POSTEX_API_TOKEN;
  if (!token) return json(500, { error: "Missing POSTEX_API_TOKEN" });
  const dry = body.dry !== false;                      // dry unless dry:false
  const rep = await runReconcile({ db: admin.firestore(), token, writeEnabled: process.env.POSTEX_RECONCILE_WRITE === "1",
    dry, mode, fromDate: body.fromDate, toDate: body.toDate, triggeredBy: email });
  return json(200, { ok: rep.state === "done", state: rep.state, dry: rep.dry, due: rep.due, changed: rep.changed, written: rep.written });
};

exports.OWNER_EMAILS = OWNER_EMAILS;

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
