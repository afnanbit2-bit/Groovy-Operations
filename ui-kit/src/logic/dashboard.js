// Role dashboard screen of the new kit: the plain logic. No React, no DOM, no Firebase, no clock of its own
// (tests/kit-dashboard.test.js imports this under node).
// The screen (src/screens/Dashboard.tsx) only DRAWS what these functions return. Which view a person gets, the scope text, the
// "hidden from you" list, and how a tile's value is read all live here, so node tests cover them without a browser.
// The model is the response of netlify/functions/dash-summary.js (see docs/claude/dashboard-scope.md). Nothing here writes anything.

/** @typedef {'owner'|'ops'|'qc'|'cutting'|'fulfil'|'support'|'store'|'sales'|'design'|'staff'|'helper'|'team'} ViewKey */

export const VIEWS = ['owner', 'ops', 'qc', 'cutting', 'fulfil', 'support', 'store', 'sales', 'design', 'staff', 'helper', 'team']

const lc = (v) => String(v == null ? '' : v).trim().toLowerCase()

// Department text -> the department views. Matched on the department name the function sends (the person's own department).
const DEPT_VIEWS = [
  ['qc', /(^|\W)(qc|quality)(\W|$)/],
  ['cutting', /cutting/],
  ['fulfil', /fulfil/],
  ['support', /support/],
  ['store', /(^|\W)store(\W|$)/],
  ['sales', /sales|marketing|product(?!ion)/],
  ['design', /design/],
]

/**
 * Which of the views a response is drawn as. The server's template is the person's scope; the department picks the department view
 * for heads and leads. A self-scope person is a designer or marketing person only by designation. Anything else: the plain team view
 * (heads and leads) or "My day" (staff). A template this file does not know is the smallest view, never a bigger one.
 * @param {{template?:string,department?:string}|null|undefined} scope
 * @param {{designation?:string}|null|undefined} me
 * @returns {ViewKey}
 */
export function viewFor(scope, me) {
  const t = lc(scope && scope.template)
  if (t === 'owner') return 'owner'
  if (t === 'ops') return 'ops'
  if (t === 'helper') return 'helper'
  if (t === 'head' || t === 'lead') {
    const d = lc(scope && scope.department)
    for (const [k, re] of DEPT_VIEWS) if (re.test(d)) return /** @type {ViewKey} */ (k)
    return 'team'
  }
  const des = lc(me && me.designation)
  if (/design/.test(des)) return 'design'
  if (/marketing/.test(des)) return 'sales'
  return 'staff'
}

export const TIER_LABEL = { cofounder: 'Co-founder', om: 'Operations Manager', head: 'Department Manager', lead: 'Team Lead', senior: 'Senior Staff', staff: 'Staff', helper: 'Helper' }
export const tierLabel = (tier) => TIER_LABEL[lc(tier)] || 'Staff'

/** The scope line of the Review notes strip. Counts come from the response itself (people in scope), never from a typed number. */
export function scopeLabel(scope, model) {
  const t = lc(scope && scope.template)
  const n = model && model.attendance && !model.attendance.unavailable && Array.isArray(model.attendance.people) ? model.attendance.people.length : null
  if (t === 'owner') return 'All'
  if (t === 'ops') return 'Operations, all departments except Management'
  if (t === 'head' || t === 'lead') {
    const d = String((scope && scope.department) || '').trim()
    const who = n == null ? '' : ', ' + n + (n === 1 ? ' person' : ' people')
    return (d ? d + ' branch' : 'Own branch') + who
  }
  return 'Self'
}

// What each view does NOT show. Plain text for the Review notes strip; the server's allow-list is what actually holds it back.
export const HIDDEN = {
  owner: [],
  ops: ['Master Accounts', 'Owner-only costs'],
  qc: ['Pay and loans', 'People in other departments', 'Owner-only costs'],
  cutting: ['Pay and loans', "Other departments' people and requests", 'Master Accounts'],
  fulfil: ['Pay and loans', "Other departments' people and requests", 'Master Accounts'],
  support: ['Pay and loans', "Other departments' people and requests", 'Master Accounts'],
  store: ['Pay and loans', "Other departments' people", 'Owner-only costs'],
  sales: ['Pay and loans', 'Factory output and QC', "Other departments' people"],
  design: ["Everyone else's HR", 'Pay and loans', 'Orders, stock and factory numbers'],
  staff: ["Colleagues' attendance and requests", 'Pay and loans of others', 'Orders and factory numbers'],
  helper: ["Colleagues' attendance and requests", 'Pay and loans of others', 'Orders and factory numbers'],
  team: ['Pay and loans', "Other departments' people and requests", 'Master Accounts'],
}
export const hiddenFrom = (view) => (HIDDEN[view] || HIDDEN.staff).slice()
export const hiddenText = (view) => { const h = hiddenFrom(view); return h.length ? h.join(', ') : 'nothing, owners see everything.' }

