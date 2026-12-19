/* denim-ledger-core (Project Denim v2 phase 6, Dec 2026): the PARTNER-SAFE projection of Babar's parcels.
 *
 * Why: the external logins (Babar, accounts, restock) are refused every raw collection by firestore.rules (shopify_orders, shopify_line_items, postex_orders, shopify_products ...).
 * This module builds, with the admin SDK, the only two things they may read:
 *   project_denim_ledger/{CN or o<orderId>}  one document per Babar order = the SAME parcel shape js/project-denim.js pdBuildParcels makes, plus `customerName`.
 *   project_denim_stock/main                 the registry products' variants, stock now, sold-unit events (no customer, no money) and the run's counts.
 * Neither carries Groovy's revenue share or any cost: the share is computed in the browser from the parcel inputs and approved cost versions, never stored. (Residual risk, said plainly in
 * docs/claude/project-denim.md: a partner who reads the inputs and the shared cost lines can work the 60% out by subtraction.)
 *
 * CUSTOMER NAME (plan-v2 decision 1, owner-approved): captured from now on by shopify-order-sync into project_denim_names/{orderId} (server-only, no client rule) ONLY when
 * DENIM_LEDGER_WRITE=1, ONLY for an order with a Denim SKU, NAME ONLY (never phone or address). History before capture has no names ("not captured"). redactName() removes a wrongly
 * captured name from the names document and the ledger document and leaves a tombstone so a later sync never brings it back.
 *
 * The matching / bucket / payment functions below are a faithful port of js/project-denim.js (pdMatchCtx, pdMatchLine, pdPickPrimary, pdPayFromPx, pdBuildParcels, pdStmtSold);
 * tests/denim-ledger-core.test.js runs both over the same fixtures and fails on any drift.
 * Lives OUTSIDE netlify/functions so Netlify does not treat it as its own function.
 */
"use strict";

const PD_SKU_FROM = 16, PD_SKU_TO = 33; // the term sheet's GD016-GD033 (js/project-denim.js PD_SKU_FROM / PD_SKU_TO)
const NAME_MAX = 80;

const PD_PX_MAP = {
  "booked": "dispatched", "picked": "dispatched", "transferred": "dispatched", "in stock": "dispatched", "warehouse": "dispatched", "attempted": "dispatched",
  "under verification": "dispatched", "delivery under review": "dispatched",
  "delivery en-route": "out", "out for delivery": "out",
  "delivered": "delivered",
  "return": "returned", "return in-transit": "returned", "out for return": "returned", "returned": "returned",
  "unbooked": "other", "cancelled": "other", "expired": "other", "un-assigned": "other", "unassigned": "other",
};
const BUCKET_IDS = ["dispatched", "out", "delivered", "returned", "other", "unmapped", "norecord"];

/* ── small helpers (ports) ─────────────────────────────────────────────────────────────────────── */
const skuNorm = (s) => String(s == null ? "" : s).replace(/\s+/g, "").toUpperCase();
const skuCode = (s) => { const m = /^(GD\d{3})/.exec(skuNorm(s)); return m ? m[1] : ""; };
function skuNumber(s) { const m = /^GD(\d{3})/i.exec(String(s || "").trim()); return m ? parseInt(m[1], 10) : null; }
function isDenimSku(s) { const n = skuNumber(s); return n !== null && n >= PD_SKU_FROM && n <= PD_SKU_TO; }
function normTitle(t) {
  const s = String(t == null ? "" : t).toLowerCase().replace(/\s*[|–—]\s*|\s+-\s+/g, "|");
  return s.split("|").map((p) => p.replace(/[^a-z0-9]/g, "")).filter(Boolean).join("|");
}
const day = (s) => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(s == null ? "" : s)); return m ? m[1] : ""; };
const ms = (s) => { const t = Date.parse(String(s || "")); return isNaN(t) ? 0 : t; };
function pxBucket(raw) {
  const k = String(raw == null ? "" : raw).trim().toLowerCase().replace(/\s+/g, " ");
  if (!k) return "unmapped";
  return Object.prototype.hasOwnProperty.call(PD_PX_MAP, k) ? PD_PX_MAP[k] : "unmapped";
}
function parseRef(ref) {
  const m = /^#(\d+)((?:_\d+)*)$/.exec(String(ref == null ? "" : ref).trim());
  return m ? { n: m[1], suffix: !!m[2] } : null;
}
const refCandidates = (n) => ["#" + n, "#" + n + "_1", "#" + n + "_2"];
function payNum(v) {
  if (typeof v === "number") return isFinite(v) ? v : null;
  return typeof v === "string" && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : null;
}
function whole(v) { const n = payNum(v); if (n === null) return null; return (Math.round(Math.round(n * 100) / 100)) || 0; }
function cprNo(v) { const s = typeof v === "string" ? v.trim() : (typeof v === "number" && isFinite(v) ? String(v) : ""); return s.length && s.length <= 100 ? s : ""; }
function sizeKey(s) {
  s = String(s == null ? "" : s).trim();
  if (/^\d+$/.test(s)) return [0, parseInt(s, 10), ""];
  const a = ["XXXS", "XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"].indexOf(s.toUpperCase());
  return a > -1 ? [1, a, ""] : [2, 0, s.toLowerCase()];
}
function sizeCompare(a, b) { const x = sizeKey(a), y = sizeKey(b); return x[0] - y[0] || x[1] - y[1] || (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0); }

