// Hub Today: the plain logic (no React, no DOM, no Firebase). tests/kit-hub-today.test.js imports this under node.
// The orders (columns, headline, views) moved to hub-orders.js. This file keeps the greeting, the win toasts and the blame-word guard.
// Tone rule for every line it returns: soft and collaborative. Targets are "ideal", never deadlines. No red state exists.

/** Greeting by the minute of the day (0..1439). Morning to 11:59, afternoon to 17:59, evening after. A missing name gives no comma. */
export function greeting(minute, name) {
  const m = Number.isFinite(minute) ? minute : 12 * 60
  const part = m < 12 * 60 ? 'morning' : m < 18 * 60 ? 'afternoon' : 'evening'
  return name ? `Good ${part}, ${name}` : `Good ${part}`
}

/** "6 here now" */
export function presenceLine(n) { return `${Math.max(0, Math.floor(n) || 0)} here now` }

/** The toast after a win button. kind: 'thanks' | 'five'. */
export function winToast(kind, name) {
  const who = name || 'your teammate'
  return kind === 'five' ? `High five sent to ${who}` : `Thanks sent to ${who}`
}

/** The toast for a tap on a card (the card pages come in a later phase). */
export const LATER_CARD_TOAST = 'Opens the card in a later phase'

/** Words Hub never uses on Today: they blame people. tests/kit-hub-today.test.js greps the Today files for these. */
export const BLAME_WORDS = ['overdue', 'late', 'escalate', 'escalation', 'enforce', 'deadline missed']
/** @param {string} text */
export function hasBlameWord(text) {
  const t = String(text || '').toLowerCase()
  return BLAME_WORDS.some((w) => new RegExp('\\b' + w + '\\b').test(t))
}
