/* Stock page (hidden, owners only). It reads the records of the Shopify live sync (docs/claude/shopify-live-sync.md) and writes nothing.
 *
 * - No sign-in here: the page uses the sign-in the main app left on this device. No sign-in, not an owner, "Remember me" off, or the
 *   fingerprint lock on = no rows.
 * - The saved list (title, size, available, time) may be drawn before Firebase answers, only when sxSavedOk() says yes. Else it is deleted.
 * - The small script in index.html runs first: who is signed in here (sxGate) and the first read, with the key Firebase kept on this device.
 *   The rows are drawn only after Firestore itself accepted that key and the key names the same person, an owner (sxKeyOk). The account is
 *   checked at the same moment (`refused`) and once more by Firebase (fb.js, loaded after the rows); if one of them refuses, everything goes.
 * - This is a screen gate, not a lock: the database rules let every staff login read these records.
 * - Text goes on the page with textContent only.
 * - A change to index.html, app.js or fb.js needs a new BUILD here and in stock/sw.js; tests/stock-page.test.js says which one.
 * The functions named sx* are pure and also load in node (sxGate, sxKept, sxKeyOk: in index.html). */
'use strict';
const SX_BUILD = 'a88a24c207ba';
const SX_LIST_AGE = 12 * 3600, SX_NAMES_AGE = 24 * 3600;

function sxSavedOk(list, user, env, now) {
  if (!list || !Array.isArray(list.rows) || sxGate(user, env) !== 'ok' || !sxKept(user, env) || list.uid !== user.uid) return false;
  const age = now - list.at;
  return age > -300 && age < SX_LIST_AGE;
}

// ── when to ask again ── one small read of `sync`, only while the tab is visible
// The job runs every 900 s. st = {stock_at, rev, tries, day, spare, asked, was, late, n}: tries = asked since the next run was due, without newer stock.
// spare = extra questions left today (PKT). With them the page asks every 60 to 90 s, so also a run that saves late is seen at once. Without
// them it asks twice at each time a run is due: enough after any number of skipped runs, and 40 screens stay under 6,000 reads a day.
// late = how much later than usual the stock really came in each of the last 3 runs (the smallest of `was`): the next question waits that much
// longer. One late run changes nothing. Every 4th run (n) is asked for at the usual time too, to notice that the runs are on time again.
const SX_DUE = 945, SX_SPARE = 20;
const sxDue = (st) => st.stock_at + SX_DUE + st.late;
const sxPhase = (due, now) => (((now - due) % 900) + 900) % 900; // seconds since a run was due
function sxCameLate(st, at, now) { // seconds later than usual; it came between the last question and this one
  const age = now - at, gap = now - st.asked;
  return age <= 92 ? 0 : gap <= 100 ? Math.min(600, Math.max(0, age - gap / 3 - 45)) : st.late; // 92 = the usual question; a long gap says nothing
}
function sxPollNext(st, sync, now) {
  const at = +sync.stock_at || 0, newer = !st || at > st.stock_at, day = Math.floor((now + 18000) / 86400);
  let spare = st && st.day === day ? st.spare : SX_SPARE;
  const was = !st ? [0, 0, 0] : newer ? [...st.was.slice(1), sxCameLate(st, at, now)] : st.was, n = st ? st.n + (newer ? 1 : 0) : 0;
  const next = { stock_at: at, rev: sync.rev, tries: newer ? 0 : st.tries + 1, day, spare, asked: now, was, late: Math.min(...was), n };
  if (newer && now >= sxDue(next)) next.tries = 1;
  if (!newer && spare > 0 && now >= sxDue(next) && sxPhase(sxDue(next), now) >= 120) next.spare--;
  return next;
}
function sxPollDelay(st, now, rnd) { // seconds
  const due = sxDue(st), usual = st.stock_at + SX_DUE, p = sxPhase(due, now);
  const wait = now < due ? Math.min(SX_DUE, (st.late && st.n % 4 === 0 && now < usual ? usual : due) - now) : st.tries === 0 ? 0 : st.spare > 0 || p < 60 ? 60 : 900 - p;
  return wait + rnd * 30;
}
// night, sync_err and names_err (3 reads): at the start, then once an hour while something is not green
const sxSideDue = (last, now, color) => !last || (color !== 'green' && now - last >= 3600);

