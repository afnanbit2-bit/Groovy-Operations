/* ─────────────────────────────────────────────────────────────────────────
   js/po-flow.js — the PO flow redesign, pure core (Phase 1).

   A new PO model is marked `flow: 2`. Nothing creates one yet and nothing in
   the app calls this file yet (a test holds that): it only decides, from a PO
   document, what state it is in. A PO WITHOUT `flow` is a legacy PO and is
   ALWAYS reported as {model:'legacy'}: every caller then takes its existing
   path, so no old PO can change behaviour because this file exists.

   PURE: no DOM, no Firestore, no session, no clock (a caller passes `now`).
   A plain classic script; the guarded module.exports at the foot is how node
   tests require it (the js/ma-core.js shape). It leans on js/ph-core.js
   (phPoKey, phMs, phWeekday, phIsWorkday, phIsPcOnly), loaded before it; in
   node it requires ph-core itself. All names are poFlow* / phEntryDue /
   poCan* / poEntry* / _pof* / PO_FLOW2_*: classic scripts share one lexical
   scope, so a clash would take the app down (tests/invariants.test.js).

   Time: the 48 hour entry clock runs in elapsed hours, PKT = UTC+5, with
   Sunday skipped hour for hour. Pure millisecond arithmetic, so it gives the
   same answer under every device time zone.
   ───────────────────────────────────────────────────────────────────────── */

const PO_FLOW2_ENTRY_HOURS = 48;                 // elapsed hours allowed for data entry (working time only)
const PO_FLOW2_STALE_DRAFT_MS = 7 * 86400000;    // a draft this old is flagged "stale" (information only)
const PO_FLOW2_PKT_OFFSET_MS = 5 * 3600000;      // PKT = UTC+5, no DST
const PO_FLOW2_CREATORS = ['afnan', 'ammar', 'mustafa'];   // by USERNAME; never a role (Arfat shares Mustafa's role)

// ph-core, from the page's globals or (node) required. null = not available (callers use the fallbacks below).
function _pofCore() {
  if (typeof phPoKey === 'function' && typeof phMs === 'function' && typeof phIsWorkday === 'function' && typeof phWeekday === 'function') {
    return { phPoKey: phPoKey, phMs: phMs, phIsWorkday: phIsWorkday, phWeekday: phWeekday, phDay: typeof phDay === 'function' ? phDay : null,
             phIsPcOnly: typeof phIsPcOnly === 'function' ? phIsPcOnly : null,
             phPoUnits: typeof phPoUnits === 'function' ? phPoUnits : null };
  }
  if (typeof require === 'function') { try { return require('./ph-core.js'); } catch (e) { /* not available */ } }
  return null;
}
// Fallback PO key used only when ph-core is absent: 'PO-125', '125', 'po-0125', ' PO 125 ' -> 'PO-125' (3+ digits), else null.
function _pofKeyFallback(x) {
  if (x === null || x === undefined) return null;
  const s = String(x).replace(/\s+/g, '').toUpperCase();
  const m = /^(?:PO[-_]?)?0*([0-9]{1,9})$/.exec(s);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (!(n > 0)) return null;
  const d = String(n);
  return 'PO-' + (d.length < 3 ? ('000' + d).slice(-3) : d);
}
function _pofKey(x) { const c = _pofCore(); return c && typeof c.phPoKey === 'function' ? c.phPoKey(x) : _pofKeyFallback(x); }
// A moment as epoch ms (number, ISO string, Firestore Timestamp-like, Date), or null.
function _pofMs(x) {
  const c = _pofCore();
  if (c && typeof c.phMs === 'function') return c.phMs(x);
  if (typeof x === 'number' && isFinite(x) && x >= 1e11) return x;
  if (typeof x === 'string') { const t = Date.parse(x); return isFinite(t) ? t : null; }
  return null;
}
function _pofObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }

/**
 * The moment the entry clock runs out. 48 elapsed hours from startMs, counting only PKT days that are working days:
 * a Sunday (always), a weekday in settings.offWeekdays and a day in settings.skipDays are skipped hour for hour.
 * @param {number} startMs  epoch ms the clock started.
 * @param {object|null} settings  Production Ops settings ({offWeekdays, skipDays}); null/unread = Sunday only.
 * @returns {{due:(number|null), calKnown:boolean}}  due = epoch ms; null only for a bad start or a calendar with no working day.
 */