// The payment facts of one parcel from its main PostEx document (port of pdPayFromPx). PostEx stores no customer data here.
function payFromPx(px) {
  const x = px || {};
  const cod = whole(x.cod), fee = whole(x.transactionFee), tax = whole(x.transactionTax), rfee = whole(x.reversalFee), rtax = whole(x.reversalTax);
  const c1 = cprNo(x.cprNumber_1), c2 = cprNo(x.cprNumber_2);
  const d1 = day(x.cpr1Date) || day(x.upfrontPaymentDate), d2 = day(x.cpr2Date) || day(x.reservePaymentDate);
  return {
    cod, fee: fee || 0, tax: tax || 0, net: cod === null ? null : (cod - (fee || 0) - (tax || 0)) || 0,
    rfee: rfee || 0, rtax: rtax || 0, charge: ((rfee || 0) + (rtax || 0)) || 0,
    c1, c2, d1, d2, settle: x.settle === true, settleDay: day(x.settlementDate),
    up: payNum(x.upfrontPayment), res: payNum(x.reservePayment),
    conflict: !!(x.cprConflict && typeof x.cprConflict === "object"),
  };
}

/* ── catalog + matching (ports of pdGroupCatalog / pdMatchCtx / pdMatchLine) ─────────────────────── */
function groupCatalog(rows) {
  const by = {}, order = [];
  (rows || []).forEach((r) => {
    if (!r || r.product_id == null || r.product_id === "") return;
    const pid = String(r.product_id);
    if (!by[pid]) { by[pid] = { productId: pid, title: String(r.product_title || ""), handle: "", image: "", productType: String(r.product_type || ""), status: String(r.status || ""), variants: [] }; order.push(pid); }
    const p = by[pid];
    if (!p.image && r.image_url) p.image = String(r.image_url);
    p.variants.push({ variantId: String(r.id || r._id || ""), sku: String(r.sku || ""), color: String(r.color || ""), size: String(r.size || ""), option3: String(r.option3 || ""),
      invId: r.inventory_item_id == null ? "" : String(r.inventory_item_id), price: Number(r.price) });
  });
  order.forEach((pid) => by[pid].variants.sort((a, b) => sizeCompare(a.size, b.size) || (a.variantId < b.variantId ? -1 : 1)));
  return order.map((pid) => by[pid]);
}
function matchCtx(regRows, byId) {
  const ctx = { products: [], skuTo: {}, codeTo: {}, codeDup: {}, titleTo: {}, titleDup: {}, noGdTitles: [] };
  (regRows || []).forEach((r) => {
    const pid = String(r.productId), prod = byId && byId[pid];
    const title = (prod && prod.title) || r.title || pid;
    const p = { productId: pid, title, codes: [] };
    if (prod) prod.variants.forEach((v) => {
      const s = skuNorm(v.sku); if (s) ctx.skuTo[s] = pid;
      const c = skuCode(v.sku); if (c && p.codes.indexOf(c) < 0) p.codes.push(c);
    });
    p.codes.forEach((c) => { if (ctx.codeTo[c] && ctx.codeTo[c] !== pid) ctx.codeDup[c] = true; ctx.codeTo[c] = pid; });
    [title, r.title].forEach((t) => { const k = normTitle(t); if (!k) return; if (ctx.titleTo[k] && ctx.titleTo[k] !== pid) ctx.titleDup[k] = true; else ctx.titleTo[k] = pid; });
    if (!p.codes.length) ctx.noGdTitles.push(title);
    ctx.products.push(p);
  });
  Object.keys(ctx.codeDup).forEach((c) => { delete ctx.codeTo[c]; });
  Object.keys(ctx.titleDup).forEach((k) => { delete ctx.titleTo[k]; });
  const nums = []; Object.keys(ctx.codeTo).concat(Object.keys(ctx.codeDup)).forEach((c) => nums.push(parseInt(c.slice(2), 10)));
  if (nums.length) { const lo = Math.min.apply(null, nums), hi = Math.max.apply(null, nums); ctx.skuLo = "GD" + String(lo).padStart(3, "0"); ctx.skuHi = "GD" + String(hi).padStart(3, "0") + "~"; }
  return ctx;
}
function matchLine(l, ctx) {
  const sku = skuNorm(l && l.sku);
  if (sku && Object.prototype.hasOwnProperty.call(ctx.skuTo, sku)) return { pid: ctx.skuTo[sku], how: "sku" };
  const code = skuCode(sku);
  if (code && Object.prototype.hasOwnProperty.call(ctx.codeTo, code)) return { pid: ctx.codeTo[code], how: "code" };
  const tk = normTitle(l && l.product_title);
  if (tk && Object.prototype.hasOwnProperty.call(ctx.titleTo, tk)) return { pid: ctx.titleTo[tk], how: "title" };
  return null;
}
function pickPrimary(recs, skus) {
  if (!recs || !recs.length) return null;
  const isCan = (r) => pxBucket(r.status) === "other" && /cancel/i.test(String(r.status || ""));
  let c = recs.filter((r) => !isCan(r)); if (!c.length) c = recs;
  const has = (r) => { const t = String(r.orderDetail || "").toUpperCase(); return (skus || []).some((s) => t.indexOf("(" + s + ")") > -1); };
  const rank = (r) => { const p = parseRef(r.orderRefNumber); return [has(r) ? 1 : 0, p && !p.suffix ? 1 : 0, ms(r.transactionDate)]; };
  return c.slice().sort((a, b) => { const x = rank(a), y = rank(b); return (y[0] - x[0]) || (y[1] - x[1]) || (y[2] - x[2]); })[0];
}

