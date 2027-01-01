/* js/bridge.js: Bridge courier screens (front end). Server side: netlify/lib/bridge-core.js and the bridge-* functions; docs/claude/bridge-courier.md.
 *
 * Three screens, built to the approved mockup (/mnt/project-files/bridge/mockup.html):
 *   (a) "Book with Bridge" panel inside Order Lookup (js/order-lookup.js calls brgPanelHtml / brgPanelMount, marked `bridge hook`).
 *   (b) a Bridge section beside PostEx in Courier Performance (js/fulfillment.js calls brgCanSee / brgSectionHTML, marked `bridge hook`).
 *   (c) the "Bridge connection" card: brgRenderConnectionCard(containerEl). The Settings page mounts it through brgMountHtml / brgScheduleConnectionCard.
 *
 * Only the allow-listed people (BRG_USERS, same list as BRIDGE_USERS in netlify/lib/bridge-core.js) see anything. The server checks again.
 * No credentials here: the client sends the signed-in user's Firebase ID token in the JSON body (the way every admin-* function is called)
 * and reads Firestore `bridge_parcels` (written only by the server). Stand-in (test) or live is decided by the SERVER; this file only shows it.
 * Everything is prefixed brg / _brg / BRG_ / .brg (all js/*.js share one scope). Events are delegated: no window.X handlers.
 */

const BRG_FN = '/.netlify/functions/';
const BRG_USERS = ['afnan', 'ammar', 'mustafa', 'umair', 'sami'];       // usernames; must match BRIDGE_USERS (emails) in netlify/lib/bridge-core.js
const BRG_PORTAL = 'https://beta.bridgecourier.com/dashboard';
const BRG_PKT_MS = 5 * 3600000;                                          // Pakistan time, UTC+5, no daylight saving
const BRG_MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const BRG_INFO_TTL = 5 * 60000;                                          // how long a bridge-ping answer is trusted
const BRG_CITY_TTL = 24 * 3600000;
const BRG_CITY_KEY = 'groovy_brg_cities_v1';
const BRG_CALL_MS = 30000;
const BRG_PARCEL_LIMIT = 500;

/* Stage table: same keys, labels and colours as _POSTEX_PIPELINE in js/fulfillment.js, plus the Bridge-only stages.
   cls = chip colour (g green cleared, r red uncleared, y yellow moving, n grey). flight = still moving. */
const BRG_STAGES = [
  { key: 'unbooked', label: 'Unbooked', cls: 'n', color: '#9CA3AF', flight: true, pipe: true },
  { key: 'booked', label: 'Booked', cls: 'y', color: '#94A3B8', flight: true, pipe: true },
  { key: 'warehouse', label: 'At warehouse', cls: 'y', color: '#CA8A04', flight: true, pipe: true },
  { key: 'transit', label: 'In transit', cls: 'y', color: '#B47512', flight: true, pipe: true },
  { key: 'ofd', label: 'Out for delivery', cls: 'y', color: '#D97706', flight: true, pipe: true },
  { key: 'attempted', label: 'Attempted', cls: 'y', color: '#EA580C', flight: true, pipe: true },
  { key: 'delivered', label: 'Delivered', cls: 'g', color: '#14532D', flight: false, pipe: true },
  { key: 'ofr', label: 'Out for return', cls: 'r', color: '#B91C1C', flight: false, pipe: true },
  { key: 'returned', label: 'Returned', cls: 'r', color: '#7B1F2A', flight: false, pipe: true },
  { key: 'cancelled', label: 'Cancelled', cls: 'n', color: '#4B5563', flight: false, pipe: true },
  { key: 'booking', label: 'Booking', cls: 'y', color: '#B47512', flight: true, pipe: false },
  { key: 'cancelling', label: 'Cancelling', cls: 'y', color: '#B47512', flight: true, pipe: false },
  { key: 'check_needed', label: 'Check needed', cls: 'r', color: '#B91C1C', flight: false, pipe: false },
  { key: 'failed', label: 'Failed', cls: 'r', color: '#7B1F2A', flight: false, pipe: false },
  { key: 'unknown', label: 'Unknown status', cls: 'n', color: '#6B7280', flight: false, pipe: false },
];
const BRG_RETURN_KEYS = ['ofr', 'returned'];
const BRG_CANCELABLE = ['unbooked', 'booked'];                           // same rule as CANCELABLE on the server
const BRG_ADVICE_STAGES = ['warehouse', 'transit', 'ofd', 'attempted', 'ofr'];   // same as ADVISABLE_STAGES on the server (it also allows 'booked' in stand-in)

/* Plain-language text for every refusal the server can send (code), with a fallback by HTTP status. */
const BRG_MSG = {
  other_courier: 'Another courier already has a parcel for this order, so it was not booked with Bridge.',
  courier_check_failed: 'Could not check whether another courier holds this order, so nothing was booked. Try again in a moment.',
  tu_still_booking: 'Live booking is not switched on yet: Trade Unleashed may still book Bridge parcels, and a second booking would collect the cash twice. The owner switches this on in Netlify once Trade Unleashed has stopped booking Bridge.',
  no_bridge_id: 'This parcel has no Bridge order id on record, so it cannot be cancelled from here. Cancel it in the Bridge portal: https://beta.bridgecourier.com/dashboard',
  cod_mismatch: 'The cash to collect on screen does not match the order total on file. Reload the order and try again.',
  cod_unknown: 'The cash to collect cannot be worked out for this order (part paid, or the total could not be read). Book it in the Bridge portal.',
  check_needed: 'Bridge\'s answer could not be read, so the parcel may exist. Do not book again. Check the Bridge portal first.',
  already_booked: 'This order already has a Bridge parcel.',
  already_cancelled: 'This parcel is already cancelled.',
  order_not_found: 'That order is not in the synced Shopify orders yet. Try again after the next sync.',
  order_cancelled: 'This order is cancelled in Shopify, so it was not booked.',
  bad_order: 'The stored order has no usable number.',
  bad_request: 'Something on the form is missing or not valid. Check it and try again.',
  not_configured: 'Bridge is not set up on the server for this action yet. Ask Afnan to check the connection in Courier Settings.',
  bridge_refused: 'Bridge refused the request. Nothing was changed.',
  bridge_error: 'Bridge did not accept the request. Nothing was changed.',
  too_late: 'The courier has already picked this parcel up, so it can no longer be cancelled here.',
  status_unconfirmed: 'Bridge\'s current status could not be confirmed, so the parcel was not cancelled. Try again.',
  not_found: 'There is no Bridge parcel for this order.',
  not_adviseable: 'Advice can only be sent for a parcel that is on its way.',
  no_tracking: 'This parcel has no tracking number yet.',
  label_unreadable: 'Bridge answered, but no label could be read from it. Print it from the Bridge portal.',
};
const BRG_DETAIL_CODES = ['other_courier', 'already_booked', 'check_needed', 'too_late'];   // the server message names the courier or tracking number

/* ================== pure helpers (tested in tests/bridge-ui.test.js) ================== */
const _brgEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const _brgSess = () => { try { return typeof session !== 'undefined' && session ? session : null; } catch (e) { return null; } };

function brgCanBook(u) {
  const s = u == null ? _brgSess() : { u };
  const n = s && typeof s.u === 'string' ? s.u.trim().toLowerCase() : '';
  return !!n && (BRG_USERS.indexOf(n) >= 0 || typeof gvUserHasRole === 'function' && gvUserHasRole(n, 'own', 'opm', 'ffl', 'csl')) && !(s && (s.qa === true || s.role === 'qa'));   // the QA account is owner-shaped but the server refuses it
}
/* View only (29 Dec 2026): the QA test login LOOKS at every Bridge screen (qaCanLook, js/shared.js). brgCanBook stays the ONLY gate for booking, cancelling, labels, advice, charges, cities and the connection test. */
const brgCanLook = () => brgCanBook() || (typeof qaCanLook === 'function' && qaCanLook() === true);
const brgLookOnly = () => brgCanLook() && !brgCanBook();
const brgCanSee = () => brgCanLook();

