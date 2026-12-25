/* Stock page (hidden, owners only). It reads the records of the Shopify live sync (docs/claude/shopify-live-sync.md) and writes nothing.
 *
 * - No sign-in here: the page uses the sign-in the main app left on this device. No sign-in, not an owner, "Remember me" off, or the
 *   fingerprint lock on = no rows.
 * - The saved list (title, size, available, time) may be drawn before Firebase answers, only when sxSavedOk() says yes. Else it is deleted.
 * - The first read does not wait for Firebase either: it uses the key Firebase kept on this device. The rows are drawn only after Firestore
 *   itself accepted that key and the key names the same person, an owner (sxKeyOk). Firebase checks the person again right after; if it
 *   refuses, everything goes.
 * - This is a screen gate, not a lock: the database rules let every staff login read these records.
 * - Text goes on the page with textContent only.
 * - A change to index.html, app.js or fb.js needs a new BUILD here and in stock/sw.js; tests/stock-page.test.js says which one.
 * The functions named sx* are pure and also load in node. */
'use strict';
const SX_BUILD = '47316db6c56f';
const SX_OWNERS = ['afnan@groovy.op', 'ammar@groovy.op'];
const SX_FIREBASE = { apiKey: 'AIzaSyAcIrudpSPLbZMmoWMyTM1l8Z7GnxwelFw', authDomain: 'groovy-gatepass.firebaseapp.com', projectId: 'groovy-gatepass', appId: '1:986200726255:web:3a263cea3e7456d73c591a' }; // as index.html
const SX_LIST_AGE = 12 * 3600, SX_NAMES_AGE = 24 * 3600;

// ── who may see it ──
// user = {uid, email}; env = texts from this device: {lock: groovy-applock, keep: groovy-keep-signed-in, remembered: groovy_remembered_user, tab: sessionStorage u}
function sxGate(user, env) {
  if (!user || !user.uid) return 'signin';
  const email = String(user.email || '').toLowerCase();
  if (!SX_OWNERS.includes(email)) return 'owner';
  if (env.lock) { try { if (JSON.parse(env.lock)[user.uid]) return 'lock'; } catch (e) { return 'lock'; } }
  return sxKept(user, env) || env.tab === email.split('@')[0] ? 'ok' : 'signin'; // the app's own rule: _authRestoreDecision in js/auth.js
}
function sxKept(user, env) { return env.keep === '1' || (env.keep == null && env.remembered === String(user.email || '').toLowerCase().split('@')[0]); }
function sxSavedOk(list, user, env, now) {
  if (!list || !Array.isArray(list.rows) || sxGate(user, env) !== 'ok' || !sxKept(user, env) || list.uid !== user.uid) return false;
  const age = now - list.at;
  return age > -300 && age < SX_LIST_AGE;
}

// key = the sign-in key (a JWT) that Firestore has just accepted, so what it says is true
function sxKeyOk(key, user) {
  try {
    const p = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return p.sub === user.uid && SX_OWNERS.includes(String(p.email).toLowerCase()) && String(p.email).toLowerCase() === String(user.email).toLowerCase();
  } catch (e) { return false; }
}
// one value of Firestore's REST answer
function sxValue(v) {
  if ('mapValue' in v) return sxFields(v.mapValue.fields);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(sxValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('nullValue' in v) return null;
  if ('bytesValue' in v) return Uint8Array.from(atob(v.bytesValue), (c) => c.charCodeAt(0));
  return Object.values(v)[0];
}
function sxFields(f) { const o = {}; for (const k in f || {}) o[k] = sxValue(f[k]); return o; }

// ── when to ask again ── one small read of `sync`, only while the tab is visible
// st = {stock_at, rev, tries}: tries = asked since the next run was due, without newer stock
function sxPollNext(st, sync, now) {
  const at = +sync.stock_at || 0, newer = !st || at > st.stock_at;
  return { stock_at: at, rev: sync.rev, tries: newer ? (now >= at + 945 ? 1 : 0) : st.tries + 1 };
}
function sxPollDelay(st, now, rnd) { // seconds
  const wait = st.tries === 0 ? Math.min(945, Math.max(0, st.stock_at + 945 - now)) : st.tries <= 10 ? 60 : 300;
  return wait + rnd * 30;
}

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
  const out = [], rank = new Map(first.map((f, i) => [f[0], i])), short = new Map(first.map((f) => [f[0], f]));
  for (const id in stock) {
    const s = stock[id], n = names && names[id], f = short.get(id), p = pace && pace[id];
    if (!names && !f) continue; // names are on the way
    const title = n ? n[0] : f ? f[1] : 'New size, or not on sale', size = n ? n[1] : f ? f[2] : id, sku = (n && n[2]) || '';
    out.push({ id, title: String(title), size: String(size), sku: String(sku), named: !!(n || f), av: s[0], held: s[1] || 0, sold: s[2] || 0, p, rank: rank.has(id) ? rank.get(id) : 1e9, key: `${title} ${size} ${sku} ${id}`.toLowerCase() });
  }
  return out;
}
const sxPace = (r) => (r.p ? r.p[2] || 0 : 0);
const sxByName = (a, b) => (b.named - a.named) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
function sxSort(rows, how) {
  const by = how === 'low' ? (a, b) => (b.named - a.named) || (a.av - b.av) || (sxPace(b) - sxPace(a)) || sxByName(a, b)
    : how === 'name' ? sxByName
      : (a, b) => (a.rank - b.rank) || (sxPace(b) - sxPace(a)) || sxByName(a, b);
  return rows.slice().sort(by);
}
function sxFind(rows, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? rows.filter((r) => words.every((w) => r.key.includes(w))) : rows;
}