/**
 * How a tile value is read. undefined / null = the response has no such tile; {unavailable:true, why} = the function could not (or does
 * not yet) provide it. Both draw "Not available yet" with no number. Anything else is a value to draw.
 * @returns {{state:'ok'|'unavailable'|'absent', why:string}}
 */
export function tileState(t) {
  if (t === undefined || t === null || typeof t !== 'object') return { state: 'absent', why: 'There is no data source for this yet.' }
  if (t.unavailable === true) return { state: 'unavailable', why: typeof t.why === 'string' && t.why.trim() ? t.why.trim() : 'This could not be read just now.' }
  return { state: 'ok', why: '' }
}

/** A {count, truncated, unavailable} value. */
export function countView(c) {
  const s = tileState(c)
  if (s.state !== 'ok') return { state: s.state, n: 0, text: 'Not available yet', why: s.why }
  const n = Number(c.count)
  if (!Number.isFinite(n) || n < 0) return { state: 'unavailable', n: 0, text: 'Not available yet', why: 'This could not be read just now.' }
  return { state: 'ok', n, text: c.truncated === true ? n + '+' : String(n), why: '' }
}

export const REQUEST_LABEL = { attendance: 'Attendance', shift: 'Shift', leave: 'Leave', advances: 'Advances', loans: 'Loans waiting for approval', loanRequests: 'Loan requests from workers', hiring: 'Hiring' }

/**
 * The waiting-request rows: attendance, shift and leave from `requests`, advances and loans from `loans` (only when the response has it),
 * open hiring from `hiring`. A block the response does not hold is not listed at all.
 * @returns {{key:string,label:string,state:string,n:number,text:string,tone:'wait'|'none',why:string}[]}
 */
export function requestRows(model) {
  const out = []
  const push = (key, c) => { const v = countView(c); out.push({ key, label: REQUEST_LABEL[key], state: v.state, n: v.n, text: v.text, tone: v.state === 'ok' && v.n > 0 ? 'wait' : 'none', why: v.why }) }
  const r = model && model.requests
  if (r && !r.unavailable) { ['leave', 'attendance', 'shift'].forEach((k) => { if (r[k] !== undefined) push(k, r[k]) }) }
  else if (r && r.unavailable) { ['leave', 'attendance', 'shift'].forEach((k) => push(k, { unavailable: true })) }
  const l = model && model.loans
  if (l && !l.unavailable) { ['advances', 'loans', 'loanRequests'].forEach((k) => { if (l[k] !== undefined) push(k, l[k]) }) }
  else if (l && l.unavailable) { ['advances', 'loans', 'loanRequests'].forEach((k) => push(k, { unavailable: true })) }
  const h = model && model.hiring
  if (h) {
    if (h.unavailable) push('hiring', { unavailable: true })
    else push('hiring', { count: Number(h.open) || 0 })
  }
  return out
}
export const waitingTotal = (rows) => rows.reduce((a, r) => a + (r.state === 'ok' && r.key !== 'hiring' ? r.n : 0), 0)

const SHORT = [[/sales,? marketing and product/i, 'Sales/Mkt/Prod'], [/^customer support$/i, 'Support']]
export function shortDept(name) {
  const n = String(name || '').trim()
  if (!n) return 'No department'
  for (const [re, s] of SHORT) if (re.test(n)) return s
  return n.length > 18 ? n.slice(0, 17) + '…' : n
}

/**
 * Per department: in against expected. "In today" = anyone with a punch today (state in or out). Late counts only when the function sent
 * the late flag (`late` is absent when the late rule could not be read; then `late` is null and nothing is drawn as zero).
 */
export function deptRows(people) {
  const by = new Map()
  const lateKnown = (people || []).some((p) => typeof p.late === 'boolean')
  ;(people || []).forEach((p) => {
    const name = String(p.department || '').trim() || 'No department'
    const r = by.get(name) || { name, short: shortDept(name), total: 0, present: 0, in: 0, out: 0, notIn: 0, late: lateKnown ? 0 : null }
    r.total++
    if (p.state === 'in') { r.in++; r.present++ } else if (p.state === 'out') { r.out++; r.present++ } else r.notIn++
    if (lateKnown && p.late === true) r.late++
    by.set(name, r)
  })
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name))
}
/** Stacked "Factory now" data: on time, late, not in yet. */
export const factoryStack = (rows) => rows.map((d) => ({ name: d.short, ontime: d.present - (d.late || 0), late: d.late || 0, notyet: d.total - d.present }))