function brgFmtRs(n) { const v = Math.round(Number(n) || 0); return 'Rs ' + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function brgStage(key) { return BRG_STAGES.find(s => s.key === key) || BRG_STAGES[BRG_STAGES.length - 1]; }
function brgPkt(ms) { const d = new Date(Number(ms) + BRG_PKT_MS); return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() }; }
function brgClock(p) { const h12 = p.h % 12 || 12; return h12 + ':' + (p.mi < 10 ? '0' : '') + p.mi + ' ' + (p.h < 12 ? 'AM' : 'PM'); }
/* "11:05 AM" today, "Today, 11:05 AM" with withToday, otherwise "24 Dec" ("24 Dec, 4:30 PM" with withTime). Pakistan time. */
function brgFmtWhen(ms, nowMs, opts) {
  const o = opts || {};
  if (!ms) return 'Never';
  const p = brgPkt(ms), n = brgPkt(nowMs == null ? Date.now() : nowMs);
  const same = p.y === n.y && p.mo === n.mo && p.d === n.d;
  if (same) return (o.withToday ? 'Today, ' : '') + brgClock(p);
  return p.d + ' ' + BRG_MN[p.mo] + (o.withTime ? ', ' + brgClock(p) : '');
}
const brgWho = by => { const n = String(by || '').split('@')[0]; return n ? n.charAt(0).toUpperCase() + n.slice(1) : 'Someone'; };
/* The Shopify order key used server side: name or number without the leading #. */
const brgOrderKey = v => { const s = String(v == null ? '' : v).replace(/^#/, '').trim(); return /^[A-Za-z0-9_-]{1,40}$/.test(s) ? s : ''; };

/* Facts the booking form needs, from the shopify_orders document and the order lines shown on screen. COD follows the server rule:
   paid = 0, part paid = unknown, otherwise the stored total. */
function brgOrderFacts(model, doc, lines) {
  const d = doc || {}, m = model || {};
  const fin = String(d.financial_status || '').toLowerCase();
  const total = Number(d.total_price);
  const partPaid = fin === 'partially_paid' || fin === 'partially_refunded';
  let cod = null;
  if (!partPaid && isFinite(total) && d.total_price != null) cod = fin === 'paid' ? 0 : total;
  let pieces = 0;
  const parts = [];
  (Array.isArray(lines) ? lines : []).forEach(l => { const q = Math.max(0, (Number(l.quantity) || 0) - (Number(l.refunded_quantity) || 0)); pieces += q; if (q && l.sku) parts.push(String(l.sku) + ' x' + q); });
  return { orderId: String(m.id || ''), key: brgOrderKey(m.name || m.number), name: String(m.name || ''), cod, total: isFinite(total) ? total : null, financialStatus: fin, partPaid, pieces: pieces || 0, details: parts.join(', '), cancelled: !!(m.cancelledMs || d.cancelled_at) };
}

/* Form values -> {errors:[...]} or {body}. body is what bridge-book takes. */
function brgBuildBook(form, facts) {
  const f = form || {}, errs = [];
  const cityId = String(f.cityId || '').trim(), cityName = String(f.cityName || '').trim();
  const weight = Number(f.weight), cod = Number(f.cod), pieces = parseInt(f.pieces, 10);
  const name = String(f.name || '').trim(), phone = String(f.phone || '').trim(), address = String(f.address || '').trim();
  if (!cityId) errs.push('Pick the delivery city.');
  if (!(weight >= 0.1 && weight <= 100)) errs.push('Weight must be between 0.1 and 100 kg.');
  if (f.cod === '' || f.cod == null || !isFinite(cod) || cod < 0) errs.push('Enter the cash to collect (0 if the order is paid).');
  if (!(pieces >= 1 && pieces <= 50)) errs.push('Pieces must be between 1 and 50.');
  if (!name) errs.push('Enter the customer name.');
  if (phone.replace(/\D/g, '').length < 10) errs.push('Enter a phone number with at least 10 digits.');
  if (!address) errs.push('Enter the delivery address.');
  if (!facts || !facts.orderId) errs.push('This order has no Shopify id, so it cannot be booked from here.');
  if (errs.length) return { errors: errs };
  const rider = String(f.note || '').trim();
  const remarks = rider.slice(0, 200);
  return { body: { orderId: facts.orderId, cod, cityId, cityName, weight, pieces, openParcel: !!f.open, remarks, details: String((facts && facts.details) || '').slice(0, 200), consignee: { name, phone, address } } };
}

/* A bridge-ping answer -> what the cards show. Reads several likely key names; anything missing stays "unknown" rather than guessed. */
function brgPingView(res, fallbackSyncMs) {
  const d = res && res.data && typeof res.data === 'object' ? res.data : null;
  if (!res || res.status !== 200 || !d) return { known: false, status: 'unknown', mode: 'unknown', hasCreds: null, bookingLive: null, syncWrite: null, lastSync: fallbackSyncMs || 0, detail: res && res.data && (res.data.error || res.data.message) || '' };
  const pick = (...ks) => { for (const k of ks) { if (d[k] !== undefined && d[k] !== null) return d[k]; } return undefined; };
  const modeRaw = String(pick('mode') || '').toLowerCase();
  const liveFlag = pick('bookingLive', 'live');
  const bookingLive = liveFlag !== undefined ? !!liveFlag : (modeRaw ? modeRaw === 'live' : null);
  const cr = pick('credsConfigured', 'hasCreds');
  const hasCreds = cr === undefined ? null : !!cr;
  const sw = pick('syncWrite', 'sync_write');
  let ls = pick('lastSync', 'lastSyncAt', 'last_sync');
  if (ls && typeof ls === 'object') ls = ls.at || ls.lastRun || 0;
  ls = Number(ls) || fallbackSyncMs || 0;
  const mode = bookingLive === null ? 'unknown' : bookingLive ? 'live' : 'standin';
  let status = 'unknown';
  if (hasCreds === false) status = 'none';
  else if (mode === 'live') status = 'connected';
  else if (mode === 'standin') status = 'standin';
  return { known: true, status, mode, hasCreds, bookingLive, syncWrite: sw === undefined ? null : !!sw, lastSync: ls, cityCount: Number(pick('cityCount')) || 0, reachedBridge: d.ok === true, detail: '' };
}

/* The refusal / failure text for any bridge-* answer: {ok, status, data}. */
function brgErrorText(res) {
  const d = res && res.data && typeof res.data === 'object' ? res.data : {};
  const st = res ? res.status : 0;
  let t = '';
  if (st === 0 || (res && res.code === 'network')) t = 'No answer from the server. Check the connection. If you were booking, do not book again until you have checked the parcel below or the Bridge portal.';
  else if (res && res.code === 'signed_out') t = 'You are signed out. Sign in again and retry.';
  else if (st === 401) t = 'Your sign-in could not be checked. Sign in again and retry.';
  else if (st === 403) t = 'You are not allowed to use Bridge. Ask Afnan to add you.';
  else if (d.code && BRG_MSG[d.code]) t = BRG_MSG[d.code];
  else if (st === 404 || (st === 503 && !d.code)) t = 'The Bridge service is not available on the server yet.';
  else if (st >= 500) t = 'Bridge did not finish the request. Check the parcel before trying again.';
  else if (d.message) t = String(d.message);
  else t = 'The request failed. Nothing was changed that you can see. Try again.';
  const detail = d.code && BRG_DETAIL_CODES.indexOf(d.code) >= 0 && d.message ? String(d.message) : '';
  return { text: t, detail, code: d.code || '' };
}

/* Pipeline counts and COD by stage, plus the four tiles. parcels: [{stage, cod}] */
function brgSummary(parcels) {
  const counts = {}, cod = {};
  BRG_STAGES.forEach(s => { counts[s.key] = 0; cod[s.key] = 0; });
  (parcels || []).forEach(p => { const k = counts[p.stage] === undefined ? 'unknown' : p.stage; counts[k]++; cod[k] += Number(p.cod) || 0; });
  const sum = keys => keys.reduce((a, k) => a + counts[k], 0);
  const flight = BRG_STAGES.filter(s => s.flight).map(s => s.key);
  return { counts, cod, total: (parcels || []).length, moving: sum(flight), delivered: counts.delivered, returned: sum(BRG_RETURN_KEYS), cancelled: counts.cancelled, needsCheck: counts.check_needed + counts.booking, codMoving: flight.reduce((a, k) => a + cod[k], 0) };
}
function brgFilterParcels(parcels, f) {
  const inKeys = keys => p => keys.indexOf(p.stage) >= 0;
  const flight = BRG_STAGES.filter(s => s.flight).map(s => s.key);
  const fn = { moving: inKeys(flight), delivered: inKeys(['delivered']), returns: inKeys(BRG_RETURN_KEYS), cancelled: inKeys(['cancelled']), check: inKeys(['check_needed', 'booking', 'failed']) }[f];
  return fn ? (parcels || []).filter(fn) : (parcels || []).slice();
}
/* bridge_parcels documents -> rows, newest booking first. Only the fields the screen shows (never consignee details: the server does not store them). */
function brgRows(docs) {
  return (docs || []).map(d => { const x = d.data ? d.data() : d; return { id: d.id || x.orderNumber, orderNumber: String(x.orderNumber || d.id || ''), stage: String(x.stage || 'unknown'), rawStatus: String(x.rawStatus || ''), trackingNumber: String(x.trackingNumber || ''), mode: x.mode === 'live' ? 'live' : 'test', cod: Number(x.cod) || 0, cityName: String(x.cityName || ''), bookedBy: String(x.bookedBy || ''), bookedAt: Number(x.bookedAt) || 0, lastSyncAt: Number(x.lastSyncAt) || 0, message: String(x.message || ''), cancel: x.cancel || null, audit: Array.isArray(x.audit) ? x.audit : [], charges: x.charges }; })
    .sort((a, b) => b.bookedAt - a.bookedAt);
}
/* Mode banner copy: stand-in yellow, live neutral, unknown neutral warning. */
function brgModeBanner(mode) {
  if (mode === 'live') return { cls: 'live', title: 'Live: this books a real parcel', text: 'The rider will collect the COD amount from the customer.' };
  if (mode === 'standin') return { cls: 'standin', title: 'Stand-in mode: no real parcel', text: 'Booking makes a test number. Nothing is sent to Bridge.' };
  return { cls: 'live', title: 'Bridge mode could not be checked', text: 'The server did not say whether booking is live. Booking may make a real parcel.' };
}

/* ================== network ================== */
async function _brgCall(fn, body) {
  if (!brgCanBook()) return { ok: false, status: 0, code: 'look_only', data: {} };   // look only: no /.netlify/functions call is ever made for a login that may not book
  try {
    const u = typeof auth !== 'undefined' && auth ? auth.currentUser : null;
    if (!u) return { ok: false, status: 0, code: 'signed_out', data: {} };
    const idToken = await u.getIdToken();
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), BRG_CALL_MS) : null;
    let r;
    try { r = await fetch(BRG_FN + fn, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({}, body || {}, { idToken })), signal: ctl ? ctl.signal : undefined }); }
    finally { if (timer) clearTimeout(timer); }
    let j = {}; try { j = await r.json(); } catch (e) { j = {}; }
    return { ok: r.ok && j && j.ok !== false, status: r.status, data: j || {} };
  } catch (e) { return { ok: false, status: 0, code: 'network', data: {} }; }
}

const _brg = { info: null, infoAt: 0, infoBusy: null, cities: null, citiesBusy: null, citiesMode: '', parcels: null, parcelsErr: '', parcelsBusy: false, parcelsAt: 0, filter: 'all', testOut: '', testAt: 0, testBusy: false, cardEl: null, wired: false, bookedMode: '' };

/* Mode and connection facts, cached 5 minutes. force = the Test connection button. Never rejects. */
async function _brgLoadInfo(force) {
  if (!brgCanBook()) return null;   // look only: the server is never asked
  if (!force && _brg.info && Date.now() - _brg.infoAt < BRG_INFO_TTL) return _brg.info;
  if (_brg.infoBusy) return _brg.infoBusy;
  _brg.infoBusy = (async () => { const r = await _brgCall('bridge-ping', {}); _brg.info = r; _brg.infoAt = Date.now(); _brg.infoBusy = null; return r; })();
  return _brg.infoBusy;
}
const _brgMode = () => { const v = brgPingView(_brg.info, 0).mode; return v === 'unknown' && _brg.bookedMode ? _brg.bookedMode : v; };