/* ── parcels (port of pdBuildParcels) ──────────────────────────────────────────────────────────── */
// o = {ctx, lines (matched, with pid/how), orders:{id:data|null}, px:{orderNumber:[docs]}, pxFrom, names:{orderId:string}}
function buildParcels(o) {
  const ctx = o.ctx, titleOf = {}; ctx.products.forEach((p) => { titleOf[p.productId] = p.title; });
  const byOrder = {}, ids = [];
  (o.lines || []).forEach((l) => { const k = String(l.order_id); if (!byOrder[k]) { byOrder[k] = []; ids.push(k); } byOrder[k].push(l); });
  const st = { parcels: 0, babarLines: 0, counts: {}, lines: {}, noRecord: { before: 0, none: 0 }, cancelled: { orders: 0, lines: 0 }, orderMissing: { orders: 0, lines: 0 },
    rawOther: {}, rawUnmapped: {}, earliestOrder: "", mixed: 0, multiCn: 0 };
  BUCKET_IDS.forEach((b) => { st.counts[b] = 0; st.lines[b] = 0; });
  const parcels = [];
  ids.forEach((id) => {
    const ls = byOrder[id], od = (o.orders || {})[id];
    if (!od) { st.orderMissing.orders++; st.orderMissing.lines += ls.length; return; }
    if (od.cancelled_at || String(od.financial_status || "").toLowerCase() === "voided") { st.cancelled.orders++; st.cancelled.lines += ls.length; return; }
    const num = String(od.order_number == null ? "" : od.order_number), d = day(od.created_at);
    const recs = (o.px || {})[num] || [];
    const px = pickPrimary(recs, ls.map((l) => skuNorm(l.sku)).filter(Boolean));
    const items = ls.map((l) => ({ title: titleOf[l.pid] || String(l.product_title || ""), size: String(l.size || l.color || "").trim(), qty: Number(l.quantity) || 0, price: Number(l.price) || 0,
      sku: String(l.sku || ""), pid: String(l.pid || ""), how: l.how, refunded: Number(l.refunded_quantity) || 0 })).sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : sizeCompare(a.size, b.size)));
    const p = { orderId: id, orderNumber: num, day: d, createdMs: ms(od.created_at), fulfillment: od.fulfillment_status || "", financial: String(od.financial_status || ""),
      total: Number(od.total_price) || 0, items, babarLines: ls.length, babarQty: items.reduce((s, i) => s + i.qty, 0), babarSubtotal: items.reduce((s, i) => s + i.qty * i.price, 0),
      codes: Array.isArray(od.discount_codes) ? od.discount_codes.map((c) => String(c)).filter(Boolean).slice(0, 10) : [], orderLines: Number(od.line_item_count) || ls.length, mixed: (Number(od.line_item_count) || 0) > ls.length,
      cn: "", raw: "", bucket: "norecord", sub: "", deliveryDay: "", cod: null, otherCns: Math.max(0, recs.length - 1), pxDay: "", pxRef: "", pay: null };
    if (px) {
      p.cn = String(px.trackingNumber || ""); p.raw = String(px.status || ""); p.bucket = pxBucket(px.status); p.deliveryDay = day(px.orderDeliveryDate);
      p.cod = typeof px.cod === "number" && isFinite(px.cod) ? px.cod : null; p.pxDay = day(px.transactionDate); p.pxRef = String(px.orderRefNumber || "");
      p.pay = payFromPx(px);
      if (p.bucket === "other") st.rawOther[p.raw || "(blank)"] = (st.rawOther[p.raw || "(blank)"] || 0) + 1;
      if (p.bucket === "unmapped") st.rawUnmapped[p.raw || "(blank)"] = (st.rawUnmapped[p.raw || "(blank)"] || 0) + 1;
    } else {
      p.sub = (o.pxFrom && d && d < o.pxFrom) ? "before" : "none";
      st.noRecord[p.sub]++;
    }
    st.parcels++; st.babarLines += ls.length; st.counts[p.bucket]++; st.lines[p.bucket] += ls.length;
    if (p.mixed) st.mixed++; if (p.otherCns) st.multiCn++;
    if (d && (!st.earliestOrder || d < st.earliestOrder)) st.earliestOrder = d;
    p.customerName = cleanName((o.names || {})[id]);
    parcels.push(p);
  });
  parcels.sort((a, b) => b.createdMs - a.createdMs || (a.orderNumber < b.orderNumber ? 1 : -1));
  return { parcels, stats: st };
}

