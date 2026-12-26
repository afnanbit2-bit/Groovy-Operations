/* sx-sync — the Shopify live sync: the 15-minute run, the night job and the repair (docs/claude/shopify-live-sync.md).
 *
 * Every function takes env = { fs, sh, clock, cfg }: fs = store(db) below, sh = shopify() of shopify-gql.js,
 * clock = { now() seconds, sleep(seconds) }. So the tests run this very code against a fake shop and a made-up clock.
 *
 * Rules that must not break:
 *  - A save is one Firestore batch that also moves shopify_sync_meta/sync, and it only lands if `sync` was not saved by
 *    somebody else since it was read (lastUpdateTime). Two runs, a slow run or a killed run can never leave half a picture.
 *  - Stock is copied, never added up. An order picture replaces the old one.
 *  - Writes only the records listed in WRITES. None has a top-level field `year` (the article rollup queries that field here).
 */
"use strict";
const { shopify, httpPost } = require("./shopify-gql.js");
const { getDb, getShopifyToken } = require("./shopify-order-refresh.js");
const C = require("./sx-count.js");
const { DAY, OVERLAP, dayOf, dayStart, addDays, doy, text, pack, unpack } = C;

const SYNC = "shopify_sync_meta/sync", ERR = "shopify_sync_meta/sync_err", NIGHT = "shopify_sync_meta/night";
const STOCK = "shopify_article_summary/stock", PACE = "shopify_article_summary/pace";
const NAMES_ERR = "shopify_sync_meta/names_err"; // of the names job: err, err_at, try_at (last try), ok_at (last good end)
const DAILY = "shopify_article_daily";
const dayDoc = (d) => `${DAILY}/day_${d}`, closeDoc = (d) => `${DAILY}/close_${d}`;
const WRITES = [/^shopify_sync_meta\/(sync|sync_err|night)$/, /^shopify_article_summary\/(stock|pace|names|first)$/, /^shopify_article_daily\/((day|close)_\d{4}-\d\d-\d\d|(\d+|none)_\d{4})$/];

const BUDGET = 720; // seconds; Netlify stops a background function at 900
const BAD_TRIED = 20, BAD_MANY = 500; // orders that do not add up: ALL are remembered (`bad`), a run asks for 20 of them again; more than 500 are also said in sync_err
const FMT = 2; // format of the order text (sx-count.js, picture). A marker without it was made by older code: everything is read once more
const SEEN_KEPT = 300; // how many orders `seen` remembers
const LOOK_BACK = 50 * 3600; // the night reads all changes of 50 hours: a change that Shopify shows up to 26 h late is then always met by the next night
const FIRST_DAYS = 59; // without read_all_orders Shopify shows 60 days of orders

// ops: {p, set, merge} | {p, create} | {p, update, guard}
function store(db) {
  const secs = { read: 0, save: 0 };
  const timed = async (k, f) => { const t = Date.now(); try { return await f(); } finally { secs[k] += (Date.now() - t) / 1000; } };
  return {
    db, secs,
    get: (p) => timed("read", () => db.doc(p).get()),
    getAll: (ps) => (ps.length ? timed("read", () => db.getAll(...ps.map((p) => db.doc(p)))) : Promise.resolve([])),
    query: (q) => timed("read", () => q.get()),
    commit(ops) {
      const b = db.batch();
      for (const o of ops) {
        if (!WRITES.some((re) => re.test(o.p))) throw new Error("not a record of the live sync: " + o.p);
        const ref = db.doc(o.p);
        if (o.create) b.create(ref, o.create);
        else if (o.update) b.update(ref, o.update, { lastUpdateTime: o.guard });
        else b.set(ref, o.set, o.merge ? { merge: true } : {});
      }
      return timed("save", () => b.commit());
    },
  };
}