/* Bridge cities, cached in memory and (live reads only) in localStorage for a day. Stand-in cities are never cached. */
async function _brgLoadCities() {
  if (_brg.cities && _brg.cities.length) return _brg.cities;
  try {
    const c = JSON.parse(localStorage.getItem(BRG_CITY_KEY) || 'null');
    if (c && Array.isArray(c.cities) && c.cities.length && Date.now() - c.ts < BRG_CITY_TTL) { _brg.cities = c.cities; return _brg.cities; }
  } catch (e) { /* no cache */ }
  if (_brg.citiesBusy) return _brg.citiesBusy;
  _brg.citiesBusy = (async () => {
    const r = await _brgCall('bridge-cities', {});
    _brg.citiesBusy = null;
    const list = r.ok && Array.isArray(r.data.cities) ? r.data.cities.filter(c => c && c.id && c.name).map(c => ({ id: String(c.id), name: String(c.name) })).sort((a, b) => a.name.localeCompare(b.name)) : [];
    if (list.length) { _brg.cities = list; if (r.data.mode === 'live-read') { try { localStorage.setItem(BRG_CITY_KEY, JSON.stringify({ ts: Date.now(), cities: list })); } catch (e) { /* storage full */ } } }
    return list;
  })();
  return _brg.citiesBusy;
}

async function _brgReadParcel(key) {
  try { const s = await getDoc(doc(db, 'bridge_parcels', key)); return { ok: true, parcel: s && s.exists && s.exists() ? brgRows([{ id: key, data: () => s.data() }])[0] : null }; }
  catch (e) { return { ok: false, denied: !!(e && e.code === 'permission-denied'), err: String((e && (e.code || e.message)) || 'error').slice(0, 80) }; }
}

/* ================== styles (scoped, existing tokens; mockup look) ================== */
const BRG_CSS = `
.brg{--brg-accent:#D97757;--brg-soft:#fbeee8;--brg-hover:#F4F4F6;color:var(--text);font-size:15px;line-height:1.45;min-width:0}
html[data-theme="dark"] .brg{--brg-soft:#3a2a23;--brg-hover:#232329}
.brg *{box-sizing:border-box}
.brg-wrap{container-type:inline-size;min-width:0}
#brg-panel{margin-top:12px}
.brg-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-card,14px);padding:14px 16px;margin-bottom:12px;min-width:0}
.brg-title{font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin:0 0 12px;padding-bottom:8px;border-bottom:1px solid var(--border)}
.brg-sub{color:var(--muted);font-size:13px}
.brg-mono{font-family:ui-monospace,Consolas,monospace;font-size:13px;overflow-wrap:anywhere}
.brg button,.brg input,.brg select{font:inherit;color:inherit}
.brg a{color:var(--text);text-decoration:underline}
.brg :focus-visible{outline:2px solid var(--brg-accent);outline-offset:1px}
.brg-btn{min-height:44px;padding:0 16px;border-radius:10px;border:1px solid var(--border);background:var(--surface);font-weight:500;cursor:pointer}
.brg-btn:hover:not(:disabled){border-color:var(--dark)}
.brg-btn.primary{background:var(--dark);border-color:var(--dark);color:var(--on-dark);font-weight:600}
.brg-btn.danger{border-color:var(--accent-urgent);color:var(--accent-urgent)}
.brg-btn:disabled{opacity:.45;cursor:not-allowed}
.brg-btns{display:flex;flex-wrap:wrap;gap:8px}
.brg input[type=text],.brg input[type=number],.brg input[type=tel],.brg select{width:100%;min-height:44px;padding:8px 12px;border:1px solid var(--border);border-radius:10px;background:var(--surface-2,var(--surface));font-size:16px}
.brg-f{display:block;min-width:0}
.brg-f>span{display:block;font-size:12px;color:var(--muted);margin-bottom:4px}
.brg-grid{display:grid;grid-template-columns:1fr;gap:12px;margin-bottom:12px}
@container (min-width:440px){.brg-grid{grid-template-columns:1fr 1fr}.brg-grid .s2,.brg-grid .s3{grid-column:span 2}}
@container (min-width:700px){.brg-grid{grid-template-columns:1fr 1fr 1fr}.brg-grid .s3{grid-column:span 3}}
.brg-chip{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:12px;font-size:12px;font-weight:700;white-space:nowrap;border:1px solid transparent}
.brg-chip::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
.brg-chip.g{background:var(--accent-success-soft);color:var(--accent-success);border-color:var(--accent-success)}
.brg-chip.r{background:var(--accent-urgent-soft);color:var(--accent-urgent);border-color:var(--accent-urgent)}
.brg-chip.y{background:var(--accent-warning-soft);color:var(--accent-warning);border-color:var(--accent-warning)}
.brg-chip.n{background:var(--soft);color:var(--muted);border-color:var(--border)}
.brg-mode{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:10px;margin-bottom:12px;font-size:14px;border:1px solid}
.brg-mode b{display:block}
.brg-mode.standin{background:var(--accent-warning-soft);border-color:var(--accent-warning);color:var(--accent-warning)}
.brg-mode.live{background:var(--soft);border-color:var(--dark);color:var(--text)}
.brg-mode .dot{flex:none;width:10px;height:10px;border-radius:50%;background:currentColor;margin-top:5px}
.brg-mode .t{min-width:0;overflow-wrap:anywhere}
.brg-note{border-left:3px solid var(--brg-accent);background:var(--brg-soft);padding:8px 12px;border-radius:0 8px 8px 0;margin:10px 0;font-size:14px;overflow-wrap:anywhere}
.brg-err{border:1px solid var(--accent-urgent);background:var(--accent-urgent-soft);color:var(--text);padding:8px 12px;border-radius:8px;margin:10px 0;font-size:14px;overflow-wrap:anywhere}
.brg-err b{color:var(--accent-urgent)}
.brg-sum{border:1px solid var(--border);border-radius:12px;padding:12px;background:var(--surface-2,var(--surface));margin-bottom:12px}
.brg-cod{font-size:28px;font-weight:700;letter-spacing:-.01em}
.brg-dl{margin:0;display:grid;grid-template-columns:100px 1fr;gap:6px 10px}
.brg-dl dt{color:var(--muted);font-size:13px}.brg-dl dd{margin:0;overflow-wrap:anywhere}
.brg-sw{display:flex;align-items:center;gap:10px;min-height:44px}
.brg-sw input{width:20px;height:20px;accent-color:var(--dark);flex:none}
.brg-strip{margin-top:10px;padding:8px 10px;border:1px solid var(--accent-urgent);border-radius:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:14px}
.brg-strip span{flex:1;min-width:160px}
.brg-tl{list-style:none;margin:0;padding:0}
.brg-tl li{position:relative;padding:0 0 12px 24px}
.brg-tl li::before{content:"";position:absolute;left:3px;top:5px;width:10px;height:10px;border-radius:50%;border:2px solid var(--border);background:var(--surface)}
.brg-tl li::after{content:"";position:absolute;left:7px;top:17px;bottom:-2px;width:2px;background:var(--border)}
.brg-tl li:last-child::after{display:none}.brg-tl li:last-child{padding-bottom:0}
.brg-tl li.done::before{background:var(--dark);border-color:var(--dark)}
.brg-when{color:var(--muted);font-size:13px}
.brg-tiles{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px}
@container (min-width:700px){.brg-tiles{grid-template-columns:repeat(4,1fr)}}
.brg-tile{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:10px 12px;min-width:0}
.brg-tile b{display:block;font-size:22px}.brg-tile span{font-size:12px;color:var(--muted)}
.brg-stage{display:grid;grid-template-columns:110px 1fr 56px;gap:8px;align-items:center;padding:5px 0;font-size:14px}
.brg-stage .bar{height:12px;background:var(--soft);border-radius:6px;overflow:hidden}
.brg-stage .bar i{display:block;height:100%;border-radius:6px}
.brg-stage .n{text-align:right;font-weight:700}
@container (max-width:450px){.brg-stage{grid-template-columns:96px 1fr 40px}}
.brg-pills{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.brg-pill{min-height:44px;padding:0 14px;border-radius:22px;border:1px solid var(--border);background:var(--surface);font-weight:500;cursor:pointer}
.brg-pill[aria-pressed=true]{background:var(--dark);border-color:var(--dark);color:var(--on-dark);font-weight:700}
.brg table{width:100%;border-collapse:collapse}
.brg th{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);text-align:left;padding:8px 10px;border-bottom:1px solid var(--border);white-space:nowrap}
.brg td{padding:10px;border-bottom:1px solid var(--border);vertical-align:top;overflow-wrap:anywhere}
.brg tbody tr:last-child td{border-bottom:0}
@container (max-width:699px){
 .brg table,.brg thead,.brg tbody,.brg tr,.brg td{display:block;width:100%}
 .brg thead{display:none}
 .brg tr{border:1px solid var(--border);border-radius:10px;padding:6px 10px;margin-bottom:8px}
 .brg td{border:0;padding:4px 0;display:grid;grid-template-columns:84px 1fr;gap:8px}
 .brg td::before{content:attr(data-l);color:var(--muted);font-size:12px}
}
.brg-kv{display:grid;grid-template-columns:1fr;gap:2px;padding:10px 0;border-top:1px solid var(--border)}
.brg-kv.first{border-top:0}
.brg-kv .k{font-size:14px;font-weight:600}
.brg-kv .v{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;min-width:0}
.brg-kv .h{font-size:13px;color:var(--muted);overflow-wrap:anywhere}
.brg-empty{text-align:center;padding:1.5rem 1rem;color:var(--muted);font-size:14px}
`;
function _brgCss() {
  if (typeof document === 'undefined' || document.getElementById('brg-css')) return;
  const s = document.createElement('style'); s.id = 'brg-css'; s.textContent = BRG_CSS; document.head.appendChild(s);
}
const _brgChip = key => { const s = brgStage(key); return '<span class="brg-chip ' + s.cls + '">' + _brgEsc(s.label) + '</span>'; };
const _brgPortalLink = text => '<a href="' + BRG_PORTAL + '" target="_blank" rel="noopener noreferrer">' + _brgEsc(text || 'Open the Bridge portal') + '</a>';
function _brgModeHtml(mode) {
  const b = brgModeBanner(mode);
  return '<div class="brg-mode ' + b.cls + '" role="status"><span class="dot"></span><span class="t"><b>' + _brgEsc(b.title) + '</b>' + _brgEsc(b.text) + '</span></div>';
}

