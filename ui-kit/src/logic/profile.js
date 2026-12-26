// Profile screen: the plain logic. No React, no DOM, no Firebase: tests/kit-profile.test.js imports this file under node.
// Anything that is WRITTEN (name, photo, job title...) is still built and saved by js/profile.js (profileSave): this file only
// decides what the form shows and whether a hand-typed value is acceptable to show as "chosen".

export const ABOUT_MAX = 240
export const NAME_MAX = 60

/** The letter in an empty avatar. */
export function initialOf(name) {
  const s = String(name == null ? '' : name).trim()
  return s ? s.charAt(0).toUpperCase() : '?'
}

/** "Job title · Department", or the honest empty line the old page shows. */
export function sublineOf(p) {
  const bits = [p && p.jobTitle, p && p.department].filter(Boolean)
  return bits.length ? bits.join(' · ') : 'No job title set yet'
}

/** "17 of 240", and whether the limit is reached. */
export function aboutCount(text) {
  const n = String(text == null ? '' : text).length
  return { n, max: ABOUT_MAX, label: n + ' of ' + ABOUT_MAX, full: n >= ABOUT_MAX }
}

/** A name colour is a #RRGGBB string or nothing. Same acceptance as _boardsValidHex in js/boards.js (6 digits only). */
export function hexOrEmpty(v) {
  const s = String(v == null ? '' : v).trim()
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : ''
}

/** Typing in the hex box: '' clears it, a complete hex sets it, a half-typed value changes nothing (the old page's rule). */
export function hexTyped(v, current) {
  const s = String(v == null ? '' : v).trim()
  if (s === '') return ''
  const h = hexOrEmpty(s)
  return h || current || ''
}

/** What the Name field shows as its placeholder and the hint under it. */
export function nameHint(fallbackName) {
  return fallbackName ? 'Leave blank to keep “' + fallbackName + '”.' : ''
}

/** Name shown for a person: chosen name, else the account's own, else empty. */
export function shownName(p, fallback) {
  return (p && p.displayName) || fallback || ''
}

/** Has anything been typed since the form opened? (Save stays enabled either way; this only drives the "unsaved" hint.) */
export function isDirty(start, now) {
  const keys = ['displayName', 'jobTitle', 'department', 'about', 'photoUrl', 'nameColor']
  return keys.some(k => String(start && start[k] || '') !== String(now && now[k] || ''))
}

/** The Team list for one account: which buttons exist. canEdit/canPw come from js/profile.js (the permission functions stay there). */
export function teamActions(r) {
  return {
    edit: !!(r.isMe || (r.canEdit && r.known)),
    password: !!r.canPw,
    noProfile: !r.known,
  }
}
