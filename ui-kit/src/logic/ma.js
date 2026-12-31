// Master Accounts (owner-only money module), read side, for the kit's screens: plain logic, no React, no DOM, no Firebase, no clock.
// Every figure comes from js/ma-core.js through ./ma-core.js (a byte-for-byte copy, kept in step by ui-kit/scripts/sync-ma-core.mjs and
// tests/kit-ma.test.js). This file only wires the core's functions together the way js/master-accounts.js does (_maCtx, _maCalendarOf,
// _maAttention), with the page's reads handed in as arguments, so the kit and the old pages cannot disagree on a total.
// NOT here, and staying in js/master-accounts.js: the lock and its audit 'enter' row, every transaction and write, the maCanSee gate,
// the Store Accounts mirror read (the caller hands its result in as `mirrorBalances`). Read-only: nothing here writes anything.
import {
  maSettings, maChartIndex, maChart, maPostAll, maHolderRows, maCashInHand, maSpendable, maTrialBalance, maLedger,
  maCommitmentStatus, maCalendar, maNeedsAttention, maUncollected, maCourierInflows, maUnlabelled, maReviewQueue, maBalanceOf, maDay,
} from './ma-core.js'

export { maRs, maRsSigned, maRsShort, maDayLabel, maPeriodLabel, maCommitmentText } from './ma-core.js'

/** @typedef {{journal?:object[],transfer?:object[],counts?:object[],cpr?:object[],collection?:object[]}} MaDocs  the five collections the page reads */
/** @typedef {{docs:MaDocs, accounts?:object[], settings?:object|null, mirrorBalances?:Record<string,number>, couriers?:boolean, today?:string}} MaInput */

/** The derived context: what the old page's _maCtx builds. `settings` is the stored `main` settings document (or null), `accounts` the
 * owners' chart edits, `mirrorBalances` the drawer figures read from Store Accounts (only when that read worked: a missing code = could not be read).
 * `couriers:true` lists the courier wallet rows too (the page does that on its couriers screens only). `today` is a YYYY-MM-DD day; without it maDay() is used.
 * @param {MaInput} input */
export function maContext(input) {
  const d = input.docs || {}
  const s = maSettings(input.settings || null)
  const idx = maChartIndex(maChart('groovy', input.accounts || []))
  const docs = (d.journal || []).concat(d.transfer || [], d.counts || [], d.cpr || [], d.collection || [])
  const lines = maPostAll(docs, idx, s)
  const opts = { settings: s, mirrorBalances: input.mirrorBalances || {} }
  if (input.couriers) opts.couriers = true
  const holders = maHolderRows(idx, lines, docs, opts)
  return { s, idx, docs, lines, holders, today: input.today || maDay() }
}

/** Holder rows (the money accounts with balance, pending, floor, last count): maHolderRows. */
export const holderRows = ctx => ctx.holders
/** The hero number: every active holder but the courier wallet. */
export const cashInHand = ctx => maCashInHand(ctx.holders)
/** Cash and bank only: what the 30 days fund from. */
export const spendable = ctx => maSpendable(ctx.holders)
/** Every account's debit, credit and net. opts: {book, asOf, from}. */
export const trialBalance = (ctx, opts) => maTrialBalance(ctx.lines, ctx.idx, opts)
/** The ledger with running balance. filter: {book, account, holder, party, category, spendGroup, costCentre, source, kind, dt, q, from, to}. */
export const ledger = (ctx, filter) => maLedger(ctx.lines, filter, ctx.idx, ctx.s)

/** The documents the courier lines are computed from. With the collections unreadable, statements would all read "uncollected":
 * the page leaves them out, and so does this (`missing` = the names the page could not read, e.g. ['ma_collection']). */
export function courierBasis(ctx, missing) {
  return (missing || []).indexOf('ma_collection') >= 0 ? ctx.docs.filter(d => d.dt !== 'cpr') : ctx.docs
}

/** Each commitment's status today: {state, due, period, amountPaid, ...}. Same call the page makes per commitment. */
export function commitmentStatuses(ctx, commitments) {
  return (commitments || []).map(c => ({ commitment: c, status: maCommitmentStatus(c, ctx.docs, ctx.today, ctx.s) }))
}

/** The 30-day calendar, funded from cash and bank (_maCalendarOf). `run` = the rollup's last run (undefined when unreadable); `days` optional. */
export function calendar(ctx, { commitments = [], run, missing = [], days } = {}) {
  const sp = maSpendable(ctx.holders)
  const inflows = maCourierInflows({ settings: ctx.s, today: ctx.today, docs: courierBasis(ctx, missing), run: run || null })
  const o = { settings: ctx.s, today: ctx.today, commitments, docs: ctx.docs, start: sp.total, complete: sp.complete, waiting: sp.waiting, inflows }
  if (days) o.days = days
  return maCalendar(o)
}

/** The "needs attention" list, worst first (_maAttention). `viewer` = the signed-in user id; `closes` the period closes; `backup` the latest backup row
 * (null = none, undefined = unreadable with `backupUnread:true`); `nowMs` the clock, passed in; `run`/`missing` as for calendar().
 * Returns {items, calendar}. */
export function attention(ctx, { commitments = [], viewer = null, closes = [], backup, backupUnread = false, nowMs, run, missing = [], days } = {}) {
  const cal = calendar(ctx, { commitments, run, missing, days })
  const items = maNeedsAttention({
    settings: ctx.s, today: ctx.today, holders: ctx.holders, calendar: cal, commitments, docs: courierBasis(ctx, missing),
    viewer, closes,
    unlabelled: maUnlabelled(ctx.docs, ctx.idx, ctx.s), review: maReviewQueue(ctx.docs), recon: maBalanceOf(ctx.lines, ctx.idx, '9030'),
    backup, backupUnread, nowMs, run, missing,
  })
  return { items, calendar: cal }
}

/** Courier statements and receipts posted but not yet collected, each with its due day: maUncollected. */
export const uncollected = ctx => maUncollected(ctx.docs, ctx.s)

/** The idle re-lock window in ms, from the stored settings document (default 15 minutes, clamped 1 to 240 by maSettings): _maRelockMs. */
export const relockWindowMs = stored => maSettings(stored || null).relockMinutes * 60000

const _ms = v => (typeof v === 'string' ? Date.parse(v) : v)
/** Pure form of _maNeedsRelock (js/master-accounts.js:496): true = ask for the unlock again. The old page asks three clocks and unlocks (false) if ANY of them
 * is inside the window (and not in the future): `lastTouch` (this tab's last interaction, 0/absent = none), `lastActive` (the same user's stamp from
 * another tab, in localStorage), `lastSignIn` (the login time, ms or a date string). Exactly at the window it fires (age >= window = idle).
 * @param {{now:number, relockMinutes?:number, lastTouch?:number, lastActive?:number|null, lastSignIn?:number|string|null}} a */
export function needsRelock({ now, relockMinutes = 15, lastTouch = 0, lastActive = null, lastSignIn = null }) {
  const win = relockMinutes * 60000
  if (lastTouch && now - lastTouch < win) return false
  if (Number.isFinite(lastActive) && now - lastActive < win && now >= lastActive) return false
  const t = _ms(lastSignIn)
  if (Number.isFinite(t) && now - t < win && now >= t) return false
  return true
}
