/* Groovy Operations — gp-extras.js — Gate Pass Stage 10: four optional extras, each OFF until a settings owner switches it on.
   Plain global JS (no modules), loaded after js/gp-edit.js. Names `gpx` / `_gpx` / `GPX_`, CSS `.gpx-` (css/main.css block
   "gatepass-extras"), tokens only. NO Urdu, NO emoji, NO native dialogs. Every stored string is escaped.

   The extras (flag = a boolean in gp_settings/main, stored only when true; settable only on the Gate Pass settings page by
   afnan, ammar, mustafa):
     extraQr       a QR code on the gate pass PDF that opens the pass (#gp=<GP number>)
     extraBarcode  a Code 128 barcode of the GP number on the PDF, readable by a hand scanner
     extraGateOut  a "Mark as gone" action: who let the pass leave the gate, recorded ONCE   -> pass field `gateOut`
     extraPhotos   up to 6 photos on a pass (Cloudinary)                                       -> pass field `photos`
   With every flag off (the default) nothing here changes anything: gpxPdfExtras() answers {} (the PDF is call-for-call what it
   was), gpxDetailHtml() answers '' and the wrappers add nothing.

   The print engine never learns a library: THIS file builds the QR matrix (vendored qrcode-generator) and the barcode bars
   (vendored JsBarcode, object renderer) and hands the engine plain arrays (data.qr, data.barcode) plus ready text.

   Writes (every one is a transaction that re-reads the pass):
     add gate-out    writes ONLY { gateOut:{at,by,byName,note?} }. Refused when one is already there (never overwritten).
     add a photo     writes ONLY { photos:[...old, {url,at,by}] }, at most 6, anchored https://res.cloudinary.com/ URL.
     clear gate-out  owners (afnan, ammar) with a reason: { gateOut:null } + rev + 1 + log (the Stage 3 edit-log style).
     remove a photo  the four who may manage (gpeCan 'edit') with a reason: { photos } + rev + 1 + log.
   Until the Stage 9 rules are published the current rules still allow these writes (signedIn()); the Stage 9 rules gate them.
   Hooks into other files are typeof-guarded one-liners (gp-parties settings page, gatepass.js generateGPPdf); the drawer and the
   Out-now row are extended by WRAPPING gp-nav's gpnDetailBodyHtml / gpnOutRowHtml (gpxInstall), so this file needs no edit of
   gp-nav.js and a build without gp-nav simply has no drawer to extend. */

const GPX_PHOTO_MAX = 6;
const GPX_PHOTO_BYTES = 10 * 1024 * 1024;
const GPX_REASON_MIN = 3;
const GPX_REASON_MAX = 300;
const GPX_NOTE_MAX = 200;
const GPX_LOG_MAX = 50;
const GPX_OWNERS = ['afnan', 'ammar'];
const GPX_FLAGS = [['qr', 'extraQr'], ['gateOut', 'extraGateOut'], ['photos', 'extraPhotos'], ['barcode', 'extraBarcode']];
const GPX_LABELS = {
  extraQr: ['QR code on the PDF', 'A small QR code on the gate pass PDF. Scanning it opens the pass in this app.'],
  extraBarcode: ['Barcode on the PDF', 'A Code 128 barcode of the GP number on the PDF. A hand scanner types the number into the find box.'],
  extraGateOut: ['Gate out tick', 'Anyone signed in can mark a pass as gone. It is recorded once and shown on the pass and the PDF.'],
  extraPhotos: ['Photos on a pass', 'Attach up to 6 photos to a pass (camera or file, up to 10 MB each).']
};
const _gpx = { busy: {}, msg: {}, open: {}, viewer: null, installed: false };

function _gpxEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function _gpxSid(id) { return String(id == null ? '' : id).replace(/[^A-Za-z0-9_-]/g, ''); }
function _gpxMe() { try { return (typeof session !== 'undefined' && session && session.u) ? String(session.u).trim().toLowerCase() : ''; } catch (e) { return ''; } }
function _gpxMeName() { try { return (typeof session !== 'undefined' && session && (session.name || session.u)) ? String(session.name || session.u) : ''; } catch (e) { return ''; } }
function _gpxPasses() { return (typeof allPasses !== 'undefined' && Array.isArray(allPasses)) ? allPasses : []; }
function _gpxFind(id) { return _gpxPasses().find(p => p && p.id === id) || null; }
function _gpxToast(msg, err) { try { if (typeof showToast === 'function') showToast(msg, !!err); } catch (e) { /* silent */ } }

