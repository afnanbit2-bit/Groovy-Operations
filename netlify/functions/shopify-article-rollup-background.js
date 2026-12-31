/* shopify-article-rollup-background — the server-side per-article rollup for
 * Inventory Intel (plan 10, P0). SCHEDULED daily (netlify.toml, 06:15 UTC =
 * 11:15 PKT, after the 04:00 UTC catalog sync and the 05:00 UTC snapshot) and
 * callable on demand through shopify-article-rollup-now-background.js.
 *
 * It READS the collections the app already fills — shopify_line_items,
 * shopify_products, shopify_inventory_snapshots — and WRITES three new ones,
 * all read-only for clients (firestore.rules):
 *   shopify_article_daily/{CODE}_{YYYY}  parallel arrays indexed by day of the
 *       year (0 = 1 Jan): u units · rev revenue · vd voided units · rf
 *       refunded units · st stock on hand (null = no snapshot that day) · ins
 *       in-stock flag · rc inferred receipts · sz {SIZE:{u:[],st:[]}}.
 *       u / rev / vd / rf are null BEFORE the synced history begins
 *       (coverage_from) — "not in the data" is never a zero.
 *   shopify_article_summary/all          one compact list (scorecard data).
 *   shopify_rollup_meta/status           version, window, counters, data-quality
 *       counts (excluded rows BY RULE), the shadow-compare result.
 *
 * Output is a PURE function of the inputs (buildRollup): deterministic ids, no
 * run timestamps inside the article/summary docs, so a rerun writes nothing
 * that did not change (unchanged docs are skipped). Nightly mode recomputes
 * the trailing 60 days (read window + 7 days of buffer for the receipt
 * inference) and merges them into the stored year docs; 'full' rebuilds all.
 *
 * CLEANING RULES. js/shopify.js has no single "clean" function at the time of
 * writing (the client is being rewritten alongside this); the rules here are
 * the ones the client applies scattered (_siAxIndex, _siNormSize, _siAxSizeOf)
 * plus plan 10 §3. THEY MUST STAY IN STEP with the client — see cleanLineItem:
 *   - no SKU ('' / NO-SKU)                      -> skipped, counted
 *   - price under Rs 1 (Tip/Gratuity Rs 0.01)  -> non-merchandise, excluded
 *   - financial_status 'voided' (or cancelled_at) -> voided units (vd), not sold
 *   - 'refunded' -> refunded units (rf); a refunded_quantity (partial refund)
 *     moves just those units to rf, when the field is present
 *   - negative stock                            -> clamped to 0 per entry, raw
 *     count and minimum recorded
 *   - duplicate SKUs (two snapshot entries / two variants) are SUMMED, counted
 *   - size: the option that IS a size wins (options are swapped on some
 *     products; numeric waists count), then the SKU suffix.
 * TIMING. A snapshot taken before 18:00 PKT is the PREVIOUS day's close.
 */
'use strict';

const ROLLUP_VERSION = 1;
const TRAILING_DAYS = 60;
const BUFFER_DAYS = 7;
const SUMMARY_DAYS = 90;
const SNAPSHOT_CLOSE_HOUR_PKT = 18;
const PARTIAL_SNAPSHOT_RATIO = 0.8;
const RECEIPT_MIN = 5;
const RECEIPT_PCT = 0.10;
const DOC_SOFT_LIMIT = 700 * 1024;      // a year doc above this is refused (plan 10 §2)
const SUMMARY_LIMIT = 900 * 1024;       // the summary must stay well under 1 MiB
const COL = { daily: 'shopify_article_daily', summary: 'shopify_article_summary', meta: 'shopify_rollup_meta' };

const KNOWN_SIZES = new Set(['XXXS', 'XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', 'XXL', '3XL', 'XXXL', '4XL', '5XL', 'ONE SIZE', 'OS', 'FREE SIZE', 'ONESIZE']);
const isSizeLabel = (x) => !!x && (KNOWN_SIZES.has(x) || /^[2-4]\d$/.test(x));   // numeric waist 20-49

// ── days ────────────────────────────────────────────────────────
const dayNum = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : null; };
const dayStr = (n) => { const d = new Date(n * 86400000); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); };
const pktDay = (ms) => new Date(ms + 5 * 3600000).toISOString().slice(0, 10);
const dayOf = (iso) => { const s = String(iso || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) && dayNum(s) != null ? s : ''; };
const yearStart = (y) => dayNum(y + '-01-01');
const yearLen = (y) => yearStart(y + 1) - yearStart(y);
const r2 = (x) => Math.round(x * 100) / 100;
const tsMs = (v) => {
  if (v == null) return null;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  if (typeof v === 'string') { const t = Date.parse(v); return isNaN(t) ? null : t; }
  if (typeof v._seconds === 'number') return v._seconds * 1000;
  return null;
};

// ── Firestore size estimate (documented rule: strings utf8+1, numbers 8,
// null/bool 1, maps key+1+value, arrays the sum of their values) ─────────
function estimateValueSize(v) {
  if (v === null || v === undefined || typeof v === 'boolean') return 1;
  if (typeof v === 'number') return 8;
  if (typeof v === 'string') return Buffer.byteLength(v, 'utf8') + 1;
  if (Array.isArray(v)) { let n = 0; for (const x of v) n += estimateValueSize(x); return n; }
  let n = 0; for (const k of Object.keys(v)) n += Buffer.byteLength(k, 'utf8') + 1 + estimateValueSize(v[k]); return n;
}
const estimateDocSize = (path, data) => Buffer.byteLength(path, 'utf8') + 1 + 16 + 32 + estimateValueSize(data);