// Sold = delivered AND a CPR number AND settled, dated by the CPR date (port of pdStmtSold; only what the restock events need).
function soldOf(p) {
  const y = p && p.pay;
  if (!y || !p) return { sold: false };
  if (p.bucket !== "delivered") return { sold: false };
  const cprs = []; if (y.c1) cprs.push({ no: y.c1, day: y.d1 || "" }); if (y.c2 && y.c2 !== y.c1) cprs.push({ no: y.c2, day: y.d2 || "" });
  if (!cprs.length) return { sold: false };
  if (!(y.settle || (y.c1 && y.c2))) return { sold: false };
  const days = cprs.map((c) => c.day).filter(Boolean).sort();
  if (!days.length) return { sold: false };
  return { sold: true, day: days[0] };
}
// One event per sold item, aggregated by day / product / sku / size (no order, no customer, no money): the restock login's whole sales history.
function soldEvents(parcels) {
  const agg = {};
  (parcels || []).forEach((p) => {
    const s = soldOf(p); if (!s.sold) return;
    (p.items || []).forEach((i) => {
      const q = Number(i.qty); if (!(q > 0)) return;
      const k = [s.day, i.pid, i.sku, i.size].join("\u0001");
      if (!agg[k]) agg[k] = { day: s.day, qty: 0, pid: String(i.pid || ""), sku: String(i.sku || ""), size: String(i.size || "") };
      agg[k].qty += q;
    });
  });
  return Object.keys(agg).sort().map((k) => agg[k]);
}

