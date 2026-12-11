/* postex-reconcile — keep OUR open parcels' PostEx status fresh.
 *
 * Why: the 4-hourly sync (postex-sync-background) only looks back 14 days, so
 * a parcel that is still not final after that is never asked about again and
 * keeps whatever status it had. This reconciler selects the parcels we hold
 * as OPEN (statusCategory pending / in_transit, plus delivered / returned
 * parcels whose stored finality is 'open'), works out which are DUE by tier,
 * groups them by the 5-day chunk of their transactionDate and re-fetches only
 * those chunks through the SAME list endpoint code the sync uses
 * (postex-core fetchWindow / normalize). Updates go through the one guard,
 * applyStatusUpdate (a final status is never downgraded, null never
 * overwrites).
 *
 * WRITES ARE OFF BY DEFAULT. The scheduled run only writes when the Netlify
 * env var POSTEX_RECONCILE_WRITE is exactly "1"; otherwise (and on every
 * ?dry run) it computes what it WOULD change and records that in
 * postex_sync_meta/reconcile_report, writing nothing to postex_orders.
 *
 * Date semantics of the list endpoint (does startDate/endDate filter the
 * creation date, transactionDate?) are a HYPOTHESIS: a due parcel PostEx does
 * not return for its chunk is counted as `notReturned` and left unstamped.
 */
"use strict";
const core = require("./postex-core");
const health = require("./postex-health");

const DAY = 86400000;
const HOUR = 3600000;
const SLACK = HOUR;                       // a daily job drifts by minutes; never slide a day
const BUDGET_MS = 12 * 60000;             // stop cleanly well before the 15-minute limit
const LEASE_MS = 14 * 60000;
const CHUNK = 5;
const STUCK_AGE_DAYS = 60;
const EARLY_AGE_DAYS = 14;
const MAX_RETRIES = 3;
const MAX_CONSEC_FAIL = 2;

const INFLIGHT_RE = /(picked|transfer|en-route|en route|in stock|out for delivery|booked|warehouse)/i;

function utcDayMs(v) {
  const m = typeof v === "string" && /^(\d{4})-(\d{2})-(\d{2})/.exec(v.trim());
  if (!m) return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return new Date(ms).toISOString().slice(0, 10) === m[0] ? ms : null;
}
const dayStr = (ms) => new Date(ms).toISOString().slice(0, 10);

// Which tier a parcel is in, and how often it is asked about.
function pxTier(d, now) {
  const dayMs = utcDayMs(d.transactionDate);
  if (dayMs === null) return { tier: "nodate", intervalMs: null };
  const ageDays = Math.floor((now - dayMs) / DAY);
  const cat = d.statusCategory;
  if (cat === "delivered" || cat === "returned") return { tier: "terminal", intervalMs: 7 * DAY - SLACK, ageDays, dayMs };
  if (ageDays > STUCK_AGE_DAYS) {
    const n = Math.min(Number(d.statusStuckChecks) || 0, 2);        // backoff 7, 14, 28 days
    return { tier: "stuck", intervalMs: 7 * DAY * Math.pow(2, n) - SLACK, ageDays, dayMs, stuck: true };
  }
  if (cat === "in_transit" && INFLIGHT_RE.test(String(d.status || ""))) return { tier: "inflight", intervalMs: DAY - SLACK, ageDays, dayMs };
  if (ageDays <= EARLY_AGE_DAYS) return { tier: "early", intervalMs: DAY - SLACK, ageDays, dayMs };
  return { tier: "mid", intervalMs: 3 * DAY - SLACK, ageDays, dayMs };
}

function pxIsDue(d, now, force) {
  const t = pxTier(d, now);
  if (t.tier === "nodate") return { due: false, t };
  if (force) return { due: true, t };
  const at = typeof d.statusCheckedAt === "number" && isFinite(d.statusCheckedAt) ? d.statusCheckedAt : null;
  return { due: at === null || now - at >= t.intervalMs, t };
}

// The fixed 5-day bucket a transaction day belongs to.
function pxChunkOf(dayMs) {
  const n = Math.floor(dayMs / DAY);
  const s = Math.floor(n / CHUNK) * CHUNK;
  return { key: dayStr(s * DAY), from: dayStr(s * DAY), to: dayStr((s + CHUNK - 1) * DAY) };
}

async function acquireLease(db, holder, now) {
  const ref = db.collection("postex_sync_meta").doc("lock");
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const cur = s.exists ? s.data() : null;
    if (cur && cur.expiresAt > now && cur.holder !== holder) return { ok: false, heldBy: cur.holder, expiresAt: cur.expiresAt };
    tx.set(ref, { holder, acquiredAt: now, expiresAt: now + LEASE_MS });
    return { ok: true };
  });
}
async function releaseLease(db, holder, now) {
  try {
    await db.collection("postex_sync_meta").doc("lock").set({ holder, releasedAt: now, expiresAt: 0 }, { merge: true });
  } catch (e) {}
}

