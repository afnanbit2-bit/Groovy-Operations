/* sx-probe — SX_RUN=probe: look at the real limits before the live sync is switched on (docs/claude/shopify-live-sync.md).
 * Reads Shopify (never writes there) and writes ONE scratch document, shopify_sync_meta/sx_probe, with counts and seconds only.
 * Runs once in 24 hours although the schedule fires every 15 minutes; delete the document to run it again at once. A record left
 * by another version of this check (PROBE_V) never blocks a new one. Stages order_v2 and agree must say "ok" before SX_RUN=1.
 * It is saved after every stage, so if Netlify stops the function early the document shows how far it came.
 */
"use strict";
const zlib = require("zlib");
const { DAY } = require("./sx-count.js");
const { Q, iso, toOrder, toEdits } = require("./shopify-gql.js");

const PROBE = "shopify_sync_meta/sx_probe";
const PROBE_V = 2; // raise it when the check asks something new: the next call then runs at once
const WATCH = 480, EVERY = 15; // seconds: how long, and how often, the search is asked for changed orders
const SCOPES = "query sxScopes{currentAppInstallation{accessScopes{handle}}}";
const CHANGED = "query sxChanged($q:String){orders(first:100,sortKey:UPDATED_AT,query:$q){nodes{legacyResourceId updatedAt}}}";

async function probe({ fs, sh, clock }) {
  const ref = fs.db.doc(PROBE), start = clock.now();
  const old = await ref.get();
  if (old.exists && old.data().v === PROBE_V && start - old.data().at < DAY - 300) return { skipped: "ran in the last 24 hours" };
  const r = { v: PROBE_V, at: start, stage: "started" };
  try { // two starts at the same moment: only one gets the document
    if (old.exists) await ref.update(r, { lastUpdateTime: old.updateTime }); else await ref.create(r);
  } catch (e) { return { skipped: "another probe is running" }; }
  const save = (stage) => { r.stage = stage; r.elapsed = clock.now() - start; return ref.set(r); };

  const stats = sh.stats;
  const measure = async (fn) => {
    const t = Date.now(), n = stats.calls, w = stats.waits, p = stats.points;
    const out = await fn(), c = stats.last || {};
    return { seconds: (Date.now() - t) / 1000, calls: stats.calls - n, waits: stats.waits - w, points: stats.points - p, last_requested: c.requestedQueryCost || null, last_actual: c.actualQueryCost || null, throttle: c.throttleStatus || null, out };
  };
  const stage = async (name, fn, count) => {
    try { const m = await measure(fn); r[name] = Object.assign({}, m, { out: count(m.out) }); }
    catch (e) { r[name] = { error: String((e && e.message) || e).slice(0, 200) }; }
    await save(name);
  };

  await stage("scopes", () => sh.ask("sxScopes", {}, SCOPES), (d) => d.currentAppInstallation.accessScopes.map((x) => x.handle).sort());
  // may this job's own token read the new order fields and the edit times? A field it may not read would stop every run
  let one = null;
  await stage("order_v2", async () => {
    const list = (await sh.ask("sxOrdersUpdated", { first: 5, after: null, q: `updated_at:>='${iso(start - 2 * DAY)}'` })).orders.nodes.map(toOrder);
    if (!list.length) throw new Error("no order to look at");
    if (!list.every((o) => o.lines.every((l) => Number.isFinite(l.paid)))) throw new Error("no price after discount");
    one = (list.find((o) => o.flags & 8) || list[0]).id;
  }, () => "ok");
  await stage("agree", async () => {
    if (!one) throw new Error("no order to look at");
    for (const n of [10, 50]) { // both sizes the run may ask for
      const a = (await sh.ask("sxEdits", { id: `gid://shopify/Order/${one}`, a: n, s: n })).order.agreements;
      if (!a.nodes.length || (n === 50 && !toEdits(a))) throw new Error("no edit times");
    }
  }, () => "ok");
  for (const n of [100, 250]) {
    await stage(`page_${n}`, () => sh.ask("sxSizes", { first: n, after: null }, Q.sxSizes), (d) => d.productVariants.nodes.length);
    await stage(`all_sizes_${n}`, () => sh.allSizes(n), (d) => ({ sizes: d.got.size, second_location: d.second }));
  }
  await stage("orders_page", () => sh.ordersUpdated(start - 2 * DAY, null), (p) => p.list.length);

  await stage("firestore", async () => {
    // the shapes of the real records at 10 times today's size: one gzip field and a map of 2,000 long texts
    const list = Object.fromEntries(Array.from({ length: 2345 }, (_, i) => [String(40000000000000 + i * 7919), [i % 97, i % 5]]));
    const z = zlib.gzipSync(JSON.stringify(list)), o = {};
    for (let i = 0; i < 2000; i++) o[String(19000000000000 + i)] = "x".repeat(i % 100 ? 150 : 2000);
    await ref.set(Object.assign({}, r, { z, o }));
    const back = await ref.get(), d = back.data();
    const same = Buffer.compare(Buffer.from(d.z), z) === 0 && Object.keys(d.o).length === 2000;
    await ref.update({ stage: "guard" }, { lastUpdateTime: back.updateTime });
    let guard = "BROKEN: an old version was accepted";
    try { await ref.update({ stage: "guard again" }, { lastUpdateTime: back.updateTime }); } catch (e) { guard = e.code === 9 ? "works" : String(e.message).slice(0, 200); }
    return { packed_bytes: z.length, map_keys: 2000, read_back_same: same, guard };
  }, (x) => x);

  // how late a changed order shows in the search: every order whose "updated" time falls inside the watch
  await stage("order_search_delay", async () => {
    const from = clock.now(), first = new Map();
    while (clock.now() < from + WATCH) {
      const d = await sh.ask("sxChanged", { q: `updated_at:>='${iso(from)}'` }, CHANGED);
      for (const n of d.orders.nodes) { const k = n.legacyResourceId + n.updatedAt; if (!first.has(k)) first.set(k, clock.now() - Math.floor(Date.parse(n.updatedAt) / 1000)); }
      await clock.sleep(EVERY);
    }
    return [...first.values()].sort((a, b) => a - b);
  }, (l) => ({ watched_seconds: WATCH, asked_every: EVERY, orders_changed: l.length, middle: l.length ? l[l.length >> 1] : null, latest: l.length ? l[l.length - 1] : null }));
  await save("done");
  return r;
}

module.exports = { probe, PROBE, PROBE_V };