if (typeof module !== 'undefined') module.exports = { SX_BUILD, sxGate, sxKept, sxSavedOk, sxKeyOk, sxFields, sxPollNext, sxPollDelay, sxHealth, sxRows, sxSort, sxFind };

if (typeof document !== 'undefined') (() => {
  if (location.pathname === '/stock') { location.replace('/stock/'); return; } // the worker's scope is /stock/
  const $ = (id) => document.getElementById(id), list = $('list'), STEP = 40;
  const read = (s, k) => { try { return s.getItem(k); } catch (e) { return null; } };
  const env = () => ({ lock: read(localStorage, 'groovy-applock'), keep: read(localStorage, 'groovy-keep-signed-in'), remembered: read(localStorage, 'groovy_remembered_user'), tab: read(sessionStorage, 'u') });
  const t = window.SX = { build: SX_BUILD, times: {} }; // the page's own seconds, also in the footer
  let off = 0, me = null, fb = null, auth = null, db = null, timer = 0, busy = false, touched = false, closed = false;
  let early = null, have = { sync: null, stock: null, names: null, first: null, pace: null, night: undefined, err: undefined, nerr: null }, poll = null;
  let all = [], view = [], shown = STEP, sort = 'fast', saved = null, stockAt = 0, trouble = '';
  const now = () => Math.floor(Date.now() / 1000 + off);
  const mark = (k) => requestAnimationFrame(() => { if (!t.times[k]) { t.times[k] = Math.round(performance.now()); foot(); } });

  // ── this device ── own database `stock-page`: {list, names}
  const idb = (name, store, make) => new Promise((ok, no) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { if (make) r.result.createObjectStore(store); else r.transaction.abort(); }; // never make somebody else's database
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked'));
  });
  async function kv(mode, f) {
    const d = await idb('stock-page', 'kv', true);
    try { return await new Promise((ok, no) => { const x = d.transaction('kv', mode), r = f(x.objectStore('kv')); x.oncomplete = () => ok(r.result); x.onabort = x.onerror = () => no(x.error); }); }
    finally { d.close(); }
  }
  const getSaved = (k) => kv('readonly', (s) => s.get(k)).catch(() => null);
  const setSaved = (k, v) => kv('readwrite', (s) => s.put(v, k)).catch(() => {});
  const dropSaved = () => kv('readwrite', (s) => s.clear()).catch(() => {});
  // The user Firebase kept, as Firebase 10.12.2 leaves it (seen in a real browser: localStorage after the sign-in, IndexedDB after the
  // next open, sessionStorage without "Remember me"). null = nobody, undefined = could not look.
  async function keptUser() {
    const key = `firebase:authUser:${SX_FIREBASE.apiKey}:[DEFAULT]`;
    const pick = (u) => (u && u.uid ? { uid: u.uid, email: u.email, keys: u.stsTokenManager || {} } : null);
    let inDb = null;
    try {
      const d = await idb('firebaseLocalStorageDb');
      try { inDb = await new Promise((ok, no) => { const r = d.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage').get(key); r.onsuccess = () => ok(r.result && r.result.value); r.onerror = () => no(r.error); }); }
      finally { d.close(); }
    } catch (e) { if (!e || e.name !== 'AbortError') inDb = undefined; }
    for (const u of [() => inDb, () => JSON.parse(read(localStorage, key)), () => JSON.parse(read(sessionStorage, key))]) { try { const p = pick(u()); if (p) return p; } catch (e) { return undefined; } }
    return inDb === undefined ? undefined : null;
  }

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
    b.p = [el('span', 't'), el('span', 's'), el('b'), el('i'), el('i')];
    a.append(b.p[0], b.p[1]); b.append(a, b.p[2], b.p[3], b.p[4]);
    return b;
  }
  function fold(b) { if (b.more) { b.more.remove(); b.more = null; b.setAttribute('aria-expanded', 'false'); } }
  const moreText = (r) => `SKU ${r.sku || 'not given'}. Held for orders: ${r.held}.${r.p ? ` Sold in 7 days: ${r.p[0]}, in 30 days: ${r.p[1]}.` : ''}`;
  const nodes = [];
  function draw() {
    const n = Math.min(shown, view.length);
    while (nodes.length > n) { const b = nodes.pop(); fold(b); b.remove(); }
    const add = document.createDocumentFragment();
    for (let i = 0; i < n; i++) {
      const r = view[i]; let b = nodes[i];
      if (!b) { b = makeRow(); nodes.push(b); add.append(b); }
      if (b.r && b.r.id !== r.id) fold(b);
      const v = [r.title, r.sku ? `${r.size} · ${r.sku}` : r.size, r.av, r.sold == null ? '' : r.sold, r.p ? (sxPace(r) / 100).toFixed(1) : ''];
      v.forEach((x, k) => { x = String(x); if (b.p[k].textContent !== x) b.p[k].textContent = x; });
      b.p[2].className = r.av <= 0 ? 'zero' : '';
      b.r = r; if (b.more) b.more.textContent = moreText(r);
    }
    if (add.childNodes.length) list.append(add);
    const q = $('q').value.trim(), whole = !saved && have.names, total = have.stock ? Object.keys(have.stock).length : 0;
    $('count').textContent = saved ? `First ${view.length} sizes of the saved list` : whole ? (q ? `${view.length} of ${total} sizes` : `${total} sizes`) : `First ${view.length} of ${total} sizes. Still loading the rest…`;
    if (q && !whole) say('Still loading all sizes. The search is not complete yet.');
    else if (q && !view.length) say('No size found.');
    else if (!view.length && whole) say('The stock record is empty.');
    else say('');
  }
  function refresh() { view = sxFind(all, $('q').value); draw(); }
  function say(text, act) { // act: 'open' = link to the app, 'again' = button
    const m = $('msg'); m.textContent = text; m.hidden = !text;
    if (act === 'open') { const a = el('a', '', 'Open Groovy Ops'); a.href = '/'; m.append(' ', a); }
    if (act === 'again') { const b = el('button', '', 'Try again'); b.id = 'again'; b.type = 'button'; b.onclick = () => location.reload(); m.append(b); }
  }
  function hideRows() {
    all = []; view = []; saved = null; stockAt = 0;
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
  const allowed = () => { if (closed) return false; const g = sxGate(me, env()); if (g !== 'ok') shut(g); return g === 'ok'; };

  // ── reading ──
  const slow = (p, s) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('no answer')), s * 1000))]);
  // records by path: through the kept key until Firebase has answered, then through Firebase
  let ask = null;
  const viaFirebase = (paths, head) => { const all = Promise.all(paths.map(async (p) => { const d = await fb.getDoc(fb.doc(db, p)); return d.exists() ? d.data() : null; })); if (head) head(); return all; };
  async function viaKey(user) {
    const post = async (url, headers, body, head) => { const r = await fetch(url, { method: 'POST', headers, body }); if (r.ok && head) head(); if (!r.ok) throw new Error('refused ' + r.status); return r.json(); };
    const k = user.keys;
    let key = k.accessToken;
    if (!(k.expirationTime > Date.now() + 60000)) key = (await post(`https://securetoken.googleapis.com/v1/token?key=${SX_FIREBASE.apiKey}`, { 'Content-Type': 'application/x-www-form-urlencoded' }, new URLSearchParams({ grant_type: 'refresh_token', refresh_token: k.refreshToken }))).id_token;
    const base = `projects/${SX_FIREBASE.projectId}/databases/(default)/documents`;
    return async (paths, head) => {
      const got = await post(`https://firestore.googleapis.com/v1/${base}:batchGet`, { Authorization: 'Bearer ' + key }, JSON.stringify({ documents: paths.map((p) => `${base}/${p}`) }), head);
      if (!sxKeyOk(key, user)) throw new Error('not the same person');
      const by = {}; for (const x of got) if (x.found) by[x.found.name] = sxFields(x.found.fields);
      return paths.map((p) => by[`${base}/${p}`] || null);
    };
  }
  const recs = (paths, head) => slow(ask(paths, head), ask === viaFirebase ? 12 : 8); // head = called when the answer begins to arrive
  const rec = async (path) => (await recs([path]))[0];
  const bytes = (z) => (z.toUint8Array ? z.toUint8Array() : z);
  const unpack = async (z) => new Response(new Blob([bytes(z)]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
  const SUM = 'shopify_article_summary/', META = 'shopify_sync_meta/';
  let stockV = -1, paceV = -1;

  function build() { all = sxSort(sxRows(have.stock, have.names, have.first || [], have.pace), sort); saved = null; stockAt = have.sync.stock_at; $('tools').hidden = false; refresh(); top(); }
  async function openStock(st, fi) {
    if (!st) return false;
    const [s, f] = await Promise.all([unpack(st.z), fi ? unpack(fi.z) : have.first]);
    stockV = st.v; have.stock = s; have.first = f;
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
    if (n && sxKept(me, env())) await setSaved('names', { uid: me.uid, at: now(), z: bytes(n.z), miss: [...have.miss] });
  }
  async function readPace() { const p = await rec(SUM + 'pace'); if (p) { have.pace = await unpack(p.z); paceV = p.v; } }
  function keep() { // the saved list: title, size, available and the time, nothing else
    if (!allowed() || !sxKept(me, env())) return;
    setSaved('list', { uid: me.uid, at: now(), off, stock_at: have.sync.stock_at, rows: sxSort(all, 'fast').slice(0, 100).map((r) => [r.title, r.size, r.av]) });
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
      const [sync, st, fi] = await recs(firstTime ? [META + 'sync', SUM + 'stock', SUM + 'first'] : [META + 'sync'], firstTime ? askNames : null);
      if (!mine()) return;
      const ok = !firstTime || (await openStock(st, fi));
      if (!sync || !ok) { trouble = ''; hideRows(); $('age').textContent = 'No stock yet.'; say('The Shopify sync has not saved any stock yet.', 'again'); return; }
      if (!firstTime && sync.v && sync.v.stock > stockV && !(await openStock(await rec(SUM + 'stock')))) return;
      if (!mine()) return;
      have.sync = sync; trouble = ''; poll = sxPollNext(poll, sync, now());
      if (!have.names && have.first) { build(); mark('fresh'); } // 200 names are enough for the first rows
      await readNames(); if (!mine()) return;
      build(); mark('fresh'); mark('all'); keep();
      register();
      if (!have.pace || (sync.v && sync.v.pace > paceV)) { await readPace(); if (!mine()) return; build(); keep(); }
      if (firstTime || sxHealth(sync, have.err, have.night, now(), have.nerr).color !== 'green') { [have.night, have.err, have.nerr] = await recs([META + 'night', META + 'sync_err', META + 'names_err']).catch(() => []); if (!mine()) return; top(); }
    } catch (e) { if (ask === viaFirebase) failed(e); } // the kept key did not work: Firebase comes next
    finally { busy = false; plan(); }
  }
  function plan() {
    clearTimeout(timer);
    if (closed || document.hidden || !me || ask !== viaFirebase) return;
    timer = setTimeout(update, (poll ? sxPollDelay(poll, now(), Math.random()) : 15 + Math.random() * 15) * 1000);
  }

  // ── the page's own files ── /stock/sw.js keeps them on the device. After a new build: one reload, only if nobody has touched the page
  let registered = false;
  function register() {
    if (registered || !('serviceWorker' in navigator)) return;
    registered = true;
    setTimeout(() => navigator.serviceWorker.register('/stock/sw.js', { scope: '/stock/', updateViaCache: 'none' }).catch(() => {}), 2000);
  }
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller && /\/stock\/sw\.js$/.test(navigator.serviceWorker.controller.scriptURL)) {
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!touched && !closed) location.reload(); });
    navigator.serviceWorker.ready.then((r) => r.update()).catch(() => {}); // look for a new build at once
  }

  // ── taps ──
  addEventListener('pointerdown', () => { touched = true; }, { capture: true, passive: true });
  $('q').addEventListener('input', () => { touched = true; shown = STEP; $('clear').hidden = !$('q').value; refresh(); });
  $('clear').onclick = () => { $('q').value = ''; $('clear').hidden = true; shown = STEP; refresh(); $('q').focus(); };
  document.querySelector('.sort').onclick = (e) => {
    const b = e.target.closest('button'); if (!b || saved) return;
    sort = b.dataset.sort; for (const x of b.parentNode.children) x.setAttribute('aria-pressed', String(x === b));
    shown = STEP; all = sxSort(all, sort); refresh();
  };
  list.onclick = (e) => {
    const b = e.target.closest('.row'); if (!b || saved) return;
    if (b.more) return fold(b);
    b.more = el('div', 'more', moreText(b.r)); b.after(b.more); b.setAttribute('aria-expanded', 'true');
  };
  new IntersectionObserver((x) => { if (x[0].isIntersecting && shown < view.length) { shown += STEP; draw(); } }, { rootMargin: '600px' }).observe($('end'));

  // ── coming back, going away, changes made in another tab ──
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return clearTimeout(timer);
    if (closed) return location.reload(); // perhaps signed in meanwhile
    if (!allowed()) return;
    top(); if (poll && now() >= poll.stock_at + 945 && !busy) update(); else plan();
  });
  addEventListener('storage', () => { if (me) allowed(); });
  addEventListener('pagehide', () => { hideRows(); }); // the Back button must not bring rows back after a sign-out
  addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
  setInterval(() => { if (!document.hidden) top(); }, 15000);

  // ── start ──
  fetch('/version.json', { cache: 'no-store' }).then((r) => { const d = Date.parse(r.headers.get('date')); if (d) { off = d / 1000 - Date.now() / 1000; if (Math.abs(off) < 3) off = 0; top(); } }).catch(() => {}); // a wrong phone clock must not change the age
  foot();
  setTimeout(() => { if (!stockAt && !closed && !trouble) $('age').textContent = 'This is slower than usual. Still waiting for an answer…'; }, 2500);
  (async () => {
    const [user, l, names] = await Promise.all([keptUser(), getSaved('list'), getSaved('names')]); copy = names;
    if (user === null) return shut('signin');
    if (user) { const g = sxGate(user, env()); if (g !== 'ok') return shut(g); }
    if (l && user && sxSavedOk(l, user, env(), Math.floor(Date.now() / 1000 + (l.off || 0)))) {
      if (!off) off = l.off || 0;
      saved = l; stockAt = l.stock_at;
      all = l.rows.map((r, i) => ({ id: 's' + i, title: r[0], size: r[1], av: r[2], sku: '', sold: null, p: null, key: `${r[0]} ${r[1]}`.toLowerCase() }));
      $('tools').hidden = false; refresh(); top(); mark('saved');
    } else if (l) setSaved('list', null);
    if (typeof DecompressionStream === 'undefined') { trouble = 'This phone cannot unpack the list.'; top(); say('This phone cannot unpack the list. Update the browser, then open the page again.'); return; }
    if (user && sxKept(user, env())) { me = user; early = viaKey(user).then((f) => { if (!ask) { ask = f; return update(); } }).catch(() => {}); }
    await new Promise((ok, no) => { const s = el('script'); s.src = '/stock/fb.js'; s.onload = ok; s.onerror = () => no(new Error('fb.js')); document.head.append(s); });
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
