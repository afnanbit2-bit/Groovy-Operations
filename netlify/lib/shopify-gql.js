/* shopify-gql — the one Shopify GraphQL reader of the live sync (docs/claude/shopify-live-sync.md).
 * Read only: no mutation is sent from here. No name, phone, email or address is ever asked for.
 *
 * Limits: it waits BEFORE a call when the points in Shopify's bucket are short, repeats a "throttled" answer 5 times, and
 * repeats a server or network error after 2, 4 and 8 s with half the page. Any other error throws.
 * Every query below was run against the live store on 25 Dec 2026.
 */
"use strict";
const API_VERSION = "2026-04"; // same as the other Shopify jobs

const SIZE = `legacyResourceId product{legacyResourceId} inventoryItem{tracked inventoryLevels(first:2){nodes{quantities(names:["available","committed"]){name quantity}}}}`;
const order = (lines, refunds, refundLines) => `legacyResourceId name createdAt updatedAt cancelledAt edited tags sourceName
 lineItems(first:${lines}){nodes{id quantity currentQuantity variant{legacyResourceId} originalUnitPriceSet{shopMoney{amount}}} pageInfo{hasNextPage}}
 refunds(first:${refunds}){createdAt processedAt refundLineItems(first:${refundLines}){nodes{quantity restockType lineItem{id}} pageInfo{hasNextPage}}}`;
const orders = (name, sort) => `query ${name}($first:Int!,$after:String,$q:String){orders(first:$first,after:$after,sortKey:${sort},query:$q){nodes{${order(15, 10, 15)}} pageInfo{hasNextPage endCursor}}}`;
const Q = {
  sxSizes: `query sxSizes($first:Int!,$after:String){productVariants(first:$first,after:$after,sortKey:ID){nodes{${SIZE}} pageInfo{hasNextPage endCursor}}}`,
  sxSizesById: `query sxSizesById($ids:[ID!]!){nodes(ids:$ids){... on ProductVariant{${SIZE}}}}`,
  sxOrdersUpdated: orders("sxOrdersUpdated", "UPDATED_AT"),
  sxOrdersMade: orders("sxOrdersMade", "CREATED_AT"),
  sxOrder: `query sxOrder($id:ID!){order(id:$id){${order(100, 50, 50)}}}`,
  sxOrdersCount: `query sxOrdersCount($q:String){ordersCount(query:$q,limit:null){count}}`,
};
const FIRST_COST = { sxSizes: 60, sxOrdersUpdated: 130, sxOrdersMade: 130 }; // a guess, used until Shopify has named the real cost

const sec = (s) => Math.floor(Date.parse(s) / 1000);
const iso = (t) => new Date(t * 1000).toISOString();
const gid = (type, id) => `gid://shopify/${type}/${id}`;

// one HTTP call. e.retry marks what is worth asking again.
function httpPost({ store, token, fetchFn = fetch }) {
  const again = (msg) => Object.assign(new Error(msg), { retry: true });
  return async (query, variables) => {
    let res, body;
    try {
      res = await fetchFn(`https://${store}/admin/api/${API_VERSION}/graphql.json`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(60000),
      });
      body = await res.json();
    } catch (e) {
      if (!res || res.ok) throw again(`shopify: ${e.message}`);
    }
    if (res.status === 429 || res.status >= 500) throw again(`shopify: HTTP ${res.status}`);
    if (!res.ok) throw new Error(`shopify: HTTP ${res.status}`);
    return body;
  };
}

function toSize(n) {
  const levels = n.inventoryItem.inventoryLevels.nodes;
  const sum = (name) => levels.reduce((s, l) => s + l.quantities.find((x) => x.name === name).quantity, 0);
  const known = n.inventoryItem.tracked && levels.length > 0;
  return {
    id: n.legacyResourceId, p: n.product.legacyResourceId, places: levels.length,
    available: known ? sum("available") : null, committed: known ? sum("committed") : null,
  };
}

// -> { id, made, updated, flags, lines:[{v,q,cur,price,refunds:[[restockType,q,at]]}], partial }
function toOrder(n) {
  const has = (re) => n.tags.some((t) => re.test(t.trim()));
  const flags = (n.cancelledAt ? 1 : 0) | (/^EX/i.test(n.name) || has(/^exchange(_order)?$/i) ? 2 : 0)
    | (n.sourceName === "shopify_draft_order" ? 4 : 0) | (n.edited ? 8 : 0);
  let partial = n.lineItems.pageInfo.hasNextPage;
  const byId = new Map();
  const lines = n.lineItems.nodes.map((l) => {
    const x = { v: l.variant ? l.variant.legacyResourceId : null, q: l.quantity, cur: l.currentQuantity, price: Number(l.originalUnitPriceSet.shopMoney.amount), refunds: [] };
    byId.set(l.id, x);
    return x;
  });
  for (const r of n.refunds) {
    if (r.refundLineItems.pageInfo.hasNextPage) partial = true;
    for (const x of r.refundLineItems.nodes) {
      const l = byId.get(x.lineItem.id);
      if (l) l.refunds.push([x.restockType, x.quantity, sec(r.createdAt || r.processedAt)]);
      else partial = true;
    }
  }
  if (lines.some((l) => l.q - l.refunds.reduce((s, x) => s + x[1], 0) !== l.cur)) partial = true; // a cut refund list, or an order Shopify itself does not add up
  return { id: n.legacyResourceId, made: sec(n.createdAt), updated: sec(n.updatedAt), flags, lines, partial };
}