/* ── the partner-safe documents ────────────────────────────────────────────────────────────────── */
const LEDGER_FIELDS = ["orderId", "orderNumber", "day", "createdMs", "fulfillment", "financial", "total", "items", "babarLines", "babarQty", "babarSubtotal", "codes", "orderLines", "mixed",
  "cn", "raw", "bucket", "sub", "deliveryDay", "cod", "otherCns", "pxDay", "pxRef", "pay", "customerName"];
function cleanName(v) {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
}
// The ledger document: ONLY the whitelisted fields (a new field on the parcel can never leak into a partner-readable document by accident), plus when it was built.
function ledgerDoc(p, builtAt) {
  const d = {};
  LEDGER_FIELDS.forEach((k) => { if (p[k] !== undefined) d[k] = p[k]; });
  d.customerName = cleanName(p.customerName);
  d.syncedAt = builtAt;
  return d;
}
const ledgerId = (p) => String(p.cn || ("o" + p.orderId)).replace(/[\/\s]/g, "_").slice(0, 100);

function stockDoc(o) { // o: {products (grouped, registry only), stock:{byInv,byVar}|null, snapshotDay, snapshotMs, parcels, stats, unmatched, pxFrom, shopFrom, builtAt}
  const byInv = {}, byVar = {};
  if (o.stock) {
    o.products.forEach((p) => p.variants.forEach((v) => {
      if (v.invId && Object.prototype.hasOwnProperty.call(o.stock.byInv, v.invId)) byInv[v.invId] = o.stock.byInv[v.invId];
      if (v.variantId && Object.prototype.hasOwnProperty.call(o.stock.byVar, v.variantId)) byVar[v.variantId] = o.stock.byVar[v.variantId];
    }));
  }
  return { builtAt: o.builtAt, day: o.snapshotDay || "", snapshotMs: o.snapshotMs || null, products: o.products, stockByInv: byInv, stockByVar: byVar, sold: soldEvents(o.parcels),
    meta: { stats: o.stats, unmatched: o.unmatched, pxFrom: o.pxFrom || "", shopFrom: o.shopFrom || "", parcels: o.parcels.length } };
}

/* ── customer name capture (shopify-order-sync) ────────────────────────────────────────────────── */
// The customer's NAME from a Shopify order payload: the shipping name (who receives the parcel), else billing, else the customer's first + last name. Never phone, address or email.
function customerNameFrom(order) {
  const o = order || {}, pick = (a) => (a && typeof a.name === "string" ? cleanName(a.name) : "");
  const full = o.customer ? cleanName([o.customer.first_name, o.customer.last_name].filter((x) => typeof x === "string" && x).join(" ")) : "";
  return pick(o.shipping_address) || pick(o.billing_address) || full;
}
// The project_denim_names document for a new order, or null (no Denim line, or no name in the payload). skuOf(li) gives a line's SKU (the product map's, else the payload's).
function nameDocFor(order, skuOf, now) {
  const lines = (order && order.line_items) || [];
  if (!lines.some((li) => isDenimSku(skuOf ? skuOf(li) : li.sku))) return null;
  const name = customerNameFrom(order);
  if (!name) return null;
  return { orderNumber: order.order_number == null ? null : order.order_number, name, capturedAt: now };
}

