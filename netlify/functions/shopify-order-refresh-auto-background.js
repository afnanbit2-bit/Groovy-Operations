/* shopify-order-refresh-auto-background — SCHEDULED (netlify.toml, every 15 min) catch-up that carries the owners' ON-DEMAND
 * 365-day order refresh (shopify_sync_meta/order_refresh_now) through to "complete" by itself, so nobody has to press
 * "Run returns refresh" again and again. Background function (15-min budget); one tick runs the same lib call as the button
 * with the same 12-minute budget. Rules: docs/RETURNS_REFRESH_RUNBOOK.md, "Automatic catch-up".
 *
 * It does only what the button does (lib refreshOrders, metaDoc order_refresh_now, mode manual), with no token of anyone's:
 * the lib has no auth, the owner check lives in the button's HTTP wrapper only. Per tick, in order:
 *   doc status "complete"                 -> nothing (it catches up once; later repairs stay on the button)
  doc status "complete_short"           -> nothing (skipped:complete_short; Shopify returned a shorter window than asked)
 *   doc absent                            -> start a 365-day run, only 16:00-22:00 UTC (21:00-03:00 Karachi)
 *   doc "partial" with resume_url         -> continue with the SAME days stored in the doc (a different number would restart)
 *   any other status                      -> nothing (owners use the button)
 * Guards: a lease in a separate doc (shopify_sync_meta/order_refresh_auto, 14 min), 3 min quiet after the last checkpoint,
 * 10 min cool-down after "rate_limited", 3 failed ticks in a row -> status "stopped_errors" until an owner presses the button
 * (or deletes the field), at most 12 runs per UTC day, kill switch env ORDER_REFRESH_AUTO=off. Writes only the two
 * shopify_sync_meta docs named above (the lib writes order_refresh_now plus the orders it already writes).
 */
"use strict";

const REFRESH_DOC = "order_refresh_now";
const AUTO_DOC = "order_refresh_auto";
const START_DAYS = 365;
const WINDOW_FROM_UTC_HOUR = 16; // inclusive
const WINDOW_TO_UTC_HOUR = 22;   // exclusive
const LEASE_MS = 14 * 60000;
const QUIET_AFTER_CHECKPOINT_MS = 3 * 60000;
const RATE_LIMIT_COOLDOWN_MS = 10 * 60000;
const MAX_CONSECUTIVE_ERRORS = 3;
const MAX_RUNS_PER_DAY = 12;

function toMs(v) {
  if (v == null) return null;
  if (typeof v === "number") return isFinite(v) ? v : null;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v.toDate === "function") return v.toDate().getTime();
  if (typeof v.seconds === "number") return v.seconds * 1000;
  if (typeof v._seconds === "number") return v._seconds * 1000;
  if (v instanceof Date) return v.getTime();
  if (typeof v === "string") { const t = Date.parse(v); return isNaN(t) ? null : t; }
  return null;
}
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/* Pure. in: { nowMs, env, exists, doc (order_refresh_now data or null), auto (order_refresh_auto data or null) }
 * out: { action: 'start'|'continue'|'skip', why, days? } */
function decide(inp) {
  const nowMs = inp.nowMs;
  const env = inp.env || {};
  const doc = inp.exists ? (inp.doc || {}) : null;
  const auto = inp.auto || {};
  const skip = (why) => ({ action: "skip", why });

  if (String(env.ORDER_REFRESH_AUTO || "").trim().toLowerCase() === "off") return skip("kill_switch");
  if (doc && doc.status === "complete") return skip("complete");
  // Shopify cut the window short (token without read_all_orders): looping would only repeat it. An owner fixes the scope, presses the button.
  if (doc && doc.status === "complete_short") return skip("complete_short");

  const lastRun = doc ? (toMs(doc.last_run_at) != null ? toMs(doc.last_run_at) : toMs(doc.updated_at)) : null;

  if (auto.status === "stopped_errors") {
    // An owner pressing the button (or any later checkpoint) clears it; deleting the status field clears it too.
    const stoppedAt = toMs(auto.stopped_at);
    if (!(lastRun != null && stoppedAt != null && lastRun > stoppedAt)) return skip("stopped_errors");
  }

  let days;
  let action;
  if (!doc) {
    const h = new Date(nowMs).getUTCHours();
    if (h < WINDOW_FROM_UTC_HOUR || h >= WINDOW_TO_UTC_HOUR) return skip("outside_window");
    action = "start";
    days = START_DAYS;
  } else if (doc.status === "partial" && doc.resume_url && doc.window_start) {
    if (!Number.isInteger(doc.days) || doc.days < 1 || doc.days > 365) return skip("bad_days");
    action = "continue";
    days = doc.days; // equal to the stored days, or the lib would restart the window
  } else {
    return skip("status_" + String(doc.status || "none"));
  }

  const lease = toMs(auto.lease_until);
  if (lease != null && lease > nowMs) return skip("lease");
  if (lastRun != null && nowMs - lastRun < QUIET_AFTER_CHECKPOINT_MS) return skip("recent_checkpoint");
  if (doc && doc.stopped_because === "rate_limited" && lastRun != null && nowMs - lastRun < RATE_LIMIT_COOLDOWN_MS) return skip("rate_limit_cooldown");
  const today = auto.attempts_day === utcDay(nowMs) ? Number(auto.attempts_today) || 0 : 0;
  if (today >= MAX_RUNS_PER_DAY) return skip("daily_cap");
  return { action, days };
}