/* post(query, variables) -> Shopify's answer; clock = { now() seconds, sleep(seconds) }; stats counts the waits. */
function shopify({ post, clock, stats = {} }) {
  let bucket = null;
  const cost = Object.assign({}, FIRST_COST);
  stats.calls = 0; stats.waits = 0; stats.points = 0;

  async function ask(name, vars, query = Q[name]) {
    for (let throttled = 0, failed = 0; ;) {
      if (bucket) {
        const have = Math.min(bucket.max, bucket.avail + (clock.now() - bucket.at) * bucket.rate);
        const need = Math.min(cost[name] || 20, bucket.max);
        if (have < need) { stats.waits++; await clock.sleep((need - have) / bucket.rate + 0.05); }
      }
      let r;
      stats.calls++;
      try {
        r = await post(query, vars);
        const e = r.errors && r.errors.find((x) => x.extensions && x.extensions.code === "INTERNAL_SERVER_ERROR");
        if (e) throw Object.assign(new Error("shopify: " + e.message), { retry: true });
      } catch (e) {
        if (!e.retry || failed >= 3) throw e;
        await clock.sleep(2 << failed++);
        if (vars.first) vars.first = Math.max(25, vars.first >> 1); // the smaller page stays for the next pages too
        continue;
      }
      const c = r.extensions && r.extensions.cost;
      if (c && c.requestedQueryCost) cost[name] = c.requestedQueryCost;
      if (c && c.throttleStatus) bucket = { avail: c.throttleStatus.currentlyAvailable, max: c.throttleStatus.maximumAvailable, rate: c.throttleStatus.restoreRate, at: clock.now() };
      if (r.errors) {
        if (r.errors.some((x) => x.extensions && x.extensions.code === "THROTTLED") && throttled++ < 5) {
          stats.waits++;
          await clock.sleep(1);
          continue;
        }
        throw new Error("shopify: " + r.errors[0].message);
      }
      // a filter Shopify did not understand is ignored with only a warning: that answer is not what was asked for
      const w = ((r.extensions && r.extensions.search) || []).find((x) => x.warnings && x.warnings.length);
      if (w) throw new Error("shopify: filter ignored: " + w.warnings[0].message);
      if (c) stats.points += c.actualQueryCost || c.requestedQueryCost || 0;
      stats.last = c || null;
      return r.data;
    }
  }

  // every size, or an error: an empty page or a page that fails is never a short list
  async function allSizes(first = 100) {
    const vars = { first, after: null }, got = new Map();
    let second = false;
    for (;;) {
      const p = (await ask("sxSizes", vars)).productVariants;
      if (!p.nodes.length) throw new Error("stock: empty page");
      for (const n of p.nodes) { const s = toSize(n); got.set(s.id, s); if (s.places > 1) second = true; }
      if (!p.pageInfo.hasNextPage) return { got, second };
      vars.after = p.pageInfo.endCursor;
    }
  }
  // the sizes asked for, null where Shopify has none
  async function sizes(ids) {
    const out = [];
    for (let i = 0; i < ids.length; i += 100) {
      const d = await ask("sxSizesById", { ids: ids.slice(i, i + 100).map((x) => gid("ProductVariant", x)) });
      out.push(...d.nodes.map((n) => n && toSize(n)));
    }
    return out;
  }
  async function oneOrder(id) {
    const d = await ask("sxOrder", { id: gid("Order", id) });
    return d.order && toOrder(d.order);
  }
  async function page(name, q, after) {
    const p = (await ask(name, { first: 50, after, q })).orders;
    const list = [];
    for (const n of p.nodes) { const o = toOrder(n); list.push((o.partial && await oneOrder(o.id)) || o); }
    return { list, next: p.pageInfo.hasNextPage ? p.pageInfo.endCursor : null };
  }
  const between = (from, to) => `created_at:>='${iso(from)}' AND created_at:<'${iso(to)}'`;
  return {
    ask, stats, allSizes, sizes, oneOrder,
    ordersUpdated: (since, after) => page("sxOrdersUpdated", `updated_at:>='${iso(since)}'`, after),
    ordersMade: (from, to, after) => page("sxOrdersMade", between(from, to), after),
    ordersCount: async (from, to) => (await ask("sxOrdersCount", { q: between(from, to) })).ordersCount.count,
  };
}

module.exports = { shopify, httpPost, toOrder, toSize, Q, API_VERSION, iso };