// ── cleaning (THE rules) ────────────────────────────────────────
const skuOf = (s) => { const x = String(s || '').trim().toUpperCase(); return x === 'NO-SKU' ? '' : x; };
const codeOf = (sku) => (sku ? sku.split('-')[0] : '');
const sizeKey = (s) => String(s).replace(/[.\/\[\]*~`]/g, '_');

// → {rule} for a row excluded outright (no_sku | bad_day | zero_qty |
// non_merch), or the counted row {code,sku,day,qty,price,voided,refunded,net,status}.
function cleanLineItem(li) {
  const sku = skuOf(li.sku);
  if (!sku) return { rule: 'no_sku', qty: Number(li.quantity) || 0 };
  const day = dayOf(li.order_created_at);
  if (!day) return { rule: 'bad_day' };
  const qty = Number(li.quantity) || 0;
  if (qty <= 0) return { rule: 'zero_qty' };
  const price = Number(li.price) || 0;
  if (price < 1) return { rule: 'non_merch', qty };
  const fs = String(li.financial_status || '').toLowerCase();
  const out = { code: codeOf(sku), sku, day, qty, price, voided: 0, refunded: 0, net: qty, partial: false, status: 'sold' };
  if (fs === 'voided' || li.cancelled_at) { out.voided = qty; out.net = 0; out.status = 'voided'; return out; }
  if (fs === 'refunded') { out.refunded = qty; out.net = 0; out.status = 'refunded'; return out; }
  const rq = Math.min(qty, Math.max(0, Number(li.refunded_quantity) || 0));
  if (rq > 0) { out.refunded = rq; out.net = qty - rq; out.partial = true; }
  return out;
}

// Which size a variant is. Options are swapped on some products (colour in
// the size field, size in the colour field) and a waist is a plain number.
function sizeFor(sku, p, li) {
  const cand = [p && p.size, p && p.color, li && li.size, li && li.color];
  for (let i = 0; i < cand.length; i++) {
    const x = String(cand[i] || '').trim().toUpperCase();
    if (isSizeLabel(x)) return { size: x, swapped: i === 1 || i === 3 };
  }
  const m = /^[A-Z]{2,3}\d{3,}(?:-[TB])?-([A-Z0-9]+)$/.exec(sku);
  if (m) return { size: m[1], swapped: false };
  const s = String((p && p.size) || (li && li.size) || '').trim().toUpperCase();
  return { size: s || 'Unknown', swapped: false };
}

// ── snapshots ───────────────────────────────────────────────────
// A snapshot is the close of the day BEFORE when taken before 18:00 PKT.
function effectiveDay(snapMs, idDay) {
  if (snapMs == null) return { day: idDay, noTime: true, shifted: false };
  const p = new Date(snapMs + 5 * 3600000);
  const day = p.toISOString().slice(0, 10);
  if (p.getUTCHours() < SNAPSHOT_CLOSE_HOUR_PKT) return { day: dayStr(dayNum(day) - 1), shifted: true };
  return { day, shifted: false };
}

// ── the build ───────────────────────────────────────────────────
// The build is a pure function of (products, line items, snapshots, prior year
// docs), written in three steps so a run can stop part-way and carry on later
// with the SAME output: prepProducts, accLineItems / snapRecord (both fold ONE
// page of raw docs into small aggregates that can be saved), then finalizeRollup
// (all aggregates -> year docs + summary). buildRollup runs the three in one go
// for raw input: {lineItems, products, snapshots:[{id,data}], today, readFrom,
//   windowFrom, coverageFrom, prior: Map(id->doc)|null, limits}
function prepProducts(products) {
  const duplicates = { n: 0 }, swappedSkus = new Set();
  const prods = (products || []).slice().sort((a, b) => String(a.sku).localeCompare(String(b.sku)));
  const prodBySku = new Map(), meta = new Map();
  const dupSku = new Set();
  for (const p of prods) {
    const sku = skuOf(p.sku); if (!sku) continue;
    if (prodBySku.has(sku)) { if (!dupSku.has(sku)) { dupSku.add(sku); duplicates.n++; } continue; }
    prodBySku.set(sku, p);
    const code = codeOf(sku);
    let m = meta.get(code); if (!m) { m = { title: '', color: '', category: '', pub: '', created: '', sizes: new Set() }; meta.set(code, m); }
    if (!m.title && p.product_title) m.title = p.product_title;
    const sz = sizeFor(sku, p, null);
    if (sz.swapped) swappedSkus.add(sku);
    if (!m.color) { const c = String(p.color || '').trim(); m.color = isSizeLabel(c.toUpperCase()) ? String(p.size || '').trim() : c; }
    if (!m.category && p.product_type) m.category = p.product_type;
    const pub = dayOf(p.published_at), cr = dayOf(p.created_at);
    if (pub && (!m.pub || pub < m.pub)) m.pub = pub;
    if (cr && (!m.created || cr < m.created)) m.created = cr;
    if (sz.size !== 'Unknown') m.sizes.add(sizeKey(sz.size));
  }
  return { prodBySku, meta, duplicate_sku_products: duplicates.n, swapped_size_products: swappedSkus.size };
}

// The line-item aggregates: sales[code][day] = {u,rev,vd,rf,sz:{size:u}} and the
// shadow expectation (net units per code). readFrom '' = no lower bound (a full
// rebuild: its window starts at the first day of data, so nothing is below it).
function newAcc(readFrom) {
  return {
    readFrom, earliest: '', minDay: '', sales: new Map(), exp: new Map(),
    q: { rows_read: 0, rows_counted: 0, excluded: { no_sku: 0, bad_day: 0, zero_qty: 0, non_merch: 0, voided: 0, refunded: 0 }, excluded_units: { no_sku: 0, non_merch: 0, voided: 0, refunded: 0 }, partial_refund_rows: 0, unknown_size_rows: 0 }
  };
}

// shadow: the independent recount of NET units per article from the raw rows
// (its own rules, not cleanLineItem), narrowed to [from, to] and the coverage floor.
function shadowAdd(exp, li, from, to, floor) {
  const sku = String(li.sku || '').trim().toUpperCase();
  if (!sku || sku === 'NO-SKU') return;
  const day = String(li.order_created_at || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < from || day > to) return;
  if (dayNum(day) < floor) return;
  const qty = Number(li.quantity) || 0, price = Number(li.price) || 0;
  if (qty <= 0 || price < 1) return;
  const st = String(li.financial_status || '').toLowerCase();
  if (st === 'voided' || st === 'refunded' || li.cancelled_at) return;
  const rq = Math.min(qty, Math.max(0, Number(li.refunded_quantity) || 0));
  const code = sku.split('-')[0];
  exp.set(code, (exp.get(code) || 0) + (qty - rq));
}

function accLineItems(acc, lineItems, prodBySku, shadow) {
  const q = acc.q, sales = acc.sales;
  for (const li of lineItems) {
    q.rows_read++;
    const md = dayOf(li.order_created_at);
    if (md && (!acc.minDay || md < acc.minDay)) acc.minDay = md;
    if (shadow) shadowAdd(acc.exp, li, shadow.from, shadow.to, shadow.floor);
    const c = cleanLineItem(li);
    if (c.rule) {
      q.excluded[c.rule]++;
      if (c.rule === 'no_sku' || c.rule === 'non_merch') q.excluded_units[c.rule] += c.qty || 0;
      continue;
    }
    if (c.day < acc.readFrom) continue;
    if (!acc.earliest || c.day < acc.earliest) acc.earliest = c.day;
    q.rows_counted++;
    if (c.status === 'voided') { q.excluded.voided++; q.excluded_units.voided += c.qty; }
    else if (c.status === 'refunded') { q.excluded.refunded++; q.excluded_units.refunded += c.qty; }
    else if (c.partial) { q.partial_refund_rows++; q.excluded_units.refunded += c.refunded; }
    let byDay = sales.get(c.code); if (!byDay) { byDay = new Map(); sales.set(c.code, byDay); }
    let d = byDay.get(c.day); if (!d) { d = { u: 0, rev: 0, vd: 0, rf: 0, sz: {} }; byDay.set(c.day, d); }
    d.u += c.net; d.rev += c.net * c.price; d.vd += c.voided; d.rf += c.refunded;
    if (c.net > 0) {
      const sz = sizeFor(c.sku, prodBySku.get(c.sku), li);
      if (sz.size === 'Unknown') q.unknown_size_rows++;
      const k = sizeKey(sz.size); d.sz[k] = (d.sz[k] || 0) + c.net;
    }
  }
}

// One snapshot, reduced to what the build needs: its size, its time, and its own
// stock per article. Whether it counts (partial? the day's later one?) is decided
// in resolveSnapshots, which needs ALL of them.
function snapRecord(s, prodBySku) {
  const data = s.data || {}, items = data.items || {};
  const rec = { id: s.id, n: Number(data.variant_count) || Object.keys(items).length, partial: data.partial === true, ms: tsMs(data.snapshot_at), idDay: dayOf(data.date || s.id), nosku: 0, neg: 0, negMin: 0, dup: 0, stock: [] };
  const byCode = new Map(), seenHere = new Set();
  for (const id of Object.keys(items).sort()) {
    const it = items[id] || {};
    const sku = skuOf(it.sku);
    if (!sku) { rec.nosku++; continue; }
    let av = Number(it.available) || 0;
    if (av < 0) { rec.neg++; if (av < rec.negMin) rec.negMin = av; av = 0; }
    const code = codeOf(sku);
    const sz = sizeKey(sizeFor(sku, prodBySku.get(sku), null).size);
    if (seenHere.has(sku)) rec.dup++; else seenHere.add(sku);
    let d = byCode.get(code); if (!d) { d = { t: 0, sz: {} }; byCode.set(code, d); }
    d.t += av; d.sz[sz] = (d.sz[sz] || 0) + av;
  }
  for (const [code, d] of byCode) rec.stock.push([code, d.t, d.sz]);
  return rec;
}

// snapshots -> effective days (partial ones dropped, collisions resolved)
function resolveSnapshots(recs, today, readFrom) {
  const q = { negative_stock_entries: 0, negative_stock_min: 0, duplicate_sku_snapshot_rows: 0, no_sku_stock_rows: 0, snapshots_read: 0, snapshots_partial: 0, snapshots_shifted: 0, snapshots_no_time: 0, snapshots_collided: 0 };
  const counts = recs.map((s) => s.n).filter((n) => n > 0).sort((a, b) => a - b);
  const median = counts.length ? counts[Math.floor(counts.length / 2)] : 0;
  const byEff = new Map();
  for (const s of recs) {
    q.snapshots_read++;
    if (s.partial || (median && s.n < PARTIAL_SNAPSHOT_RATIO * median)) { q.snapshots_partial++; continue; }
    const e = effectiveDay(s.ms, s.idDay);
    if (!e.day) continue;
    if (e.noTime) q.snapshots_no_time++;
    if (e.shifted) q.snapshots_shifted++;
    if (e.day > today || e.day < readFrom) continue;
    const prev = byEff.get(e.day);
    if (prev) { q.snapshots_collided++; if ((s.ms || 0) < (prev.ms || 0)) continue; }
    byEff.set(e.day, s);
  }
  const stock = new Map(); // code -> Map(day -> {t, sz:{}})
  for (const day of [...byEff.keys()].sort()) {
    const s = byEff.get(day);
    q.no_sku_stock_rows += s.nosku; q.negative_stock_entries += s.neg; if (s.negMin < q.negative_stock_min) q.negative_stock_min = s.negMin;
    q.duplicate_sku_snapshot_rows += s.dup;
    for (const [code, t, sz] of s.stock) {
      let byDay = stock.get(code); if (!byDay) { byDay = new Map(); stock.set(code, byDay); }
      byDay.set(day, { t, sz });
    }
  }
  return { stock, q };
}

function buildRollup(input) {
  const P = prepProducts(input.products);
  const acc = newAcc(input.readFrom);
  const lineItems = input.lineItems || [];
  accLineItems(acc, lineItems, P.prodBySku, null);
  const recs = (input.snapshots || []).map((s) => snapRecord(s, P.prodBySku));
  const covN = (input.coverageFrom || acc.earliest) ? dayNum(input.coverageFrom || acc.earliest) : Infinity;
  const exp = new Map();
  for (const li of lineItems) shadowAdd(exp, li, input.windowFrom, input.today, covN);
  return finalizeRollup(input, P, acc, recs, exp);
}

// input: {today, readFrom, windowFrom, coverageFrom, prior, limits}
function finalizeRollup(input, P, acc, recs, exp) {
  const today = input.today, readFrom = input.readFrom, windowFrom = input.windowFrom;
  const limits = Object.assign({ doc: DOC_SOFT_LIMIT, summary: SUMMARY_LIMIT }, input.limits || {});
  const prior = input.prior || new Map();
  const meta = P.meta, sales = acc.sales;
  const coverageFrom = input.coverageFrom || acc.earliest || null;
  const snap = resolveSnapshots(recs, today, readFrom), stock = snap.stock;
  const q = Object.assign({
    rows_read: acc.q.rows_read, rows_counted: acc.q.rows_counted, excluded: acc.q.excluded, excluded_units: acc.q.excluded_units,
    partial_refund_rows: acc.q.partial_refund_rows,
    negative_stock_entries: snap.q.negative_stock_entries, negative_stock_min: snap.q.negative_stock_min,
    duplicate_sku_products: P.duplicate_sku_products, duplicate_sku_snapshot_rows: snap.q.duplicate_sku_snapshot_rows, no_sku_stock_rows: snap.q.no_sku_stock_rows,
    snapshots_read: snap.q.snapshots_read, snapshots_partial: snap.q.snapshots_partial, snapshots_shifted: snap.q.snapshots_shifted, snapshots_no_time: snap.q.snapshots_no_time, snapshots_collided: snap.q.snapshots_collided,
    swapped_size_products: P.swapped_size_products, unknown_size_rows: acc.q.unknown_size_rows
  });
  const errors = [];

  const codes = new Set([...meta.keys(), ...sales.keys(), ...stock.keys()]);
  const today_n = dayNum(today), from_n = dayNum(windowFrom), read_n = dayNum(readFrom);
  const years = [];
  for (let y = +windowFrom.slice(0, 4); y <= +today.slice(0, 4); y++) years.push(y);
  const covN = coverageFrom ? dayNum(coverageFrom) : Infinity;

  const docs = new Map(), changed = new Set(), unchanged = new Set(), oversize = [];
  const final = (code, y) => docs.get(code + '_' + y) || prior.get(code + '_' + y);

  for (const code of [...codes].sort()) {
    const sal = sales.get(code) || new Map(), stk = stock.get(code) || new Map();
    const rec = new Map(); let prevSnap = null, runSold = 0;
    const sizesSeen = new Set(meta.get(code) ? meta.get(code).sizes : []);
    for (const d of sal.values()) for (const k of Object.keys(d.sz)) sizesSeen.add(k);
    for (const d of stk.values()) for (const k of Object.keys(d.sz)) sizesSeen.add(k);
    for (let n = read_n; n <= today_n; n++) {
      const day = dayStr(n), s = sal.get(day), st = stk.get(day);
      const r = { u: s ? s.u : 0, rev: s ? r2(s.rev) : 0, vd: s ? s.vd : 0, rf: s ? s.rf : 0, st: null, ins: null, rc: null, hasSnap: !!st, szu: s ? s.sz : {}, szs: st ? st.sz : null };
      runSold += r.u;
      if (st) {
        r.st = st.t; r.ins = st.t > 0 ? 1 : 0; r.rc = 0;
        if (prevSnap) {
          // expected close = opening - sold; anything above that came in
          const rcv = st.t - prevSnap.t + runSold;
          if (rcv >= Math.max(RECEIPT_MIN, RECEIPT_PCT * prevSnap.t)) r.rc = rcv;
        }
        prevSnap = { t: st.t }; runSold = 0;
      }
      rec.set(day, r);
    }
    for (const y of years) {
      const id = code + '_' + y, had = prior.get(id);
      const y0 = yearStart(y), n = y === +today.slice(0, 4) ? today_n - y0 + 1 : yearLen(y);
      const lo = Math.max(from_n, y0), hi = Math.min(today_n, y0 + yearLen(y) - 1);
      const doc = had ? JSON.parse(JSON.stringify(had)) : { code, year: y, version: ROLLUP_VERSION, n: 0, u: [], rev: [], vd: [], rf: [], st: [], ins: [], rc: [], sz: {} };
      const grow = (arr) => { while (arr.length < n) arr.push(null); };
      ['u', 'rev', 'vd', 'rf', 'st', 'ins', 'rc'].forEach((f) => grow(doc[f]));
      for (const k of sizesSeen) if (!doc.sz[k]) doc.sz[k] = { u: [], st: [] };
      for (const k of Object.keys(doc.sz)) { grow(doc.sz[k].u); grow(doc.sz[k].st); }
      let signal = !!had;
      for (let dn = lo; dn <= hi; dn++) {
        const r = rec.get(dayStr(dn)), i = dn - y0, cov = dn >= covN;
        doc.u[i] = cov ? r.u : null; doc.rev[i] = cov ? r.rev : null; doc.vd[i] = cov ? r.vd : null; doc.rf[i] = cov ? r.rf : null;
        doc.st[i] = r.st; doc.ins[i] = r.ins; doc.rc[i] = r.rc;
        if (r.u || r.vd || r.rf || r.st != null) signal = true;
        for (const k of Object.keys(doc.sz)) {
          doc.sz[k].u[i] = cov ? (r.szu[k] || 0) : null;
          doc.sz[k].st[i] = r.hasSnap ? ((r.szs && r.szs[k]) || 0) : null;
        }
      }
      if (!signal) continue;
      doc.n = n; doc.version = ROLLUP_VERSION;
      const szSorted = {}; for (const k of Object.keys(doc.sz).sort()) szSorted[k] = doc.sz[k]; doc.sz = szSorted;   // key order must not depend on discovery order
      const sized = estimateDocSize(COL.daily + '/' + id, doc);
      if (sized > limits.doc) { oversize.push({ id, bytes: sized }); continue; }
      docs.set(id, doc);
      if (had && JSON.stringify(had) === JSON.stringify(doc)) unchanged.add(id); else changed.add(id);
    }
  }

  // the summary — built from the docs as they will be stored
  const codeYears = new Map();
  for (const id of new Set([...prior.keys(), ...docs.keys()])) {
    const m = /^(.+)_(\d{4})$/.exec(id); if (!m) continue;
    if (!codeYears.has(m[1])) codeYears.set(m[1], []);
    codeYears.get(m[1]).push(+m[2]);
  }
  const at = (code, f, dn, sz) => {
    const y = +dayStr(dn).slice(0, 4), d = final(code, y); if (!d) return null;
    const a = sz ? (d.sz[sz] ? d.sz[sz][f] : null) : d[f]; if (!a) return null;
    const v = a[dn - yearStart(y)]; return v === undefined ? null : v;
  };
  const arts = [];
  for (const code of [...codes].sort()) {
    const ys = (codeYears.get(code) || []).sort();
    if (!ys.length) continue;
    const m = meta.get(code) || { title: '', color: '', category: '', pub: '', created: '' };
    let fs = '', ll = '', fin = '', utot = 0;
    for (const y of ys) {
      const d = final(code, y), y0 = yearStart(y);
      for (let i = 0; i < d.n; i++) {
        if (d.u[i] > 0) { const day = dayStr(y0 + i); if (!fs || day < fs) fs = day; if (!ll || day > ll) ll = day; utot += d.u[i]; }
        if (d.ins[i] === 1) { const day = dayStr(y0 + i); if (!fin || day < fin) fin = day; }
      }
    }
    let lv = '', ls = '-';
    if (m.pub) { lv = m.pub; ls = 'p'; } else if (m.created) { lv = m.created; ls = 'c'; } else if (fin) { lv = fin; ls = 'i'; } else if (fs) { lv = fs; ls = 's'; }
    const sum = (f, days) => { let t = 0; for (let n = today_n - days + 1; n <= today_n; n++) t += at(code, f, n) || 0; return t; };
    const u7 = sum('u', 7), u28 = sum('u', 28), u90 = sum('u', SUMMARY_DAYS), r28 = sum('rev', 28), rev90 = sum('rev', SUMMARY_DAYS);
    const vd90 = sum('vd', SUMMARY_DAYS), rf90 = sum('rf', SUMMARY_DAYS);
    let withSnap = 0, inS = 0, so = 0, stNow = null, stDay = null, lr = '';
    for (let n = today_n; n > today_n - SUMMARY_DAYS; n--) {
      const s = at(code, 'st', n);
      if (s != null && stNow == null) { stNow = s; stDay = n; }
      if (n > today_n - 28) { const f = at(code, 'ins', n); if (f != null) { withSnap++; if (f === 1) inS++; else so++; } }
      if (!lr && (at(code, 'rc', n) || 0) > 0) lr = dayStr(n);
    }
    const ss = {}, su = {};
    const dy = final(code, +today.slice(0, 4)) || final(code, ys[ys.length - 1]);
    if (dy) for (const k of Object.keys(dy.sz).sort()) {
      if (stDay != null) { const v = at(code, 'st', stDay, k); if (v != null) ss[k] = v; }
      let t = 0; for (let n = today_n - 27; n <= today_n; n++) t += at(code, 'u', n, k) || 0;
      if (t) su[k] = t;
    }
    arts.push({
      code, t: m.title, c: m.color, k: m.category, lv, ls, fs: fs || null, ll: ll || null,
      u7, u28, u90, ut: utot, r28: r2(r28), st: stNow,
      ins28: withSnap ? Math.round(inS / withSnap * 1000) / 1000 : null, so28: withSnap ? so : null,
      cov: stNow != null && u28 > 0 ? Math.round(stNow / (u28 / 28) * 10) / 10 : null,
      stp: stNow != null && u28 + stNow > 0 ? Math.round(u28 / (u28 + stNow) * 1000) / 1000 : null,
      ap: u90 > 0 ? Math.round(rev90 / u90) : null,
      vr: u90 + vd90 > 0 ? Math.round(vd90 / (u90 + vd90) * 1000) / 1000 : null,
      rr: u90 + rf90 > 0 ? Math.round(rf90 / (u90 + rf90) * 1000) / 1000 : null,
      lr: lr || null, ss, su
    });
  }
  arts.sort((a, b) => (b.u28 - a.u28) || (a.code < b.code ? -1 : 1));
  const summary = { version: ROLLUP_VERSION, as_of: today, coverage_from: coverageFrom, count: arts.length, articles: arts };
  const summaryBytes = estimateDocSize(COL.summary + '/all', summary);
  let summaryOk = true;
  if (summaryBytes > limits.summary) { summaryOk = false; errors.push('summary ' + summaryBytes + ' B exceeds ' + limits.summary + ' B - not written'); }
  for (const o of oversize) errors.push('year doc ' + o.id + ' ' + o.bytes + ' B exceeds ' + limits.doc + ' B - not written');

  const byCode = new Map();
  for (const [code, ys] of codeYears) byCode.set(code, ys.map((y) => final(code, y)));
  const shadow = shadowFinish(exp, windowFrom, today, byCode);

  let maxYear = 0;
  for (const id of changed) { const b = estimateDocSize(COL.daily + '/' + id, docs.get(id)); if (b > maxYear) maxYear = b; }
  return { docs, changed, unchanged, summary, summaryOk, summaryBytes, quality: q, shadow, errors, oversize, coverageFrom, maxYearDocBytes: maxYear, articles: arts.length };
}

// ── shadow compare ──────────────────────────────────────────────
// Recomputes NET units per article straight from the raw line items — its own
// loop (shadowAdd), not cleanLineItem — and compares with what the stored year
// docs add up to over the same days. docsByCode: Map(code -> [year docs]).
function shadowFinish(exp, from, to, docsByCode) {
  const fn = dayNum(from), tn = dayNum(to), mism = [];
  const codes = new Set([...exp.keys(), ...docsByCode.keys()]);
  for (const code of [...codes].sort()) {
    let g = 0;
    for (const d of docsByCode.get(code) || []) {
      const y0 = yearStart(d.year);
      for (let i = 0; i < d.u.length; i++) { const n = y0 + i; if (n >= fn && n <= tn && d.u[i] != null) g += d.u[i]; }
    }
    const e = exp.get(code) || 0;
    if (e !== g) mism.push({ code, expected: e, got: g });
  }
  return { checked: codes.size, mismatches: mism.length, sample: mism.slice(0, 20) };
}
function shadowCompare(lineItems, from, to, docsByCode, covN) {
  const exp = new Map(), floor = covN === undefined ? -Infinity : covN;
  for (const li of lineItems) shadowAdd(exp, li, from, to, floor);
  return shadowFinish(exp, from, to, docsByCode);
}

// ── the run ─────────────────────────────────────────────────────
// The Firestore client turns every number in a document into an object of its own while it encodes a commit. 400 year docs
// (one per article, ~7,000 numbers each) in ONE commit needed over 900 MB and killed the run at the 1024 MB limit of a Netlify
// function (30 Dec 2026, reproduced: tests/article-rollup-emulator.js). So a commit is bounded by the VALUES in it, not by documents.
const BATCH_DOCS = 400;
const BATCH_VALUES = 100000;
function countValues(v) {
  if (v === null || typeof v !== 'object') return 1;
  let n = 1; for (const x of Array.isArray(v) ? v : Object.values(v)) n += countValues(x); return n;
}
// writes: [[collection, id, data], ...] -> the same rows, same order, in batches. A row over the limit goes alone.
function splitWrites(writes, maxValues) {
  const out = []; let cur = [], size = 0;
  for (const w of writes) {
    const n = countValues(w[2]);
    if (cur.length && (size + n > maxValues || cur.length >= BATCH_DOCS)) { out.push(cur); cur = []; size = 0; }
    cur.push(w); size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

// ── limits of one invocation ────────────────────────────────────
// A Netlify background function is killed after 15 minutes without running any
// catch block. So a run measures its own elapsed time: past DEADLINE_MS it stops
// READING, saves a checkpoint and records state 'partial' (reason 'deadline');
// the next run (the nightly schedule, the hourly watchdog, an owner's button)
// carries on from there. Only when every read is complete are the year docs and
// the summary written, all or nothing, as before.
const DEADLINE_MS = 11 * 60 * 1000;          // of the 15; the rest is for the build, the writes and the checkpoint
const STALE_RUNNING_MS = 20 * 60 * 1000;     // a 'running' status with no heartbeat for this long is a dead run
const HEARTBEAT_MS = 30 * 1000;
const CKPT_EVERY_MS = 3 * 60 * 1000;         // also save progress this often while running (a slow run)
const CKPT_EVERY_PAGES = 10;                 // checkpoint by WORK DONE: every 10 pages (5,000 line items), so a kill loses seconds, not minutes
const SNAP_PAGE_SIZE = 8;                    // a snapshot doc is ~280 KB (thousands of variants): never 500 of them in memory at once
const SNAP_CKPT_EVERY_PAGES = 4;             // = 32 snapshots
const PRIOR_PAGE_SIZE = 10;                  // a year doc holds thousands of numbers: few at a time, and only the plain data is kept
const CKPT_CHUNK_BYTES = 400 * 1024;         // one checkpoint doc stays far under the 1 MiB limit
const CKPT_MAX_AGE_DAYS = 14;                // a full rebuild's checkpoint older than this starts over
const STALL_MS = 150 * 1000;                 // one page read with no answer for this long is a hung read: the run records where and stops (a hang looks exactly like a silent death)
const QUOTA_BACKOFF_MS = 60 * 60 * 1000;     // after a quota error: no automatic run before this has passed
// Automatic runs (schedule, watchdog) that started and never succeeded are counted in status.auto_attempts, BEFORE any reading, so a
// run that is killed counts too. After MAX_AUTO_ATTEMPTS in a row, one automatic run per CAPPED_GAP_MS; an owner's button (force) always runs.
const MAX_AUTO_ATTEMPTS = 3;
const CAPPED_GAP_MS = 20 * 60 * 60 * 1000;   // under 24 h, so the nightly schedule still gets its one try a day

// ── paged reads ─────────────────────────────────────────────────
// One huge .get() is a burst of tens of thousands of reads in a few seconds; the
// nightly run failed with "Quota exceeded". Every read goes through pagedEach:
// pages of PAGE_SIZE docs, startAfter(last doc snapshot) on the query's own
// implicit order (the range field, then document id), a short pause between pages,
// and one read budget for the whole invocation. Same docs, same order as the old
// single get(), so the build sees identical input. startAfter(snapshot) on an
// unchanged query shape needs no new index. A budget overrun THROWS: totals are
// never computed from a truncated read.
// o: {after: snapshot to start after, onPage(docs, isLastPage), afterPage(), stop()}.
// Resolves {done:true} when the collection is read to its end, or
// {done:false, cursor} when stop() asked to halt after a page.
const PAGE_SIZE = 500;
const PAGE_PAUSE_MS = 150;
const READ_BUDGET = { nightly: 150000, full: 400000 };
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
function withStall(promise, ms, what) {
  if (!ms) return promise;
  let t;
  const stall = new Promise((_, rej) => { t = setTimeout(() => rej(new Error('stalled: no answer after ' + Math.round(ms / 1000) + ' s ' + what)), ms); });
  return Promise.race([promise, stall]).finally(() => clearTimeout(t));
}
async function pagedEach(query, rd, label, o) {
  let last = (o && o.after) || null;
  const ps = (o && o.pageSize) || rd.pageSize;   // a heavy collection asks for smaller pages
  for (;;) {
    const page = await withStall((last ? query.limit(ps).startAfter(last) : query.limit(ps)).get(), rd.stallMs, 'reading ' + label + ' page ' + (rd.pages + 1) + ' (' + rd.reads + ' docs read in this run)');
    const docs = page.docs || [];
    rd.pages++;
    rd.reads += docs.length;
    if (rd.reads > rd.budget) throw new Error('read budget of ' + rd.budget + ' docs exceeded while reading ' + label + ' - run stopped, nothing written');
    if (o && o.onPage) o.onPage(docs, docs.length < ps);   // folds the page into the aggregates; the docs are not kept. true = the last page
    if (docs.length < ps) return { done: true };
    last = docs[docs.length - 1];
    if (o && o.afterPage) await o.afterPage();
    if (o && o.stop && o.stop()) return { done: false, cursor: last.id };
    await rd.sleep(rd.pauseMs);
  }
}
async function pagedGet(query, rd, label) {
  const out = [];
  await pagedEach(query, rd, label, { onPage: (docs) => { for (const d of docs) out.push(d); } });
  return out;
}

// ── the checkpoint ──────────────────────────────────────────────
// What a stopped run leaves behind: the aggregates so far (line-item sales, the
// shadow recount, one record per snapshot read) as JSON text in
// shopify_rollup_meta/ckpt_<gen>_<i> docs of at most CKPT_CHUNK_BYTES each, and a
// small manifest in status.checkpoint (generation, chunk count, the two cursors
// as document ids, cumulative counters). The manifest is written AFTER its chunks
// and the previous generation is deleted after that, so a crash at any point
// leaves a complete older checkpoint. Products are not saved: they are re-read
// (a few thousand docs) at the start of every run.
const ckptId = (gen, i) => 'ckpt_' + gen + '_' + i;

function ckptEntries(st) {
  const out = [];
  const a = st.acc;
  out.push({ t: 'acc', earliest: a.earliest, minDay: a.minDay, q: a.q });
  const exp = []; for (const [c, n] of a.exp) exp.push([c, n]);
  out.push({ t: 'exp', rows: exp });
  for (const [code, byDay] of a.sales) {
    const rows = []; for (const [day, d] of byDay) rows.push([day, d.u, d.rev, d.vd, d.rf, d.sz]);
    for (let i = 0; i < rows.length; i += 200) out.push({ t: 'sales', code, rows: rows.slice(i, i + 200) });
  }
  for (const r of st.recs) {
    out.push({ t: 'snap', id: r.id, n: r.n, partial: r.partial, ms: r.ms, idDay: r.idDay, nosku: r.nosku, neg: r.neg, negMin: r.negMin, dup: r.dup });
    for (let i = 0; i < r.stock.length; i += 200) out.push({ t: 'stk', id: r.id, rows: r.stock.slice(i, i + 200) });
  }
  return out;
}
function ckptPieces(st, maxBytes) {
  const pieces = []; let cur = [], size = 2;
  for (const e of ckptEntries(st)) {
    const s = JSON.stringify(e), n = Buffer.byteLength(s, 'utf8') + 1;
    if (cur.length && size + n > maxBytes) { pieces.push('[' + cur.join(',') + ']'); cur = []; size = 2; }
    cur.push(s); size += n;
  }
  pieces.push('[' + cur.join(',') + ']');
  return pieces;
}
function ckptRestore(pieces, readFrom) {
  const acc = newAcc(readFrom), recs = [], byId = new Map();
  for (const piece of pieces) for (const e of JSON.parse(piece)) {
    if (e.t === 'acc') { acc.earliest = e.earliest; acc.minDay = e.minDay; acc.q = e.q; }
    else if (e.t === 'exp') { for (const [c, n] of e.rows) acc.exp.set(c, n); }
    else if (e.t === 'sales') {
      let byDay = acc.sales.get(e.code); if (!byDay) { byDay = new Map(); acc.sales.set(e.code, byDay); }
      for (const [day, u, rev, vd, rf, sz] of e.rows) byDay.set(day, { u, rev, vd, rf, sz });
    } else if (e.t === 'snap') { const r = Object.assign({}, e, { stock: [] }); delete r.t; recs.push(r); byId.set(r.id, r); }
    else if (e.t === 'stk') { const r = byId.get(e.id); for (const row of e.rows) r.stock.push(row); }
  }
  return { acc, recs };
}

// where a run stopped, for status.last_failure_step: 'writes, memory 300 MB, peak 420 MB'
const stepText = (p) => (p && p.phase ? p.phase + (p.memory ? ', memory ' + p.memory.rss_mb + ' MB, peak ' + p.memory.peak_rss_mb + ' MB' : '') : 'not recorded');

async function runRollup(opts) {
  const db = opts.db;
  const clock = opts.clock || Date.now;
  const t0 = clock();
  const nowMs = opts.nowMs || t0;
  const iso = (ms) => new Date(ms).toISOString();
  const nowIso = iso(nowMs);
  const deadlineMs = opts.deadlineMs === undefined ? DEADLINE_MS : opts.deadlineMs;
  const heartbeatMs = opts.heartbeatMs === undefined ? HEARTBEAT_MS : opts.heartbeatMs;
  const ckptEveryMs = opts.ckptEveryMs === undefined ? CKPT_EVERY_MS : opts.ckptEveryMs;
  const ckptPages = opts.ckptEveryPages === undefined ? CKPT_EVERY_PAGES : opts.ckptEveryPages;   // 0 = by time only
  const chunkBytes = opts.ckptChunkBytes || CKPT_CHUNK_BYTES;
  const metaRef = db.collection(COL.meta).doc('status');
  let prev = null;
  try { const s = await metaRef.get(); prev = s.exists ? s.data() : null; } catch (e) { prev = null; }

  // 1. is another run alive, or did one die?
  if (prev && prev.state === 'running') {
    const hbIso = prev.heartbeat_at || prev.started_at || null, hb = hbIso ? Date.parse(hbIso) : NaN;
    if (!isNaN(hb) && t0 - hb < STALE_RUNNING_MS) return { state: 'skipped', reason: 'another run is in progress (heartbeat ' + hbIso + ')' };
    const why = 'timed out: previous run did not finish (no heartbeat since ' + (hbIso || 'it started; none recorded') + ')';
    // The failure is recorded so the watchdog alerts; coverage_from, finished_at, last_success_at and the checkpoint stay.
    prev = Object.assign({}, prev, { state: 'failed', error: why, last_failure_at: iso(t0), last_failure_error: why, last_failure_step: stepText(prev.progress) });
    try { await metaRef.set(prev); } catch (e) { /* the run goes on; the next one records it again */ }
  }
  // 2. after a quota error: wait out the back-off (an owner's button passes force)
  if (!opts.force && prev && prev.retry_after && Date.parse(prev.retry_after) > t0) return { state: 'skipped', reason: 'backing off after a quota error until ' + prev.retry_after };

  // 2b. the retry cap
  const attempts = (prev && prev.auto_attempts) || 0, lastStart = prev && prev.started_at ? Date.parse(prev.started_at) : NaN;
  if (!opts.force && attempts >= MAX_AUTO_ATTEMPTS && t0 - lastStart < CAPPED_GAP_MS) return { state: 'skipped', reason: 'retry cap: ' + attempts + ' automatic runs in a row without a success; the next one may start at ' + iso(lastStart + CAPPED_GAP_MS) };

  let mode = opts.mode === 'full' ? 'full' : 'nightly', upgraded = false;
  // A previous 'failed' state alone never forces a full rebuild: after a quota failure that would re-read everything and fail again every night.
  if (mode === 'nightly' && (!prev || prev.version !== ROLLUP_VERSION || !prev.coverage_from)) { mode = 'full'; upgraded = true; }
  let today = pktDay(nowMs);
  // 3. a checkpoint of the same kind of run carries on; anything else starts over
  let ck = prev && prev.checkpoint;
  if (ck) {
    const ageDays = dayNum(today) - dayNum(ck.today);
    const fits = ck.version === ROLLUP_VERSION && ck.mode === mode && (mode === 'full' ? ageDays >= 0 && ageDays <= CKPT_MAX_AGE_DAYS : ck.today === today);
    if (fits) { if (mode === 'full') today = ck.today; } else ck = null;   // a full rebuild keeps its own 'today' so every slice is cut at the same day
  }
  let windowFrom = mode === 'full' ? '0000-01-01' : dayStr(dayNum(today) - (TRAILING_DAYS - 1));
  let readFrom = mode === 'full' ? windowFrom : dayStr(dayNum(windowFrom) - BUFFER_DAYS);
  const base = { version: ROLLUP_VERSION, mode, upgraded_to_full: upgraded, triggered_by: opts.triggeredBy || 'schedule', started_at: nowIso, window: { from: mode === 'full' ? null : windowFrom, to: today } };
  const rd = { pageSize: opts.pageSize || PAGE_SIZE, pauseMs: opts.pauseMs === undefined ? PAGE_PAUSE_MS : opts.pauseMs, sleep: opts.sleep || realSleep, budget: opts.readBudget || READ_BUDGET[mode], reads: 0, pages: 0, stallMs: opts.stallMs === undefined ? STALL_MS : opts.stallMs };

  // the status doc as this run keeps it; every write sends the whole thing
  const status = Object.assign({}, prev || {}, base, { state: 'running', heartbeat_at: iso(t0), resumed: !!ck, auto_attempts: opts.force ? attempts : attempts + 1 });
  delete status.error; delete status.partial_reason; delete status.stopped_at; delete status.retry_after;
  if (prev && prev.state === 'failed' && prev.error && !prev.last_failure_at) { status.last_failure_at = prev.finished_at || nowIso; status.last_failure_error = prev.error; }
  let st = null, lastBeat = t0, lastCkpt = t0, lastCkptPages = 0, aborted = false, fatalP = null, phase = 'products', genNo = (prev && prev.checkpoint && prev.checkpoint.gen) || 0;
  const carried = ck ? { reads: ck.reads || 0, pages: ck.pages || 0, runs: ck.runs || 1 } : { reads: 0, pages: 0, runs: 0 };
  const mb = (b) => Math.round(b / 1048576);
  const memory = () => { const m = process.memoryUsage(); return { rss_mb: mb(m.rss), heap_mb: mb(m.heapUsed), peak_rss_mb: Math.max(mb(m.rss), mb(process.resourceUsage().maxRSS * 1024)) }; };
  const progress = () => ({ phase, memory: memory(), run: carried.runs + 1, pages_read: carried.pages + rd.pages, docs_read_total: carried.reads + rd.reads, line_items_read: st ? st.acc.q.rows_read : 0, snapshots_read: st ? st.recs.length : 0 });

  // writes st to chunk docs, then the manifest (inside the status doc), then drops the older generation
  const heapMb = () => mb(process.memoryUsage().heapUsed);
  const commitCheckpoint = async () => {
    const gen = ++genNo;
    // The totals, the positions and the "all read" flags are taken in ONE step, with no await between them: pages go on arriving while
    // the chunks are written, and a manifest that is newer than its chunks makes the next run skip a page.
    if (st.folding) return;   // a page that threw half way is in the totals but not in the position: the older checkpoint is the good one
    const at = { li_done: st.liDone, li_cursor: st.liCursor, snap_done: st.snapDone, snap_cursor: st.snapCursor, reads: carried.reads + rd.reads, pages: carried.pages + rd.pages };
    const pieces = ckptPieces(st, chunkBytes);
    for (let i = 0; i < pieces.length; i++) await db.collection(COL.meta).doc(ckptId(gen, i)).set({ gen, i, json: pieces[i] });
    const old = status.checkpoint;
    status.checkpoint = { version: ROLLUP_VERSION, mode, today, gen, chunks: pieces.length, ...at, runs: carried.runs + 1, saved_at: iso(clock()) };
    status.progress = progress();
    await metaRef.set(status);
    (opts.log || console.log)('[article-rollup] checkpoint gen ' + gen + ' (' + pieces.length + ' chunks) phase ' + phase + ' pages ' + (carried.pages + rd.pages) + ' docs ' + (carried.reads + rd.reads) + ' heapUsed ' + heapMb() + ' MB');
    if (old && old.gen !== gen) await dropCheckpoint(old);
  };
  const dropCheckpoint = async (m) => { for (let i = 0; i < m.chunks; i++) { try { await db.collection(COL.meta).doc(ckptId(m.gen, i)).delete(); } catch (e) { /* a leftover chunk is harmless: nothing points at it */ } } };
  const beat = async (everyPages) => {
    const now = clock();
    const every = opts.ckptEveryPages === undefined ? everyPages : ckptPages;   // a test can override both phases
    if (st && ((every > 0 && rd.pages - lastCkptPages >= every) || now - lastCkpt >= ckptEveryMs)) { lastCkpt = lastBeat = now; lastCkptPages = rd.pages; status.heartbeat_at = iso(now); await commitCheckpoint(); return; }
    if (now - lastBeat < heartbeatMs) return;
    lastBeat = now; status.heartbeat_at = iso(now); status.progress = progress();
    await metaRef.set(status);
  };
  // Every step is on the status doc BEFORE it starts: a kill for memory runs no code at all, so this is what says where it died.
  const enter = async (name) => {
    phase = name;
    if (aborted) return;
    lastBeat = clock(); status.heartbeat_at = iso(lastBeat); status.progress = progress();
    await metaRef.set(status);
  };
  const expired = () => aborted || clock() - t0 >= deadlineMs;

  // A write that fails is tried once more; a failure record must not itself be lost to one hiccup.
  const writeStatus = async (data) => {
    for (let k = 0; k < 2; k++) { try { await metaRef.set(data); return true; } catch (e) { if (k) console.error('[article-rollup] could not write the failure status', String((e && e.message) || e)); } }
    return false;
  };
  const markFailed = (msg, quota) => {
    const failed = Object.assign(status, { state: 'failed', error: msg, finished_at: nowIso, last_failure_at: iso(clock()), last_failure_error: msg, last_failure_step: stepText(progress()), retry_after: quota ? iso(clock() + QUOTA_BACKOFF_MS) : null, progress: progress() });
    delete failed.partial_reason;
    if (!quota) delete failed.retry_after;
    return failed;
  };
  // The kinds of death a try/catch never sees: a rejection nobody awaited, an exception thrown from a callback.
  // Scoped to this run. Writes 'failed' with the text and the last progress, then (in production) exits as node would have.
  const proc = opts.proc || process;
  const onFatal = (kind) => (err) => {
    if (aborted) return;
    aborted = true;
    const msg = kind + ': ' + String((err && err.stack) || err).split('\n').slice(0, 3).join(' | ').slice(0, 500);
    console.error('[article-rollup] ' + msg + ' heapUsed ' + heapMb() + ' MB');
    fatalP = (async () => {
      const failed = markFailed(msg, false);
      await writeStatus(failed);                                    // small and quick first
      if (st) { try { await commitCheckpoint(); } catch (e) { /* the status above already says failed */ } }   // then keep what was read
      if (opts.exitOnFatal) proc.exit(1);
    })();
  };
  const hRej = onFatal('unhandledRejection'), hExc = onFatal('uncaughtException');
  proc.on('unhandledRejection', hRej); proc.on('uncaughtException', hExc);

  try {
    status.progress = progress();
    await metaRef.set(status);

    // products first (the line items and snapshots need them to read sizes); sequential on purpose: no parallel burst across collections
    // the product index is small (one row per variant) and is kept; the doc snapshots are not
    const productRows = [];
    await pagedEach(db.collection('shopify_products'), rd, 'shopify_products', { onPage: (docs) => { for (const d of docs) productRows.push(d.data()); } });
    const productsRead = productRows.length;
    const P = prepProducts(productRows);

    // restore the aggregates of the earlier slices, if any
    // (st itself is set only once this is over: an error in here must not save an empty checkpoint over the good one)
    const work = { acc: newAcc(mode === 'full' ? '' : readFrom), recs: [], liDone: false, liCursor: null, snapDone: false, snapCursor: null };
    let liAfter = null, snapAfter = null;
    if (ck) {
      const pieces = [];
      for (let i = 0; i < ck.chunks; i++) { const c = await db.collection(COL.meta).doc(ckptId(ck.gen, i)).get(); if (!c.exists) { pieces.length = 0; break; } pieces.push(c.data().json); }
      if (pieces.length === ck.chunks) {
        if (ck.li_cursor) { const s = await db.collection('shopify_line_items').doc(ck.li_cursor).get(); if (s.exists) liAfter = s; }
        if (ck.snap_cursor) { const s = await db.collection('shopify_inventory_snapshots').doc(ck.snap_cursor).get(); if (s.exists) snapAfter = s; }
        if ((ck.li_cursor && !liAfter) || (ck.snap_cursor && !snapAfter)) pieces.length = 0;   // the doc the cursor points at is gone
      }
      if (pieces.length === ck.chunks) {
        Object.assign(work, ckptRestore(pieces, mode === 'full' ? '' : readFrom), { liDone: ck.li_done, liCursor: ck.li_cursor, snapDone: ck.snap_done, snapCursor: ck.snap_cursor });
      } else { ck = null; carried.reads = carried.pages = carried.runs = 0; status.resumed = false; }   // a checkpoint that cannot be read whole is dropped, never half used
    }
    st = work;

    const stopHere = async () => {
      if (aborted) return status;   // a fatal handler already recorded the failure
      Object.assign(status, { state: 'partial', partial_reason: 'deadline', auto_attempts: 0,   // a planned stop is progress, not a failed try
        stopped_at: iso(clock()), heartbeat_at: iso(clock()) });
      await commitCheckpoint();
      return status;
    };

    // One page into the totals: the rows, the position after it and, on the last page, the "all read" flag change together or not at all.
    // Once a fatal handler has fired nothing changes any more, so what it saves holds exactly the pages it says it holds.
    const foldPage = (docs, isLast, add, cursorKey, doneKey) => {
      if (aborted) return;
      const rows = docs.map((d) => ({ id: d.id, data: d.data() }));
      st.folding = true;
      add(rows);
      if (isLast) { st[doneKey] = true; st[cursorKey] = null; } else st[cursorKey] = docs[docs.length - 1].id;
      st.folding = false;
    };
    const shadow = { from: mode === 'full' ? '' : windowFrom, to: today, floor: mode === 'full' ? -Infinity : dayNum(prev.coverage_from) };
    if (!st.liDone) {
      await enter('line_items');
      const liQ = mode === 'full' ? db.collection('shopify_line_items') : db.collection('shopify_line_items').where('order_created_at', '>=', readFrom);
      const r = await pagedEach(liQ, rd, 'shopify_line_items', {
        after: liAfter,
        onPage: (docs, isLast) => foldPage(docs, isLast, (rows) => accLineItems(st.acc, rows.map((x) => x.data), P.prodBySku, shadow), 'liCursor', 'liDone'),
        afterPage: async () => { if (!aborted) await beat(CKPT_EVERY_PAGES); },
        stop: expired
      });
      if (aborted || !r.done) return await stopHere();
    }
    if (!st.snapDone) {
      await enter('snapshots');
      const snapQ = mode === 'full' ? db.collection('shopify_inventory_snapshots') : db.collection('shopify_inventory_snapshots').where('date', '>=', readFrom);
      const r = await pagedEach(snapQ, rd, 'shopify_inventory_snapshots', {
        after: snapAfter,
        pageSize: Math.min(rd.pageSize, SNAP_PAGE_SIZE),
        onPage: (docs, isLast) => foldPage(docs, isLast, (rows) => { for (const x of rows) st.recs.push(snapRecord(x, P.prodBySku)); }, 'snapCursor', 'snapDone'),
        afterPage: async () => { if (!aborted) await beat(SNAP_CKPT_EVERY_PAGES); },
        stop: expired
      });
      if (aborted || !r.done) return await stopHere();
    }
    if (aborted) return status;
    phase = 'reads_done';
    if (ckptPages > 0 && rd.pages > lastCkptPages) { lastCkptPages = rd.pages; lastCkpt = lastBeat = clock(); status.heartbeat_at = iso(lastBeat); await commitCheckpoint(); }   // a death in the build or the writes repeats no read

    if (mode === 'full') {
      // a full rebuild starts on the first day any data exists
      let first = today;
      if (st.acc.minDay && st.acc.minDay < first) first = st.acc.minDay;
      for (const s of st.recs) if (s.idDay && s.idDay < first) first = s.idDay;
      windowFrom = readFrom = dayStr(dayNum(first) - 1);
      base.window.from = windowFrom;
    }
    let prior = new Map();
    if (mode !== 'full') {
      await enter('prior_docs');
      const minYear = Math.min(+windowFrom.slice(0, 4), +dayStr(dayNum(today) - SUMMARY_DAYS).slice(0, 4));
      await pagedEach(db.collection(COL.daily).where('year', '>=', minYear), rd, COL.daily, { pageSize: Math.min(rd.pageSize, PRIOR_PAGE_SIZE), onPage: (docs) => { for (const d of docs) prior.set(d.id, d.data()); } });
    }
    await enter('build');
    const out = finalizeRollup({ today, readFrom, windowFrom, coverageFrom: mode === 'full' ? null : prev.coverage_from, prior, limits: opts.limits }, P, st.acc, st.recs, st.acc.exp);

    const writes = [];
    for (const id of out.changed) writes.push([COL.daily, id, out.docs.get(id)]);
    if (out.summaryOk) writes.push([COL.summary, 'all', out.summary]);
    // Year docs first, the summary last. A run that dies here leaves its checkpoint, and the next one writes the same docs again.
    await enter('writes');
    for (const part of splitWrites(writes, opts.batchValues || BATCH_VALUES)) {
      if (aborted) return status;
      const b = db.batch();
      for (const [c, id, data] of part) b.set(db.collection(c).doc(id), data);
      await b.commit();
      if (clock() - lastBeat >= heartbeatMs) await enter('writes');
    }
    const state = out.errors.length ? 'partial' : (out.shadow.mismatches ? 'mismatch' : 'done');
    const report = Object.assign({}, base, {
      state, finished_at: nowIso, last_success_at: state === 'done' || state === 'mismatch' ? nowIso : (prev && prev.last_success_at) || null,
      coverage_from: out.coverageFrom, articles: out.articles,
      counts: { line_items_read: st.acc.q.rows_read, products_read: productsRead, snapshots_read: st.recs.length, prior_docs_read: prior.size, pages_read: carried.pages + rd.pages, docs_read_total: carried.reads + rd.reads, year_docs_written: out.changed.size, year_docs_unchanged: out.unchanged.size, summary_written: out.summaryOk },
      sizes: { summary_bytes: out.summaryBytes, max_year_doc_bytes: out.maxYearDocBytes },
      quality: out.quality, shadow: out.shadow, errors: out.errors, heartbeat_at: iso(clock()), runs: carried.runs + 1, resumed: status.resumed, auto_attempts: state === 'partial' ? status.auto_attempts : 0, memory: memory()
    });
    // a 'partial' (summary refused, not a deadline) keeps its failure history until a real success
    if (state === 'partial' && prev && prev.last_failure_at) { report.last_failure_at = prev.last_failure_at; report.last_failure_error = prev.last_failure_error; if (prev.last_failure_step) report.last_failure_step = prev.last_failure_step; }
    await metaRef.set(report);
    if (status.checkpoint) await dropCheckpoint(status.checkpoint);   // the work is in the year docs now
    return report;
  } catch (e) {
    const msg = String((e && e.message) || e);
    const quota = /resource[_ -]?exhausted|quota/i.test(msg);
    if (aborted) return status;   // already recorded by the fatal handler (the finally below waits for it)
    const failed = markFailed(msg, quota);
    console.error('[article-rollup] failed: ' + msg + ' heapUsed ' + heapMb() + ' MB');
    try {
      await writeStatus(failed);   // the record first (tried twice), in case the checkpoint is what kills the run
      // then the aggregates read so far, so the next run carries on instead of starting from nothing
      if (st && (!status.checkpoint || rd.pages > lastCkptPages)) await commitCheckpoint();
    } catch (_) {
      await writeStatus(failed);
    }
    return failed;
  } finally {
    proc.removeListener('unhandledRejection', hRej); proc.removeListener('uncaughtException', hExc);
    if (fatalP) await fatalP;
  }
}

let _db;
function getDb() {
  if (!_db) {
    const admin = require('firebase-admin');
    if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
    _db = admin.firestore();
  }
  return _db;
}

// Scheduled entry. Netlify ignores a background function's return value; the
// result is shopify_rollup_meta/status.
const handler = async function (event) {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) { console.error('[article-rollup] FIREBASE_SERVICE_ACCOUNT missing'); return { statusCode: 500, body: '{"error":"not configured"}' }; }
  const mode = event && event.mode === 'full' ? 'full' : 'nightly';
  // The watchdog runs this in-process and stops waiting after its own budget; it passes the time it has left so the run stops reading before that.
  const deadlineMs = Math.min(DEADLINE_MS, event && event.budgetMs > 0 ? event.budgetMs : DEADLINE_MS);
  const report = await runRollup({ db: getDb(), nowMs: Date.now(), mode, deadlineMs, exitOnFatal: true, triggeredBy: (event && event.triggeredBy) || 'schedule' });
  console.log('[article-rollup]', report.state, JSON.stringify({ mode: report.mode, counts: report.counts, progress: report.progress, reason: report.reason || report.partial_reason, shadow: report.shadow && report.shadow.mismatches, errors: report.errors, error: report.error }));
  return { statusCode: report.state === 'failed' ? 500 : 200, body: JSON.stringify({ state: report.state }) };
};

exports.runRollup = runRollup;
exports.buildRollup = buildRollup;
exports.shadowCompare = shadowCompare;
exports.estimateDocSize = estimateDocSize;
exports.cleanLineItem = cleanLineItem;
exports.sizeFor = sizeFor;
exports.effectiveDay = effectiveDay;
exports.ROLLUP_VERSION = ROLLUP_VERSION;
exports.COL = COL;
exports.pagedGet = pagedGet;
exports.pagedEach = pagedEach;
exports.DEADLINE_MS = DEADLINE_MS;
exports.STALE_RUNNING_MS = STALE_RUNNING_MS;
exports.PAGE_SIZE = PAGE_SIZE;
exports.READ_BUDGET = READ_BUDGET;
exports.BATCH_VALUES = BATCH_VALUES;
exports.countValues = countValues;
exports.MAX_AUTO_ATTEMPTS = MAX_AUTO_ATTEMPTS;
exports.CAPPED_GAP_MS = CAPPED_GAP_MS;

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