/* ── flags ─────────────────────────────────────────────────────────────────────────────────────────────────── */
// The flags of the settings that were READ. Settings not read (the page never opened, a refused read) = every flag off.
function gpxFlags(values) {
  const out = { qr: false, gateOut: false, photos: false, barcode: false };
  let v = values;
  if (v === undefined) {
    try { if (typeof _gpp !== 'undefined' && _gpp.settingsLoaded && typeof gppSettings === 'function') v = gppSettings(); } catch (e) { v = null; }
  }
  if (!v || typeof v !== 'object') return out;
  GPX_FLAGS.forEach(f => { out[f[0]] = v[f[1]] === true; });
  return out;
}

/* ── the pass link, the QR matrix, the barcode bars (all built here, never in the engine) ───────────────────── */
function gpxPassUrl(id) {
  let base = '/';
  try { base = String(location.origin || '') + String(location.pathname || '/'); } catch (e) { /* silent */ }
  return base + '#gp=' + encodeURIComponent(String(id || ''));
}
function gpxQrMatrix(text) {
  if (typeof qrcode !== 'function') return null;
  try {
    const q = qrcode(0, 'M'); q.addData(String(text)); q.make();
    const n = q.getModuleCount(), m = [];
    for (let r = 0; r < n; r++) { const row = []; for (let c = 0; c < n; c++) row.push(!!q.isDark(r, c)); m.push(row); }
    return m;
  } catch (e) { return null; }
}
// Code 128 bars of `text`: an array of 1 (bar) and 0 (space) modules, quiet zones NOT included. null when the text is not
// plain printable ASCII or the library is not loaded. JsBarcode's object renderer is used; nothing is drawn by it.
function gpxBarcodeBars(text) {
  const t = String(text == null ? '' : text);
  if (!t || t.length > 24 || !/^[\x20-\x7e]+$/.test(t)) return null;
  if (typeof JsBarcode !== 'function') return null;
  try {
    const o = {}; JsBarcode(o, t, { format: 'CODE128' });
    const e = o.encodings && o.encodings[0];
    if (!e || typeof e.data !== 'string' || !/^[01]+$/.test(e.data)) return null;
    return e.data.split('').map(c => c === '1' ? 1 : 0);
  } catch (err) { return null; }
}

/* ── the PDF side: what to ADD to the data handed to printDocument ({} when everything is off) ─────────────── */
function gpxAtText(ms) {
  const n = Number(ms); if (!isFinite(n) || n <= 0) return '';
  const iso = new Date(n + 5 * 3600000).toISOString();           // Pakistan time, UTC+5, no daylight saving
  return iso.slice(0, 10) + ' ' + iso.slice(11, 16);
}
function gpxGateOutValid(g) { return !!g && typeof g === 'object' && !Array.isArray(g) && Number.isFinite(g.at) && g.at > 0 && typeof g.by === 'string' && !!g.by; }
function gpxPdfExtras(gp, flags) {
  const out = {};
  if (!gp || !gp.id) return out;
  const f = flags || gpxFlags();
  if (f.qr) { const m = gpxQrMatrix(gpxPassUrl(gp.id)); if (m) out.qr = m; }
  if (f.barcode) { const b = gpxBarcodeBars(gp.id); if (b) { out.barcode = b; out.barcodeText = String(gp.id); } }
  // pieces of a new-style PO to a vendor: always the PO number, as on the PO sheet, so it can be scanned when they come back
  const po = typeof vgpKindOf === 'function' && vgpKindOf(gp) && typeof allPOs !== 'undefined' && Array.isArray(allPOs) ? allPOs.find(p => p && p.id === gp.poId) : null;
  if (po && po.flow === 2) { const b = gpxBarcodeBars(po.id); if (b) { out.barcode = b; out.barcodeText = po.id; } }
  if (f.gateOut && gpxGateOutValid(gp.gateOut)) {
    out.gateOutText = 'Left the gate ' + gpxAtText(gp.gateOut.at);
    out.gateOutBy = String(gp.gateOut.byName || gp.gateOut.by).slice(0, 40);
  }
  return out;
}