/* ================== (a) the booking panel inside Order Lookup ================== */
const _brgP = { key: '', facts: null, olkStage: '', parcel: undefined, parcelErr: '', step: 'form', form: null, ack: false, busy: '', msg: null, cancelAsk: false, adviceAsk: '', notice: '', cities: null, citiesFail: false };

/* Called while Order Lookup builds its result HTML. Returns the empty mount point (or '' when this person or order gets no panel). */
function brgPanelHtml(r, a) {
  if (!brgCanLook() || !r || r.kind !== 'ok' || !r.model) return '';
  const facts = brgOrderFacts(r.model, r.bridgeDoc, r.lines);
  if (facts.cancelled || !facts.key) return '';
  if (_brgP.key !== facts.key) { Object.assign(_brgP, { key: facts.key, parcel: undefined, parcelErr: '', step: 'form', form: null, ack: false, busy: '', msg: null, cancelAsk: false, adviceAsk: '', notice: '', citiesFail: false }); }
  _brgP.facts = facts; _brgP.olkStage = a && a.stage || '';
  return '<div' + (_brgKitOn('booking') ? '' : ' class="brg brg-wrap"') + ' id="brg-panel" data-order="' + _brgEsc(facts.key) + '"></div>';
}
/* Called after Order Lookup has put its HTML on the page. Reads the parcel record, the mode and the cities, then paints. */
async function brgPanelMount() {
  const el = document.getElementById('brg-panel');
  if (!el || !_brgP.facts) return;
  _brgCss();
  const key = _brgP.key;
  _brgPaintPanel();
  const [pr] = await Promise.all([_brgReadParcel(key), _brgLoadInfo(false)]);
  if (_brgP.key !== key) return;
  _brgP.parcel = pr.ok ? pr.parcel : null; _brgP.parcelErr = pr.ok ? '' : (pr.denied ? 'rules' : 'read');
  _brgPaintPanel();
  if (_brgNeedsForm()) { _brgP.cities = await _brgLoadCities(); _brgP.citiesFail = !_brgP.cities.length; if (_brgP.key === key) _brgPaintPanel(); }
}
const _brgNeedsForm = () => { if (brgLookOnly()) return false; const p = _brgP.parcel; return p !== undefined && (!p || p.stage === 'cancelled' || p.stage === 'failed') && !_brgP.parcelErr && _brgP.olkStage === 'Not booked'; };

function _brgForm() {
  if (_brgP.form) return _brgP.form;
  const f = _brgP.facts || {};
  _brgP.form = { cityId: '', cityName: '', weight: '0.5', cod: f.cod == null ? '' : String(f.cod), pieces: String(f.pieces || 1), open: false, name: '', phone: '', address: '', note: '', filter: '' };
  return _brgP.form;
}
function _brgFieldHtml(label, id, field, type, cls, extra) {
  return '<label class="brg-f ' + (cls || '') + '"><span>' + _brgEsc(label) + '</span><input type="' + type + '" id="' + id + '" data-brg-f="' + field + '" value="' + _brgEsc(_brgForm()[field]) + '" ' + (extra || '') + '></label>';
}
/* The <option> list for the city select: everything, or what matches the filter box (the picked city always stays). */
function _brgCityOptions() {
  const f = _brgForm(), cities = _brgP.cities || [];
  const shown = f.filter ? cities.filter(c => c.name.toLowerCase().indexOf(f.filter.toLowerCase()) >= 0 || c.id === f.cityId) : cities;
  return '<option value="">Pick a city</option>' + shown.map(c => '<option value="' + _brgEsc(c.id) + '"' + (c.id === f.cityId ? ' selected' : '') + '>' + _brgEsc(c.name) + '</option>').join('');
}
function _brgFormHtml() {
  const f = _brgForm(), cities = _brgP.cities || [], facts = _brgP.facts;
  let h = '';
  if (_brgP.parcel && _brgP.parcel.stage === 'failed') h += '<div class="brg-err" role="alert"><b>Last booking failed.</b> ' + _brgEsc(_brgP.parcel.message || 'Bridge refused it.') + ' You can try again.</div>';
  if (facts.partPaid) h += '<div class="brg-err" role="alert"><b>Part paid.</b> The cash to collect cannot be worked out here, so this order cannot be booked from this screen.</div>';
  h += '<div class="brg-grid">';
  h += '<div class="brg-f s2"><span>City (Bridge list)</span>' + (_brgP.citiesFail ? '<div class="brg-err" role="alert" style="margin:0">The Bridge city list could not be loaded. <button class="brg-btn" data-brg="retryCities" style="margin-left:6px">Try again</button></div>'
    : !cities.length ? '<div class="brg-sub" style="min-height:44px;display:flex;align-items:center">Loading cities...</div>'
    : (cities.length > 12 ? '<input type="text" id="brg-cityq" data-brg-f="filter" value="' + _brgEsc(f.filter) + '" placeholder="Type to filter cities" aria-label="Filter cities" style="margin-bottom:6px">' : '')
      + '<select id="brg-city" data-brg-f="city" aria-label="City">' + _brgCityOptions() + '</select>') + '</div>';
  h += _brgFieldHtml('Weight (kg)', 'brg-wt', 'weight', 'number', '', 'min="0.1" max="100" step="0.1" inputmode="decimal"');
  h += _brgFieldHtml('COD total (Rs)', 'brg-cod', 'cod', 'number', '', 'min="0" step="1" inputmode="numeric"');
  h += _brgFieldHtml('Pieces', 'brg-pcs', 'pieces', 'number', '', 'min="1" max="50" step="1" inputmode="numeric"');
  h += '<div class="brg-f s2"><span>Open parcel</span><label class="brg-sw"><input type="checkbox" id="brg-open" data-brg-f="open"' + (f.open ? ' checked' : '') + '> Customer may open before paying</label></div>';
  h += _brgFieldHtml('Customer name', 'brg-name', 'name', 'text', '', 'autocomplete="off" maxlength="120"');
  h += _brgFieldHtml('Phone', 'brg-phone', 'phone', 'tel', '', 'autocomplete="off" maxlength="40" inputmode="tel"');
  h += _brgFieldHtml('Delivery address', 'brg-addr', 'address', 'text', 's3', 'autocomplete="off" maxlength="300"');
  h += _brgFieldHtml('Note for the rider (optional)', 'brg-note', 'note', 'text', 's3', 'placeholder="Call before delivery" maxlength="150"');
  h += '</div>';
  h += '<div class="brg-note">Order lookup does not keep the customer\'s name, phone, address or city. Copy them from Shopify and pick the city yourself. They go to Bridge and are not saved in the app.</div>';
  if (_brgP.msg) h += _brgMsgHtml();
  h += '<div class="brg-btns"><button class="brg-btn primary" data-brg="toReview"' + (facts.partPaid ? ' disabled' : '') + '>Review booking</button></div>';
  return h;
}
function _brgMsgHtml() {
  const m = _brgP.msg; if (!m) return '';
  if (m.kind === 'errors') return '<div class="brg-err" role="alert"><b>Check the form.</b><ul style="margin:4px 0 0 18px;padding:0">' + m.list.map(x => '<li>' + _brgEsc(x) + '</li>').join('') + '</ul></div>';
  if (m.kind === 'ok') return '<div class="brg-note" role="status">' + _brgEsc(m.text) + '</div>';
  return '<div class="brg-err" role="alert"><b>Not done.</b> ' + _brgEsc(m.text) + (m.detail ? '<div class="brg-sub" style="margin-top:4px">' + _brgEsc(m.detail) + '</div>' : '') + '</div>';
}
function _brgConfirmHtml() {
  const f = _brgForm(), mode = _brgMode(), live = mode === 'live';
  const cityName = f.cityName || (f.cityId && (_brgP.cities || []).find(c => c.id === f.cityId) || {}).name || '';
  const label = busy => busy ? 'Booking...' : (live ? 'Book real parcel' : mode === 'standin' ? 'Book test parcel' : 'Book parcel');
  return '<div class="brg-sum"><div class="brg-sub">Cash to collect</div><div class="brg-cod" id="brg-codbig">' + _brgEsc(brgFmtRs(f.cod)) + '</div>'
    + '<dl class="brg-dl" style="margin-top:10px"><dt>City</dt><dd>' + _brgEsc(cityName) + '</dd><dt>Weight</dt><dd>' + _brgEsc(f.weight) + ' kg</dd><dt>Pieces</dt><dd>' + _brgEsc(f.pieces) + '</dd>'
    + '<dt>Open parcel</dt><dd>' + (f.open ? 'Yes' : 'No') + '</dd><dt>Order</dt><dd>' + _brgEsc(_brgP.facts.name) + ', one parcel per order</dd></dl></div>'
    + '<label class="brg-sw"><input type="checkbox" id="brg-ack" data-brg-f="ack"' + (_brgP.ack ? ' checked' : '') + '> The amount above is correct</label>'
    + (_brgP.msg ? _brgMsgHtml() : '')
    + '<div class="brg-btns" style="margin-top:8px"><button class="brg-btn primary" id="brg-dobook" data-brg="book"' + (!_brgP.ack || _brgP.busy ? ' disabled' : '') + '>' + label(_brgP.busy === 'book') + '</button>'
    + '<button class="brg-btn" data-brg="backForm"' + (_brgP.busy ? ' disabled' : '') + '>Back</button></div>';
}
function _brgHistoryHtml(p) {
  const now = Date.now();
  let li = '<li class="done"><div>Booked by ' + _brgEsc(brgWho(p.bookedBy)) + '</div><div class="brg-when">' + _brgEsc(brgFmtWhen(p.bookedAt, now, { withToday: true })) + '</div></li>';
  if (p.cancel && p.cancel.at) li += '<li class="done"><div>Cancelled by ' + _brgEsc(brgWho(p.cancel.by)) + '</div><div class="brg-when">' + _brgEsc(brgFmtWhen(p.cancel.at, now, { withToday: true })) + '</div></li>';
  else if (p.stage === 'booked') li += '<li><div class="brg-sub">Waiting for pickup</div></li>';
  else if (p.rawStatus) li += '<li class="done"><div>' + _brgEsc(p.rawStatus) + '</div><div class="brg-when">' + (p.lastSyncAt ? 'Checked ' + _brgEsc(brgFmtWhen(p.lastSyncAt, now, { withToday: true })) : 'Not checked yet') + '</div></li>';
  return '<ul class="brg-tl">' + li + '</ul>';
}
function _brgBookedHtml(p) {
  const look = brgLookOnly(), test = p.mode === 'test', canCancel = !look && BRG_CANCELABLE.indexOf(p.stage) >= 0;
  let h = '<div class="brg-sum"><div class="brg-sub">Tracking number</div><div class="brg-mono" id="brg-trk" style="font-size:20px;font-weight:700">' + _brgEsc(p.trackingNumber || 'None yet') + '</div>'
    + '<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:8px;align-items:center">' + _brgChip(p.stage) + '<span class="brg-sub">COD ' + _brgEsc(brgFmtRs(p.cod)) + '</span><span class="brg-chip n">' + (test ? 'Test parcel' : 'Real parcel') + '</span></div>'
    + '<div class="brg-sub" style="margin-top:8px">' + (p.charges && isFinite(Number(p.charges.amount)) && p.charges.amount !== null ? 'Delivery charges ' + _brgEsc(brgFmtRs(p.charges.amount)) : 'Charges and invoices are in the Bridge portal.') + '</div></div>';
  if (_brgP.msg) h += _brgMsgHtml();
  if (!look) h += '<div class="brg-btns"><button class="brg-btn" data-brg="label"' + (_brgP.busy ? ' disabled' : '') + '>' + (_brgP.busy === 'label' ? 'Opening...' : 'Print label') + '</button>'
    + (canCancel ? '<button class="brg-btn danger" data-brg="askCancel"' + (_brgP.busy ? ' disabled' : '') + '>Cancel parcel</button>' : '') + '</div>';
  if (_brgP.cancelAsk && canCancel) h += '<div class="brg-strip" role="alert"><span>Cancel this parcel? This cannot be undone.</span><button class="brg-btn danger" data-brg="yesCancel"' + (_brgP.busy ? ' disabled' : '') + '>' + (_brgP.busy === 'cancel' ? 'Cancelling...' : 'Yes, cancel') + '</button><button class="brg-btn" data-brg="noCancel">Keep it</button></div>';
  if (!look && BRG_ADVICE_STAGES.indexOf(p.stage) >= 0) {
    h += '<div class="brg-title" style="margin-top:14px">Shipper advice</div><div class="brg-sub" style="margin-bottom:8px">Tell Bridge what to do with this parcel.</div>'
      + '<div class="brg-btns"><button class="brg-btn" data-brg="askAdvice" data-v="reattempt"' + (_brgP.busy ? ' disabled' : '') + '>Re-attempt</button><button class="brg-btn" data-brg="askAdvice" data-v="return"' + (_brgP.busy ? ' disabled' : '') + '>Return</button></div>';
    if (_brgP.adviceAsk) h += '<div class="brg-strip" role="alert"><span>' + (_brgP.adviceAsk === 'return' ? 'Send this parcel back? Bridge will return it to the warehouse.' : 'Ask Bridge to try delivering again?') + '</span><button class="brg-btn danger" data-brg="yesAdvice"' + (_brgP.busy ? ' disabled' : '') + '>' + (_brgP.busy === 'advise' ? 'Sending...' : 'Yes, send') + '</button><button class="brg-btn" data-brg="noAdvice">Not now</button></div>';
  }
  h += '<div class="brg-sub" style="margin-top:10px">' + (look ? 'Look only: this login cannot cancel, print labels or send advice. ' : canCancel ? 'Cancel works until the rider picks the parcel up. ' : 'This parcel can no longer be cancelled here. ') + 'One parcel per order, so booking again is blocked.</div>';
  h += '<div class="brg-title" style="margin-top:12px">History</div>' + _brgHistoryHtml(p);
  h += '<div class="brg-sub" style="margin-top:10px">Shipper advice list, complaints, COD settlement and invoices: ' + _brgPortalLink('Bridge portal') + '.</div>';
  return h;
}
function _brgCancelledHtml(p) {
  return '<div class="brg-sum"><div class="brg-sub">Tracking number</div><div class="brg-mono" id="brg-trk2" style="font-size:20px;font-weight:700;text-decoration:line-through">' + _brgEsc(p.trackingNumber) + '</div><div style="margin-top:8px"><span class="brg-chip n">Cancelled</span></div></div>'
    + '<div class="brg-sub">Cancelled by ' + _brgEsc(brgWho(p.cancel && p.cancel.by)) + ', ' + _brgEsc(brgFmtWhen(p.cancel && p.cancel.at, Date.now(), { withToday: true })) + '.' + (brgLookOnly() ? '' : ' You can book this order again.') + '</div>';
}
function _brgCheckHtml(p) {
  return '<div class="brg-err" role="alert"><b>Check the Bridge portal before doing anything else.</b> '
    + _brgEsc(p.stage === 'booking' ? 'A booking was started and never finished. The parcel may or may not exist.' : (p.message || 'Bridge\'s answer could not be read, so the parcel may exist.')) + ' Booking again is blocked until it is checked.</div>'
    + '<div class="brg-btns"><a class="brg-btn" href="' + BRG_PORTAL + '" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;text-decoration:none">Open the Bridge portal</a><button class="brg-btn" data-brg="reload">Reload</button></div>';
}