/* ── the sync (admin SDK; reads are free of side effects, writes are additive and guarded by `write`) ── */
const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const pktDay = (offset, now) => new Date((now || Date.now()) + 5 * 3600000 + (offset || 0) * 86400000).toISOString().slice(0, 10);
function snapStock(data) {
  if (!data || typeof data !== "object" || !data.items || typeof data.items !== "object") return null;
  const byInv = {}, byVar = {};
  Object.keys(data.items).forEach((k) => {
    const it = data.items[k]; if (!it || typeof it.available !== "number") return;
    byInv[String(k)] = it.available;
    if (it.variant_id != null && it.variant_id !== "") byVar[String(it.variant_id)] = it.available;
  });
  return { byInv, byVar };
}
function snapMs(d) {
  if (!d) return null; const t = d.snapshot_at;
  if (t && typeof t.toMillis === "function") return t.toMillis();
  if (t && typeof t.seconds === "number") return t.seconds * 1000;
  if (typeof t === "number") return t;
  if (typeof t === "string" && !isNaN(Date.parse(t))) return Date.parse(t);
  return null;
}

// Reads everything, builds the documents, and (only when write is true) writes them. Returns a report with COUNTS ONLY (no names): it is stored in shopify_sync_meta/denim_ledger.
async function runSync({ db, write, now, log }) {
  const t0 = Date.now(), builtAt = now || Date.now(), say = log || (() => {});
  const reg = [];
  (await db.collection("project_denim_products").get()).forEach((d) => { const x = d.data(); if (x && x.active !== false) reg.push(Object.assign({}, x, { productId: String(x.productId || d.id) })); });
  const report = { at: builtAt, write: !!write, registry: reg.length, parcels: 0, written: 0, named: 0, state: "ok", reads: 0 };
  if (!reg.length) { report.state = "empty-registry"; return report; }
  const cat = [];
  (await db.collection("shopify_products").where("status", "==", "active").get()).forEach((d) => cat.push(Object.assign({}, d.data(), { id: d.id })));
  report.reads += cat.length;
  const products = groupCatalog(cat), byId = {}; products.forEach((p) => { byId[p.productId] = p; });
  const ctx = matchCtx(reg, byId);
  const L = db.collection("shopify_line_items"), all = {}, queries = [];
  if (ctx.skuLo) queries.push(L.where("sku", ">=", ctx.skuLo).where("sku", "<", ctx.skuHi));
  queries.push(L.where("sku", "==", ""));
  chunk(ctx.noGdTitles, 30).forEach((ch) => queries.push(L.where("product_title", "in", ch)));
  for (const q of queries) (await q.get()).forEach((d) => { report.reads++; all[d.id] = Object.assign({}, d.data(), { _id: d.id }); });
  const matched = [];
  Object.keys(all).forEach((k) => { const m = matchLine(all[k], ctx); if (m) matched.push(Object.assign(all[k], m)); });
  const ids = []; const seen = {}; matched.forEach((l) => { const k = String(l.order_id); if (!seen[k]) { seen[k] = 1; ids.push(k); } });
  const orders = {};
  for (const ch of chunk(ids, 200)) {
    const snaps = await db.getAll(...ch.map((id) => db.collection("shopify_orders").doc(id)));
    snaps.forEach((s) => { report.reads++; orders[s.id] = s.exists ? s.data() : null; });
  }
  const nums = []; const ns = {};
  ids.forEach((id) => { const o = orders[id]; if (o && !o.cancelled_at && o.order_number != null) { const n = String(o.order_number); if (!ns[n]) { ns[n] = 1; nums.push(n); } } });
  const refs = []; nums.forEach((n) => refCandidates(n).forEach((r) => refs.push(r)));
  const px = {};
  for (const ch of chunk(refs, 30)) {
    (await db.collection("postex_orders").where("orderRefNumber", "in", ch).get()).forEach((d) => {
      report.reads++; const x = d.data(), p = parseRef(x && x.orderRefNumber); if (!p) return;
      (px[p.n] = px[p.n] || []).push(Object.assign({}, x, { trackingNumber: x.trackingNumber || d.id }));
    });
  }
  let pxFrom = "", shopFrom = "";
  (await db.collection("postex_orders").orderBy("transactionDate", "asc").limit(1).get()).forEach((d) => { pxFrom = day(d.data().transactionDate); });
  (await db.collection("shopify_orders").orderBy("created_at", "asc").limit(1).get()).forEach((d) => { shopFrom = day(d.data().created_at); });
  // the captured names (server-only collection); a redacted tombstone has no name
  const names = {};
  for (const ch of chunk(ids, 200)) {
    const snaps = await db.getAll(...ch.map((id) => db.collection("project_denim_names").doc(id)));
    snaps.forEach((s) => { if (s.exists) { const x = s.data(); if (x && x.redacted !== true && typeof x.name === "string") names[s.id] = x.name; } });
  }
  const built = buildParcels({ ctx, lines: matched, orders, px, pxFrom, names });
  report.parcels = built.parcels.length; report.named = built.parcels.filter((p) => p.customerName).length;
  // stock: the registry products' variants, today's snapshot, else yesterday's, else the newest
  const regIds = {}; reg.forEach((r) => { regIds[r.productId] = 1; });
  const regProducts = products.filter((p) => regIds[p.productId]);
  let data = null, snapDay = pktDay(0, builtAt), s = await db.collection("shopify_inventory_snapshots").doc(snapDay).get();
  if (s.exists) data = s.data();
  if (!data) { snapDay = pktDay(-1, builtAt); s = await db.collection("shopify_inventory_snapshots").doc(snapDay).get(); if (s.exists) data = s.data(); }
  if (!data) { (await db.collection("shopify_inventory_snapshots").orderBy("snapshot_at", "desc").limit(1).get()).forEach((d) => { if (!data) { data = d.data(); snapDay = d.id; } }); }
  const unmatched = { lines: 0, bySku: {} };
  Object.keys(all).forEach((k) => {
    const l = all[k]; if (matchLine(l, ctx)) return;
    const sk = skuNorm(l.sku), inRange = !!ctx.skuLo && sk >= ctx.skuLo && sk < ctx.skuHi;
    if (inRange) { unmatched.lines++; const c = skuCode(l.sku) || skuNorm(l.sku) || "(no SKU)"; unmatched.bySku[c] = (unmatched.bySku[c] || 0) + 1; }
  });
  const stock = stockDoc({ products: regProducts, stock: snapStock(data), snapshotDay: data ? snapDay : "", snapshotMs: snapMs(data), parcels: built.parcels, stats: built.stats, unmatched, pxFrom, shopFrom, builtAt });
  report.state = "built"; report.durationMs = Date.now() - t0;
  say("[denim-ledger] built " + built.parcels.length + " parcels, " + report.named + " with a name; write=" + !!write);
  if (!write) return report;
  const wr = db.bulkWriter();
  wr.onWriteError((e) => e.failedAttempts < 3);
  built.parcels.forEach((p) => { wr.set(db.collection("project_denim_ledger").doc(ledgerId(p)), ledgerDoc(p, builtAt)); report.written++; });
  wr.set(db.collection("project_denim_stock").doc("main"), stock);
  await wr.close();
  report.state = "written"; report.durationMs = Date.now() - t0;
  return report;
}