/* ── gate out: pure plans ──────────────────────────────────────────────────────────────────────────────────── */
function gpxGateOutPlan(live, ctx) {
  ctx = ctx || {};
  if (!live) return { ok: false, code: 'missing', error: 'This pass is no longer on file. Nothing was saved.' };
  if (live.voided) return { ok: false, code: 'void', error: (live.id || 'This pass') + ' was removed (void). Nothing was saved.' };
  if (gpxGateOutValid(live.gateOut)) return { ok: false, code: 'already', error: (live.id || 'This pass') + ' was already marked as gone by ' + (live.gateOut.byName || live.gateOut.by) + ' at ' + gpxAtText(live.gateOut.at) + '. Nothing was changed.' };
  const who = ctx.who || {};
  if (!who.u) return { ok: false, code: 'forbidden', error: 'Sign in first.' };
  const note = String(ctx.note == null ? '' : ctx.note).trim();
  if (note.length > GPX_NOTE_MAX) return { ok: false, code: 'note', error: 'The note is too long (most ' + GPX_NOTE_MAX + ' characters).' };
  const g = { at: ctx.now || Date.now(), by: String(who.u), byName: String(who.name || who.u).slice(0, 60) };
  if (note) g.note = note;
  return { ok: true, patch: { gateOut: g } };
}
function gpxCanClearGateOut(u) { const x = String(u || '').trim().toLowerCase(); return !!x && (GPX_OWNERS.indexOf(x) >= 0 || typeof gvUserHasRole === 'function' && gvUserHasRole(x, 'own')); }
function gpxCanRemovePhoto(u, pass) { try { return typeof gpeCan === 'function' && gpeCan('edit', u, pass); } catch (e) { return false; } }
function gpxClearPlan(live, ctx) {
  ctx = ctx || {};
  if (!live) return { ok: false, code: 'missing', error: 'This pass is no longer on file. Nothing was saved.' };
  const who = ctx.who || {};
  if (!gpxCanClearGateOut(who.u)) return { ok: false, code: 'forbidden', error: 'Only Afnan and Ammar can clear a gate-out mark.' };
  if (!gpxGateOutValid(live.gateOut)) return { ok: false, code: 'none', error: (live.id || 'This pass') + ' is not marked as gone. Nothing was changed.' };
  const reason = String(ctx.reason == null ? '' : ctx.reason).trim();
  if (reason.length < GPX_REASON_MIN) return { ok: false, code: 'reason', error: 'Write the reason (at least ' + GPX_REASON_MIN + ' characters).' };
  if (reason.length > GPX_REASON_MAX) return { ok: false, code: 'reason', error: 'The reason is too long (most ' + GPX_REASON_MAX + ' characters).' };
  const now = ctx.now || Date.now();
  const entry = { at: now, by: who.u, byName: who.name || who.u, action: 'gateout-clear', reason, was: { at: live.gateOut.at, by: live.gateOut.by } };
  const log = (Array.isArray(live.log) ? live.log : []).concat([entry]).slice(-GPX_LOG_MAX);
  return { ok: true, patch: { gateOut: null, updatedAt: now, updatedBy: who.name || who.u, rev: (parseInt(live.rev, 10) || 0) + 1, log } };
}

