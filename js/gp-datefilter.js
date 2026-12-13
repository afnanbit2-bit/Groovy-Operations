/* Groovy Operations — gp-datefilter.js — Gate Pass: ONE shared date filter for Out now and Returns.
   Plain global JS (no modules), loaded after js/fabric.js (every call across files is at runtime behind typeof). Names `gpd` / `_gpd` / `GPD_`, CSS `.gpd-` (css/main.css block
   "gatepass-datefilter"), tokens only. No Urdu, no emoji, no native dialog, nothing stored: the choice lives in this file's
   memory for the session (it survives tab switches, not a reload). It only READS passes and returns and never writes.

   Days are PKT days (js/gp-load.js gplTodayPkt / gplAddDays; never the device date) and are compared as
   inclusive YYYY-MM-DD strings, the Cutting / Issue Registry rule: the filter judges the SAME string the row prints.
   What each tab means by "date" (said on screen as well):
     Out now        the day the pass went out (pass.date)
     Returns        outstanding list: the day the pass went out (pass.date);
                    returns history: the day the return was recorded (return.date, else its PKT day from ts)
   Presets: All, Today, Yesterday, Last 7 days (today and the 6 days before), This month (the 1st to today), Custom (From / To,
   either may be left empty = open ended). A custom range with From after To, or a day that is not a real day, is REFUSED
   with a message and the last good range stays. A row whose day cannot be read is kept by All and left out by any range
   (it cannot be proved to sit in it). */

const GPD_PRESETS = [['all', 'All'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['month', 'This month'], ['custom', 'Custom']];
const GPD_KEYS = ['out', 'ret'];

const _gpd = {
  out: { preset: 'all', from: '', to: '', err: '' },
  ret: { preset: 'all', from: '', to: '', err: '' }
};

function _gpdEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function gpdToday() { return typeof gplTodayPkt === 'function' ? gplTodayPkt() : new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10); }
function _gpdAdd(day, n) { return typeof gplAddDays === 'function' ? gplAddDays(day, n) : ''; }
function _gpdValid(s) { return typeof gplDayValid === 'function' ? gplDayValid(s) : /^\d{4}-\d{2}-\d{2}$/.test(String(s)); }

// The range a state means on a given PKT day. Pure. {from,to,active,label,err}
function gpdRange(st, today) {
  st = st || {}; today = today || gpdToday();
  const p = String(st.preset || 'all');
  const out = (from, to, label) => ({ from, to, active: !!(from || to), label, err: '' });
  if (p === 'today') return out(today, today, 'Today (' + today + ')');
  if (p === 'yesterday') { const y = _gpdAdd(today, -1); return out(y, y, 'Yesterday (' + y + ')'); }
  if (p === '7') { const f = _gpdAdd(today, -6); return out(f, today, 'Last 7 days (' + f + ' to ' + today + ')'); }
  if (p === 'month') { const f = today.slice(0, 8) + '01'; return out(f, today, 'This month (' + f + ' to ' + today + ')'); }
  if (p === 'custom') {
    const f = String(st.from || ''), t = String(st.to || '');
    if (f && !_gpdValid(f)) return { from: '', to: '', active: false, label: 'Custom', err: 'From is not a real date.' };
    if (t && !_gpdValid(t)) return { from: '', to: '', active: false, label: 'Custom', err: 'To is not a real date.' };
    if (f && t && f > t) return { from: '', to: '', active: false, label: 'Custom', err: 'From is after To.' };
    if (f && t) return out(f, t, f === t ? f : f + ' to ' + t);
    if (f) return out(f, '', 'From ' + f);
    if (t) return out('', t, 'Up to ' + t);
    return { from: '', to: '', active: false, label: 'Custom (pick the dates)', err: '' };
  }
  return { from: '', to: '', active: false, label: 'All dates', err: '' };
}
function gpdRangeOf(key) { return gpdRange(_gpd[key] || _gpd.out, gpdToday()); }
// Inclusive string compare. No active range keeps everything; a range needs a real day.
function gpdIn(day, r) {
  if (!r || !r.active) return true;
  if (!_gpdValid(day)) return false;
  if (r.from && day < r.from) return false;
  if (r.to && day > r.to) return false;
  return true;
}
function gpdFilter(key, list, dayOf) {
  const r = gpdRangeOf(key);
  if (!r.active) return list;
  return list.filter(x => gpdIn(dayOf(x), r));
}
function gpdActive(key) { return gpdRangeOf(key).active; }
function gpdRetDay(r) { return (r && r.date) || (r && r.ts && typeof gplDayOfMs === 'function' ? gplDayOfMs(r.ts) : ''); }