// ── order pictures waiting to be saved, per day record ──
class Days {
  constructor() { this.w = {}; }
  of(d) { return (this.w[d] = this.w[d] || { o: {}, r: {} }); }
  // false = the order does not add up and is not saved. `live` = today's record in memory, kept in step
  put(o, firstDay, live) {
    if (o.partial) return false;
    const p = C.picture(o);
    const add = (d, f, t) => { if (d < firstDay) return; this.of(d)[f][o.id] = t; if (live && live.d === d) live.doc[f][o.id] = t; };
    add(p.day, "o", p.text);
    for (const d in p.byDay) add(d, "r", JSON.stringify(p.byDay[d]));
    return true;
  }
  ops(T) {
    return Object.entries(this.w).map(([d, x]) => {
      const set = { u: T };
      for (const f of ["o", "r", "s"]) if (x[f] && Object.keys(x[f]).length) set[f] = x[f];
      if (x.x !== undefined) set.x = x.x;
      return { p: dayDoc(d), set, merge: true };
    });
  }
}
// orders just read, so the 10-minute overlap does not save them again. A full list only costs a second save
const trim = (seen, to) => {
  const l = Object.entries(seen).filter(([, u]) => u >= to - OVERLAP).sort((a, b) => b[1] - a[1]);
  return { seen: Object.fromEntries(l.slice(0, SEEN_KEPT)), seen_full: l.length > SEEN_KEPT };
};

// the orders that wait: { list for the marker, op that says so when they are many }. Never cut the list: the marker has passed these orders,
// so one that is not in it is lost. Not a throw either: that would stop the stock too, for as long as Shopify refuses
const waiting = (bad, sh, now) => ({
  list: [...bad],
  ops: bad.size > BAD_MANY ? [{ p: ERR, set: { err: `${bad.size} orders do not add up: all kept, asked again each run${sh.stats.edits_err ? ". Edits: " + sh.stats.edits_err : ""}`.slice(0, 200), err_at: now }, merge: true }] : [],
});

/* All sizes, with the holes explained: { got, bell, gone, gone1, note } or an error.
 * K = the last saved stock. Missing sizes are asked for by id. Still missing: up to 5% are kept once with the old number and
 * dropped the next time; over 5% the read is refused, until the same sizes are missing 4 runs in a row. */
async function readStock(sh, m, K, pageSize) {
  const { got, second } = await sh.allSizes(pageSize);
  got.delete(C.TIP);
  const note = [], gone1 = [];
  let gone = null;
  if (K) {
    const all = Object.keys(K), miss = all.filter((id) => !got.has(id));
    const again = await sh.sizes(miss), dead = [];
    again.forEach((s, i) => (s ? got.set(s.id, s) : dead.push(miss[i])));
    if (dead.length > all.length * 0.05) {
      const h = C.hash(dead.sort().join()), times = m.gone && m.gone.hash === h ? m.gone.times + 1 : 1;
      if (times < 4) return { refused: true, bell: second, gone: { hash: h, n: dead.length, times }, note: [`missing ${dead.length} sizes, try ${times}`] };
    }
    const was = new Set(m.gone1 || []);
    if (dead.length <= all.length * 0.05) for (const id of dead) if (!was.has(id)) { got.set(id, { id, available: K[id][0], committed: K[id][1] }); gone1.push(id); }
    if (gone1.length) note.push(`not found, kept: ${gone1.length} sizes`);
  }
  let none = 0;
  for (const [id, s] of got) if (s.available === null) { // not tracked: the old number stays, a new size stays out
    if (K && K[id]) { got.set(id, { id, available: K[id][0], committed: K[id][1] }); none++; } else got.delete(id);
  }
  if (none) note.push(`no number: ${none} sizes`);
  return { got, bell: second, gone, gone1, note };
}