function _brgPaintPanel() {
  const el = document.getElementById('brg-panel');
  if (!el) return;
  if (_brgKitOn('booking')) { _brgKitPaint('booking', el, 'BridgeBooking', _brgKitPanelVm(), _brgKitActs, () => { _brgCss(); _brgPaintPanel(); }); return; }   // new look; off for everyone
  const p = _brgP.parcel;
  if (p === undefined) { el.innerHTML = '<div class="brg-card"><div class="brg-title">Book with Bridge</div><div class="brg-sub">Loading...</div></div>'; return; }
  // Not booked elsewhere? An order that another courier holds, with no Bridge record, gets no panel.
  if (!_brgP.parcelErr && !p && _brgP.olkStage !== 'Not booked') { el.innerHTML = ''; return; }
  if (brgLookOnly()) {   // QA: parcel and status only, no form, no buttons that change anything
    let lh = '<div class="brg-card"><div class="brg-title">Bridge parcel</div><div class="brg-note" role="status">Look only: this login can see the parcel but not book, cancel or print.</div>';
    if (_brgP.parcelErr) lh += '<div class="brg-err" role="alert"><b>' + (_brgP.parcelErr === 'rules' ? 'Parcel records are not readable for this login.' : 'The Bridge parcel record could not be read.') + '</b></div>';
    else if (p && p.stage === 'cancelled') lh += _brgCancelledHtml(p);
    else if (p && (p.stage === 'check_needed' || p.stage === 'booking' || p.stage === 'cancelling')) lh += _brgCheckHtml(p);
    else if (p && p.stage !== 'failed') lh += _brgBookedHtml(p);
    else lh += '<div class="brg-sub">' + (p ? 'Last booking failed: ' + _brgEsc(p.message || 'Bridge refused it.') : 'No Bridge parcel for this order.') + '</div>';
    el.innerHTML = lh + '</div>';
    return;
  }
  const mode = _brgMode();
  let h = '<div class="brg-card"><div class="brg-title">Book with Bridge</div>';
  if (_brgP.parcelErr === 'rules') h += '<div class="brg-err" role="alert"><b>Parcel records are not readable yet.</b> The read rule for <code>bridge_parcels</code> has not been published, so this screen cannot tell whether the order is already booked. Booking is switched off here until it is.</div>';
  else if (_brgP.parcelErr) h += '<div class="brg-err" role="alert"><b>The Bridge parcel record could not be read.</b> Booking is switched off here until it can. <button class="brg-btn" data-brg="reload" style="margin-left:6px">Try again</button></div>';
  else {
    h += _brgModeHtml(mode);
    if (_brgP.notice) h += '<div class="brg-note" role="status">' + _brgEsc(_brgP.notice) + '</div>';
    if (p && p.stage === 'cancelled') h += _brgCancelledHtml(p) + (_brgP.msg ? _brgMsgHtml() : '') + (_brgP.olkStage === 'Not booked' ? '<div class="brg-btns" style="margin-top:10px"><button class="brg-btn primary" data-brg="rebook">Book again</button></div>' : '');
    else if (p && (p.stage === 'check_needed' || p.stage === 'booking' || p.stage === 'cancelling')) h += _brgCheckHtml(p);
    else if (p && p.stage !== 'failed') h += _brgBookedHtml(p);
    else if (_brgP.step === 'confirm') h += _brgConfirmHtml();
    else h += _brgFormHtml();
  }
  el.innerHTML = h + '</div>';
}