// ── health ──
// now = seconds. Records: null = there is no such record, undefined = it could not be read. names = {err, err_at} (optional).
// Answer: {color: green | amber | red | grey, reasons: [text]}. grey = cannot see.
function sxHealth(sync, sync_err, night, now, names) {
  if (!sync || !(sync.stock_at > 0) || !(sync.orders_to > 0) || !(now > 0)) {
    if (sync && sync.ready === false) return { color: 'amber', reasons: ['The first fill is not finished.'] };
    return { color: 'grey', reasons: ['Cannot see how the sync is doing.'] };
  }
  const red = [], amber = [], grey = [];
  const min = (s) => Math.floor((now - s) / 60), much = (m) => (m < 120 ? `${m} minutes` : m < 2880 ? `${Math.floor(m / 60)} hours` : `${Math.floor(m / 1440)} days`);
  for (const [what, at] of [['Stock', sync.stock_at], ['Orders', sync.orders_to]]) {
    if (at > now + 300) amber.push(`${what}: the saved time is in the future. The age is not known.`);
    else if (now - at > 45 * 60) red.push(`${what} is ${much(min(at))} old. Check Shopify before you decide.`);
    else if (now - at > 20 * 60) amber.push(`${what} is ${min(at)} minutes old.`);
  }
  if (sync.ready === false) amber.push('The first fill is not finished.');
  if (sync_err === undefined) grey.push('Cannot see the last error.');
  else if (sync_err && sync_err.err_at > sync.stock_at) amber.push(`The last run had an error: ${sync_err.err}`);
  if (sync.gone) amber.push(`${sync.gone.n} sizes are missing in Shopify's answer. The old stock is kept.`);
  if (sync.bell) amber.push('Shopify has a second stock location. It is not counted.');
  if (sync.bad && sync.bad.length) amber.push(`${sync.bad.length} orders do not add up yet.`);
  if (sync.redo) amber.push('A repair is running.');
  if (night === undefined) grey.push('Cannot see the night job.');
  else if (sync.ready) {
    const due = Math.floor((now - 71400) / 86400) * 86400 + 71400; // the last 00:50 PKT = 19:50 UTC
    if (now - due > 3600 ? !night || !(night.last >= due) : night && night.last < due - 86400) amber.push('The night job did not run. The daily pace is old.');
    const from = new Date((now - 7 * 86400) * 1000).toISOString().slice(0, 10), gaps = ((night && night.gaps) || []).filter((d) => d >= from);
    if (gaps.length) amber.push(`No closing stock for ${gaps.join(', ')}.`);
  }
  if (names && names.err && now - names.err_at < 27 * 3600) amber.push('The names could not be renewed.');
  if (red.length) return { color: 'red', reasons: [...red, ...amber, ...grey] };
  if (amber.length) return { color: 'amber', reasons: [...amber, ...grey] };
  return grey.length ? { color: 'grey', reasons: grey } : { color: 'green', reasons: ['The sync is fine.'] };
}