/* ── photos: pure helpers ──────────────────────────────────────────────────────────────────────────────────── */
// Only an anchored https://res.cloudinary.com/ address is ever used as an image source.
function gpxPhotoUrlOk(u) { return typeof u === 'string' && u.length <= 600 && /^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9._~:\/?#@!$&'()*+,;=%\-\[\]]+$/.test(u) && !/[\s"'<>\\]/.test(u); }
function gpxPhotosOf(p) {
  const l = p && Array.isArray(p.photos) ? p.photos : [];
  return l.filter(x => x && typeof x === 'object' && gpxPhotoUrlOk(x.url)).slice(0, GPX_PHOTO_MAX);
}
function gpxFileProblem(file) {
  if (!file) return 'No file was chosen.';
  const type = String(file.type || '');
  if (!/^image\//i.test(type)) return 'Only pictures can be attached (this one is "' + (type || 'unknown') + '").';
  if (!(Number(file.size) > 0)) return 'This picture is empty.';
  if (Number(file.size) > GPX_PHOTO_BYTES) return 'This picture is too big: ' + (Number(file.size) / 1048576).toFixed(1) + ' MB. The most is 10 MB.';
  return '';
}
// Cloudinary delivery transform for a small square thumbnail; any other URL shape is used as stored. Unverified against the live account.
function gpxThumbUrl(u) {
  if (!gpxPhotoUrlOk(u)) return '';
  return u.indexOf('/image/upload/') > 0 ? u.replace('/image/upload/', '/image/upload/c_fill,w_160,h_160,f_auto,q_auto/') : u;
}
function gpxPhotoAddPlan(live, ctx) {
  ctx = ctx || {};
  if (!live) return { ok: false, code: 'missing', error: 'This pass is no longer on file. Nothing was saved.' };
  if (live.voided) return { ok: false, code: 'void', error: (live.id || 'This pass') + ' was removed (void). Nothing was saved.' };
  const who = ctx.who || {};
  if (!who.u) return { ok: false, code: 'forbidden', error: 'Sign in first.' };
  if (!gpxPhotoUrlOk(ctx.url)) return { ok: false, code: 'url', error: 'The picture address was not accepted. Nothing was saved.' };
  const cur = Array.isArray(live.photos) ? live.photos.filter(x => x && typeof x === 'object') : [];
  if (cur.length >= GPX_PHOTO_MAX) return { ok: false, code: 'full', error: (live.id || 'This pass') + ' already has ' + GPX_PHOTO_MAX + ' photos. Remove one first.' };
  if (cur.some(x => x.url === ctx.url)) return { ok: false, code: 'dup', error: 'That picture is already attached.' };
  return { ok: true, patch: { photos: cur.concat([{ url: ctx.url, at: ctx.now || Date.now(), by: String(who.u) }]) } };
}
function gpxPhotoRemovePlan(live, ctx) {
  ctx = ctx || {};
  if (!live) return { ok: false, code: 'missing', error: 'This pass is no longer on file. Nothing was saved.' };
  const who = ctx.who || {};
  if (!gpxCanRemovePhoto(who.u, live)) return { ok: false, code: 'forbidden', error: 'Only Abbas, Mustafa, Afnan and Ammar can remove a photo.' };
  const reason = String(ctx.reason == null ? '' : ctx.reason).trim();
  if (reason.length < GPX_REASON_MIN) return { ok: false, code: 'reason', error: 'Write the reason (at least ' + GPX_REASON_MIN + ' characters).' };
  if (reason.length > GPX_REASON_MAX) return { ok: false, code: 'reason', error: 'The reason is too long (most ' + GPX_REASON_MAX + ' characters).' };
  const cur = Array.isArray(live.photos) ? live.photos.filter(x => x && typeof x === 'object') : [];
  const i = cur.findIndex(x => x.url === ctx.url);
  if (i < 0) return { ok: false, code: 'gone', error: 'That photo is not on the pass any more. Nothing was changed.' };
  const now = ctx.now || Date.now();
  const entry = { at: now, by: who.u, byName: who.name || who.u, action: 'photo-remove', reason, photoBy: String(cur[i].by || ''), photoAt: cur[i].at || null };
  const log = (Array.isArray(live.log) ? live.log : []).concat([entry]).slice(-GPX_LOG_MAX);
  const photos = cur.slice(0, i).concat(cur.slice(i + 1));
  return { ok: true, patch: { photos, updatedAt: now, updatedBy: who.name || who.u, rev: (parseInt(live.rev, 10) || 0) + 1, log } };
}

/* ── writers (never throw: {ok,...}) ───────────────────────────────────────────────────────────────────────── */
function _gpxWho() { return { u: _gpxMe(), name: _gpxMeName() || _gpxMe() }; }
function _gpxApply(id, patch) { const p = _gpxFind(id); if (p) Object.assign(p, patch); }
async function _gpxTx(id, planFn) {
  const ref = doc(db, 'gatepasses', id);
  let plan = null;
  await runTransaction(db, async tx => {
    const s = await tx.get(ref);
    const live = (s && typeof s.exists === 'function' && s.exists()) ? Object.assign({ id }, s.data()) : null;
    plan = planFn(live);
    if (!plan.ok) return;                    // nothing is written; the refusal is the result
    tx.update(ref, plan.patch);
  });
  return plan;
}
function _gpxFail(e) { return { ok: false, code: 'failed', error: 'Not saved: ' + String((e && e.message) || e).replace(/\.+$/, '') + '. Nothing was saved.' }; }
function _gpxBusyTry(key) { if (_gpx.busy[key]) return false; _gpx.busy[key] = true; return true; }

async function gpxMarkGone(id, input) {
  input = input || {};
  if (!gpxFlags().gateOut) return { ok: false, code: 'off', error: 'The gate-out tick is switched off in the Gate Pass settings.' };
  if (!id) return { ok: false, code: 'missing', error: 'No pass.' };
  if (!_gpxBusyTry('go:' + id)) return { ok: false, code: 'busy', error: 'Already saving ' + id + '. Wait a moment.' };
  const who = _gpxWho();
  try {
    const r = await _gpxTx(id, live => gpxGateOutPlan(live, { who, note: input.note, now: Date.now() }));
    if (r.ok) { _gpxApply(id, r.patch); try { if (typeof logActivity === 'function') await logActivity('Gate pass marked as gone', id + ' by ' + who.name); } catch (e) { /* silent */ } }
    return r;
  } catch (e) { return _gpxFail(e); } finally { delete _gpx.busy['go:' + id]; }
}
async function gpxClearGateOut(id, input) {
  input = input || {};
  if (!gpxCanClearGateOut(_gpxMe())) return { ok: false, code: 'forbidden', error: 'Only Afnan and Ammar can clear a gate-out mark.' };
  if (!_gpxBusyTry('gc:' + id)) return { ok: false, code: 'busy', error: 'Already saving ' + id + '. Wait a moment.' };
  const who = _gpxWho();
  try {
    const r = await _gpxTx(id, live => gpxClearPlan(live, { who, reason: input.reason, now: Date.now() }));
    if (r.ok) { _gpxApply(id, r.patch); try { if (typeof logActivity === 'function') await logActivity('Gate-out mark cleared', id + ' by ' + who.name + ' - ' + String(input.reason).trim()); } catch (e) { /* silent */ } }
    return r;
  } catch (e) { return _gpxFail(e); } finally { delete _gpx.busy['gc:' + id]; }
}
// Upload one picture and attach it. `upload` defaults to the app's own uploadToCloudinary (unsigned preset, image only).
async function gpxAddPhoto(id, file, opt) {
  opt = opt || {};
  if (!gpxFlags().photos) return { ok: false, code: 'off', error: 'Photos are switched off in the Gate Pass settings.' };
  if (!_gpxMe()) return { ok: false, code: 'forbidden', error: 'Sign in first.' };
  const bad = gpxFileProblem(file); if (bad) return { ok: false, code: 'file', error: bad };
  const known = _gpxFind(id);
  if (known && known.voided) return { ok: false, code: 'void', error: id + ' was removed (void). Nothing was saved.' };
  if (known && gpxPhotosOf(known).length >= GPX_PHOTO_MAX) return { ok: false, code: 'full', error: id + ' already has ' + GPX_PHOTO_MAX + ' photos. Remove one first.' };
  if (!_gpxBusyTry('ph:' + id)) return { ok: false, code: 'busy', error: 'A picture is already being added to ' + id + '. Wait a moment.' };
  const who = _gpxWho();
  try {
    const up = opt.upload || (typeof uploadToCloudinary === 'function' ? uploadToCloudinary : null);
    if (!up) return { ok: false, code: 'upload', error: 'Picture upload is not available. Nothing was saved.' };
    let url = '';
    try { url = await up(file); } catch (e) { return { ok: false, code: 'upload', error: 'The picture did not upload: ' + String((e && e.message) || e) + '. Nothing was saved.' }; }
    if (!gpxPhotoUrlOk(url)) return { ok: false, code: 'url', error: 'The upload answered with an address that is not accepted. Nothing was saved.' };
    const r = await _gpxTx(id, live => gpxPhotoAddPlan(live, { who, url, now: Date.now() }));
    if (r.ok) _gpxApply(id, r.patch);
    return r;
  } catch (e) { return _gpxFail(e); } finally { delete _gpx.busy['ph:' + id]; }
}
async function gpxRemovePhoto(id, url, input) {
  input = input || {};
  if (!gpxCanRemovePhoto(_gpxMe(), _gpxFind(id))) return { ok: false, code: 'forbidden', error: 'Only Abbas, Mustafa, Afnan and Ammar can remove a photo.' };
  if (!_gpxBusyTry('pr:' + id)) return { ok: false, code: 'busy', error: 'Already saving ' + id + '. Wait a moment.' };
  const who = _gpxWho();
  try {
    const r = await _gpxTx(id, live => gpxPhotoRemovePlan(live, { who, url, reason: input.reason, now: Date.now() }));
    if (r.ok) { _gpxApply(id, r.patch); try { if (typeof logActivity === 'function') await logActivity('Gate pass photo removed', id + ' by ' + who.name + ' - ' + String(input.reason).trim()); } catch (e) { /* silent */ } }
    return r;
  } catch (e) { return _gpxFail(e); } finally { delete _gpx.busy['pr:' + id]; }
}

/* ── the pass detail section (appended to gp-nav's drawer body) ─────────────────────────────────────────── */
function _gpxIcon(name) {
  const P = {
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    exit: '<path d="M9 4H5v16h4"/><path d="M13 8l4 4-4 4"/><path d="M17 12H8"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    image: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="M5 17l5-5 4 4 2-2 3 3"/>'
  };
  return '<svg class="gpx-ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[name] || '') + '</svg>';
}
function _gpxBtn(icon, text, onclick, cls, disabled) {
  return '<button type="button" class="gpx-btn ' + (cls || '') + '" onclick="' + onclick + '"' + (disabled ? ' disabled' : '') + '>' + _gpxIcon(icon) + '<span>' + _gpxEsc(text) + '</span></button>';
}
function gpxGateOutHtml(p) {
  const sid = _gpxSid(p.id), g = p.gateOut, h = ['<section class="gpx-sec" id="gpx-go-' + sid + '"><h3 class="gpx-h3">Gate</h3>'];
  const m = _gpx.msg['go:' + p.id];
  if (gpxGateOutValid(g)) {
    h.push('<div class="gpx-state gpx-ok" role="status">' + _gpxIcon('exit') + '<span>Left the gate ' + _gpxEsc(gpxAtText(g.at)) + ' · marked by ' + _gpxEsc(g.byName || g.by) + '</span></div>');
    if (g.note) h.push('<div class="gpx-note">' + _gpxEsc(g.note) + '</div>');
    if (gpxCanClearGateOut(_gpxMe())) {
      if (_gpx.open['gc:' + p.id]) h.push('<div class="gpx-form"><label class="gpx-lab" for="gpx-gc-reason-' + sid + '">Reason for clearing the mark (required)</label><textarea id="gpx-gc-reason-' + sid + '" class="gpx-in" rows="2" maxlength="' + GPX_REASON_MAX + '"></textarea><div class="gpx-row">'
        + _gpxBtn('exit', 'Clear the mark', 'window.gpxClearGo(\'' + sid + '\')', 'gpx-danger', !!_gpx.busy['gc:' + p.id]) + _gpxBtn('close', 'Cancel', 'window.gpxClearOpen(\'' + sid + '\',false)') + '</div></div>');
      else h.push('<div class="gpx-row">' + _gpxBtn('close', 'Clear the mark', 'window.gpxClearOpen(\'' + sid + '\',true)') + '</div>');
    }
  } else if (p.voided) {
    h.push('<div class="gpx-state">This pass was removed, so it cannot be marked as gone.</div>');
  } else {
    h.push('<div class="gpx-state">Not marked as gone yet.</div>');
    h.push('<div class="gpx-form"><label class="gpx-lab" for="gpx-go-note-' + sid + '">Note (optional)</label><input id="gpx-go-note-' + sid + '" class="gpx-in" maxlength="' + GPX_NOTE_MAX + '" autocomplete="off">'
      + '<div class="gpx-row">' + _gpxBtn('exit', 'Mark as gone', 'window.gpxGone(\'' + sid + '\')', 'gpx-primary', !!_gpx.busy['go:' + p.id]) + '</div></div>');
  }
  if (m) h.push('<div class="' + (m.err ? 'gpx-err' : 'gpx-okmsg') + '" role="' + (m.err ? 'alert' : 'status') + '">' + _gpxEsc(m.text) + '</div>');
  h.push('</section>');
  return h.join('');
}
function gpxPhotosHtml(p) {
  const sid = _gpxSid(p.id), list = gpxPhotosOf(p), canRemove = gpxCanRemovePhoto(_gpxMe(), p), m = _gpx.msg['ph:' + p.id];
  const h = ['<section class="gpx-sec" id="gpx-ph-' + sid + '"><h3 class="gpx-h3">Photos (' + list.length + ' of ' + GPX_PHOTO_MAX + ')</h3>'];
  if (list.length) {
    h.push('<div class="gpx-thumbs">' + list.map((x, i) => {
      const t = gpxThumbUrl(x.url);
      return '<div class="gpx-thumb"><button type="button" class="gpx-thumbbtn" onclick="window.gpxView(\'' + sid + '\',' + i + ')" aria-label="Open photo ' + (i + 1) + ' of ' + list.length + '">'
        + '<img src="' + _gpxEsc(t) + '" data-o="' + _gpxEsc(x.url) + '" alt="Photo ' + (i + 1) + '" loading="lazy" onerror="if(this.dataset.o&&this.src!==this.dataset.o){this.src=this.dataset.o}"></button>'
        + (canRemove ? '<button type="button" class="gpx-x" onclick="window.gpxPhotoRemoveOpen(\'' + sid + '\',' + i + ')" aria-label="Remove photo ' + (i + 1) + '">' + _gpxIcon('close') + '<span>Remove</span></button>' : '') + '</div>';
    }).join('') + '</div>');
  } else h.push('<div class="gpx-state">No photos yet.</div>');
  const rm = _gpx.open['pr:' + p.id];
  if (rm != null && canRemove && list[rm]) h.push('<div class="gpx-form"><label class="gpx-lab" for="gpx-pr-reason-' + sid + '">Reason for removing photo ' + (rm + 1) + ' (required)</label><textarea id="gpx-pr-reason-' + sid + '" class="gpx-in" rows="2" maxlength="' + GPX_REASON_MAX + '"></textarea><div class="gpx-row">'
    + _gpxBtn('close', 'Remove the photo', 'window.gpxPhotoRemoveGo(\'' + sid + '\',' + rm + ')', 'gpx-danger', !!_gpx.busy['pr:' + p.id]) + _gpxBtn('close', 'Cancel', 'window.gpxPhotoRemoveOpen(\'' + sid + '\',-1)') + '</div></div>');
  if (!p.voided && list.length < GPX_PHOTO_MAX) {
    const busy = !!_gpx.busy['ph:' + p.id];
    h.push('<div class="gpx-row">'
      + '<label class="gpx-btn gpx-primary' + (busy ? ' gpx-dis' : '') + '" for="gpx-cam-' + sid + '">' + _gpxIcon('camera') + '<span>' + (busy ? 'Uploading…' : 'Take a photo') + '</span></label>'
      + '<input id="gpx-cam-' + sid + '" class="gpx-file" type="file" accept="image/*" capture="environment" onchange="window.gpxPicked(\'' + sid + '\',this)"' + (busy ? ' disabled' : '') + '>'
      + '<label class="gpx-btn' + (busy ? ' gpx-dis' : '') + '" for="gpx-file-' + sid + '">' + _gpxIcon('image') + '<span>Choose pictures</span></label>'
      + '<input id="gpx-file-' + sid + '" class="gpx-file" type="file" accept="image/*" multiple onchange="window.gpxPicked(\'' + sid + '\',this)"' + (busy ? ' disabled' : '') + '></div>');
  } else if (list.length >= GPX_PHOTO_MAX) h.push('<div class="gpx-state">The limit of ' + GPX_PHOTO_MAX + ' photos is reached.</div>');
  if (m) h.push('<div class="' + (m.err ? 'gpx-err' : 'gpx-okmsg') + '" role="' + (m.err ? 'alert' : 'status') + '">' + _gpxEsc(m.text) + '</div>');
  h.push('</section>');
  return h.join('');
}
function gpxDetailHtml(p, flags) {
  if (!p || !p.id) return '';
  const f = flags || gpxFlags();
  let h = '';
  // off means nothing is drawn at all (what is stored stays on the pass)
  if (f.gateOut) h += gpxGateOutHtml(p);
  if (f.photos) h += gpxPhotosHtml(p);
  return h;
}
// The small chip on an Out-now row.
function gpxOutChipHtml(p) {
  if (!gpxFlags().gateOut || !p || !gpxGateOutValid(p.gateOut)) return '';
  return '<div class="gpx-chiprow"><span class="gpx-chip">' + _gpxIcon('exit') + '<span>Left the gate ' + _gpxEsc(gpxAtText(p.gateOut.at)) + '</span></span></div>';
}

/* ── handlers ──────────────────────────────────────────────────────────────────────────────────────────────── */
function _gpxRepaint() {
  try { if (typeof gpnPaintDetail === 'function') gpnPaintDetail(); } catch (e) { /* silent */ }
  try { if (typeof gpnRepaintAll === 'function') gpnRepaintAll(); } catch (e) { /* silent */ }
}
function _gpxSay(key, text, err) { _gpx.msg[key] = { text, err: !!err }; }
window.gpxGone = async function (id) {
  id = _gpxSid(id); const el = document.getElementById('gpx-go-note-' + id), note = el ? el.value : '';
  _gpxSay('go:' + id, 'Saving…', false); _gpxRepaint();
  const r = await gpxMarkGone(id, { note });
  if (r.ok) { _gpxSay('go:' + id, 'Marked as gone.', false); _gpxToast(id + ' marked as gone'); } else _gpxSay('go:' + id, r.error, true);
  _gpxRepaint();
};
window.gpxClearOpen = function (id, on) { id = _gpxSid(id); _gpx.open['gc:' + id] = !!on; delete _gpx.msg['go:' + id]; _gpxRepaint(); };
window.gpxClearGo = async function (id) {
  id = _gpxSid(id); const el = document.getElementById('gpx-gc-reason-' + id);
  const r = await gpxClearGateOut(id, { reason: el ? el.value : '' });
  if (r.ok) { _gpx.open['gc:' + id] = false; _gpxSay('go:' + id, 'The gate-out mark was cleared.', false); } else _gpxSay('go:' + id, r.error, true);
  _gpxRepaint();
};
window.gpxPicked = async function (id, input) {
  id = _gpxSid(id);
  const files = input && input.files ? Array.prototype.slice.call(input.files) : [];
  if (!files.length) return;
  let done = 0, last = null;
  _gpxSay('ph:' + id, 'Uploading…', false); _gpxRepaint();
  for (let i = 0; i < files.length; i++) {
    const r = await gpxAddPhoto(id, files[i]);
    if (r.ok) done++; else { last = r; break; }
  }
  try { input.value = ''; } catch (e) { /* silent */ }
  if (last) _gpxSay('ph:' + id, (done ? done + ' added. ' : '') + last.error, true);
  else _gpxSay('ph:' + id, done + (done === 1 ? ' photo added.' : ' photos added.'), false);
  _gpxRepaint();
};
window.gpxPhotoRemoveOpen = function (id, i) { id = _gpxSid(id); if (i >= 0) _gpx.open['pr:' + id] = i; else delete _gpx.open['pr:' + id]; _gpxRepaint(); };
window.gpxPhotoRemoveGo = async function (id, i) {
  id = _gpxSid(id); const p = _gpxFind(id), list = gpxPhotosOf(p), x = list[i];
  const el = document.getElementById('gpx-pr-reason-' + id);
  if (!x) { _gpxSay('ph:' + id, 'That photo is not on the pass any more.', true); _gpxRepaint(); return; }
  const r = await gpxRemovePhoto(id, x.url, { reason: el ? el.value : '' });
  if (r.ok) { delete _gpx.open['pr:' + id]; _gpxSay('ph:' + id, 'Photo removed.', false); } else _gpxSay('ph:' + id, r.error, true);
  _gpxRepaint();
};
// The viewer: a full-screen overlay with the picture at its stored address. Closes on the button, a click outside or Escape.
window.gpxView = function (id, i) {
  const list = gpxPhotosOf(_gpxFind(_gpxSid(id))), x = list[i]; if (!x) return;
  window.gpxViewClose();
  const d = document.createElement('div'); d.id = 'gpx-viewer'; d.className = 'gpx-viewer'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', 'Photo ' + (i + 1) + ' of ' + list.length);
  d.onclick = function (ev) { if (ev.target === d) window.gpxViewClose(); };
  const img = document.createElement('img'); img.className = 'gpx-viewimg'; img.alt = 'Photo ' + (i + 1); img.src = x.url;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'gpx-viewclose'; b.setAttribute('aria-label', 'Close photo'); b.textContent = 'Close'; b.onclick = window.gpxViewClose;
  d.appendChild(img); d.appendChild(b); document.body.appendChild(d);
  _gpx.viewer = d;
  try { b.focus(); } catch (e) { /* silent */ }
};
window.gpxViewClose = function () { const d = _gpx.viewer || document.getElementById('gpx-viewer'); if (d && d.remove) d.remove(); _gpx.viewer = null; };
if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('keydown', function (ev) { if (ev && ev.key === 'Escape' && _gpx.viewer) { window.gpxViewClose(); } });

/* ── the settings page: four tick boxes ────────────────────────────────────────────────────────────────────── */
function gpxSettingsHtml(set, form, errors) {
  set = set || {}; form = form || {}; errors = errors || {};
  const rows = GPC_EXTRA_KEYS.map(k => {
    const on = form[k] != null ? form[k] === true : set[k] === true;
    const lab = GPX_LABELS[k] || [k, ''];
    return '<div class="gpx-setrow"><label class="gpx-check" for="gpp-s-' + k + '"><input type="checkbox" id="gpp-s-' + k + '"' + (on ? ' checked' : '') + '> <span>' + _gpxEsc(lab[0]) + '</span></label>'
      + '<div class="gpx-sethint">' + _gpxEsc(lab[1]) + ' Default: off.</div>' + (errors[k] ? '<div class="gpx-err" role="alert">' + _gpxEsc(errors[k]) + '</div>' : '') + '</div>';
  }).join('');
  return '<div class="gpx-setbox"><div class="gpx-h3">Optional extras</div>' + rows + '</div>';
}
function gpxReadSettings(out, raw) {
  GPC_EXTRA_KEYS.forEach(k => {
    const e = document.getElementById('gpp-s-' + k);
    const on = !!(e && e.checked);
    out[k] = on; if (raw) raw[k] = on;
  });
}

/* ── wiring into gp-nav (wrap; idempotent) ─────────────────────────────────────────────────────────────────── */
function gpxInstall() {
  if (_gpx.installed) return true;
  let did = false;
  if (typeof window !== 'undefined' && typeof window.gpnDetailBodyHtml === 'function' && !window.gpnDetailBodyHtml.__gpx) {
    const o = window.gpnDetailBodyHtml;
    window.gpnDetailBodyHtml = function (p) { let h = o(p), x = ''; try { x = gpxDetailHtml(p); } catch (e) { x = ''; } return h + x; };
    window.gpnDetailBodyHtml.__gpx = true; did = true;
  }
  if (typeof window !== 'undefined' && typeof window.gpnOutRowHtml === 'function' && !window.gpnOutRowHtml.__gpx) {
    const o = window.gpnOutRowHtml;
    window.gpnOutRowHtml = function (r) {
      let h = o(r), c = '';
      try { c = gpxOutChipHtml(r && r.p); } catch (e) { c = ''; }
      if (!c) return h;
      const k = h.lastIndexOf('<div class="gpn-card-foot">');
      return k >= 0 ? h.slice(0, k) + c + h.slice(k) : h;
    };
    window.gpnOutRowHtml.__gpx = true; did = true;
  }
  _gpx.installed = typeof window.gpnDetailBodyHtml === 'function' && !!window.gpnDetailBodyHtml.__gpx;
  return did;
}
try { gpxInstall(); if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('load', gpxInstall); } catch (e) { /* silent */ }

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { _gpx, gpxFlags, gpxPassUrl, gpxQrMatrix, gpxBarcodeBars, gpxPdfExtras, gpxGateOutPlan, gpxClearPlan, gpxPhotoAddPlan, gpxPhotoRemovePlan, gpxPhotoUrlOk, gpxFileProblem, gpxMarkGone, gpxClearGateOut, gpxAddPhoto, gpxRemovePhoto, gpxDetailHtml, gpxInstall };
}