export function hhmm(t) {
  const m = /(\d{1,2}):(\d{2})/.exec(String(t == null ? '' : t))
  return m ? m[1].padStart(2, '0') + ':' + m[2] : ''
}

/** People who are late today, with the time of the first punch. `known:false` when the response has no late flag. */
export function lateRows(people) {
  const list = people || []
  const known = list.some((p) => typeof p.late === 'boolean')
  const rows = list.filter((p) => p.late === true).map((p) => ({ name: p.name, dept: p.department || '', at: hhmm(p.firstIn) })).sort((a, b) => a.at.localeCompare(b.at))
  return { known, rows }
}

/** One row of a team roll: tone ok (in), bad (late), wait (not in yet), none (left for the day). */
export function rollRows(people) {
  return (people || []).map((p) => {
    const first = hhmm(p.firstIn), last = hhmm(p.lastPunch)
    let tone = 'wait', word = 'Not in yet'
    if (p.state === 'in') { tone = p.late === true ? 'bad' : 'ok'; word = 'In ' + (first || last) + (p.late === true ? ', late' : '') }
    else if (p.state === 'out') { tone = p.late === true ? 'bad' : 'none'; word = 'Left ' + last + (p.late === true ? ', was late' : '') }
    return { id: p.id, name: p.name, role: p.designation || '', tone, word: word.trim() }
  })
}

/** My own punches (self scope). */
export function myDay(model) {
  const a = model && model.attendance
  if (!a || a.unavailable || !a.mine) return { state: 'unavailable', tone: 'none', headline: 'Not available yet', sub: 'Your punches could not be read just now.' }
  const m = a.mine
  if (m.state === 'in') return { state: 'in', tone: 'ok', headline: 'In at ' + (hhmm(m.firstIn) || hhmm(m.lastPunch)), sub: 'You are in.' }
  if (m.state === 'out') return { state: 'out', tone: 'none', headline: 'Out at ' + hhmm(m.lastPunch), sub: 'In at ' + (hhmm(m.firstIn) || 'unknown') + ', out at ' + hhmm(m.lastPunch) + '.' }
  return { state: 'notIn', tone: 'wait', headline: 'Not in yet', sub: 'No punch today.' }
}

export const STAGES = [
  ['cutting', 'Cutting'], ['embellishments', 'Embellishments'], ['embellishmentQc', 'Embellishment QC'], ['bundling', 'Bundling'],
  ['stitching', 'Stitching'], ['washing', 'Washing'], ['finalQc', 'Final QC'],
]
/** PO stage counts for the bar chart; a stage that is not a number is left out, never drawn as zero. */
export function stageRows(po) {
  if (tileState(po).state !== 'ok') return []
  return STAGES.filter(([k]) => Number.isFinite(po[k])).map(([k, label]) => ({ key: k, s: label, n: po[k] }))
}
export const stageTotal = (rows) => rows.reduce((a, r) => a + r.n, 0)

/** Order holds: the count and the latest few. */
export function holdsView(h) {
  const s = tileState(h)
  if (s.state !== 'ok') return { state: s.state, why: s.why, count: 0, latest: [] }
  return { state: 'ok', why: '', count: Number(h.count) || 0, latest: Array.isArray(h.latest) ? h.latest : [] }
}

/** Courier tile: last report day, dispatched, return rate, and whether a day is missing. */
export function courierView(c) {
  const s = tileState(c)
  if (s.state !== 'ok') return { state: s.state, why: s.why }
  return { state: 'ok', why: '', date: c.date || '', dispatched: Number.isFinite(c.dispatched) ? c.dispatched : null, returnRatePct: Number.isFinite(c.returnRatePct) ? c.returnRatePct : null, missed: c.missed === true, missedDate: c.missedDate || '' }
}

/** Announcements: pinned first, then important, then newest. */
export function announcementRows(list) {
  return (Array.isArray(list) ? list : []).slice().sort((a, b) => (b.pinned === true) - (a.pinned === true) || (b.important === true) - (a.important === true) || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
}

// ── the Karachi day, from the response's own generatedAt (this file never reads a clock) ──
const PKT_MS = 5 * 3600 * 1000
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function pkt(iso) { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t + PKT_MS) : null }
export function greeting(iso, name) {
  const d = pkt(iso)
  const h = d ? d.getUTCHours() : 9
  const part = h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'
  const first = String(name || '').trim().split(/\s+/)[0]
  return 'Good ' + part + (first ? ', ' + first : '')
}
export function dayLine(iso, title) {
  const d = pkt(iso)
  const day = d ? DAYS[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] : ''
  return [String(title || '').trim(), day].filter(Boolean).join(', ')
}
/** "2h ago" style text for an announcement date, relative to the response's own time. */
export function agoText(createdAt, iso) {
  const now = Date.parse(iso), t = Number(createdAt)
  if (!Number.isFinite(now) || !Number.isFinite(t) || t <= 0) return ''
  const m = Math.max(0, Math.round((now - t) / 60000))
  if (m < 60) return m <= 1 ? 'Just now' : m + ' min ago'
  const h = Math.round(m / 60)
  if (h < 24) return h + 'h ago'
  const d = Math.round(h / 24)
  return d === 1 ? 'Yesterday' : d + ' days ago'
}

