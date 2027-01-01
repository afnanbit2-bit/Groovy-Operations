// The cutting screens of the new kit (Production Ops, Kashif): the plain logic. No React, no DOM, no Firebase
// (tests/kit-cutting.test.js imports this under node and compares what it says with today's entry screen on the same data).
// js/po-entry.js ("the new look" block) and js/ph-mod-cutting.js make the numbers with today's own functions (poeCheck, poeEntryClean, poePart, poeSaveEntry ...)
// and hand them here; this file only decides what the screen shows of them: the sum-check chip of a size, the guide, the line under the totals, what the buttons
// may do, and the tone of a row. It holds NO rule of its own about what a cut or a bundle list may be: those stay in js/po-entry.js and js/po-flow.js.
// Tones are the plan N3 ones: cleared (green), pending (yellow), uncleared (red). Texts are KEYS of js/ph-i18n.js; the model turns them into words.

export const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL']                 // POE_SIZES; the test compares the two lists
export const GUIDE = [['fabric', 'poe.g_fabric'], ['weight', 'poe.g_weight'], ['pieces', 'poe.g_pieces'], ['sizes', 'poe.g_sizes'], ['bundles', 'poe.g_bundles'], ['master', 'poe.g_master']]   // _POE_GUIDE

/** The check beside the bundles of one size. n = {text, bad, sum, count, q}: what was typed, whether it is not a bundle list, the pieces in it, how many bundles, the pieces cut (null: not typed).
 *  Same words and same order of questions as the pill of _poeLive. tone 'none' = nothing to say (a dash). */
export function sumChip(n) {
  const t = String(n.text == null ? '' : n.text).trim()
  if (!t) return n.q > 0 ? { tone: 'pending', key: 'poe.chk_need_split' } : { tone: 'none', key: 'poe.chk_none' }
  if (n.bad) return { tone: 'uncleared', key: 'poe.chk_bad' }
  if (n.q === null || n.q === undefined) return { tone: 'pending', key: 'poe.chk_need_pieces' }
  if (n.sum === n.q) return { tone: 'cleared', key: 'poe.chk_ok', params: { a: n.sum, b: n.q, n: n.count } }
  return n.sum < n.q
    ? { tone: 'pending', key: 'poe.chk_left', params: { a: n.sum, b: n.q, d: n.q - n.sum } }
    : { tone: 'uncleared', key: 'poe.chk_over', params: { a: n.sum, b: n.q, d: n.sum - n.q } }
}

/** The guide of six. fields = poeCheck().fields, part = poePart(totals) (pieces still to cut while the cut may not go live yet, else 0). */
export function guideRows(fields, part) {
  return GUIDE.map(([k, key], i) => {
    const f = k === 'pieces' && part ? { ok: false, togo: part } : fields[k]
    return { k, key, no: i + 1, ok: !!f.ok, togo: f.togo || 0, missing: !f.ok && f.missing && f.missing.length ? f.missing.slice() : [], tone: f.ok ? 'cleared' : 'pending' }
  })
}

/** The line under the totals about the allowed range, or null (no gate, or nothing cut). T = poeCheck().totals. */
export function gateLine(T, part) {
  if (!(T.gate && T.pieces > 0)) return null
  if (T.gate.open) return { kind: 'open', tone: 'cleared', key: 'poe.gate_open' }
  if (T.gate.inside) return { kind: 'in', tone: 'cleared', key: 'poe.gate_in', params: { min: T.gate.min, max: T.gate.max, pct: T.pct } }
  if (part) return { kind: 'part', tone: 'pending', key: 'poe.part', params: { a: T.pieces, b: T.ordered, n: part } }
  return { kind: 'out', tone: 'uncleared', key: 'poe.gate_out', params: { min: T.gate.min, max: T.gate.max, pct: T.pct } }
}

/** The share of the order, as written in the footer of the sizes table: ranged when a gate applies. */
export function pctLine(T) {
  if (T.pct === null || T.pct === undefined) return { key: '', params: {} }
  return { key: T.gate && !T.gate.open ? 'poe.pct_range' : 'poe.pct', params: { pct: T.pct, min: T.gate && T.gate.min, max: T.gate && T.gate.max } }
}

/** What "Data complete: make PO live" may do and why not. s = {held, dirty, complete, busy, part, gate (totals.gate)}. */
export function liveState(s) {
  const out = !!(s.gate && !s.gate.inside && !s.gate.open)
  const ready = !!s.complete && !s.dirty && !s.held && !s.busy && !out
  const help = s.held ? 'poe.why_hold' : s.dirty ? 'poe.why_unsaved' : !s.complete ? 'poe.why_incomplete' : s.part ? 'poe.part' : out ? 'poe.why_gate' : 'poe.live_help'
  const ask = out && s.complete ? (s.part ? 'poe.ask_short' : 'poe.ask_variance') : null
  return { ready, help, ask, out }
}

/** The tone of a roll's state (today's pill classes ok / warn / bad). */
export function rollTone(cls) {
  return cls === 'ok' ? 'cleared' : cls === 'warn' ? 'pending' : 'uncleared'
}

/** The state of a PO on the cutting list. r = {live, started, late, hold, kept}. Late is red, a started or waiting PO is yellow, a PO that was cut is green. */
export function rowTone(r) {
  if (r.live) return 'cleared'
  return r.late ? 'uncleared' : 'pending'
}

/** The words of the list row's button: which of today's buttons it is. s = {live, started, kept, canEnter}. */
export function rowButton(s) {
  if (s.live) return { key: 'cutting.open', primary: false, view: '' }
  if ((s.started || s.kept) && s.canEnter) return { key: 'poe.continue', primary: true, view: 'entry' }
  return { key: 'cutting.sheet', primary: !s.started, view: 'sheet' }
}

/** Is the screen read-only for this person on this device (the view of a PO that cannot be typed into)? Which words say why: today's three. */
export function readOnlyKey(s) {
  return s.canEnter ? 'poe.ro_phone' : s.manager ? 'poe.ro_manager' : 'poe.ro_viewer'
}