function phEntryDue(startMs, settings) {
  const calKnown = _pofObj(settings);
  if (typeof startMs !== 'number' || !isFinite(startMs)) return { due: null, calKnown: calKnown };
  const c = _pofCore();
  const cal = calKnown ? settings : {};
  const DAY = 86400000;
  let remaining = PO_FLOW2_ENTRY_HOURS * 3600000;
  let t = startMs;
  for (let i = 0; i < 4000 && remaining > 0; i++) {
    const dn = Math.floor((t + PO_FLOW2_PKT_OFFSET_MS) / DAY);         // PKT day number
    const midnight = (dn + 1) * DAY - PO_FLOW2_PKT_OFFSET_MS;          // the next PKT midnight
    const wd = (((dn + 4) % 7) + 7) % 7;                                // 0 = Sunday (1970-01-01 was a Thursday)
    let working = wd !== 0;
    if (working && c && typeof c.phIsWorkday === 'function' && typeof c.phDay === 'function') {
      const dayStr = c.phDay(dn * DAY);
      if (dayStr) working = c.phIsWorkday(dayStr, cal);
    } else if (working && calKnown) {
      const off = Array.isArray(settings.offWeekdays) ? settings.offWeekdays : [];
      working = off.indexOf(wd) < 0;
    }
    if (!working) { t = midnight; continue; }
    const take = Math.min(remaining, midnight - t);
    t += take; remaining -= take;
  }
  return { due: remaining > 0 ? null : t, calKnown: calKnown };
}

/**
 * What state a PO is in. Rule order (first match wins):
 *  1. no `flow: 2`                      -> {model:'legacy'}  (every caller keeps its existing path)
 *  2. poStatus 'cancelled'              -> 'cancelled'
 *  3. stages.cutting.done or cutAt      -> 'live'
 *  4. in_production + currentStage cutting -> 'in_progress' (startMs = entryStartedAt, else releasedAt)
 *  5. reserved with no stage            -> passes not read (null): 'draft' with repair 'unread' (never guess);
 *                                          a non-voided fabric gate pass names this PO: 'in_progress' with repair 'start'
 *                                          (startMs = the earliest such pass's ts); otherwise 'draft'
 *  6. anything else                     -> 'unknown'
 * @param {object} po
 * @param {{passes:(Array|null), now:number, settings:(object|null), onHold:boolean}} opts  passes = the gate passes (null = not read).
 * @returns {object} {model:'legacy'} | {model:'flow2', state, startMs, repair, overdue, due, calKnown, stale, onHold}
 */
function poFlowState(po, opts) {
  if (!_pofObj(po) || po.flow !== 2) return { model: 'legacy' };
  const o = _pofObj(opts) ? opts : {};
  const now = typeof o.now === 'number' && isFinite(o.now) ? o.now : null;
  const out = { model: 'flow2', state: 'unknown', startMs: null, repair: null, overdue: false, due: null, calKnown: false, stale: false, onHold: !!o.onHold };
  const status = po.poStatus, stage = po.currentStage;
  const cutting = _pofObj(po.stages) && _pofObj(po.stages.cutting) ? po.stages.cutting : null;
  if (status === 'cancelled') { out.state = 'cancelled'; return out; }
  if ((cutting && cutting.done === true) || (po.cutAt !== undefined && po.cutAt !== null && po.cutAt !== '')) { out.state = 'live'; return out; }
  if (status === 'in_production' && stage === 'cutting') {
    out.state = 'in_progress';
    out.startMs = _pofMs(po.entryStartedAt);
    if (out.startMs === null) out.startMs = _pofMs(po.releasedAt);
  } else if (status === 'reserved' && (stage === undefined || stage === null || stage === '')) {
    if (!Array.isArray(o.passes)) { out.state = 'draft'; out.repair = 'unread'; }
    else {
      const mine = _pofKey(po.id);
      let found = false, earliest = null;
      if (mine !== null) {
        o.passes.forEach(function (p) {
          if (!_pofObj(p) || p.voided || p.gpType !== 'fabric') return;
          if (_pofKey(p.poId) !== mine) return;
          found = true;                                  // a matching pass is proof of a start even if its ts is unreadable
          const ts = _pofMs(p.ts);
          if (ts !== null && (earliest === null || ts < earliest)) earliest = ts;
        });
      }
      if (found) { out.state = 'in_progress'; out.repair = 'start'; out.startMs = earliest; }
      else out.state = 'draft';
    }
  } else return out;                                 // 'unknown'
  if (out.state === 'in_progress' && out.startMs !== null) {
    const due = phEntryDue(out.startMs, o.settings);
    out.due = due.due; out.calKnown = due.calKnown;
    out.overdue = now !== null && due.due !== null && now > due.due;
  }
  if (out.state === 'draft') {
    const ts = _pofMs(po.ts);
    out.stale = now !== null && ts !== null && now - ts >= PO_FLOW2_STALE_DRAFT_MS;
  }
  return out;
}