/* ── the control ───────────────────────────────────────────────────────────────────────────────────────────────────────── */
const GPD_WHAT = { out: 'Date the pass went out', ret: 'Outstanding: date the pass went out. History: date the return was recorded' };
const GPD_CHIPWORD = { out: 'Went out', ret: 'Date' };
function gpdBarHtml(key, captionHtml) {
  const st = _gpd[key]; if (!st) return '';
  const r = gpdRangeOf(key);
  let h = '<div class="gpd-bar" id="gpd-bar-' + key + '" role="group" aria-label="Filter by date">'
    + '<div class="gpd-lab" id="gpd-lab-' + key + '">' + _gpdEsc(GPD_WHAT[key]) + '</div>'
    + '<div class="gpd-presets" role="group" aria-labelledby="gpd-lab-' + key + '">'
    + GPD_PRESETS.map(p => '<button type="button" class="gpd-btn' + (st.preset === p[0] ? ' on' : '') + '" aria-pressed="' + (st.preset === p[0] ? 'true' : 'false') + '" onclick="window.gpdSet(\'' + key + '\',\'' + p[0] + '\')">' + _gpdEsc(p[1]) + '</button>').join('') + '</div>';
  if (st.preset === 'custom') {
    h += '<div class="gpd-dates"><label class="gpd-field" for="gpd-' + key + '-from"><span>From</span><input type="date" id="gpd-' + key + '-from" class="gpd-input" value="' + _gpdEsc(st.from) + '" onchange="window.gpdCustom(\'' + key + '\')"></label>'
      + '<label class="gpd-field" for="gpd-' + key + '-to"><span>To</span><input type="date" id="gpd-' + key + '-to" class="gpd-input" value="' + _gpdEsc(st.to) + '" onchange="window.gpdCustom(\'' + key + '\')"></label></div>';
  }
  if (st.err) h += '<div class="gpd-err" role="alert">' + _gpdEsc(st.err) + '</div>';
  if (r.active) h += '<div class="gpd-chiprow"><button type="button" class="gpd-chip" onclick="window.gpdClear(\'' + key + '\')" aria-label="Remove the date filter: ' + _gpdEsc(r.label) + '"><span>' + _gpdEsc(GPD_CHIPWORD[key] + ': ' + r.label) + '</span><span class="gpd-x" aria-hidden="true">×</span></button></div>';
  h += '<div class="gpd-cap" id="gpd-cap-' + key + '" role="status">' + (captionHtml || '') + '</div></div>';
  return h;
}
function gpdEmptyHtml(key, what) {
  return '<div class="gpd-empty"><div>' + _gpdEsc(what || 'No passes in this range') + '</div><button type="button" class="gpd-btn" onclick="window.gpdClear(\'' + key + '\')">Clear the date filter</button></div>';
}

/* ── state changes ─────────────────────────────────────────────────────────────────────────────────────────────────────── */
function _gpdRepaint(key) {
  try {
    if (key === 'out') {
      if (typeof _gpn !== 'undefined' && typeof GPN_OUT_PAGE !== 'undefined') _gpn.outMax = GPN_OUT_PAGE;
      if (typeof gpnPaintOut === 'function') gpnPaintOut();
    } else if (key === 'ret') {
      if (typeof _gpOutMax !== 'undefined') _gpOutMax = 50;
      if (typeof _gpRetMax !== 'undefined') _gpRetMax = 50;
      gpdRetPaintBar();
      if (typeof _gpRenderOutstandingList === 'function') _gpRenderOutstandingList();
      if (typeof renderReturnsList === 'function') renderReturnsList();
      gpdRetCaptionPaint();
    }
  } catch (e) { /* silent */ }
}
window.gpdSet = function (key, preset) {
  const st = _gpd[key]; if (!st) return;
  if (!GPD_PRESETS.some(p => p[0] === preset)) return;
  st.preset = preset; st.err = '';
  _gpdRepaint(key);
};
window.gpdCustom = function (key) {
  const st = _gpd[key]; if (!st) return;
  const fe = document.getElementById('gpd-' + key + '-from'), te = document.getElementById('gpd-' + key + '-to');
  const f = fe ? String(fe.value || '') : st.from, t = te ? String(te.value || '') : st.to;
  if ((f && !_gpdValid(f)) || (t && !_gpdValid(t))) { st.err = 'That is not a real date. The filter was not changed.'; _gpdRepaint(key); return; }
  if (f && t && f > t) { st.err = 'From (' + f + ') is after To (' + t + '). The filter was not changed.'; _gpdRepaint(key); return; }
  st.from = f; st.to = t; st.preset = 'custom'; st.err = '';
  _gpdRepaint(key);
};
window.gpdClear = function (key) {
  const st = _gpd[key]; if (!st) return;
  st.preset = 'all'; st.from = ''; st.to = ''; st.err = '';
  _gpdRepaint(key);
};

/* ── Out now: caption (what is counted) ────────────────────────────────────────────────────────────────────────────────── */
function gpdOutCaption(shown, every) {
  const r = gpdRangeOf('out');
  if (!r.active) return '';
  return _gpdEsc('Showing ' + shown + ' of ' + every + ' pass' + (every === 1 ? '' : 'es') + ' out that went out ' + r.label + '. The Out now tab badge always counts all ' + every + '.');
}

/* ── Returns: the bar lives above the lists and repaints alone; the caption is refreshed by the list painters ───────────── */
function gpdRetHost() { return '<div class="card gpd-card" id="gpd-ret-host">' + gpdBarHtml('ret', '') + '</div>'; }
function gpdRetPaintBar() { const h = document.getElementById('gpd-ret-host'); if (h) h.innerHTML = gpdBarHtml('ret', gpdRetCaption()); }
function gpdRetCaption() {
  try {
    const r = gpdRangeOf('ret');
    if (!r.active) return '';
    if (typeof _gpLoadFailedNames === 'function' && _gpLoadFailedNames(['gatepasses', 'returns']).length) return '';
    const outAll = allPasses.filter(_gpIsOutstanding), outIn = outAll.filter(p => gpdIn(p.date, r));
    const retAll = allReturns, retIn = retAll.filter(x => gpdIn(gpdRetDay(x), r));
    return _gpdEsc('Outstanding: ' + outIn.length + ' of ' + outAll.length + ' passes (went out ' + r.label + '). Returns history: ' + retIn.length + ' of ' + retAll.length + ' returns (recorded ' + r.label + ').');
  } catch (e) { return ''; }
}
function gpdRetCaptionPaint() { const c = document.getElementById('gpd-cap-ret'); if (c) c.innerHTML = gpdRetCaption(); }

if (typeof module !== 'undefined' && module.exports) module.exports = { gpdRange, gpdIn, GPD_PRESETS };