// ── the 15-minute run ──
async function run(env) {
  try { return await body(env); }
  catch (e) {
    const err = String((e && e.message) || e).slice(0, 200);
    await env.fs.commit([{ p: ERR, set: { err, err_at: env.clock.now() }, merge: true }]); // its own record: never disturbs a healthy run
    return { error: err };
  }
}
async function body({ fs, sh, clock, cfg = {} }) {
  const t0 = clock.now(), end = t0 + BUDGET;
  // 1 the marker, and its version U
  const ms = await fs.get(SYNC);
  let U = ms.exists ? ms.updateTime : null;
  let m = ms.data();
  if (!m) {
    const first_day = cfg.firstDay || addDays(dayOf(t0), -FIRST_DAYS);
    m = { fmt: FMT, rev: 0, v: {}, ready: false, first_day, oc: dayStart(first_day), seen: {}, bad: [], day: null, cut: 0, stock_at: 0, orders_to: 0, pday: null };
  }
  // made by older code: read all orders again, as a repair does; days it has closed are balanced again too
  const move = m.fmt === FMT ? {} : { fmt: FMT, oc: dayStart(m.first_day), seen: {}, ...(m.pday ? { redo: dayStart(m.first_day), redo_to: null } : {}) };
  Object.assign(m, move);
  const save = async (ops, upd) => {
    const wait = waiting(bad, sh, clock.now());
    upd = Object.assign({}, move, upd, { bad: wait.list });
    const res = await fs.commit([...ops, ...wait.ops, U ? { p: SYNC, update: upd, guard: U } : { p: SYNC, create: Object.assign({}, m, upd) }]);
    U = res[res.length - 1].writeTime;
    Object.assign(m, upd);
  };

  // 2 stock first: every sale before T is then visible when the orders are read
  const T = clock.now();
  const ks = await fs.get(STOCK), K = ks.exists ? unpack(ks.data().z) : null;
  let stock;
  try { stock = await readStock(sh, m, K, cfg.stockPage); }
  catch (e) { stock = { refused: true, bell: !!m.bell, gone: m.gone || null, note: [String(e.message)] }; } // the orders are still saved; the stock age grows
  const Tend = clock.now(), got = stock.got, stockOk = !stock.refused;

  const today = dayOf(T);
  const doc = Object.assign({ o: {}, r: {}, s: {} }, (await fs.get(dayDoc(today))).data()), live = { d: today, doc };

  // 3 changed orders
  let days = new Days(), after = null, full = false, last = m.oc, pages = 0;
  const T0 = clock.now(), since = m.oc - OVERLAP, seenBefore = m.seen, seen = Object.assign({}, m.seen), bad = new Set(m.bad || []);
  // an order is late when the run before should have read it: its stamp is behind that run's reach and it was not seen.
  // Not counted after a repair (the marker went back) or when `seen` had no room for all
  const reach = m.oc === m.orders_to && !m.seen_full ? m.orders_to : 0;
  let late_n = 0, late_worst = 0, orders_seen = 0;
  const take = (o) => { if (days.put(o, m.first_day, live)) bad.delete(o.id); else bad.add(o.id); };
  for (const id of [...bad].slice(0, BAD_TRIED)) { const o = await sh.oneOrder(id); bad.delete(id); if (o) take(o); } // still bad = to the end of the list, so all get their turn
  for (;;) {
    const asked = clock.now(), p = await sh.ordersUpdated(since, after);
    pages++;
    for (const o of p.list) if (seenBefore[o.id] !== o.updated) {
      take(o); last = Math.max(last, o.updated); orders_seen++;
      if (o.updated < reach - 2) { late_n++; late_worst = Math.max(late_worst, reach - o.updated); }
      if (o.updated < asked) seen[o.id] = o.updated; else delete seen[o.id]; // read in the second it changed: it may change again in that second
    }
    full = !p.next;
    if (full || clock.now() > end) break;
    after = p.next;
    await save(days.ops(T), { rev: m.rev + 1, oc: last, orders_to: Math.max(m.orders_to, last), ...trim(seen, last) });
    days = new Days();
  }

  // 4 stock moves, the closing after midnight, OTHER so far, the stock record
  const to = full ? T0 : last;
  const upd = { rev: m.rev + 1, v: Object.assign({}, m.v), orders_to: to, oc: to, ...trim(seen, to), gone: stock.gone, note: stock.note.slice(0, 5), bell: stock.bell };
  if (full) upd.ready = true;
  const ops = [];
  let turned = false;
  if (stockOk) {
    const moves = {};
    if (K) {
      for (const [id, s] of got) { const b = K[id] ? K[id][0] : 0; if (b !== s.available) moves[id] = [b, s.available]; }
      for (const id in K) if (!got.has(id)) moves[id] = [K[id][0], null];
    }
    const day = m.day || today, open = days.of(day); // the day still open is always written, so the night job looks at it again
    if (Object.keys(moves).length) { const t = JSON.stringify([m.stock_at, moves]); open.s = { [T]: t }; if (day === today) doc.s[T] = t; }
    upd.day = day; upd.cut = m.day ? m.cut : T;
    if (today !== day) { // first good stock after midnight closes the day
      const j = {};
      for (const [id, s] of got) j[id] = s.available;
      ops.push({ p: closeDoc(day), set: { cut: T, from: upd.cut, prev: m.pday || null, late: Math.round((T - dayStart(addDays(day, 1))) / 360) / 10, z: pack(text(j)) } });
      upd.day = today; upd.cut = T; upd.pday = day; turned = true;
    }
    if (full) days.of(today).x = JSON.stringify(C.otherToday(doc, upd.cut, T));
    const net = C.dayNet(doc), j = {};
    for (const [id, s] of got) j[id] = net[id] ? [s.available, s.committed, net[id]] : [s.available, s.committed];
    const t = text(j);
    if (!K || text(K) !== t) { ops.push({ p: STOCK, set: { v: upd.rev, at: T, z: pack(t) } }); upd.v.stock = upd.rev; }
    upd.stock_at = T; upd.stock_end = Tend; upd.gone1 = stock.gone1;
  }

  // 5 one guarded save
  const all = [...days.ops(T), ...ops];
  await save(all, upd);
  return { T, Tend, T0, pages, stockOk, full, turned, writes: all.length + 1, secs: clock.now() - t0, note: stock.note, bad: bad.size, late_n, late_worst, orders_seen };
}