/**
 * The words for a PO's state chips. flow:2 only: 'Draft' | 'In progress' | 'Live' (plus 'Cancelled' / 'Unknown'),
 * with 'Overdue' and 'On hold' as separate chips. A legacy PO returns null: callers keep today's words.
 * @param {object} state  a poFlowState result.
 * @param {{overdue:boolean, onHold:boolean}} [flags]  defaults to the state's own flags.
 * @returns {null|{main:string, chips:string[]}}
 */
function poFlowLabel(state, flags) {
  if (!_pofObj(state) || state.model !== 'flow2') return null;
  const f = _pofObj(flags) ? flags : state;
  const main = { draft: 'Draft', in_progress: 'In progress', live: 'Live', cancelled: 'Cancelled' }[state.state] || 'Unknown';
  const chips = [];
  if (f.overdue && state.state === 'in_progress') chips.push('Overdue');
  if (f.onHold && state.state !== 'cancelled') chips.push('On hold');
  return { main: main, chips: chips };
}

/** Who may create a PO under the new flow: afnan, ammar, mustafa by USERNAME (never by role; Arfat and Kashif may not). */
function poCanCreate(username) {
  return typeof username === 'string' && PO_FLOW2_CREATORS.indexOf(username) >= 0;
}
/** poCanCreate for the signed-in person (reads the page's `session`; false with none). */
function poCanCreateNow() {
  try { return typeof session !== 'undefined' && !!session && (poCanCreate(session.u) || (typeof qaCanLook === 'function' && qaCanLook())); } catch (e) { return false; }   // QA: it LOOKS (the page opens); every save is refused by the write guard
}
/** PC-only entry: phIsPcOnly on this browser's user agent and width. Fails closed (no ph-core, no navigator = false). */
function poFlowIsPc() {
  try {
    const c = _pofCore();
    if (!c || typeof c.phIsPcOnly !== 'function') return false;
    const ua = typeof navigator !== 'undefined' && navigator ? navigator.userAgent : '';
    const w = typeof window !== 'undefined' && window && typeof window.innerWidth === 'number' ? window.innerWidth : null;
    return c.phIsPcOnly(ua, w) === true;
  } catch (e) { return false; }
}

/**
 * Parse a bundle split typed as "9-8-6": any run of non-digits separates; every part is a whole number above zero.
 * @param {string} text
 * @returns {number[]|{error:string}}  [] for empty input; {error} for a 0, an unsafe number, or text with no digits.
 */
function poEntrySplitParse(text) {
  if (text === null || text === undefined) return [];
  const t = String(text).trim();
  if (t === '') return [];
  const parts = t.split(/[^0-9]+/).filter(function (x) { return x !== ''; });
  if (!parts.length) return { error: 'No numbers found. Type the bundle sizes like 9-8-6.' };
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const n = Number(parts[i]);
    if (!isFinite(n) || n > 9007199254740991) return { error: 'A bundle is too large.' };
    if (n < 1) return { error: 'A bundle cannot be 0.' };
    out.push(n);
  }
  return out;
}
/**
 * The flow:2 POs waiting for data entry (a draft, or in progress with the 48-hour clock running), for the cutting floor's
 * screens. Pure: no DOM, no Firestore. Legacy POs, live, cancelled and unknown ones are never in it.
 * Passes not read (opts.passes not an array) are NOT "no fabric issue": poFlowState reads the PO as a draft with repair 'unread',
 * and the row says so (passesUnread) instead of guessing.
 * @param {Array} pos  PO documents (fbKey or id).
 * @param {{now:number, settings:(object|null), passes:(Array|null), holdOf:(function|null), marksRead:boolean}} [opts]
 *        holdOf(poId) -> null | {reason} (a manager's hold); marksRead false = the marks were not read (holds unknown).
 * @returns {{rows:Array, draft:number, inProgress:number, overdue:number, held:number, marksRead:boolean, passesUnread:boolean}}
 *          rows sorted overdue first, then oldest first (by the clock's start, else the PO's creation), then id.
 */