// Remove a wrongly captured name: the names document becomes a tombstone (no name), and every ledger document of that order loses its customerName. By order id or by CN.
async function redactName({ db, orderId, cn, by, now }) {
  let id = orderId ? String(orderId) : "";
  if (!id && cn) {
    const q = await db.collection("project_denim_ledger").where("cn", "==", String(cn)).limit(5).get();
    q.forEach((d) => { if (!id) id = String(d.data().orderId || ""); });
  }
  if (!id) return { ok: false, reason: "order-not-found" };
  const at = now || Date.now();
  await db.collection("project_denim_names").doc(id).set({ redacted: true, redactedAt: at, redactedBy: String(by || "") });
  const docs = await db.collection("project_denim_ledger").where("orderId", "==", id).get();
  const b = db.batch(); let n = 0;
  docs.forEach((d) => { b.update(d.ref, { customerName: "" }); n++; });
  if (n) await b.commit();
  return { ok: true, orderId: id, ledgerDocs: n };
}

module.exports = {
  PD_SKU_FROM, PD_SKU_TO, LEDGER_FIELDS, NAME_MAX,
  isDenimSku, normTitle, pxBucket, parseRef, payFromPx, groupCatalog, matchCtx, matchLine, pickPrimary, buildParcels, soldOf, soldEvents,
  cleanName, ledgerDoc, ledgerId, stockDoc, customerNameFrom, nameDocFor, snapStock, runSync, redactName,
};