// ── the night job: called every hour at :50, works at the first call from 00:50 PKT on. A call that was skipped or failed is made good an hour later ──
async function night(env) {
  const t0 = env.clock.now();
  for (let attempt = 0; ; attempt++) {
    try { return await nightBody(env); }
    catch (e) { // 9, 5, 6 = a run saved in between: wait and start again from what is there now
      if (attempt >= 3 || env.clock.now() - t0 > BUDGET - 120 || ![5, 6, 9].includes(e.code)) throw e;
      await env.clock.sleep(60);
    }
  }
}
// order days the night jobs read again by themselves, for the nights from `from` to now (used by a repair)
function nightDays(from, to, first) {
  const s = new Set();
  for (let t = from; t <= to + DAY; t += DAY) for (const n of [8, 35]) s.add(addDays(dayOf(t), -n));
  return [...s].filter((d) => d >= first).sort();
}
// the latest 00:50 PKT
const dueAt = (now) => { const t = dayStart(dayOf(now)) + 50 * 60; return now < t ? t - DAY : t; };
async function nightBody({ fs, sh, clock, cfg = {} }) {
  const start = clock.now(), today = dayOf(start), col = fs.db.collection(DAILY);
  const ms = await fs.get(SYNC), m = ms.data();
  if (!m || !m.ready) return { skipped: "first fill not finished" };
  let U = ms.updateTime, rev = m.rev;
  const nm = Object.assign({ last: 0, bal: 0, gaps: [] }, (await fs.get(NIGHT)).data());
  if (nm.last >= dueAt(start)) return { skipped: "done", yearWrites: 0 };

  // 1 read again: orders 8 and 35 days old (or the days of a repair), a short day among the last two, and all changed in 50 h
  // a repair waits until the runs have read again up to now: balancing before that would keep the fault and call it done
  const redo = m.redo && m.oc >= start - 3600 ? m.redo : null;
  const redoDays = redo ? nightDays(redo, start, m.first_day).filter((d) => d > (m.redo_to || "")) : []; // redo_to = read and saved by an earlier try
  const again = new Set([addDays(today, -8), addDays(today, -35)]);
  const two = [addDays(today, -1), addDays(today, -2)].filter((d) => d >= m.first_day);
  const saved = await fs.getAll(two.map(dayDoc));
  for (let i = 0; i < two.length; i++) {
    const have = Object.keys((saved[i].data() || {}).o || {}).length;
    if (have < (await sh.ordersCount(dayStart(two[i]), dayStart(two[i]) + DAY))) again.add(two[i]);
  }
  let days = new Days(), reread = 0, at = start;
  const bad = new Set(m.bad || []), wasBad = new Set(bad);
  // orders the runs have missed: the stamp is out of the next run's reach and the saved picture has another one, or there is none.
  // The count goes out with each save, and a try that was cut off is added to, not forgotten
  const late = Object.assign({ n: 0, worst: 0, seen: 0 }, nm.late && nm.late.at > nm.last ? nm.late : {}, { at: start }), look = new Map(), met = new Set();
  const readAll = async (page) => {
    let after = null;
    do {
      const p = await page(after);
      for (const o of p.list) {
        const d = dayOf(o.made);
        look.delete(o.id);
        if (!days.put(o, m.first_day)) bad.add(o.id);
        else if (d >= m.first_day && o.updated < m.oc - OVERLAP && !wasBad.has(o.id)) look.set(o.id, [d, o.updated]);
        reread++; met.add(o.id);
      }
      after = p.next;
    } while (after);
  };
  const countLate = async () => {
    const ds = [...new Set([...look.values()].map((x) => x[0]))], docs = await fs.getAll(ds.map(dayDoc));
    for (const [id, [d, updated]] of look) {
      const t = ((docs[ds.indexOf(d)].data() || {}).o || {})[id];
      if (!t || JSON.parse(t)[1] !== updated) { late.n++; late.worst = Math.max(late.worst, m.oc - updated); }
    }
    look.clear();
    late.seen = Math.max(late.seen, met.size);
  };
  const readDay = (d) => readAll((a) => sh.ordersMade(dayStart(d), dayStart(d) + DAY, a));
  const saveRead = async (upd) => {
    await countLate();
    const wait = waiting(bad, sh, clock.now());
    const res = await fs.commit([...days.ops(start), ...wait.ops, { p: NIGHT, set: { late }, merge: true }, { p: SYNC, update: Object.assign({ rev: ++rev, bad: wait.list }, upd), guard: U }]);
    U = res[res.length - 1].writeTime; days = new Days(); at = clock.now();
  };
  for (const d of again) if (d >= m.first_day) await readDay(d);
  // a long repair is saved every 2 minutes, so a run in between or the 15-minute limit never sends it back to the start
  for (const d of redoDays) { if (!again.has(d)) await readDay(d); if (clock.now() - at > 120) await saveRead({ redo_to: d }); }
  await readAll((a) => sh.ordersUpdated(start - LOOK_BACK, a)); // last, so the newest picture wins
  if (reread) await saveRead({});

  // 2 day records changed since last night, and the year records they touch. Nothing is written that was not read
  const changed = (await fs.query(col.where("u", ">", nm.last - 300))).docs.filter((d) => d.id.startsWith("day_")).map((d) => ({ d: d.id.slice(4), doc: d.data() }));
  const closing = (d) => ({ d: d.id.slice(6), c: d.data(), z: unpack(d.data().z) });
  const closes = (await fs.query(col.where("cut", ">", redo ? Math.min(nm.bal, redo - 3 * DAY) : nm.bal).orderBy("cut"))).docs.map(closing);
  // days balanced by an earlier night, when a day record inside their window changed: balanced again, however old they are.
  // An order that became readable late, or an edit, explains stock moves of its own day only, and that day's record has it now.
  // Day d lies in the window of its own closing and of the one before (cut a few minutes after midnight); a day without a closing in that of the last one before it
  const gaps = new Set(nm.gaps);
  for (const { d: D, c } of closes) if (c.prev) for (let d = addDays(c.prev, 1); d < D; d = addDays(d, 1)) gaps.add(d);
  const closedBy = (d) => { while (gaps.has(d)) d = addDays(d, -1); return d; };
  const read = new Set(closes.map((x) => x.d)), oldDays = [...new Set(changed.flatMap((x) => [closedBy(x.d), closedBy(addDays(x.d, -1))]))].filter((d) => d >= m.first_day && d < today && !read.has(d));
  const oldCloses = (await fs.getAll(oldDays.map(closeDoc))).filter((d) => d.exists).map(closing);
  closes.push(...oldCloses);
  closes.sort((a, b) => a.c.cut - b.c.cut);
  const yy = [...new Set([today, addDays(today, -151), ...changed.map((x) => x.d), ...closes.map((x) => x.d)].map((d) => +d.slice(0, 4)))];
  const years = new Map((await fs.query(col.where("yr", "in", yy))).docs.map((d) => [d.id, unpack(d.data().z)]));
  const before = new Map([...years].map(([id, y]) => [id, text(y)]));

  // the product of each size: from its year record, else from Shopify. A size Shopify has deleted goes to `none`
  const product = new Map();
  for (const [id, y] of years) for (const v in y) product.set(v, id.slice(0, -5));
  product.set("none", "none");
  const cellsOf = changed.map(({ d, doc }) => ({ d, c: C.cells(doc) }));
  const fresh = [...new Set([...cellsOf.flatMap((x) => Object.keys(x.c)), ...closes.flatMap((x) => Object.keys(x.z))])].filter((v) => !product.has(v));
  if (fresh.length) {
    const K = unpack((await fs.get(STOCK)).data().z), found = await sh.sizes(fresh);
    fresh.forEach((v, i) => {
      if (!found[i] && v in K) throw new Error(`night: Shopify does not name the product of size ${v}`); // it is on sale: a bad answer, try again tomorrow
      product.set(v, found[i] ? found[i].p : "none");
    });
  }
  const row = (v, d) => { const id = product.get(v) + "_" + d.slice(0, 4), y = years.get(id) || years.set(id, {}).get(id); return (y[v] = y[v] || C.newRow()); };
  const clearDay = (d, fields) => { const i = doy(d); for (const [id, y] of years) if (id.endsWith("_" + d.slice(0, 4))) for (const v in y) for (const f of fields) if (y[v][f][i]) y[v][f][i] = 0; };

  // 3 the cells of each changed day, from zero: replaced, never added
  for (const { d, c } of cellsOf) {
    clearDay(d, C.COUNTS);
    for (const v in c) for (const f of C.COUNTS) if (c[v][f]) row(v, d)[f][doy(d)] = c[v][f];
  }

  // 4 balance: closing before + what orders explain + OTHER = closing. Everything goes by the time it happened, so doing it again
  // gives the same rows, unless an order explains more now. The closings and days not read yet are read at once
  const zOf = new Map(closes.map((x) => [x.d, x.z])), docOf = new Map(changed.map((x) => [x.d, x.doc]));
  const windowOf = ({ c }) => { const l = []; for (let d = dayOf(c.from); d <= dayOf(c.cut); d = addDays(d, 1)) l.push(d); return l; };
  const more = [...new Set(closes.map((x) => x.c.prev).filter((d) => d && !zOf.has(d)))], moreDays = [...new Set(closes.flatMap(windowOf).filter((d) => !docOf.has(d)))];
  const got = await fs.getAll([...more.map(closeDoc), ...moreDays.map(dayDoc)]);
  more.forEach((d, i) => { if (got[i].exists) zOf.set(d, unpack(got[i].data().z)); });
  moreDays.forEach((d, i) => docOf.set(d, got[more.length + i].data() || {}));
  const redone = new Set(redo ? [] : oldCloses.map((x) => x.d)), news = []; // news = rows of an earlier night that would change
  let bal = nm.bal, balanced = 0;
  for (const x of closes) {
    const { d: D, c, z: now } = x, i = doy(D), was = zOf.get(c.prev);
    bal = Math.max(bal, c.cut);
    for (const v in now) C.setClosing(row(v, D), i, now[v]);
    if (!was) continue;
    for (const v in was) if (!(v in now)) C.setClosing(row(v, D), i, 0); // the size was deleted
    const ev = {};
    for (const d of windowOf(x)) C.events(docOf.get(d), c.from, c.cut, ev);
    for (const v of new Set([...Object.keys(now), ...Object.keys(was)])) {
      const { o } = row(v, D), n = (now[v] || 0) - (was[v] || 0) - (ev[v] || 0);
      if (!redone.has(D)) o[i] = n; else if ((o[i] || 0) !== n) news.push([v, o, i, n]);
    }
    balanced++;
  }
  // Shopify takes a deleted size out of its orders, so an order read again no longer explains its moves: its old rows stay.
  // Asked now, after the orders were read: the saved stock may be older than the deletion
  const ids = [...new Set(news.map((x) => x[0]))], there = await sh.sizes(ids);
  for (const [v, o, i, n] of news) if (there[ids.indexOf(v)]) o[i] = n;
  const ops = [];
  for (const [id, y] of years) { const t = text(C.tidy(y)); if (t !== before.get(id) && t !== "{}") ops.push({ p: `${DAILY}/${id}`, set: { folded: start, yr: +id.slice(-4), z: pack(t) } }); }
  const yearWrites = ops.length;

  // 5 pace
  const gapList = [...gaps].sort(), pace = {};
  for (const y of years.values()) for (const v in y) if (!(v in pace)) pace[v] = C.paceOf((yr) => (years.get(product.get(v) + "_" + yr) || {})[v], today, gapList);
  const pt = text(pace), old = await fs.get(PACE), last = redo ? { redo: null, redo_to: null } : {};
  if (!old.exists || text(unpack(old.data().z)) !== pt) { ops.push({ p: PACE, set: { v: rev + 1, made: start, K: C.STORE_RETURN_RATE, z: pack(pt) } }); last.v = Object.assign({}, m.v, { pace: rev + 1 }); }
  ops.push({ p: NIGHT, set: { last: start, bal, gaps: gapList, late } });

  // 6 save in parts under 3 MB. The marker's news (pace, end of the repair) goes out with the LAST part only
  let part = [], size = 0;
  const flush = async (upd) => { const res = await fs.commit([...part, { p: SYNC, update: Object.assign({ rev: ++rev }, upd), guard: U }]); U = res[res.length - 1].writeTime; part = []; size = 0; };
  for (const o of ops) {
    const b = o.set.z ? o.set.z.length : 200;
    if (part.length && (size + b > (cfg.partBytes || 3e6) || part.length >= 180)) await flush();
    part.push(o); size += b;
  }
  await flush(last);
  return { reread, changed: changed.length, yearWrites, balanced, again: oldCloses.length, late, secs: clock.now() - start };
}

