/* postex-health — health record and bell alerts for the PostEx sync.
 *
 * Shared by postex-core (the 4-hourly sync) and postex-reconcile (the daily
 * status reconciler). Lives OUTSIDE netlify/functions so it is bundled, not
 * deployed as an endpoint. Takes the Admin Firestore handle as an argument;
 * requires nothing but its own constants, so it can never be part of a require
 * cycle.
 *
 * postex_sync_meta/health  — one small document, merge-written:
 *   lastRunAt, lastRunOk, lastSuccessAt, lastFetched, lastErrors[], lastChunks[]
 *   (written by the sync) and openByCategory, openTotal, stuckOver14d,
 *   oldestStatusCheckedAt, reconcile{} (written by the reconciler).
 *
 * Alerts go to the bell (hrm_notifications) for the four people who read the
 * parcels (afnan, ammar, mustafa, umair), one per kind per person per PKT day:
 * the id is deterministic and a row that already exists (raised, maybe
 * dismissed) is never written again. The bell prints title and message RAW,
 * so both are escaped here.
 */
"use strict";

const HOUR = 3600000;
const DAY = 86400000;
const ALERT_USERS = ["afnan", "ammar", "mustafa", "umair"];
const STALE_SYNC_MS = 8 * HOUR;       // no successful sync for this long = alert
const STUCK_ALERT_THRESHOLD = 50;     // open parcels not checked for 14+ days
const STUCK_DAYS = 14;
const PKT_OFFSET_MS = 5 * HOUR;       // Pakistan, UTC+5, no DST

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function pktDay(ms) {
  return new Date(ms + PKT_OFFSET_MS).toISOString().slice(0, 10).replace(/-/g, "");
}

// Pure: which alerts does this health document call for? opts.stuckEnabled is
// false until the reconciler is allowed to write (before that every open
// parcel is "unchecked" and the alert would fire daily for no news).
function alertsFor(health, now, opts) {
  opts = opts || {};
  const h = health || {};
  const out = [];
  if (h.lastRunOk === false) {
    const why = (h.lastErrors || []).slice(0, 3).map((e) => (e && (e.reason || e.error)) || "error").join(", ");
    out.push({ kind: "failed", priority: "high", title: "PostEx sync failed",
      message: "The last PostEx status sync did not complete" + (why ? " (" + why + ")" : "") + ". Parcel statuses may be out of date." });
  }
  if (h.lastRunAt && (!h.lastSuccessAt || now - h.lastSuccessAt > STALE_SYNC_MS)) {
    const hrs = h.lastSuccessAt ? Math.floor((now - h.lastSuccessAt) / HOUR) + " hours" : "ever";
    out.push({ kind: "stale", priority: "high", title: "PostEx sync is stale",
      message: "No successful PostEx sync in " + hrs + ". Check the postex-sync-background function and POSTEX_API_TOKEN." });
  }
  if (h.lastZeroSuspicious) {
    out.push({ kind: "zero", priority: "high", title: "PostEx returned no parcels",
      message: "The last PostEx sync got zero parcels for a multi-day window. This is not expected; the token or API may be failing." });
  }
  const thr = opts.threshold != null ? opts.threshold : STUCK_ALERT_THRESHOLD;
  if (opts.stuckEnabled && typeof h.stuckOver14d === "number" && h.stuckOver14d > thr) {
    out.push({ kind: "stuck", priority: "normal", title: "PostEx parcels not rechecked",
      message: h.stuckOver14d + " open parcels have not had their PostEx status checked in " + STUCK_DAYS + "+ days (limit " + thr + ")." });
  }
  return out;
}

// Write the alerts the health document calls for. Never throws.
async function raiseAlerts(db, health, now, opts) {
  const raised = [];
  try {
    const day = pktDay(now);
    for (const a of alertsFor(health, now, opts)) {
      for (const u of ALERT_USERS) {
        const id = "px_" + a.kind + "_" + day + "_" + u;
        const ref = db.collection("hrm_notifications").doc(id);
        const s = await ref.get();
        if (s.exists) continue;
        await ref.set({
          id, type: "postex_sync", title: esc(a.title), message: esc(a.message),
          forUser: u, forRole: "", relatedTo: "postex", createdAt: now, readBy: [],
          priority: a.priority, actionRequired: true, actionUrl: "",
        });
        raised.push(id);
      }
    }
  } catch (e) { /* an alert that cannot be written must never break the sync */ }
  return raised;
}

async function readHealth(db) {
  try { const s = await db.collection("postex_sync_meta").doc("health").get(); return s.exists ? s.data() : {}; }
  catch (e) { return {}; }
}

// Merge-write health fields; never throws.
async function writeHealth(db, fields) {
  try { await db.collection("postex_sync_meta").doc("health").set(fields, { merge: true }); return true; }
  catch (e) { return false; }
}

module.exports = { ALERT_USERS, STALE_SYNC_MS, STUCK_ALERT_THRESHOLD, STUCK_DAYS, DAY, HOUR, esc, pktDay, alertsFor, raiseAlerts, readHealth, writeHealth };