/* deps: { db, refreshOrders(opts), nowMs(), env, log, libOpts() } — all injectable for the tests. */
async function run(deps) {
  const { db, refreshOrders } = deps;
  const env = deps.env || process.env;
  const log = deps.log || ((m) => console.log(m));
  const nowMs = deps.nowMs ? deps.nowMs() : Date.now();
  const refRef = db.collection("shopify_sync_meta").doc(REFRESH_DOC);
  const autoRef = db.collection("shopify_sync_meta").doc(AUTO_DOC);

  if (String(env.ORDER_REFRESH_AUTO || "").trim().toLowerCase() === "off") {
    log("order-refresh-auto: switched off (ORDER_REFRESH_AUTO=off), nothing done");
    return { action: "skip", why: "kill_switch" };
  }
  const refSnap = await refRef.get();
  const autoSnap = await autoRef.get();
  const auto = autoSnap.exists ? (autoSnap.data() || {}) : {};
  const d = decide({ nowMs, env, exists: refSnap.exists, doc: refSnap.exists ? refSnap.data() : null, auto });
  const stamp = { last_tick_at: new Date(nowMs).toISOString() };

  if (d.action === "skip") {
    const patch = Object.assign(stamp, { last_action: "skipped:" + d.why });
    if (auto.status === "stopped_errors" && d.why !== "stopped_errors") Object.assign(patch, { status: "idle", consecutive_errors: 0, stopped_at: null }); // an owner cleared it
    await autoRef.set(patch, { merge: true });
    return d;
  }

  // Lease (transaction): two overlapping ticks never both run.
  const day = utcDay(nowMs);
  const got = await db.runTransaction(async (tx) => {
    const s = await tx.get(autoRef);
    const a = s.exists ? (s.data() || {}) : {};
    const lease = toMs(a.lease_until);
    if (lease != null && lease > nowMs) return false;
    const today = a.attempts_day === day ? Number(a.attempts_today) || 0 : 0;
    if (today >= MAX_RUNS_PER_DAY) return false;
    const patch = Object.assign({}, stamp, {
      lease_until: nowMs + LEASE_MS, attempts_day: day, attempts_today: today + 1,
      last_action: d.action === "start" ? "started" : "continued", status: "running",
    });
    if (a.status === "stopped_errors") Object.assign(patch, { consecutive_errors: 0, stopped_at: null });
    tx.set(autoRef, patch, { merge: true });
    return true;
  });
  if (!got) {
    await autoRef.set(Object.assign(stamp, { last_action: "skipped:lease" }), { merge: true });
    return { action: "skip", why: "lease" };
  }

  try {
    const out = await refreshOrders(Object.assign({ metaDoc: REFRESH_DOC, mode: "manual", days: d.days }, deps.libOpts ? deps.libOpts() : {}));
    await autoRef.set({ lease_until: 0, consecutive_errors: 0, status: "idle", last_result: out && out.status || null, last_error: null }, { merge: true });
    return { action: d.action, days: d.days, result: out };
  } catch (err) {
    const errors = (Number(auto.consecutive_errors) || 0) + 1;
    const stop = errors >= MAX_CONSECUTIVE_ERRORS;
    // stopped_at is taken AFTER the lib wrote its own error checkpoint, so only a later press can clear it.
    await autoRef.set({
      lease_until: 0, consecutive_errors: errors, last_error: String(err && err.message || err).slice(0, 300),
      status: stop ? "stopped_errors" : "idle", stopped_at: stop ? (deps.nowMs ? deps.nowMs() : Date.now()) : null,
    }, { merge: true });
    log("order-refresh-auto: error " + errors + "/" + MAX_CONSECUTIVE_ERRORS + ": " + (err && err.message));
    return { action: d.action, days: d.days, error: String(err && err.message || err) };
  }
}

const handler = async function () {
  if (String(process.env.ORDER_REFRESH_AUTO || "").trim().toLowerCase() === "off") {
    console.log("order-refresh-auto: switched off (ORDER_REFRESH_AUTO=off), nothing done");
    return { statusCode: 200, body: JSON.stringify({ action: "skip", why: "kill_switch" }) };
  }
  const lib = require("../lib/shopify-order-refresh.js");
  const missing = lib.REQUIRED_ENV.filter((k) => !process.env[k]);
  if (missing.length) return { statusCode: 500, body: JSON.stringify({ error: `Missing env vars: ${missing.join(", ")}` }) };
  try {
    const db = lib.getDb();
    let token = null;
    const out = await run({
      db,
      refreshOrders: async (opts) => {
        token = token || await lib.getShopifyToken(); // only fetched when a run really starts
        return lib.refreshOrders(Object.assign({ db, token, store: process.env.SHOPIFY_STORE_DOMAIN }, opts));
      },
    });
    return { statusCode: 200, headers: { "Content-Type": "application/json" }, body: JSON.stringify(out) };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};

exports.decide = decide;
exports.run = run;
exports.LIMITS = { START_DAYS, WINDOW_FROM_UTC_HOUR, WINDOW_TO_UTC_HOUR, LEASE_MS, QUIET_AFTER_CHECKPOINT_MS, RATE_LIMIT_COOLDOWN_MS, MAX_CONSECUTIVE_ERRORS, MAX_RUNS_PER_DAY };

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