/* The one repair: the counting went wrong at X (seconds). The next run reads every order touched since X - 3 days, and the next
 * night job reads the order days the old night jobs wrote and balances those days again. Safe to call twice. */
async function repair({ fs }, X) {
  const ms = await fs.get(SYNC), m = ms.data();
  if (!m) throw new Error("nothing to repair: the live sync has not run yet");
  X = Math.max(Math.min(X, m.redo || X), dayStart(m.first_day));
  await fs.commit([{ p: SYNC, update: { rev: m.rev + 1, oc: Math.min(m.oc, X - 3 * DAY), seen: {}, redo: X, redo_to: null }, guard: ms.updateTime }]);
  return { redo: X };
}

// ── the real shop, database and clock ──
const clock = { now: () => Math.floor(Date.now() / 1000), sleep: (s) => new Promise((r) => setTimeout(r, s * 1000)) };
const login = async () => httpPost({ store: process.env.SHOPIFY_STORE_DOMAIN, token: await getShopifyToken() });
// later = ask for the token at the first question only: most calls of the night job find it done and ask Shopify nothing
async function connect(later) {
  let to = later ? null : await login();
  const post = async (q, v) => { to = to || await login(); return to(q, v); };
  return { fs: store(getDb()), clock, cfg: {}, sh: shopify({ post, clock }) };
}
// runs one job for a scheduled function. It never throws: Netlify would start the job again, and the next run repairs by itself.
// Two log lines, counts and seconds only: a start without an end = Netlify stopped it. Gives back what the job gave, or undefined
async function live(name, job, errDoc = ERR) {
  const t = clock.now(), r2 = (x) => Math.round(x * 100) / 100;
  console.log(`[${name}] start`);
  try {
    const env = await connect(job === night), out = await job(env), { calls, points, waits } = env.sh.stats, { read, save } = env.fs.secs;
    console.log(`[${name}] end`, JSON.stringify(Object.assign({ secs: clock.now() - t, calls, points, waits, fs_secs: { read: r2(read), save: r2(save) } }, out)));
    return out;
  }
  catch (e) {
    const err = `${name}: ${String((e && e.message) || e)}`.slice(0, 200);
    console.error(err);
    try { await getDb().doc(errDoc).set({ err, err_at: clock.now() }, { merge: true }); } catch (x) { console.error(`[${name}] could not save the error:`, x.message); }
  }
}

