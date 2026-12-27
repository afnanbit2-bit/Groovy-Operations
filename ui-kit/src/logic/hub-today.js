// Hub Today: the plain logic (no React, no DOM, no Firebase). tests/kit-hub-today.test.js imports this under node.
// Tone rule for every line it returns: soft and collaborative. Targets are "ideal", never deadlines. No red state exists here: a column is
// either "pending" (yellow, some ideal times have passed) or "cleared" (green, all on track).

/** Greeting by the minute of the day (0..1439). Morning to 11:59, afternoon to 17:59, evening after. A missing name gives no comma. */
export function greeting(minute, name) {
  const m = Number.isFinite(minute) ? minute : 12 * 60
  const part = m < 12 * 60 ? 'morning' : m < 18 * 60 ? 'afternoon' : 'evening'
  return name ? `Good ${part}, ${name}` : `Good ${part}`
}

/** "6 here now" */
export function presenceLine(n) { return `${Math.max(0, Math.floor(n) || 0)} here now` }

/** The status chip of one column. passed = how many orders have gone past their ideal time. */
export function chipFor(passed) {
  const n = Math.max(0, Math.floor(Number(passed)) || 0)
  return n > 0 ? { tone: 'pending', text: `${n} date passed` } : { tone: 'cleared', text: 'All on track' }
}

/** Orders still counted in a column vs what the tiles show: up to `max` tiles and the number that are not drawn. */
export function visibleTiles(list, max) {
  const a = Array.isArray(list) ? list : []
  const k = Math.max(0, Math.floor(max) || 0)
  return { shown: a.slice(0, k), more: Math.max(0, a.length - k) }
}

/** The line under a column's tiles: the column holds `total` orders and `shown` of them are drawn. '' when all are drawn. */
export function moreLabel(total, shown) {
  const n = Math.max(0, Math.floor(Number(total)) || 0) - Math.max(0, Math.floor(Number(shown)) || 0)
  return n > 0 ? `and ${n} more` : ''
}

/** The big headline: parcels already handed to the courier and how many orders have a date that passed (the ones that would love a hand). */
export function headline(cols) {
  const list = Array.isArray(cols) ? cols : []
  const hand = list.find((c) => c.k === 'hand')
  const out = hand ? Math.max(0, Math.floor(hand.c) || 0) : 0
  const help = list.reduce((s, c) => s + Math.max(0, Math.floor(c.passed) || 0), 0)
  return {
    out,
    help,
    first: `${out} parcels out.`,
    second: help === 1 ? '1 would love a hand.' : help > 1 ? `${help} would love a hand.` : 'Everything is on track.',
  }
}

/** Total orders in motion across the five columns. */
export function totalMoving(cols) { return (Array.isArray(cols) ? cols : []).reduce((s, c) => s + (Math.max(0, Math.floor(c.c) || 0)), 0) }

/** The toast after a win button. kind: 'thanks' | 'five'. */
export function winToast(kind, name) {
  const who = name || 'your teammate'
  return kind === 'five' ? `High five sent to ${who}` : `Thanks sent to ${who}`
}

/** The toast for a tap on an order or a card (the pages come in a later phase). */
export const LATER_TOAST = 'Opens the order page in a later phase'
export const LATER_CARD_TOAST = 'Opens the card in a later phase'

/** Words Hub never uses on Today: they blame people. tests/kit-hub-today.test.js greps the Today files for these. */
export const BLAME_WORDS = ['overdue', 'late', 'escalate', 'escalation', 'enforce', 'deadline missed']
/** @param {string} text */
export function hasBlameWord(text) {
  const t = String(text || '').toLowerCase()
  return BLAME_WORDS.some((w) => new RegExp('\\b' + w + '\\b').test(t))
}
