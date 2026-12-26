/* sx-count — the counting rules of the Shopify live sync. Pure: no clock, no network, no database.
 * Records and words: docs/claude/shopify-live-sync.md. Times are seconds, days are PKT days (YYYY-MM-DD).
 */
"use strict";
const zlib = require("zlib");

const PKT = 5 * 3600, DAY = 86400;
const TIP = "43783950991596"; // "Tip/Gratuity" is a tracked item with about -11,000 pieces: left out everywhere
const OVERLAP = 600; // the order read goes back 10 minutes
// Share of sold pieces that come back, whole store. Kept on 26 Dec 2026 after a test on order days 25 Feb to 14 Jul 2026
// (sync-plan/gap-results/returns/report2.md): it MISSES the 3% mark. 30-day store total on 34 nights, 1 Apr to 18 Nov: 2.3% too low to 6.3% too high.
const STORE_RETURN_RATE = 0.134;
// How far the pace of ONE size can be off because of returns, in %: [pieces kept in the window, at least, %]. Holds 9 times in 10.
// Made from nights 1 Apr to 15 Jul 2026, looked at on 19 Aug to 18 Nov 2026 (95% inside). Same report.
const PACE_BAND = [[40, 11], [16, 13], [8, 18]];
const PACE_FLOOR = 7; // fewer in-stock days than this = "too few days"
// share of returns normally in by that age of the order, in days
const RETURN_AGE = [[5, 0], [10, 0.08], [14, 0.33], [16, 0.86], [21, 0.89], [28, 0.97], [35, 1]];

// ── days ──
const dayOf = (t) => new Date((t + PKT) * 1000).toISOString().slice(0, 10);
const dayNo = (t) => Math.floor((t + PKT) / DAY);
const dayStart = (d) => Date.parse(d + "T00:00:00Z") / 1000 - PKT;
const addDays = (d, n) => dayOf(dayStart(d) + n * DAY + 1);
const doy = (d) => Math.round((Date.parse(d) - Date.parse(d.slice(0, 4) + "-01-01")) / 864e5); // 0 = 1 January

// ── packed lists: JSON with sorted keys, gzip. Same numbers = same text ──
const text = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).sort((a, b) => (a[0] < b[0] ? -1 : 1))));
const pack = (t) => zlib.gzipSync(t);
const unpack = (z) => JSON.parse(zlib.gunzipSync(z));
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h; };

// ── one order -> its picture ──
// text  [made, updated, flags, [[variant, qty, price, [[type, qty, at]], paid, [[pieces, at]]]]]
//       flags 1 cancelled, 2 replacement parcel, 4 draft order, 8 edited, 16 original order of an exchange; paid = price after discounts; last list = pieces an edit added later
//       a line of 4 parts is the first format: pieces as always, paid unknown (never 0, never the price)
// byDay { day it happened: [[variant, qty, type, at, order day]] }
//       type R return, C cancel, N not put back, U unknown, A added by an edit
const TYPE = { RETURN: "R", CANCEL: "C", NO_RESTOCK: "N" };
function picture(o) {
  const day = dayOf(o.made), lines = [], byDay = {};
  for (const l of o.lines) {
    if (l.v === TIP) continue;
    const refunds = l.refunds.map(([ty, q, at]) => [TYPE[ty] || "U", q, at]);
    const adds = l.adds || [];
    lines.push([l.v, l.q, l.price, refunds, l.paid, adds]);
    for (const [ty, q, at] of [...refunds, ...adds.map(([q, at]) => ["A", q, at])]) (byDay[dayOf(at)] = byDay[dayOf(at)] || []).push([l.v, q, ty, at, day]);
  }
  return { day, text: JSON.stringify([o.made, o.updated, o.flags, lines]), byDay };
}

const linesOf = (doc) => Object.values(doc.o || {}).map((t) => JSON.parse(t));
const refundsOf = (doc) => Object.values(doc.r || {}).flatMap((t) => JSON.parse(t));

// pieces sold and kept, per size, of the orders made on one day
function dayNet(doc) {
  const n = {};
  for (const [, , , lines] of linesOf(doc)) for (const [v, q, , rf] of lines) if (v) n[v] = (n[v] || 0) + q - rf.reduce((s, x) => s + x[1], 0);
  return n;
}
// what orders explain of the stock moves after `from`, up to and including `to`: -sold -added by an edit +cancelled +returned
// a piece added by an edit left the stock at the edit (type A), not when the order was made
function events(doc, from, to, ev = {}) {
  for (const [made, , , lines] of linesOf(doc)) if (made > from && made <= to) for (const [v, q, , , , adds = []] of lines) if (v) ev[v] = (ev[v] || 0) - q + adds.reduce((s, x) => s + x[0], 0);
  for (const [v, q, ty, t] of refundsOf(doc)) if (v && t > from && t <= to && "CRA".includes(ty)) ev[v] = (ev[v] || 0) + (ty === "A" ? -q : q);
  return ev;
}
// one day record, from zero -> { variant: {s sold, c cancelled, r returned, n not put back, b came back that day} }
function cells(doc) {
  const c = {}, of = (v) => c[v || "none"] || (c[v || "none"] = { s: 0, c: 0, r: 0, n: 0, b: 0 });
  for (const [, , , lines] of linesOf(doc)) for (const [v, q, , rf] of lines) {
    const x = of(v);
    x.s += q;
    for (const [ty, k] of rf) x[ty === "C" ? "c" : ty === "R" ? "r" : "n"] += k;
  }
  for (const [v, q, ty] of refundsOf(doc)) if (ty === "R") of(v).b += q;
  return c;
}
// OTHER so far today: the saved moves since the cut, minus what orders explain
function otherToday(doc, cut, T) {
  const x = {};
  for (const k in doc.s || {}) if (+k > cut) { const mv = JSON.parse(doc.s[k])[1]; for (const v in mv) x[v] = (x[v] || 0) + mv[v][1] - mv[v][0]; } // null = size gone = 0
  const ev = events(doc, cut, T);
  for (const v in ev) x[v] = (x[v] || 0) - ev[v];
  for (const v in x) if (!x[v]) delete x[v];
  return x;
}