// ── the list ──
// Only sizes in `stock` are shown. A size without a name is shown with its number, never hidden:
// it is newer than the last night's names, or its product is not active (the names hold active products only).
function sxRows(stock, names, first, pace) {
  const out = [], top = new Map(first.map((f, i) => [f[0], i]));
  for (const id of names ? Object.keys(stock) : first.map((f) => f[0])) { // without the names: only the first ones, the rest is on the way
    const s = stock[id]; if (!s) continue;
    const n = names && names[id], rank = top.get(id), f = n || rank == null ? null : first[rank], p = pace && pace[id];
    const title = n ? n[0] : f ? f[1] : 'New size, or not on sale', size = n ? n[1] : f ? f[2] : id, sku = (n && n[2]) || '';
    out.push({ id, title: String(title), size: String(size), sku: String(sku), named: !!(n || f), av: s[0], held: s[1] || 0, sold: s[2] || 0, p, rank: rank == null ? 1e9 : rank, key: '' });
  }
  return out;
}
const sxKey = (r) => r.key || (r.key = `${r.title} ${r.size} ${r.sku} ${r.id}`.toLowerCase()); // the text a search looks in; made when first needed, so the first rows do not wait for it
// How fast a size sells: always a range, never one number (docs/claude/shopify-live-sync.md). [pieces kept in the window, at least, %]: how far
// the pace of ONE size can be off because of returns, 9 times in 10 (nights 1 Apr to 15 Jul 2026; 95% on later nights). A change in demand is not in it.
const SX_BAND = [[40, 11], [16, 13], [8, 18]];
function sxBand(pace, days) { // pace x100 and its in-stock days -> [low, high] x100, or null = too few pieces to say
  const b = SX_BAND.find(([n]) => pace * days >= n * 100);
  return b ? [Math.floor((pace * (100 - b[1])) / 100), Math.ceil((pace * (100 + b[1])) / 100)] : null;
}
// p = a line of the pace record; p[5] = day of the first sale. '' = nothing to show: no pace yet, or no sale. Rounded outwards, so the range stays true
function sxSells(p) {
  if (!p || !p[5]) return '';
  const b = sxBand(p[2] || 0, p[3] || 0);
  return b ? `sells ${(Math.floor(b[0] / 10) / 10).toFixed(1)} to ${(Math.ceil(b[1] / 10) / 10).toFixed(1)} a day` : 'too few sales to say';
}
const sxPace = (r) => (r.p ? r.p[2] || 0 : 0);
// 'low' and 'fast' want rows that are in the order of the names already: equal ones stay in that order, and only numbers are compared
function sxSort(rows, how) {
  const by = how === 'low' ? (a, b) => (b.named - a.named) || (a.av - b.av) || (sxPace(b) - sxPace(a))
    : how === 'name' ? (a, b) => (b.named - a.named) || (sxKey(a) < sxKey(b) ? -1 : a.key > b.key ? 1 : 0)
      : !rows.some((r) => r.p) ? (a, b) => (a.rank - b.rank) || (b.named - a.named) // the pace is still on its way: the first 200 have their rank
        : (a, b) => (a.rank - b.rank) || (sxPace(b) - sxPace(a));
  return rows.slice().sort(by);
}
// new stock for the same sizes goes into the rows that are there. false = other sizes, the rows must be made new
function sxRenew(rows, stock) {
  if (!rows.length || Object.keys(stock).length !== rows.length || rows.some((r) => !stock[r.id])) return false;
  for (const r of rows) { const s = stock[r.id]; r.av = s[0]; r.held = s[1] || 0; r.sold = s[2] || 0; }
  return true;
}
// somebody reads in the middle of the list: the sizes drawn there (ids) stay in their places, the others follow in the new order
function sxHold(rows, ids) {
  const at = new Map(ids.map((id) => [id, null]));
  for (const r of rows) if (at.has(r.id)) at.set(r.id, r);
  return [...at.values()].filter(Boolean).concat(rows.filter((r) => !at.has(r.id)));
}
const sxSaveRows = (fast) => fast.slice(0, 100).map((r) => [r.title, r.size, r.av]); // the saved list, from the order 'fast': title, size, available, nothing else
function sxFind(rows, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? rows.filter((r) => words.every((w) => sxKey(r).includes(w))) : rows;
}

if (typeof module !== 'undefined') module.exports = { SX_BUILD, sxSavedOk, sxPollNext, sxPollDelay, sxSideDue, sxHealth, sxRows, sxSort, sxRenew, sxHold, sxFind, sxBand, sxSells, sxSaveRows };