// Fetch one chunk with backoff on 429 / 5xx / timeout. -> { w, bad, attempts }
async function fetchChunk(token, from, to, fetchWin, sleep) {
  let last = null;
  for (let a = 1; a <= MAX_RETRIES; a++) {
    let w = null, bad;
    try { w = await fetchWin(token, from, to); bad = core.classifyWindow(w); }
    catch (err) { bad = err && err.name === "AbortError" ? "timeout" : "network"; }
    last = { w, bad, attempts: a };
    if (!bad) return last;
    const retryable = bad === "timeout" || bad === "network" || bad === "http_429" || /^http_5/.test(bad);
    if (!retryable || a === MAX_RETRIES) break;
    await sleep(2000 * a);
  }
  return last;
}

const SEL = ["trackingNumber", "status", "statusCategory", "finality", "transactionDate", "statusCheckedAt", "statusStuckChecks",
  "statusHistory", "cprNumber_1", "cprNumber_2", "settle", "cod", "orderPickupDate", "orderDeliveryDate", "dispatched"];

// opts: { db, token, now:()=>ms, writeEnabled, dry, mode:'daily'|'backfill', fromDate, toDate,
//         triggeredBy, budgetMs, fetchWin, sleep, holder }
async function runReconcile(opts) {
  const db = opts.db;
  const now = opts.now || Date.now;
  const start = now();
  const fetchWin = opts.fetchWin || core.fetchWindow;
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const budget = opts.budgetMs || BUDGET_MS;
  const holder = opts.holder || ("reconcile-" + start);
  const mode = opts.mode === "backfill" ? "backfill" : "daily";
  const dry = opts.dry !== false;                       // dry unless explicitly false
  const writeEnabled = !!opts.writeEnabled;
  const willWrite = !dry && writeEnabled;
  const rep = {
    at: start, mode, dry: !willWrite, requestedDry: dry, writeEnabled, triggeredBy: opts.triggeredBy || "schedule",
    state: "running", openSet: 0, due: 0, chunksPlanned: 0, chunksFetched: 0, chunksFailed: 0, chunksLeft: 0,
    transitions: {}, changed: 0, unchangedChecked: 0, refusedByGuard: 0, refusedSamples: [], notReturned: 0, noDate: 0,
    stuckParcels: 0, written: 0, samples: [], errors: [], fromDate: opts.fromDate || null, toDate: opts.toDate || null,
  };

  const lease = await acquireLease(db, holder, start);
  if (!lease.ok) {
    rep.state = "locked"; rep.heldBy = lease.heldBy; rep.lockExpiresAt = lease.expiresAt; rep.durationMs = now() - start;
    return rep;                                          // do not touch the report of the run that holds the lease
  }
  try {
    // ── Our open set ──
    const open = new Map();
    const add = (snap) => snap.forEach((d) => { const x = d.data(); x.__id = d.id; open.set(d.id, x); });
    add(await db.collection("postex_orders").where("statusCategory", "in", ["pending", "in_transit"]).select(...SEL).get());
    const fin = await db.collection("postex_orders").where("finality", "==", "open").select(...SEL).get();
    fin.forEach((d) => { const x = d.data(); if (x.statusCategory === "delivered" || x.statusCategory === "returned") { x.__id = d.id; open.set(d.id, x); } });
    let docs = Array.from(open.values());
    if (mode === "backfill") {
      docs = docs.filter((d) => { const ms = utcDayMs(d.transactionDate); return ms !== null && opts.fromDate && opts.toDate && dayStr(ms) >= opts.fromDate && dayStr(ms) <= opts.toDate; });
    }
    rep.openSet = docs.length;

    // Health observations from the open set.
    const byCat = {};
    let stuck14 = 0, oldest = null;
    docs.forEach((d) => {
      byCat[d.statusCategory] = (byCat[d.statusCategory] || 0) + 1;
      const at = typeof d.statusCheckedAt === "number" ? d.statusCheckedAt : null;
      if (at === null || start - at > 14 * DAY) stuck14++;
      if (at !== null && (oldest === null || at < oldest)) oldest = at;
    });

    // ── Due parcels, grouped by 5-day chunk ──
    const chunks = new Map();
    for (const d of docs) {
      const r = pxIsDue(d, start, mode === "backfill");
      if (r.t.tier === "nodate") { rep.noDate++; continue; }
      if (r.t.stuck) rep.stuckParcels++;
      if (!r.due) continue;
      rep.due++;
      const c = pxChunkOf(r.t.dayMs);
      if (!chunks.has(c.key)) chunks.set(c.key, { c, items: [], oldest: Infinity });
      const g = chunks.get(c.key);
      g.items.push({ d, t: r.t });
      const at = typeof d.statusCheckedAt === "number" ? d.statusCheckedAt : 0;
      if (at < g.oldest) g.oldest = at;
    }
    const plan = Array.from(chunks.values()).sort((a, b) => a.oldest - b.oldest || (a.c.key < b.c.key ? -1 : 1));
    rep.chunksPlanned = plan.length;

    let consecFail = 0, idx = 0;
    for (; idx < plan.length; idx++) {
      if (now() - start > budget) { rep.state = "partial"; break; }
      if (consecFail >= MAX_CONSEC_FAIL) { rep.state = "aborted"; rep.errors.push({ reason: "aborted_after_consecutive_failures" }); break; }
      const g = plan[idx];
      const got = await fetchChunk(opts.token, g.c.from, g.c.to, fetchWin, sleep);
      if (got.bad) {
        rep.chunksFailed++; consecFail++;
        rep.errors.push({ chunk: [g.c.from, g.c.to], reason: got.bad, httpStatus: got.w && got.w.httpStatus != null ? got.w.httpStatus : null, attempts: got.attempts });
        continue;
      }
      consecFail = 0; rep.chunksFetched++;
      const rows = new Map();
      for (const r of (Array.isArray(got.w.data.dist) ? got.w.data.dist : [])) {
        const o = r && r.trackingResponse ? r.trackingResponse : r;
        if (o && o.trackingNumber) rows.set(String(o.trackingNumber), o);
      }
      const ret = [];
      g.items.forEach(({ d }) => {
        const o = rows.get(String(d.__id));
        if (d.statusCategory === "returned" || (o && core.statusCategory(o.transactionStatus) === "returned")) ret.push(String(d.__id));
      });
      const rc = ret.length ? await core.loadReceipts(db, ret) : { set: new Set() };
      const writer = willWrite ? db.bulkWriter() : null;
      for (const { d, t } of g.items) {
        const id = String(d.__id);
        const o = rows.get(id);
        if (!o) { rep.notReturned++; continue; }
        const existing = Object.assign({}, d); delete existing.__id;
        const r = core.applyStatusUpdate(existing, core.normalize(o), { now: start, receipts: rc.set, raw: o, id, statusOnly: true });
        if (t.stuck) { if (!r.changed) { r.fields.statusStuckChecks = (Number(d.statusStuckChecks) || 0) + 1; } r.fields.statusStuck = true; }
        if (r.refused) {
          rep.refusedByGuard++;
          if (rep.refusedSamples.length < 10) rep.refusedSamples.push({ cn: id, from: r.from, to: r.to, reason: r.reason });
        } else if (r.changed) {
          rep.changed++;
          const key = (d.status || "?") + " -> " + r.to;
          rep.transitions[key] = (rep.transitions[key] || 0) + 1;
          if (rep.samples.length < 10) rep.samples.push({ cn: id, from: d.status || null, to: r.to, fromCategory: d.statusCategory || null, toCategory: core.statusCategory(r.to) });
        } else rep.unchangedChecked++;
        if (writer) { writer.set(db.collection("postex_orders").doc(id), r.fields, { merge: true }); rep.written++; }
      }
      if (writer) await writer.close();
    }
    if (idx < plan.length && rep.state === "running") rep.state = "partial";
    rep.chunksLeft = plan.length - idx > 0 ? plan.length - idx : 0;
    if (rep.state === "running") rep.state = rep.chunksFailed && !rep.chunksFetched ? "failed" : "done";
    rep.durationMs = now() - start;

    await db.collection("postex_sync_meta").doc("reconcile_report").set(rep);
    await health.writeHealth(db, {
      openByCategory: byCat, openTotal: docs.length, stuckOver14d: stuck14, oldestStatusCheckedAt: oldest,
      reconcile: { at: start, state: rep.state, dry: rep.dry, due: rep.due, changed: rep.changed, written: rep.written, chunksFailed: rep.chunksFailed },
    });
    const h = await health.readHealth(db);
    await health.raiseAlerts(db, h, start, { stuckEnabled: willWrite });
    return rep;
  } catch (e) {
    rep.state = "failed"; rep.errors.push({ reason: "exception", error: String((e && e.message) || e).slice(0, 300) });
    rep.durationMs = now() - start;
    try { await db.collection("postex_sync_meta").doc("reconcile_report").set(rep); } catch (e2) {}
    return rep;
  } finally {
    await releaseLease(db, holder, now());
  }
}

module.exports = { runReconcile, pxTier, pxIsDue, pxChunkOf, acquireLease, releaseLease, BUDGET_MS, LEASE_MS, CHUNK };