// ── year records: { variant: {s,c,r,n,b,o,k: list by day of the year} } ──
const COUNTS = ["s", "c", "r", "n", "b"];
const newRow = () => ({ s: [], c: [], r: [], n: [], b: [], o: [], k: [] });
// closing k is saved only when it differs from the last one saved
function setClosing(row, i, n) {
  let l = i - 1;
  while (l >= 0 && (row.k[l] === undefined || row.k[l] === null)) l--;
  row.k[i] = l >= 0 && row.k[l] === n ? null : n;
}
// the full list back: empty = same as before, a day in `gaps` (no closing that day) = unknown
function closings(k, gaps, year) {
  const out = [], g = new Set(gaps.filter((d) => d.startsWith(year)).map(doy));
  let last = null;
  for (let i = 0; i < 366; i++) { if (k[i] !== null && k[i] !== undefined) last = k[i]; out.push(g.has(i) ? null : last); }
  return out;
}
// no holes and no empty tail, so a product without news keeps the same text
function tidy(year) {
  for (const v in year) for (const f in year[v]) {
    const a = year[v][f], e = f === "k" ? null : 0;
    for (let i = 0; i < a.length; i++) if (a[i] === undefined || a[i] === null) a[i] = e;
    while (a.length && a[a.length - 1] === e) a.pop();
  }
  return year;
}

// ── pace ──
function returnedByAge(age) {
  if (age <= RETURN_AGE[0][0]) return 0;
  for (let i = 1; i < RETURN_AGE.length; i++) if (age <= RETURN_AGE[i][0]) {
    const [x0, y0] = RETURN_AGE[i - 1], [x1, y1] = RETURN_AGE[i];
    return y0 + ((y1 - y0) * (age - x0)) / (x1 - x0);
  }
  return 1;
}
// what will stay sold of a young day, when `seen` is net of the returns so far
// from day 35 it is the real count; never under 0 and never more than `seen`, so never more than sold
const netOf = (seen, k, age) => (Math.max(0, seen) * (1 - k)) / (1 - k * returnedByAge(age));

/* row(year) -> that size's year row or undefined. Works back 150 days by DATE, so 1 January is a day like any other.
 * -> [net 7, net 30, pace x100, in-stock days found, return rate x1000, first sale, last sale, days in stock without a sale, too few days] */
function paceOf(row, today, gaps, K = STORE_RETURN_RATE) {
  const years = {};
  let found = 0, sum = 0, n7 = 0, n30 = 0, first = null, last = null, dry = 0;
  for (let age = 1; age <= 150; age++) {
    const d = addDays(today, -age), y = d.slice(0, 4), i = doy(d);
    if (!(y in years)) { const c = row(y); years[y] = c ? { c, k: closings(c.k, gaps, y) } : null; }
    if (!years[y]) continue;
    const { c, k } = years[y], s = c.s[i] || 0;
    const net = netOf(s - (c.c[i] || 0) - (c.r[i] || 0) - (c.n[i] || 0), K, age);
    if (age <= 7) n7 += net;
    if (age <= 30) n30 += net;
    if (s) { first = dayNo(dayStart(d) + 1); if (last === null) last = first; } else if (last === null && k[i] > 0) dry++;
    if (found < 30) { sum += net; if (k[i] === null ? s > 0 : k[i] > 0) found++; } // in stock = closed above 0; sales of every day count
  }
  return [Math.round(n7 * 10) / 10, Math.round(n30 * 10) / 10, found ? Math.round((sum / found) * 100) : 0, found, Math.round(K * 1000), first, last, dry, found < PACE_FLOOR ? 1 : 0];
}

// pace x100 and its in-stock days -> [low, high] x100, or null = too few pieces to say
function paceBand(pace, days) {
  const b = PACE_BAND.find(([n]) => pace * days >= n * 100);
  return b ? [Math.floor((pace * (100 - b[1])) / 100), Math.ceil((pace * (100 + b[1])) / 100)] : null;
}

module.exports = {
  PKT, DAY, TIP, OVERLAP, STORE_RETURN_RATE, COUNTS,
  dayOf, dayNo, dayStart, addDays, doy, text, pack, unpack, hash,
  picture, dayNet, events, cells, otherToday, newRow, setClosing, closings, tidy, returnedByAge, netOf, paceOf, paceBand,
};