// What the floor must see of a PO of the New PO form: {priority:'urgent'|'high'|'', sample}. {} for every other PO, so an old PO looks as it always did.
function poFlowFloor(po) {
  if (!_pofObj(po) || po.flow !== 2 || !(po.sheetVersion > 0) || po.poStatus === 'cancelled') return {};
  return { priority: po.priority === 'urgent' || po.priority === 'high' ? po.priority : '', sample: po.poType === 'sample' };
}
function poFlowEntryList(pos, opts) {
  const o = _pofObj(opts) ? opts : {};
  const now = typeof o.now === 'number' && isFinite(o.now) ? o.now : null;
  const passes = Array.isArray(o.passes) ? o.passes : null;
  const c = _pofCore();
  const out = { rows: [], draft: 0, inProgress: 0, overdue: 0, held: 0, marksRead: o.marksRead !== false, passesUnread: passes === null };
  (Array.isArray(pos) ? pos : []).forEach(function (po) {
    if (!_pofObj(po) || po.flow !== 2) return;
    const id = String(po.fbKey || po.id || '');
    if (!id) return;
    let hold = null;
    if (typeof o.holdOf === 'function') { try { hold = o.holdOf(id) || null; } catch (e) { hold = null; } }
    const st = poFlowState(po, { passes: passes, now: now, settings: o.settings, onHold: !!hold });
    if (st.state !== 'draft' && st.state !== 'in_progress') return;
    let qty = null;
    if (c && typeof c.phPoUnits === 'function') { try { const u = c.phPoUnits(po); qty = u && typeof u.units === 'number' ? u.units : null; } catch (e) { qty = null; } }
    else { const n = Number(po.qty); qty = isFinite(n) ? n : null; }
    const ref = st.startMs !== null ? st.startMs : _pofMs(po.ts);
    const row = {
      id: id, po: String(po.id || id), state: st.state, code: String(po.code || po.articleCode || '').trim(), name: String(po.name || '').trim(),
      qty: qty, startMs: st.startMs, due: st.due, calKnown: st.calKnown, overdue: st.overdue, stale: st.stale,
      onHold: !!hold, holdReason: hold && typeof hold.reason === 'string' ? hold.reason : '',
      passesUnread: st.repair === 'unread', repair: st.repair,
      ageDays: now !== null && ref !== null ? Math.max(0, Math.floor((now - ref) / 86400000)) : null, refMs: ref
    };
    Object.assign(row, poFlowFloor(po));
    out.rows.push(row);
    if (row.state === 'draft') out.draft++; else out.inProgress++;
    if (row.overdue) out.overdue++;
    if (row.onHold) out.held++;
  });
  out.rows.sort(function (a, b) {
    const u = (b.priority === 'urgent') - (a.priority === 'urgent');
    if (u) return u;
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
    const ra = a.refMs === null ? Infinity : a.refMs, rb = b.refMs === null ? Infinity : b.refMs;
    if (ra !== rb) return ra < rb ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return out;
}

/** A PKT date-time for a screen: "Thu 18 Dec, 14:30" (pure, zone-independent: the instant shifted by +5 h, UTC getters). '' for a bad value. */
function poFlowDueText(ms) {
  if (typeof ms !== 'number' || !isFinite(ms)) return '';
  const d = new Date(ms + PO_FLOW2_PKT_OFFSET_MS);
  const D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p = function (n) { return (n < 10 ? '0' : '') + n; };
  return D[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + M[d.getUTCMonth()] + ', ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
}

/* QC Department phase 4: the FIVE-STEP lifecycle of a new-style PO, Draft, In progress, Live, QC, Done. Pure; flow:2 only (a PO with no
   flow:2 returns null, so every legacy caller is unchanged). Live = made live, QC receiving not started (no qcStartedAt); QC = receiving
   started and not closed; Done = completed by the QC close. Cancelled is a sixth, terminal answer. */
const PO_FLOW2_STEPS = [
  { id: 'draft', label: 'Draft' }, { id: 'inprogress', label: 'In progress' }, { id: 'live', label: 'Live' },
  { id: 'qc', label: 'QC' }, { id: 'done', label: 'Done' }
];
function poFlowLifecycle(po, opts) {
  if (!_pofObj(po) || po.flow !== 2) return null;
  let step = 'unknown';
  const fs = poFlowState(po, opts);
  if (fs.state === 'cancelled') step = 'cancelled';
  else if (po.currentStage === 'completed' || po.poStatus === 'complete') step = 'done';
  else if (fs.state === 'live') step = typeof po.qcStartedAt === 'number' ? 'qc' : 'live';
  else if (fs.state === 'draft') step = 'draft';
  else if (fs.state === 'in_progress') step = 'inprogress';
  const at = PO_FLOW2_STEPS.findIndex(function (x) { return x.id === step; });
  const steps = PO_FLOW2_STEPS.map(function (x, i) {
    return { id: x.id, label: x.label, state: at < 0 ? 'todo' : i < at || (step === 'done' && i === at) ? 'done' : i === at ? 'cur' : 'todo' };
  });
  return { step: step, steps: steps, flow: fs };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { PO_FLOW2_ENTRY_HOURS, PO_FLOW2_STALE_DRAFT_MS, PO_FLOW2_CREATORS,
    phEntryDue, poFlowState, poFlowLifecycle, PO_FLOW2_STEPS, poFlowEntryList, poFlowFloor, poFlowDueText, poFlowLabel, poCanCreate, poCanCreateNow, poFlowIsPc, poEntrySplitParse };
}