/** A 0..1 share, clamped. */
export const share = (a, b) => (b > 0 ? Math.min(1, Math.max(0, a / b)) : 0)

// ── loan Approve (the one button that writes) ────────────────────────────
// The server command `loan.approve` (netlify/functions/cmd-loan-approve.js) decides everything; this file only builds the request, keeps one
// request id per attempt, and turns the answer into a short plain message. The server re-checks who may approve, the version and the amount.
export const LOAN_APPROVE_URL = '/.netlify/functions/cmd-loan-approve'

/** A new request id (a uuid). `rnd` is only for tests. */
export function newRequestId(rnd) {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined
  if (!rnd && c && typeof c.randomUUID === 'function') return c.randomUUID()
  const r = rnd || Math.random
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => { const n = Math.floor(r() * 16); return (ch === 'x' ? n : (n & 3) | 8).toString(16) })
}

/** Is this the look-only test login's view? The function says so (`scope.lookOnly`); that view draws Review links only, never Approve, whatever else it holds. */
export const isLookOnly = (model) => !!(model && model.scope && model.scope.lookOnly === true)

/** Is the loan Approve button switched on for this model? Off for the page switch, for a missing send function and for the look-only view. */
export const approveOn = (model, switchOn, hasSend) => switchOn === true && hasSend === true && !isLookOnly(model)

/** Does this item carry what the command needs? (the server sends `approve` only to a permitted caller who is not previewing or acting) */
export const canApprove = (item) => !!(item && item.type === 'loan' && item.approve && typeof item.approve.loanId === 'string' && item.approve.loanId
  && Number.isSafeInteger(item.approve.amount) && item.approve.amount > 0 && typeof item.approve.version === 'string')

/** The request body: the command name, the request id, the version and the amount exactly as the server sent them. Never an override. */
export function approveBody(approve, requestId) {
  return { command: 'loan.approve', requestId, expectedVersion: approve.version, input: { loanId: approve.loanId, amount: approve.amount } }
}

/** One request id per attempt, reused on a retry, forgotten once the answer is final. key = the item id. */
export function attemptIds(make) {
  const mk = make || (() => newRequestId())
  const ids = new Map()
  return {
    /** the id to send for this key: the same one while an attempt is unfinished */
    get(key) { if (!ids.has(key)) ids.set(key, mk()); return ids.get(key) },
    /** the attempt ended with a final answer: the next press is a new attempt */
    done(key) { ids.delete(key) },
    has: (key) => ids.has(key),
  }
}

export const APPROVE_TEXT = {
  ok: 'Approved',
  off: 'Not switched on yet',
  decided: 'Someone already decided this, refresh',
  denied: "You can't approve this one",
  other: 'Something went wrong, use Review',
  retry: 'No answer, try again',
}

/**
 * The answer of the command as one of: ok, off, decided, denied, other, retry.
 * `retry` (the request may or may not have arrived: no answer, or a server error) keeps the same request id; every other kind ends the attempt.
 * review = the row falls back to the Review link; refresh = the list should be read again.
 * @param {number|null} status HTTP status, null when the request never got an answer
 * @param {any} body the parsed JSON, or null
 */
export function approveOutcome(status, body) {
  const out = (kind, extra) => Object.assign({ kind, text: APPROVE_TEXT[kind], review: kind !== 'ok' && kind !== 'retry', refresh: kind === 'ok' || kind === 'decided', final: kind !== 'retry' }, extra)
  if (status == null) return out('retry')
  const code = body && typeof body.outcome === 'string' ? body.outcome : ''
  if (status === 200 && body && body.ok === true && code === 'OK') return out('ok')
  if (code === 'OFF' || code === 'NOT_ALLOWED' || status === 503) return out('off')
  if (code === 'CONFLICT' || code === 'ALREADY_DECIDED') return out('decided')
  if (code === 'SELF_APPROVAL') return out('denied')
  if (status >= 500 && status !== 503) return out('retry')
  return out('other')
}

/** The line of the confirm step. */
export const approveConfirmText = (item) => 'Approve PKR ' + Math.round(Number(item.approve.amount) || 0).toLocaleString('en-US') + ' for ' + (item.who || 'this person') + '?'
