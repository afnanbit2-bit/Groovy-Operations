// Hub chat: the plain logic (no React, no DOM, no Firebase). tests/kit-hub-chat.test.js imports this under node.
// Messages here are plain objects: { id, a (sender key), t ('HH:MM' or a number of minutes/ms), day?, sys?, x?, ... }.
// A message with `day` is a day divider and one with `sys` is a system line (a raised card); neither is a person's message.
// There is no "seen" state anywhere in Hub: nothing here reads or writes one.

/** @param {{day?:string,sys?:boolean,a?:string}|undefined} m */
export function isPersonMsg(m) { return !!m && !m.day && !m.sys }

/** 'HH:MM' -> minutes since midnight; a number is taken as already being minutes. Anything else -> NaN. */
export function minutesOf(t) {
  if (typeof t === 'number') return t
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim())
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN
}

export const GROUP_WINDOW_MIN = 5

function sameRun(a, b, stopAt) {
  if (!isPersonMsg(a) || !isPersonMsg(b)) return false
  if (stopAt && b.id === stopAt) return false          // the "new messages" line always starts a fresh run
  if (a.a !== b.a) return false
  if (a.st !== b.st && (a.st === 'failed' || b.st === 'failed')) return false      // a message that was not sent stands alone
  const d = minutesOf(b.t) - minutesOf(a.t)
  return Number.isFinite(d) && d >= 0 && d <= GROUP_WINDOW_MIN
}

/** For each message: first/last of a run of consecutive messages from the same sender within 5 minutes of the one before.
 * dividerId: the message the unread line sits above; a run never continues across it.
 * @returns {{first:boolean,last:boolean}[]} one entry per input message (non-person rows are first and last) */
export function groupRuns(list, dividerId) {
  return list.map((m, i) => ({
    first: !sameRun(list[i - 1], m, dividerId),
    last: !sameRun(m, list[i + 1], dividerId),
  }))
}

/** Where the "N new messages" line goes. lastReadId = the last message the person had read (null = nothing unread).
 * The line sits above the first person message after it that is not their own; N counts person messages from there that are not their own.
 * @returns {{index:number,id:string,count:number}|null} */
export function unreadDivider(list, lastReadId, me) {
  if (!lastReadId) return null
  const at = lastReadId === '^' ? -1 : list.findIndex(m => m.id === lastReadId)   // '^' = nothing read yet: from the very first message
  if (at < 0 && lastReadId !== '^') return null
  let index = -1
  for (let i = at + 1; i < list.length; i++) if (isPersonMsg(list[i]) && list[i].a !== me) { index = i; break }
  if (index < 0) return null
  let count = 0
  for (let i = index; i < list.length; i++) if (isPersonMsg(list[i]) && list[i].a !== me) count++
  return { index, id: list[index].id, count }
}

/** The text a group row shows for its last message. names: sender key -> first name. */
export function previewOf(m, me, names) {
  if (!m) return ''
  const nm = names || {}
  const who = m.a === me ? 'You: ' : /^ag(\d|-)/.test(String(m.a || '')) ? 'Ops agent: ' : nm[m.a] ? nm[m.a] + ': ' : ''
  if (m.at && m.at.length) { const a = m.at[0]; return who + (/^image\//.test(a.type || '') ? 'Photo' + (m.x ? ' · ' + m.x : '') : (a.name || 'File')) }
  if (m.voice) return who + 'Voice note ' + (m.voice.len || '')
  if (m.ph) return who + 'Photo' + (m.x ? ' · ' + m.x : '')
  if (m.file) return who + m.file[0]
  if (m.order) return who + 'Order #' + m.order
  return who + (m.x || 'Card')
}

/** The last person message of a list (day dividers and system lines do not count). */
export function lastPersonMsg(list) {
  for (let i = list.length - 1; i >= 0; i--) if (isPersonMsg(list[i])) return list[i]
  return undefined
}

/** Unread count for a group row: person messages from the divider on that are not the viewer's own. */
export function unreadCount(list, lastReadId, me) {
  const d = unreadDivider(list, lastReadId, me)
  return d ? d.count : 0
}

const PK_MOBILE = /(?<!\d)03\d{2}[\s-]?\d{7}(?!\d)/
const PK_INTL = /(?<![\d])(?:\+|00)?92[\s-]?3\d{2}[\s-]?\d{7}(?!\d)/
const DIGIT_SEQ = /(?<!\d)\d+(?:[ -]\d+)*(?!\d)/g

/** True when the text holds something that looks like a phone number: a Pakistani mobile (03xx, +92 3xx, 0092 3xx; spaces or dashes allowed),
 * or any run of 10 to 13 digits (single spaces or dashes allowed between digit groups). A 5-digit order number is never flagged,
 * nor are several 5-digit order numbers written side by side ("48213 48177"). */
export function looksLikePhoneNumber(text) {
  const s = String(text || '')
  if (PK_MOBILE.test(s) || PK_INTL.test(s)) return true
  const seqs = s.match(DIGIT_SEQ) || []
  for (const q of seqs) {
    const groups = q.split(/[ -]/)
    const digits = groups.join('').length
    if (digits < 10 || digits > 13) continue
    if (groups.length > 1 && groups.every(g => g.length === 5)) continue
    return true
  }
  return false
}

export const PHONE_WARNING = 'That looks like a phone number. Customer details stay in GRVY Ops, not in chat.'

/** Next free text for the composer: Enter sends, Shift+Enter is a new line. Returns what to do for a key press. */
export function composerKey(key, shift, text) {
  if (key !== 'Enter') return 'none'
  if (shift) return 'newline'
  return String(text || '').trim() ? 'send' : 'none'
}