/* The names job (sx-catalog.js) after the night job, whose answer is r. Once after each night. When it failed or was stopped, the
 * hourly calls that find the night done try only the names again, never two within 50 minutes. Not due = 2 reads, nothing else. */
async function namesAfter(r, job) {
  if (r && r.skipped && r.skipped !== "done") return;
  try {
    const db = getDb(), ref = db.doc(NAMES_ERR), s = await ref.get(), was = s.data() || {}, now = clock.now();
    if (!r || r.skipped) {
      const last = ((await db.doc(NIGHT).get()).data() || {}).last || 0;
      if ((was.ok_at || 0) >= Math.max(last, dueAt(now)) || now - (was.try_at || 0) < 3000) return;
    }
    if (s.exists) await ref.update({ try_at: now }, { lastUpdateTime: s.updateTime }); else await ref.create({ try_at: now }); // two calls at once: one gets it
    const out = await live("shopify-sync names", job, NAMES_ERR);
    if (out && !out.skipped) await ref.set({ ok_at: clock.now() }, { merge: true });
  } catch (e) { console.error("[shopify-sync names] not started or not marked:", String((e && e.message) || e).slice(0, 200)); }
}

module.exports = { run, night, namesAfter, repair, nightDays, store, connect, live, SYNC, ERR, NIGHT, STOCK, PACE, DAILY, WRITES, FMT };
