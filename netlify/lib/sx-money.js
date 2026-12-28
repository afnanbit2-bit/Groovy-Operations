/* sx-money — money and the weekly close, worked out from the saved records of the Shopify live sync. Pure, and NOT switched in:
 * no function and not sx-sync.js loads this file (docs/claude/shopify-live-sync.md).
 *
 * Order line, format 2: [variant, qty, price, refunds, paid, adds]; paid = price of one piece after all discounts. A line of
 * format 1 has no paid: its pieces are counted as `unknown` and go into no sum. Never 0, never the price before discount.
 * Left out of all money: cancelled orders (flag 1), replacement parcels (flag 2; the sale is already in the original order), lines whose
 * size was deleted. The original order of an exchange (flag 16) is a normal paid order and counts.
 * Returned = every piece taken off an order (returned, cancelled, not put back), at the price paid. Money given back without a
 * piece is not in the records and so not in here. Money is in rupees, rounded to the paisa at every step.
 */
"use strict";
const { PKT, DAY, dayOf, dayNo, dayStart, addDays, unpack, events } = require("./sx-count.js");

const r2 = (n) => Math.round(n * 100) / 100;
const paidOf = (l) => l[4];
const counted = (flags) => !(flags & 3);
const linesOf = (order) => (counted(order[2]) ? order[3].filter((l) => l[0]) : []);
const bump = (cell, k, n) => { cell[k] = r2((cell[k] || 0) + n); };

/* One day record -> { variant: {gross, discount, returned, net, pieces sold, unknown pieces} } of the orders MADE that day,
 * with all their returns so far, whenever those came. */
function moneyOfDay(doc) {
  const out = {};
  for (const t of Object.values(doc.o || {})) for (const l of linesOf(JSON.parse(t))) {
    const [v, q, price, refunds] = l, paid = paidOf(l);
    const x = out[v] || (out[v] = { gross: 0, discount: 0, returned: 0, net: 0, pieces: 0, unknown: 0 });
    if (typeof paid !== "number") { x.unknown += q; continue; }
    const back = refunds.reduce((s, r) => s + r[1], 0);
    bump(x, "gross", q * price);
    bump(x, "discount", q * price - q * paid);
    bump(x, "returned", back * paid);
    bump(x, "net", q * paid - back * paid);
    x.pieces += q;
  }
  return out;
}

// orders made that day, each in one group. A replacement parcel is no new order; the original order of an exchange is one
function ordersOfDay(doc) {
  const n = { fresh: 0, replacements: 0, cancelled: 0 };
  for (const t of Object.values(doc.o || {})) { const flags = JSON.parse(t)[2]; n[flags & 1 ? "cancelled" : flags & 2 ? "replacements" : "fresh"]++; }
  return n;
}

/* What came back ON day d, of orders of any day -> { variant: {returned, pieces, unknown pieces} }. docs = { day: day record }.
 * The price is in the record of the ORDER's day: when that is not in docs, the pieces are unknown. */
function returnsOfDay(d, docs) {
  const out = {}, of = (v) => out[v] || (out[v] = { returned: 0, pieces: 0, unknown: 0 });
  for (const [id, t] of Object.entries((docs[d] && docs[d].r) || {})) {
    const entries = JSON.parse(t), made = docs[entries[0][4]], saved = made && made.o && made.o[id];
    if (!saved) { for (const [v, q, ty] of entries) if (v && ty !== "A") of(v).unknown += q; continue; } // A = a piece added by an edit
    const order = JSON.parse(saved);
    for (const l of linesOf(order)) for (const [, q, at] of l[3]) if (dayOf(at) === d) {
      if (typeof paidOf(l) !== "number") { of(l[0]).unknown += q; continue; }
      bump(of(l[0]), "returned", q * paidOf(l));
      of(l[0]).pieces += q;
    }
  }
  return out;
}

// lists of cells added together, per size or per key(size): an article, the whole store
function addUp(list, key = (v) => v) {
  const out = {};
  for (const cells of list) for (const v in cells) { const x = out[key(v)] || (out[key(v)] = {}); for (const k in cells[v]) bump(x, k, cells[v][k]); }
  return out;
}

// the week of a moment: Sunday 00:00 to Saturday 24:00 PKT
function weekOf(t) {
  const n = dayNo(t), sunday = n - ((n + 4) % 7), from = sunday * DAY - PKT; // day 0 was a Thursday
  return { from, to: from + 7 * DAY, days: Array.from({ length: 7 }, (_, i) => dayOf(from + i * DAY)) };
}

/* days = 7 x {d, doc}, Sunday to Saturday, doc null = record missing; closeStart, closeEnd = the close_ records of the Saturday
 * before and of this Saturday; others = { day: day record }: older days price the returns of older orders, and the day after the
 * week explains the minutes between midnight and the closing.
 * -> money  per size {gross, discount, returned, net, pieces, unknown, back, back_unknown}: sales on the order's day, returns on the
 *           day they came back. null when a day record is missing
 *    total  the same for the store
 *    stock  per size {start, end, moves the orders explain, other}, between the times stock_from and stock_to. null = unknown */
function week(days, closeStart = null, closeEnd = null, others = {}) {
  const w = weekOf(days.length ? dayStart(days[0].d) : 0);
  if (days.map((x) => x.d).join() !== w.days.join()) throw new Error("week: needs the 7 days Sunday to Saturday");
  const docs = Object.assign({}, others), missing = [];
  for (const { d, doc } of days) { docs[d] = doc; if (!doc) missing.push(d); }

  let money = null, total = null;
  if (!missing.length) {
    const zero = { gross: 0, discount: 0, returned: 0, net: 0, pieces: 0, unknown: 0, back: 0, back_unknown: 0 };
    const sold = days.map(({ doc }) => moneyOfDay(doc)), back = days.map(({ d }) => returnsOfDay(d, docs));
    for (const c of sold) for (const x of Object.values(c)) { x.returned = 0; x.net = r2(x.gross - x.discount); }
    const came = back.map((c) => Object.fromEntries(Object.entries(c).map(([v, x]) => [v, { returned: x.returned, net: -x.returned, back: x.pieces, back_unknown: x.unknown }])));
    money = addUp([...sold, ...came]);
    for (const v in money) money[v] = Object.assign({}, zero, money[v]);
    total = Object.assign({}, zero, addUp([money], () => "all").all);
  }

  // a closing counts only when it was read on the day right after its midnight: later it holds the sales of other days
  const stockOf = (c, midnight) => c && dayOf(c.cut) === dayOf(midnight) ? unpack(c.z) : null; // no closing = unknown
  const a = stockOf(closeStart, w.from), b = stockOf(closeEnd, w.to), stock = {};
  let ev = a && b ? {} : null;
  if (ev) for (let d = dayOf(closeStart.cut); ev && d <= dayOf(closeEnd.cut); d = addDays(d, 1)) ev = docs[d] ? events(docs[d], closeStart.cut, closeEnd.cut, ev) : null;
  for (const v of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) { // a size in only one of two good closings was new or deleted: 0
    const start = a && (a[v] || 0), end = b && (b[v] || 0), moves = ev && (ev[v] || 0);
    stock[v] = { start, end, moves, other: ev && end - start - moves };
  }
  return { from: w.from, to: w.to, missing, money, total, stock, stock_from: a && closeStart.cut, stock_to: b && closeEnd.cut };
}

module.exports = { moneyOfDay, ordersOfDay, returnsOfDay, addUp, weekOf, week };