/* ---- panel actions ---- */
async function _brgReloadParcel() {
  const key = _brgP.key, pr = await _brgReadParcel(key);
  if (_brgP.key !== key) return;
  _brgP.parcel = pr.ok ? pr.parcel : null; _brgP.parcelErr = pr.ok ? '' : (pr.denied ? 'rules' : 'read');
}
async function _brgDoBook() {
  const built = brgBuildBook(_brgForm(), _brgP.facts);
  if (!built.body) { _brgP.step = 'form'; _brgP.msg = { kind: 'errors', list: built.errors }; _brgPaintPanel(); return; }
  _brgP.busy = 'book'; _brgP.msg = null; _brgPaintPanel();
  const r = await _brgCall('bridge-book', built.body);
  _brgP.busy = '';
  if (r.ok && r.data.parcel) { if (r.data.mode === 'live' || r.data.mode === 'test') _brg.bookedMode = r.data.mode === 'live' ? 'live' : 'standin'; _brgP.parcel = brgRows([{ id: _brgP.key, data: () => r.data.parcel }])[0]; _brgP.step = 'form'; _brgP.ack = false; _brgP.msg = { kind: 'ok', text: (r.data.mode === 'live' ? 'Booked with Bridge.' : 'Test parcel booked. Nothing was sent to Bridge.') }; }
  else {
    const e = brgErrorText(r); _brgP.msg = { kind: 'err', text: e.text, detail: e.detail };
    await _brgReloadParcel();          // whatever happened, show what the record says now (a timeout may still have booked it)
    _brgP.step = 'form';
    if (r.data && r.data.parcel && !_brgP.parcel) _brgP.parcel = brgRows([{ id: _brgP.key, data: () => r.data.parcel }])[0];
  }
  _brgPaintPanel();
}
async function _brgDoCancel() {
  _brgP.busy = 'cancel'; _brgP.msg = null; _brgPaintPanel();
  const r = await _brgCall('bridge-cancel', { orderNumber: _brgP.key });
  _brgP.busy = ''; _brgP.cancelAsk = false;
  if (r.ok && r.data.parcel) { _brgP.parcel = brgRows([{ id: _brgP.key, data: () => r.data.parcel }])[0]; _brgP.msg = null; _brgP.notice = ''; }
  else { const e = brgErrorText(r); _brgP.msg = { kind: 'err', text: e.text, detail: e.detail }; await _brgReloadParcel(); }
  _brgPaintPanel();
}
async function _brgDoLabel() {
  _brgP.busy = 'label'; _brgP.msg = null; _brgPaintPanel();
  const w = typeof window !== 'undefined' && window.open ? window.open('', '_blank') : null;   // opened now, while the tap still counts, filled in below
  const r = await _brgCall('bridge-label', { orderNumber: _brgP.key });
  _brgP.busy = '';
  let url = '';
  if (r.ok && r.data.pdfBase64) {
    try { const bin = atob(r.data.pdfBase64), buf = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i); url = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' })); } catch (e) { url = ''; }
  } else if (r.ok && /^https:\/\//.test(String(r.data.url || ''))) url = r.data.url;
  if (url) {
    if (w) w.location.href = url; else { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.download = 'bridge-label-' + _brgP.key + '.pdf'; document.body.appendChild(a); a.click(); a.remove(); }
    _brgP.msg = { kind: 'ok', text: 'Label opened in a new tab.' };
  } else {
    if (w) w.close();
    const e = r.ok ? { text: BRG_MSG.label_unreadable, detail: '' } : brgErrorText(r); _brgP.msg = { kind: 'err', text: e.text, detail: e.detail };
  }
  _brgPaintPanel();
}
async function _brgDoAdvice() {
  const advice = _brgP.adviceAsk, p = _brgP.parcel;
  if (!advice || !p) return;
  _brgP.busy = 'advise'; _brgP.msg = null; _brgPaintPanel();
  const r = await _brgCall('bridge-advise', { orderNumber: _brgP.key, requestType: advice === 'return' ? '2' : '1', description: advice === 'return' ? 'Please return this parcel to the shipper.' : 'Please try delivering this parcel again.' });
  _brgP.busy = ''; _brgP.adviceAsk = '';
  if (r.ok) _brgP.msg = { kind: 'ok', text: (r.data.mode === 'live' ? 'Sent to Bridge: ' : 'Stand-in: nothing was sent to Bridge. ') + (advice === 'return' ? 'return the parcel.' : 'try delivery again.') };
  else { const e = brgErrorText(r); _brgP.msg = { kind: 'err', text: e.text, detail: e.detail }; }
  _brgPaintPanel();
}

/* ================== (b) Bridge section in Courier Performance ================== */
function brgSectionHTML() {
  _brgCss();
  if (!_brg.parcels && !_brg.parcelsBusy) _brgLoadParcels();
  if (_brgKitOn('parcels')) { setTimeout(_brgPaintSection, 0); return '<div id="brg-sec"></div>'; }
  return '<div class="brg brg-wrap" id="brg-sec">' + _brgSectionBody() + '</div>';
}
async function _brgLoadParcels() {
  _brg.parcelsBusy = true; _brg.parcelsErr = '';
  const info = _brgLoadInfo(false);
  try {
    const snap = await getDocs(query(collection(db, 'bridge_parcels'), orderBy('bookedAt', 'desc'), limit(BRG_PARCEL_LIMIT)));
    const docs = []; snap.forEach(d => docs.push({ id: d.id, data: () => d.data() }));
    _brg.parcels = brgRows(docs); _brg.parcelsAt = Date.now();
  } catch (e) { _brg.parcels = _brg.parcels || []; _brg.parcelsErr = e && e.code === 'permission-denied' ? 'rules' : 'read'; }
  await info;
  _brg.parcelsBusy = false;
  _brgPaintSection();
}
function _brgPaintSection() {
  const el = document.getElementById('brg-sec');
  if (el && _brgKitOn('parcels')) { _brgKitPaint('parcels', el, 'BridgeParcels', _brgKitParcelsVm(), _brgKitActs, () => { _brgCss(); _brgPaintSection(); }); return; }
  if (el) el.innerHTML = _brgSectionBody();
}
function _brgSectionBody() {
  const view = brgPingView(_brg.info, 0);
  const rows = _brg.parcels || [];
  const lastSync = rows.reduce((m, p) => Math.max(m, p.lastSyncAt), 0) || view.lastSync;
  let h = '';
  if (!_brg.parcels) return '<div class="brg-card"><div class="brg-sub">Loading Bridge parcels...</div></div>';
  if (_brg.parcelsErr === 'rules') h += '<div class="brg-err" role="alert"><b>Parcel records are not readable yet.</b> The read rule for <code>bridge_parcels</code> has not been published. Nothing is wrong with the parcels themselves.</div>';
  else if (_brg.parcelsErr) h += '<div class="brg-err" role="alert"><b>Bridge parcels could not be read.</b> <button class="brg-btn" data-brg="secRefresh" style="margin-left:6px">Try again</button></div>';
  if (view.mode === 'standin') h += '<div class="brg-mode standin" role="status"><span class="dot"></span><span class="t"><b>Stand-in mode: test parcels only</b>These rows are fake. Real parcels appear once booking is switched on.</span></div>';
  else if (view.mode === 'unknown' && rows.some(p => p.mode === 'test')) h += '<div class="brg-mode standin" role="status"><span class="dot"></span><span class="t"><b>Some rows are test parcels</b>They are marked Test in the table.</span></div>';
  const s = brgSummary(rows);
  h += '<div class="brg-tiles"><div class="brg-tile"><b>' + s.total + '</b><span>Parcels</span></div><div class="brg-tile"><b>' + s.moving + '</b><span>Still moving</span></div><div class="brg-tile"><b>' + s.delivered + '</b><span>Delivered</span></div><div class="brg-tile"><b>' + s.returned + '</b><span>Returned</span></div></div>';
  if (s.needsCheck) h += '<div class="brg-err" role="alert"><b>' + s.needsCheck + (s.needsCheck === 1 ? ' parcel needs' : ' parcels need') + ' a check.</b> Bridge\'s answer could not be read. Look for ' + (s.needsCheck === 1 ? 'it' : 'them') + ' in the ' + _brgPortalLink('Bridge portal') + '.</div>';
  const pipe = BRG_STAGES.filter(st => st.pipe || s.counts[st.key] > 0), max = Math.max(1, ...pipe.map(st => s.counts[st.key]));
  h += '<div class="brg-card"><div class="brg-title">Where parcels are</div>' + pipe.map(st => '<div class="brg-stage"><span>' + _brgEsc(st.label) + '</span><span class="bar"><i style="width:' + (s.counts[st.key] ? Math.max(2, 100 * s.counts[st.key] / max).toFixed(1) : 0) + '%;background:' + st.color + '"></i></span><span class="n">' + s.counts[st.key] + '</span></div>').join('')
    + '<div class="brg-sub" style="margin-top:8px">' + (lastSync ? 'Last sync ' + _brgEsc(brgFmtWhen(lastSync, Date.now(), { withTime: true })) + '. ' : 'No sync yet. ') + 'Statuses are fetched every 30 minutes, not live. COD still with moving parcels: ' + _brgEsc(brgFmtRs(s.codMoving)) + '.</div>'
    + '<div class="brg-btns" style="margin-top:8px"><button class="brg-btn" data-brg="secRefresh"' + (_brg.parcelsBusy ? ' disabled' : '') + '>' + (_brg.parcelsBusy ? 'Refreshing...' : 'Refresh') + '</button></div></div>';
  const filters = [['all', 'All'], ['moving', 'Moving'], ['delivered', 'Delivered'], ['returns', 'Returns'], ['cancelled', 'Cancelled'], ['check', 'Check needed']];
  h += '<div class="brg-pills" role="group" aria-label="Filter parcels">' + filters.map(f => '<button class="brg-pill" data-brg="secFilter" data-v="' + f[0] + '" aria-pressed="' + (_brg.filter === f[0]) + '">' + f[1] + '</button>').join('') + '</div>';
  const shown = brgFilterParcels(rows, _brg.filter), now = Date.now();
  h += '<div class="brg-card"><div class="brg-title">Parcels</div>';
  if (!shown.length) h += '<div class="brg-empty">' + (rows.length ? 'No parcels in this view.' : 'No Bridge parcels yet. Book one from Order Lookup.') + '</div>';
  else h += '<table><thead><tr><th>Tracking</th><th>Order</th><th>City</th><th>COD</th><th>Status</th><th>Updated</th></tr></thead><tbody>' + shown.map(p => '<tr><td data-l="Tracking" class="brg-mono">' + _brgEsc(p.trackingNumber || 'None') + (p.mode === 'test' ? ' <span class="brg-chip n" style="padding:1px 8px">Test</span>' : '') + '</td><td data-l="Order">#' + _brgEsc(p.orderNumber.replace(/^#/, '')) + '</td><td data-l="City">' + _brgEsc(p.cityName || 'Not saved') + '</td><td data-l="COD">' + _brgEsc(brgFmtRs(p.cod)) + '</td><td data-l="Status">' + _brgChip(p.stage) + (p.stage === 'unknown' && p.rawStatus ? '<div class="brg-sub">' + _brgEsc(p.rawStatus) + '</div>' : '') + '</td><td data-l="Updated">' + _brgEsc(brgFmtWhen(p.lastSyncAt || p.bookedAt, now)) + '</td></tr>').join('') + '</tbody></table>';
  h += '</div><div class="brg-sub">Shipper advice list, complaints, COD settlement and invoices are not shown here. Use the ' + _brgPortalLink('Bridge portal') + '.</div>';
  return h;
}

/* ================== (c) the Bridge connection card ================== */
/* Mount point for the Settings tab: an empty div plus a one-tick call to brgRenderConnectionCard once it is on the page. */
function brgMountHtml() { return brgCanLook() ? '<div id="brg-conn-mount"></div>' : ''; }
function brgScheduleConnectionCard() {
  if (!brgCanLook()) return;
  setTimeout(() => { const el = document.getElementById('brg-conn-mount'); if (el) brgRenderConnectionCard(el); }, 0);
}
function _brgConnHtml() {
  const rows = _brg.parcels || [];
  const v = brgPingView(_brg.info, rows.reduce((m, p) => Math.max(m, p.lastSyncAt), 0));
  const S = { connected: ['Connected', 'g'], standin: ['Stand-in', 'y'], none: ['Not configured', 'n'], unknown: [_brg.info ? 'Unknown' : 'Checking', 'n'] }[v.status];
  const chipOf = on => on === null ? '<span class="brg-chip n">Unknown</span>' : '<span class="brg-chip ' + (on ? 'g' : 'n') + '">' + (on ? 'Live' : 'Off') + '</span>';
  let banner;
  if (v.status === 'connected') banner = { cls: 'live', t: 'Connected, booking is live', x: 'Booking makes real parcels with real COD.' };
  else if (v.status === 'standin') banner = { cls: 'standin', t: 'Stand-in mode', x: 'Booking makes test numbers only.' };
  else if (v.status === 'none') banner = { cls: 'standin', t: 'Not configured', x: 'The client ID or token is missing in Netlify. Live booking is blocked. Stand-in booking still works for practice.' };
  else banner = { cls: 'live', t: _brg.info ? 'Could not read the connection status' : 'Checking the connection', x: _brg.info ? (v.detail || 'bridge-ping did not answer. Try Test connection.') : 'One moment.' };
  if (brgLookOnly()) {   // QA: nothing to ask the server, so only what the parcel records show
    return '<div class="brg-card" id="brg-conn"><div class="brg-title">Bridge connection</div>'
      + '<div class="brg-note" role="status">Look only: the connection is checked by the people who can book. This login does not call Bridge.</div>'
      + '<div class="brg-kv first"><div class="k">Last sync</div><div class="v">' + _brgEsc(v.lastSync ? brgFmtWhen(v.lastSync, Date.now(), { withTime: true, withToday: true }) : (_brg.parcels ? 'No sync yet' : 'Not reported')) + '</div></div>'
      + '<div class="brg-sub" style="margin-top:10px">What the connection does not cover (shipper advice list, complaints, COD settlement, invoices) is in the ' + _brgPortalLink('Bridge portal') + '.</div></div>';
  }
  let h = '<div class="brg-card" id="brg-conn"><div class="brg-title">Bridge connection</div>'
    + '<div class="brg-mode ' + banner.cls + '" role="status"><span class="dot"></span><span class="t"><b>' + _brgEsc(banner.t) + '</b>' + _brgEsc(banner.x) + '</span></div>'
    + '<div class="brg-kv first"><div class="k">Status</div><div class="v"><span class="brg-chip ' + S[1] + '">' + S[0] + '</span></div></div>'
    + '<div class="brg-kv"><div class="k">Client ID and token</div><div class="v">' + (v.hasCreds === null ? 'Not reported' : v.hasCreds ? 'Set in Netlify' : 'Missing in Netlify') + '</div><div class="h">Values are never shown here.</div></div>'
    + '<div class="brg-kv"><div class="k">Booking switch</div><div class="v">' + chipOf(v.bookingLive) + '</div><div class="h">Read only. Set in Netlify as BRIDGE_BOOKING_LIVE.</div></div>'
    + '<div class="brg-kv"><div class="k">Status sync writes</div><div class="v">' + chipOf(v.syncWrite) + '</div><div class="h">Read only. Set in Netlify as BRIDGE_SYNC_WRITE.</div></div>'
    + '<div class="brg-kv"><div class="k">Last sync</div><div class="v">' + _brgEsc(v.lastSync ? brgFmtWhen(v.lastSync, Date.now(), { withTime: true, withToday: true }) : (_brg.parcels ? 'No sync yet' : 'Not reported')) + '</div></div>'
    + '<div class="brg-kv"><div class="k">Last test</div><div class="v">' + _brgEsc(_brg.testAt ? brgFmtWhen(_brg.testAt, Date.now(), { withToday: true }) : 'Not run yet') + '</div></div>'
    + (brgLookOnly() ? '' : '<div class="brg-btns" style="margin-top:6px"><button class="brg-btn" data-brg="testConn"' + (_brg.testBusy ? ' disabled' : '') + '>' + (_brg.testBusy ? 'Testing...' : 'Test connection') + '</button></div>')
    + '<div class="brg-sub" id="brg-testout" style="margin-top:8px" role="status">' + _brgEsc(_brg.testOut) + '</div>'
    + '<div class="brg-sub" style="margin-top:10px">What the connection does not cover (shipper advice list, complaints, COD settlement, invoices) is in the ' + _brgPortalLink('Bridge portal') + '.</div></div>';
  return h;
}
function _brgPaintConn() {
  const el = _brg.cardEl;
  if (!el || el.isConnected === false) return;
  if (_brgKitOn('connection')) { _brgKitPaint('connection', el, 'BridgeConnection', _brgKitConnVm(), _brgKitActs, () => { _brgCss(); _brgPaintConn(); }); return; }
  el.innerHTML = _brgConnHtml();
}
/* The Settings screen of the new look (ui-kit CourierSettings) calls this with its #kit-courier-settings-extras box. */
function brgRenderBridgeCard(host) { if (host) brgRenderConnectionCard(host); }   // a plain function of a classic script, so window.brgRenderBridgeCard is it
/* One function, any container: the Settings page calls this with its mount point. */
async function brgRenderConnectionCard(containerEl) {
  if (!containerEl || !brgCanLook()) return;
  _brgCss();
  if (!_brgKitOn('connection')) containerEl.classList.add('brg', 'brg-wrap');
  _brg.cardEl = containerEl;
  _brgPaintConn();
  const sync = !_brg.parcels && !_brg.parcelsBusy ? _brgLoadParcels() : null;   // the last sync time comes from the parcels
  await _brgLoadInfo(false);
  if (_brg.cardEl === containerEl) _brgPaintConn();
  if (sync) { await sync; if (_brg.cardEl === containerEl) _brgPaintConn(); }
}
async function _brgTestConn() {
  _brg.testBusy = true; _brg.testOut = ''; _brgPaintConn();
  const r = await _brgLoadInfo(true), v = brgPingView(r, 0);
  _brg.testBusy = false; _brg.testAt = Date.now();
  if (!v.known) _brg.testOut = 'The server did not answer the connection test.' + (v.detail ? ' ' + v.detail : '');
  else if (v.hasCreds === false) _brg.testOut = 'No client ID or token is set, so Bridge was not called.';
  else if (v.hasCreds && !v.reachedBridge) _brg.testOut = 'Bridge did not answer the test. Check the client ID and token in Netlify.';
  else _brg.testOut = 'Bridge answered.' + (v.cityCount ? ' ' + v.cityCount + ' cities loaded.' : '') + (v.bookingLive ? '' : ' Booking is still in stand-in mode.');
  _brgPaintConn();
}

/* ================== NEW LOOK (kit screens BridgeBooking, BridgeParcels, BridgeConnection) ==================
   Flag keys 'Bridge:booking', 'Bridge:parcels', 'Bridge:connection' (js/kit-mount.js): off for everyone. The screens only draw plain data made here from the
   same state (_brgP, _brg) today's HTML is made from, and every button goes through _brgAct / _brgSetField: the same calls, checks, look-only gate and
   messages. Nothing here can switch booking on: that is BRIDGE_BOOKING_LIVE on the server, which this file only reads. If the kit fails, today's HTML is drawn. */
const _brgKitDown = {};   // a screen whose kit failed stays on today's HTML until the page is reloaded (the form keeps what was typed: it lives in _brgP.form)
function _brgKitOn(name) { return !_brgKitDown[name] && typeof kitMount === 'function' && typeof kitEnabled === 'function' && kitEnabled('Bridge:' + name) && brgCanLook(); }
function _brgKitPaint(name, el, screen, vm, actions, old) {
  if (name !== 'parcels') el.style.background = 'transparent';   // the card sits inside another card: no square corners behind it
  kitMount(el, screen, { vm, actions }, () => {
    _brgKitDown[name] = true;
    if (el.isConnected === false) return;
    if (typeof kitUnmount === 'function') kitUnmount(el);
    el.style.background = '';
    el.classList.add('brg', 'brg-wrap');
    old();
  }, 'Bridge:' + name);
}
const _brgTone = key => ({ g: 'cleared', y: 'pending', r: 'uncleared' })[brgStage(key).cls] || null;
const _brgKitActs = {
  act: (name, v) => { if (name === 'book' && (!_brgP.ack || _brgP.busy)) return; _brgAct(name, v || ''); },   // today's Book button is disabled until the amount is ticked: the same rule here
  field: (name, value) => _brgSetField(name, typeof value === 'boolean' ? '' : value, value === true),
  refresh: () => _brgAct('secRefresh', '')
};
function _brgKitParcelVm(p) {
  if (!p) return null;
  const now = Date.now(), can = !brgLookOnly(), ch = p.charges, hist = [{ text: 'Booked by ' + brgWho(p.bookedBy), when: brgFmtWhen(p.bookedAt, now, { withToday: true }), done: true }];
  if (p.cancel && p.cancel.at) hist.push({ text: 'Cancelled by ' + brgWho(p.cancel.by), when: brgFmtWhen(p.cancel.at, now, { withToday: true }), done: true });
  else if (p.stage === 'booked') hist.push({ text: 'Waiting for pickup', when: '', done: false });
  else if (p.rawStatus) hist.push({ text: p.rawStatus, when: p.lastSyncAt ? 'Checked ' + brgFmtWhen(p.lastSyncAt, now, { withToday: true }) : 'Not checked yet', done: true });
  return { stage: p.stage, label: brgStage(p.stage).label, tone: _brgTone(p.stage), tracking: p.trackingNumber, test: p.mode === 'test', cod: brgFmtRs(p.cod),
    charges: ch && isFinite(Number(ch.amount)) && ch.amount !== null ? brgFmtRs(ch.amount) : '', message: p.message, history: hist,
    canCancel: can && BRG_CANCELABLE.indexOf(p.stage) >= 0, canAdvise: can && BRG_ADVICE_STAGES.indexOf(p.stage) >= 0 };
}
/* The same decisions, in the same order, as _brgPaintPanel. */
function _brgKitPanelVm() {
  const p = _brgP.parcel, look = brgLookOnly(), mode = _brgMode(), stuck = !!p && ['check_needed', 'booking', 'cancelling'].indexOf(p.stage) >= 0;
  const view = p === undefined ? 'loading' : !_brgP.parcelErr && !p && _brgP.olkStage !== 'Not booked' ? 'none' : _brgP.parcelErr ? 'error' : p && p.stage === 'cancelled' ? 'cancelled' : stuck ? 'check'
    : p && p.stage !== 'failed' ? 'booked' : look ? 'empty' : _brgP.step === 'confirm' ? 'confirm' : 'form';
  const m = { view, look, order: _brgP.key, err: _brgP.parcelErr, mode, banner: brgModeBanner(mode), notice: _brgP.notice, msg: _brgP.msg ? Object.assign({}, _brgP.msg) : null, busy: _brgP.busy, parcel: _brgKitParcelVm(p), portal: BRG_PORTAL,
    cancelAsk: _brgP.cancelAsk, adviceAsk: _brgP.adviceAsk, canRebook: !look && _brgP.olkStage === 'Not booked', starting: !!p && p.stage === 'booking' };
  if (view === 'form' || view === 'confirm') {
    const f = _brgForm(), city = f.cityName || ((_brgP.cities || []).find(c => c.id === f.cityId) || {}).name || '';
    m.form = Object.assign({}, f, { cityName: city }); m.cities = _brgP.cities || []; m.citiesFail = _brgP.citiesFail; m.partPaid = !!_brgP.facts.partPaid; m.ack = _brgP.ack;
    m.orderName = _brgP.facts.name; m.codText = brgFmtRs(f.cod); m.failed = p && p.stage === 'failed' ? (p.message || 'Bridge refused it.') : '';
  }
  return m;
}
function _brgKitParcelsVm() {
  const view = brgPingView(_brg.info, 0), rows = _brg.parcels || [], s = brgSummary(rows), now = Date.now(), last = rows.reduce((a, p) => Math.max(a, p.lastSyncAt), 0) || view.lastSync;
  return { loading: !_brg.parcels, err: _brg.parcelsErr, busy: _brg.parcelsBusy, mode: view.mode, testRows: rows.some(p => p.mode === 'test'), total: s.total, moving: s.moving, delivered: s.delivered, returned: s.returned, needsCheck: s.needsCheck, codMoving: brgFmtRs(s.codMoving),
    syncText: last ? 'Last sync ' + brgFmtWhen(last, now, { withTime: true }) : 'No sync yet', full: rows.length >= BRG_PARCEL_LIMIT ? BRG_PARCEL_LIMIT : 0, portal: BRG_PORTAL, page: 25, filter: _brg.filter,
    stages: BRG_STAGES.filter(st => st.pipe || s.counts[st.key] > 0).map(st => ({ key: st.key, label: st.label, n: s.counts[st.key], tone: _brgTone(st.key) })),
    rows: rows.map(p => ({ id: String(p.id), order: '#' + p.orderNumber.replace(/^#/, ''), tracking: p.trackingNumber, test: p.mode === 'test', city: p.cityName, cod: p.cod, codText: brgFmtRs(p.cod), stage: p.stage, label: brgStage(p.stage).label, tone: _brgTone(p.stage), raw: p.rawStatus,
      groups: ['moving', 'delivered', 'returns', 'cancelled', 'check'].filter(f => brgFilterParcels([p], f).length), updated: p.lastSyncAt || p.bookedAt, updatedText: brgFmtWhen(p.lastSyncAt || p.bookedAt, now), bookedText: brgFmtWhen(p.bookedAt, now, { withTime: true, withToday: true }), by: brgWho(p.bookedBy), message: p.message })) };
}
function _brgKitConnVm() {
  const rows = _brg.parcels || [], v = brgPingView(_brg.info, rows.reduce((m, p) => Math.max(m, p.lastSyncAt), 0)), now = Date.now();
  return { look: brgLookOnly(), status: v.status, checking: !_brg.info, hasCreds: v.hasCreds, bookingLive: v.bookingLive, syncWrite: v.syncWrite, detail: v.detail, busy: _brg.testBusy, out: _brg.testOut, portal: BRG_PORTAL,
    lastSync: v.lastSync ? brgFmtWhen(v.lastSync, now, { withTime: true, withToday: true }) : (_brg.parcels ? 'No sync yet' : 'Not reported'), lastTest: _brg.testAt ? brgFmtWhen(_brg.testAt, now, { withToday: true }) : 'Not run yet' };
}

/* ================== events (delegated: one listener each, no window handlers) ================== */
function _brgOnInput(e) {
  const t = e.target; if (!t || !t.getAttribute) return;
  const f = t.getAttribute('data-brg-f'); if (!f || !_brgP.form && f !== 'ack') return;
  _brgSetField(f, t.value, !!t.checked);
}
/* One field of the booking form. Two callers: the typing listener above and the new-look panel. */
function _brgSetField(f, value, checked) {
  if (f === 'ack') { _brgP.ack = checked; const b = document.getElementById('brg-dobook'); if (b) b.disabled = !_brgP.ack || !!_brgP.busy; return; }
  const form = _brgForm();
  if (f === 'open') form.open = checked;
  else if (f === 'city') { const c = (_brgP.cities || []).find(x => x.id === value); form.cityId = c ? c.id : ''; form.cityName = c ? c.name : ''; }
  else if (f === 'filter') { form.filter = value; const sel = document.getElementById('brg-city'); if (sel) sel.innerHTML = _brgCityOptions(); }
  else form[f] = value;
}
function _brgOnClick(e) {
  const t = e.target && e.target.closest ? e.target.closest('[data-brg]') : null;
  if (!t || t.disabled) return;
  _brgAct(t.getAttribute('data-brg'), t.getAttribute('data-v') || '');
}
/* Every button of the panel, the section and the card. Two callers: the click listener above and the new look, so both do exactly the same thing. */
function _brgAct(act, v) {
  if (brgLookOnly() && ['secRefresh', 'secFilter', 'reload'].indexOf(act) < 0) return;   // look only: nothing here books, cancels, prints, advises or tests
  const paint = () => _brgPaintPanel();
  if (act === 'toReview') {
    const built = brgBuildBook(_brgForm(), _brgP.facts);
    if (!built.body) { _brgP.msg = { kind: 'errors', list: built.errors }; paint(); return; }
    _brgP.msg = null; _brgP.ack = false; _brgP.step = 'confirm'; paint();
  } else if (act === 'backForm') { _brgP.step = 'form'; _brgP.msg = null; paint(); }
  else if (act === 'book') _brgDoBook();
  else if (act === 'askCancel') { _brgP.cancelAsk = true; _brgP.msg = null; paint(); }
  else if (act === 'noCancel') { _brgP.cancelAsk = false; paint(); }
  else if (act === 'yesCancel') _brgDoCancel();
  else if (act === 'label') _brgDoLabel();
  else if (act === 'askAdvice') { _brgP.adviceAsk = v; _brgP.msg = null; paint(); }
  else if (act === 'noAdvice') { _brgP.adviceAsk = ''; paint(); }
  else if (act === 'yesAdvice') _brgDoAdvice();
  else if (act === 'rebook') { _brgP.parcel = null; _brgP.notice = 'The cancelled parcel is kept in the history. A new booking replaces it.'; _brgP.step = 'form'; _brgP.msg = null; _brgP.form = null; _brgP.ack = false; paint(); if (!(_brgP.cities || []).length) _brgLoadCities().then(c => { _brgP.cities = c; _brgP.citiesFail = !c.length; paint(); }); }
  else if (act === 'reload') { _brgP.parcel = undefined; paint(); _brgReloadParcel().then(paint); }
  else if (act === 'retryCities') { _brgP.citiesFail = false; _brgP.cities = null; paint(); _brgLoadCities().then(c => { _brgP.cities = c; _brgP.citiesFail = !c.length; paint(); }); }
  else if (act === 'secRefresh') { _brg.parcelsBusy = true; _brgPaintSection(); _brgLoadParcels(); }
  else if (act === 'secFilter') { _brg.filter = v || 'all'; _brgPaintSection(); }
  else if (act === 'testConn') _brgTestConn();
}
if (typeof document !== 'undefined' && !_brg.wired) {
  _brg.wired = true;
  document.addEventListener('click', _brgOnClick);
  document.addEventListener('input', _brgOnInput);
  document.addEventListener('change', _brgOnInput);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { BRG_USERS, BRG_STAGES, BRG_PORTAL, brgCanBook, brgCanLook, brgLookOnly, brgFmtRs, brgStage, brgFmtWhen, brgWho, brgOrderKey, brgOrderFacts, brgBuildBook, brgPingView, brgErrorText, brgSummary, brgFilterParcels, brgRows, brgModeBanner, BRG_MSG, BRG_CANCELABLE, BRG_ADVICE_STAGES };
}