if (typeof document !== 'undefined') (() => {
  if (!sxBoot) { location.replace('/stock/'); return; } // the worker's scope is /stock/
  const $ = (id) => document.getElementById(id), list = $('list'), STEP = 20; // rows drawn at a time: one screen
  const t = window.SX = { build: SX_BUILD, times: {} }; // the page's own seconds, also in the footer
  let off = 0, me = null, fb = null, auth = null, db = null, timer = 0, busy = false, touched = false, closed = false;
  let have = { sync: null, stock: null, names: null, first: null, pace: null, night: undefined, err: undefined, nerr: null }, poll = null;
  let all = [], orders = {}, from = {}, view = [], shown = STEP, held = false, prep = 0, sort = 'fast', saved = null, stockAt = 0, trouble = '';
  const now = () => Math.floor(Date.now() / 1000 + off);
  const mark = (k) => requestAnimationFrame(() => { if (!t.times[k]) { t.times[k] = Math.round(performance.now()); foot(); } });

  // ── this device ── own database `stock-page`: {list, names}
  async function kv(mode, f) {
    const d = await sxDb('stock-page', 'kv', true);
    try { return await new Promise((ok, no) => { const x = d.transaction('kv', mode), r = f(x.objectStore('kv')); x.oncomplete = () => ok(r.result); x.onabort = x.onerror = () => no(x.error); }); }
    finally { d.close(); }
  }
  const getSaved = (k) => kv('readonly', (s) => s.get(k)).catch(() => null);
  const setSaved = (k, v) => kv('readwrite', (s) => s.put(v, k)).catch(() => {});
  const dropSaved = () => kv('readwrite', (s) => s.clear()).catch(() => {});

  // ── what is on the screen ──
  const timeText = (() => { let f; return (s) => (f = f || new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })).format(new Date(s * 1000)); })();
  function ageText(s) { const m = Math.floor((now() - s) / 60); return m < -5 ? 'age not known' : m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.floor(m / 60)} h ${m % 60} min ago` : `${Math.floor(m / 1440)} days ago`; }
  function top() {
    if (closed) return;
    $('age').textContent = stockAt ? `${saved ? 'Saved list. ' : ''}Stock as of ${timeText(stockAt)} (${ageText(stockAt)}).${trouble ? ' ' + trouble : saved ? ' Getting new numbers…' : ''}` : trouble || 'Getting the stock…';
    if (have.sync) {
      const h = sxHealth(have.sync, have.err, have.night, now(), have.nerr);
      $('health').hidden = false; $('health').className = h.color;
      $('health').textContent = h.color === 'green' ? h.reasons[0] : `${{ red: 'Old numbers', amber: 'Take care', grey: 'Not sure' }[h.color]}: ${h.reasons.join(' ')}`;
    }
  }
  function foot() {
    const s = (k) => (t.times[k] ? (t.times[k] / 1000).toFixed(2) + ' s' : '–');
    $('foot').textContent = `Build ${SX_BUILD}. Saved list ${s('saved')}, new numbers ${s('fresh')}, all sizes ${s('all')}.`;
  }
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function makeRow() {
    const b = el('button', 'row'), a = el('span'); b.type = 'button'; b.setAttribute('aria-expanded', 'false');
    b.p = [el('span', 't'), el('span', 's'), el('b'), el('i')];
    a.append(b.p[0], b.p[1]); b.append(a, b.p[2], b.p[3]);
    return b;
  }
  function fold(b) { if (b.more) { b.more.remove(); b.more = null; b.setAttribute('aria-expanded', 'false'); } }
  function moreText(r) {
    const sells = sxSells(r.p);
    return `SKU ${r.sku || 'not given'}. Held for orders: ${r.held}.${/^sells/.test(sells) ? ` This size ${sells}, after returns.` : sells ? ' Too few sales to say how fast it sells.' : ''}`;
  }
  const nodes = [];
  // `all` in the order of each button: made once, then a tap only looks it up. from = the records that `all` was made with
  const order = (how) => orders[how] || (orders[how] = sxSort(how === 'name' || (how === 'fast' && !have.pace) ? all : order('name'), how));
  function prepare() { // the orders nobody has asked for yet, one at a time, while nothing else happens
    clearTimeout(prep);
    prep = setTimeout(() => { const how = ['name', 'low', 'fast'].find((h) => !orders[h]); if (how && all.length && !saved) { order(how); prepare(); } }, 200);
  }
  const reading = () => scrollY > 0 || nodes.some((b) => b.more);
  function draw() {
    const n = Math.min(shown, view.length);
    while (nodes.length > n) { const b = nodes.pop(); fold(b); b.remove(); }
    const add = document.createDocumentFragment();
    for (let i = 0; i < n; i++) {
      const r = view[i]; let b = nodes[i];
      if (!b) { b = makeRow(); nodes.push(b); add.append(b); }
      if (b.r && b.r.id !== r.id) fold(b);
      const v = [r.title, [r.size, sxSells(r.p), r.sku].filter(Boolean).join(' · '), r.av, r.sold == null ? '' : r.sold];
      v.forEach((x, k) => { x = String(x); if (b.p[k].textContent !== x) b.p[k].textContent = x; });
      b.p[2].className = r.av <= 0 ? 'zero' : '';
      b.r = r; if (b.more) b.more.textContent = moreText(r);
    }
    if (add.childNodes.length) list.append(add);
    const q = $('q').value.trim(), whole = !saved && have.names, total = have.n || 0;
    $('count').textContent = saved ? `First ${view.length} sizes of the saved list` : whole ? (q ? `${view.length} of ${total} sizes` : `${total} sizes`) : `First ${view.length} of ${total} sizes. Still loading the rest…`;
    if (q && !whole) say('Still loading all sizes. The search is not complete yet.');
    else if (q && !view.length) say('No size found.');
    else if (!view.length && whole) say('The stock record is empty.');
    else say('');
  }
  function refresh(hold) {
    view = sxFind(saved ? all : order(sort), $('q').value); held = !!hold;
    if (hold) {
      view = sxHold(view, nodes.map((b) => b.r.id));
      let i = 0; for (const b of nodes.splice(0)) if (view[i] && view[i].id === b.r.id) { nodes.push(b); i++; } else { fold(b); b.remove(); } // a size that is gone takes its own row away
    }
    draw();
  }
  function again() { shown = STEP; if (scrollY > 0) scrollTo(0, 0); refresh(); } // another search or order: from the top
  function say(text, act) { // act: 'open' = link to the app, 'again' = button
    const m = $('msg'); m.textContent = text; m.hidden = !text;
    if (act === 'open') { const a = el('a', '', 'Open Groovy Ops'); a.href = '/'; m.append(' ', a); }
    if (act === 'again') { const b = el('button', '', 'Try again'); b.id = 'again'; b.type = 'button'; b.onclick = () => location.reload(); m.append(b); }
  }
  function hideRows() {
    all = []; orders = {}; from = {}; view = []; saved = null; held = false; stockAt = 0; clearTimeout(prep);
    while (nodes.length) nodes.pop();
    list.textContent = ''; $('tools').hidden = true; $('health').hidden = true; $('q').value = '';
  }
  const WHY = { signin: 'Sign in in Groovy Ops first, then open this page again.', owner: 'This page is for the owners only.', lock: 'The fingerprint lock is on for this device, so this page stays closed. Use Groovy Ops.' };
  function shut(why) { // nothing of the stock stays on the screen or on the device
    if (closed) return;
    closed = true; clearTimeout(timer); me = null;
    hideRows(); have = { sync: null }; copy = coming = null; dropSaved();
    $('age').textContent = 'Closed.'; say(WHY[why], 'open');
  }
  // me = null while the page starts: not known yet who it is, so nothing is shut. The start looks at the gate itself
  const allowed = () => { if (closed || !me) return false; const g = sxGate(me, sxEnv()); if (g !== 'ok') shut(g); return g === 'ok'; };

  // ── reading ──
  const slow = (p, s) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('no answer')), s * 1000))]);
  // records by path: through the kept key until Firebase has answered, then through Firebase
  let ask = null, wantFb = null;
  const fbWanted = new Promise((ok) => { wantFb = ok; }); // fb.js (40 KB) would take the line from the first rows
  const viaFirebase = (paths) => Promise.all(paths.map(async (p) => { const d = await fb.getDoc(fb.doc(db, p)); return d.exists() ? d.data() : null; }));
  const recs = (paths) => slow(ask(paths), ask === viaFirebase ? 12 : 8);
  const rec = async (path) => (await recs([path]))[0];
  const bytes = (z) => (z.toUint8Array ? z.toUint8Array() : z);
  const unpack = async (z) => new Response(new Blob([bytes(z)]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
  const SUM = 'shopify_article_summary/', META = 'shopify_sync_meta/';
  let stockV = -1, paceV = -1, sideAt = 0;

  function build() {
    const hold = !saved && reading(), { stock, names, pace } = have;
    if (from.names === names && (from.stock === stock || sxRenew(all, stock))) {
      if (from.stock !== stock) orders.low = null;
      if (from.pace !== pace) { for (const r of all) r.p = pace[r.id]; orders.low = orders.fast = null; }
    } else { all = sxRows(stock, names, have.first || [], pace); orders = {}; }
    from = { stock, names, pace }; saved = null; stockAt = have.sync.stock_at; $('tools').hidden = false; refresh(hold); top(); prepare();
  }
  async function openStock(st, fi) {
    if (!st) return false;
    const [s, f] = await Promise.all([unpack(st.z), fi ? unpack(fi.z) : have.first]);
    stockV = st.v; have.stock = s; have.n = Object.keys(s).length; have.first = f;
    return true;
  }
  // names: the saved copy is good for 24 h, unless a size came up that had no name-check yet
  let copy = null, coming = null; // the saved names, and names already asked for
  const copyOk = () => copy && me && copy.uid === me.uid && now() - copy.at < SX_NAMES_AGE && now() >= copy.at - 300;
  const askNames = () => { if (!copyOk()) { coming = rec(SUM + 'names'); coming.catch(() => {}); } };
  async function readNames() {
    const ids = Object.keys(have.stock);
    if (!have.names && copyOk()) { try { have.names = await unpack(copy.z); have.miss = new Set(copy.miss); } catch (e) { have.names = null; } }
    if (have.names && ids.every((id) => have.names[id] || have.miss.has(id))) return;
    const c = coming; coming = null;
    const n = await (c || rec(SUM + 'names'));
    const v = n ? await unpack(n.z) : {};
    if (closed) return;
    have.names = v; have.miss = new Set(ids.filter((id) => !v[id]));
    if (n && sxKept(me, sxEnv())) setSaved('names', { uid: me.uid, at: now(), z: bytes(n.z), miss: [...have.miss] });
  }
  async function readPace() { const p = await rec(SUM + 'pace'); if (p) { have.pace = await unpack(p.z); paceV = p.v; } }
  function keep() {
    if (!allowed() || !sxKept(me, sxEnv())) return;
    setSaved('list', { uid: me.uid, at: now(), off, stock_at: have.sync.stock_at, rows: sxSaveRows(order('fast')) });
  }
  function failed(e) {
    if (closed) return;
    if (e && e.code === 'permission-denied') { hideRows(); dropSaved(); trouble = ''; closed = true; clearTimeout(timer); $('age').textContent = 'Closed.'; say('The database did not allow this account to read the stock.', 'open'); return; }
    trouble = navigator.onLine === false ? 'No network.' : 'No answer from the database. Trying again.'; top();
    if (!view.length) say('Cannot get the stock now. Check the network.', 'again');
    if (poll) poll.tries++;
  }
  async function update() { // the first read and every later one
    if (busy || !allowed()) return;
    busy = true; clearTimeout(timer);
    const who = me.uid, mine = () => allowed() && me.uid === who;
    try {
      const firstTime = !have.stock;
      const [sync, st, fi] = await (firstTime && ask !== viaFirebase ? slow(sxBoot.first, 8) : recs(firstTime ? SX_FIRST : [META + 'sync']));
      if (!mine()) return;
      const ok = !firstTime || (await openStock(st, fi));
      if (!sync || !ok) { trouble = ''; hideRows(); $('age').textContent = 'No stock yet.'; say('The Shopify sync has not saved any stock yet.', 'again'); return; }
      if (!firstTime && sync.v && sync.v.stock > stockV && !(await openStock(await rec(SUM + 'stock')))) return;
      if (!mine()) return;
      have.sync = sync; trouble = ''; poll = sxPollNext(poll, sync, now());
      if (!have.names && have.first) { build(); mark('fresh'); } // 200 names are enough for the first rows
      await readNames(); if (!mine()) return;
      build(); mark('fresh'); mark('all'); keep(); wantFb();
      register();
      if (!have.pace || (sync.v && sync.v.pace > paceV)) { await readPace(); if (!mine()) return; build(); keep(); }
      if (sxSideDue(sideAt, now(), sxHealth(sync, have.err, have.night, now(), have.nerr).color)) { const got = await recs([META + 'night', META + 'sync_err', META + 'names_err']).catch(() => null); if (got) sideAt = now(); [have.night, have.err, have.nerr] = got || []; if (!mine()) return; top(); }
    } catch (e) { if (ask === viaFirebase) failed(e); } // the kept key did not work: Firebase comes next
    finally { busy = false; plan(); }
  }
  function plan() {
    clearTimeout(timer);
    if (closed || document.hidden || !me || ask !== viaFirebase) return;
    timer = setTimeout(update, (poll ? sxPollDelay(poll, now(), Math.random()) : 15 + Math.random() * 15) * 1000);
  }

  // ── the page's own files ── /stock/sw.js keeps them on the device
  let registered = false;
  function register() {
    if (registered || !('serviceWorker' in navigator)) return;
    registered = true;
    setTimeout(() => navigator.serviceWorker.register('/stock/sw.js', { scope: '/stock/', updateViaCache: 'none' }).then((r) => { if (r.waiting) r.waiting.postMessage('take over'); }).catch(() => {}), 2000);
  }
  // look for a new build at once; when it is whole on the device: one more load, only if nobody has touched the page
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller && /\/stock\/sw\.js$/.test(navigator.serviceWorker.controller.scriptURL)) {
    navigator.serviceWorker.getRegistration('/stock/').then((r) => {
      r.addEventListener('updatefound', () => { const w = r.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && !touched && !closed) location.reload(); }); });
      return r.update();
    }).catch(() => {});
  }

  // ── taps ──
  addEventListener('pointerdown', () => { touched = true; }, { capture: true, passive: true });
  $('q').addEventListener('input', () => { touched = true; $('clear').hidden = !$('q').value; again(); });
  $('clear').onclick = () => { $('q').value = ''; $('clear').hidden = true; again(); $('q').focus(); };
  document.querySelector('.sort').onclick = (e) => {
    const b = e.target.closest('button'); if (!b || saved) return;
    sort = b.dataset.sort; for (const x of b.parentNode.children) x.setAttribute('aria-pressed', String(x === b));
    again();
  };
  list.onclick = (e) => {
    const b = e.target.closest('.row'); if (!b || saved) return;
    if (b.more) return fold(b);
    b.more = el('div', 'more', moreText(b.r)); b.after(b.more); b.setAttribute('aria-expanded', 'true');
  };
  addEventListener('scroll', () => { if (held && !reading()) refresh(); }, { passive: true }); // back at the top: now the new order
  const more = new IntersectionObserver((x) => { if (x[x.length - 1].isIntersecting && shown < view.length) { shown += STEP; draw(); more.unobserve($('end')); more.observe($('end')); } }, { rootMargin: '600px' }); // observe again = asks again, for a screen that is still not full
  more.observe($('end'));

  // ── coming back, going away, changes made in another tab ──
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return clearTimeout(timer);
    if (closed) return location.reload(); // perhaps signed in meanwhile
    if (!allowed()) return;
    top(); if (poll && now() >= poll.stock_at + SX_DUE && !busy) update(); else plan();
  });
  addEventListener('storage', allowed);
  addEventListener('pagehide', () => { hideRows(); }); // the Back button must not bring rows back after a sign-out
  addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
  setInterval(() => { if (!document.hidden) top(); }, 15000);

  // ── start ──
  fetch('/version.json', { cache: 'no-store' }).then((r) => { const d = Date.parse(r.headers.get('date')); if (d) { off = d / 1000 - Date.now() / 1000; if (Math.abs(off) < 3) off = 0; top(); } }).catch(() => {}); // a wrong phone clock must not change the age
  foot();
  setTimeout(() => { if (!stockAt && !closed && !trouble) $('age').textContent = 'This is slower than usual. Still waiting for an answer…'; }, 2500);
  (async () => {
    const names = getSaved('names'), [user, l] = await Promise.all([sxBoot.user, getSaved('list')]);
    if (user === null) return shut('signin');
    if (user) { const g = sxGate(user, sxEnv()); if (g !== 'ok') return shut(g); }
    if (user && sxKept(user, sxEnv())) me = user; // before the first row: from here on a sign-out or a lock in another tab shuts the page
    if (l && user && sxSavedOk(l, user, sxEnv(), Math.floor(Date.now() / 1000 + (l.off || 0)))) {
      if (!off) off = l.off || 0;
      saved = l; stockAt = l.stock_at;
      all = l.rows.map((r, i) => ({ id: 's' + i, title: r[0], size: r[1], av: r[2], sku: '', sold: null, p: null, key: `${r[0]} ${r[1]}`.toLowerCase() }));
      $('tools').hidden = false; refresh(); top(); mark('saved');
    } else if (l) setSaved('list', null);
    if (typeof DecompressionStream === 'undefined') { trouble = 'This phone cannot unpack the list.'; top(); say('This phone cannot unpack the list. Update the browser, then open the page again.'); return; }
    copy = await names; // up to 80 KB: the saved list does not wait for it
    if (closed) return;
    let early = null;
    setTimeout(wantFb, 3000); // the kept key gives no answer: do not wait longer for Firebase
    sxBoot.reader.then((r) => {
      if (!r || ask || closed) return wantFb();
      ask = r.ask; sxBoot.head.then(askNames);
      r.refused.then((no) => { if (no) { shut('signin'); wantFb(); } }); // Firebase then takes the sign-in off this device
      early = update().finally(wantFb);
    });
    await fbWanted;
    await new Promise((ok, no) => { const s = el('script'); s.src = '/stock/fb.js?v=c4d5e4761aeb'; s.onload = ok; s.onerror = () => no(new Error('fb.js')); document.head.append(s); });
    fb = window.SXFB;
    const app = fb.initializeApp(SX_FIREBASE);
    auth = fb.initializeAuth(app, { persistence: [fb.indexedDBLocalPersistence, fb.browserLocalPersistence, fb.browserSessionPersistence] }); // the same places, in the same order, as getAuth() in the app
    db = fb.getFirestore(app);
    fb.onAuthStateChanged(auth, (u) => {
      if (closed) return;
      if (!u) return shut('signin');
      if (me && me.uid !== u.uid) return shut('signin');
      me = { uid: u.uid, email: u.email };
      if (!allowed()) return;
      if (!busy) ask = viaFirebase;
      Promise.resolve(busy && early).then(() => { ask = viaFirebase; if (have.sync && have.names) plan(); else update(); });
    });
  })().catch(failed);
})();
