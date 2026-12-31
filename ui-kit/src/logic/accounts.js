// Store Accounts: the plain money logic of js/store-accounts.js (the derivation engine), as pure functions.
// No React, no DOM, no Firebase, no module globals. The old file reads acctEntries / acctVendors / acctCloses / acctSettings and its edit-form state;
// here they are ONE argument, `st` (see AcctState). tests/kit-accounts.test.js loads the real old file and this one and compares them on the same ledger.
// Read-only: nothing here writes an entry, makes a REST commit or touches stock. Every write, the PATCH masks and the stock transactions stay in js/store-accounts.js.

/** @typedef {{entries:any[],vendors?:any[],closes?:any[],settings?:any,editId?:string|null,editPreview?:any|null}} AcctState
 *  entries = acctEntries (newest first, as loaded), vendors = acctVendors, closes = acctCloses (oldest first), settings = acctSettings (the `main` doc or null),
 *  editId / editPreview = the old _acctEditId / _acctEditPreview (the entry an open edit form leaves out, and the preview that replaces it). */

export const ACCT_ACCOUNTS = [
  { key: 'cash', label: 'Cash in hand', short: 'Cash', online: false, bank: false, proof: false, sale: true },
  { key: 'mcb', label: 'MCB Bank', short: 'MCB', online: true, bank: true, proof: true, sale: true },
  { key: 'groovymcb', label: 'GROOVY MCB Bank', short: 'GROOVY MCB', online: true, bank: true, proof: true, sale: false },
  { key: 'ubl', label: 'UBL Bank', short: 'UBL', online: true, bank: true, proof: true, sale: false },
]
export const ACCT_OTHER = { key: 'other', label: 'Other', short: 'Other', sub: 'settled outside Cash and the banks' }
export const ACCT_DEFAULTS = {
  approvalLimit: 0,
  receiptRequiredAbove: 2000,
  floatWarnDays: 3,
  floatRedDays: 7,
  categories: ['Store purchase', 'Maintenance & repairs', 'Wages', 'Advances', 'Office & stationery', 'Fuel & transport', 'Utilities', 'Other'],
  runners: ['Noman'],
  payDays: [3, 6],
}

const pad = n => String(n).padStart(2, '0')
export function dayStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) }
export function acctToday() { return dayStr(new Date()) }
export function daysBetween(a, b) { return Math.round((new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime()) / 86400000) }
export function monthLabel(mo) { const d = new Date(mo + '-01T00:00:00'); return isNaN(d.getTime()) ? mo : d.toLocaleDateString('en-PK', { month: 'long', year: 'numeric' }) }
export function runnerKey(n) { return String(n || '').trim().toLowerCase() }

export function acctAccount(key) { return ACCT_ACCOUNTS.find(a => a.key === key) || null }
export function isMoney(key) { return !!acctAccount(key) }
export function isBank(key) { const a = acctAccount(key); return !!(a && a.bank) }
export function acctSettings(st) { return Object.assign({}, ACCT_DEFAULTS, (st && st.settings) || {}) }
/** {cash:0, mcb:0, …}: one slot per money account. */
export function zeroAccounts() { const o = {}; for (const a of ACCT_ACCOUNTS) o[a.key] = 0; return o }

/** A month close's checkpoint for one account (old closes carry cashBook / mcbBook only; newer ones books:{key:amt}). */
export function closeBook(cl, key) {
  if (!cl) return 0
  if (cl.books && typeof cl.books === 'object' && Number.isFinite(Number(cl.books[key]))) return Number(cl.books[key])
  return Number(cl[key + 'Book']) || 0
}
export function lastClose(st) { const c = (st && st.closes) || []; return c.length ? c[c.length - 1] : null }
export function vendorOf(st, id) { return ((st && st.vendors) || []).find(v => v._id === id) || null }
/** Who an entry was paid to: its own vendorName, the vendor's name, or the free-text payee. */
export function vendorName(st, e) { return e.vendorName || (vendorOf(st, e.vendorId) || {}).name || e.payee || '' }

/** An entry's effect on every money account, the vendor's payable and a runner's float. ONE definition (as in the old file). */
export function acctEffect(e) {
  const fx = Object.assign(zeroAccounts(), { payable: 0, floatOut: 0, floatUsed: 0, floatBack: 0, runnerPaid: 0 })
  if (!e || e.status === 'void' || e.status === 'pending') return fx
  const a = Math.round(e.amount || 0)
  const acc = e.account
  switch (e.type) {
    case 'purchase':
      if (e.source === 'credit') fx.payable += a
      else if (e.source === 'float') fx.floatUsed += a
      else if (isMoney(acc)) fx[acc] -= a
      break
    case 'payment': if (isMoney(acc)) fx[acc] -= a; fx.payable -= a; break
    case 'cash_in': if (isMoney(acc)) fx[acc] += a; break
    case 'transfer': if (isMoney(acc)) fx[acc] -= a; if (isMoney(e.toAccount)) fx[e.toAccount] += a; break
    case 'float_out': if (isMoney(acc)) fx[acc] -= a; fx.floatOut += a; break
    case 'float_in': if (isMoney(acc)) fx[acc] += a; fx.floatBack += a; break
    case 'runner_pay': if (isMoney(acc)) fx[acc] -= a; fx.runnerPaid += a; break
    case 'adjust': if (isMoney(acc)) fx[acc] += Math.round(e.amount || 0); break
    case 'opening': fx.payable += a; break
  }
  return fx
}

/** Posted entries after the last close (or all of them with includeClosed). While an edit form is open the edited entry is left out and its preview put in. */
export function acctLive(st, includeClosed) {
  const cl = lastClose(st)
  const ok = e => e.status !== 'void' && e.status !== 'pending' && (includeClosed || !cl || e.month > cl.month)
  const editId = st.editId, prev = st.editPreview
  const out = (st.entries || []).filter(e => ok(e) && (!editId || e._id !== editId) && (!prev || e._id !== prev._id))
  if (prev && ok(prev)) out.push(prev)
  return out
}

/** Balances as of now (or up to and including `upToDate`), starting from the last close's checkpoint: one number per money account, payables{vendorId}, floats{floatId}. */
export function acctBalances(st, upToDate) {
  const cl = lastClose(st)
  const b = { payables: Object.assign({}, cl && cl.payables || {}), floats: {} }
  for (const a of ACCT_ACCOUNTS) b[a.key] = closeBook(cl, a.key)
  for (const e of acctLive(st)) {
    if (upToDate && e.date > upToDate) continue
    const fx = acctEffect(e)
    for (const a of ACCT_ACCOUNTS) b[a.key] += fx[a.key]
    if (e.vendorId && fx.payable) b.payables[e.vendorId] = (b.payables[e.vendorId] || 0) + fx.payable
    if (e.type === 'float_out') { const f = b.floats[e._id] = b.floats[e._id] || { id: e._id, out: 0, used: 0, back: 0 }; f.person = e.person; f.date = e.date; f.category = e.category || ''; f.out += fx.floatOut }
    if (e.floatId && (fx.floatUsed || fx.floatBack)) { const f = b.floats[e.floatId] = b.floats[e.floatId] || { id: e.floatId, person: e.person, date: e.date, out: 0, used: 0, back: 0 }; f.used += fx.floatUsed; f.back += fx.floatBack }
  }
  for (const a of ACCT_ACCOUNTS) b[a.key] = Math.round(b[a.key])
  return b
}

/** Floats that still hold money, oldest first. */
export function openFloats(st) {
  const b = acctBalances(st)
  return Object.values(b.floats).map(f => Object.assign({}, f, { left: f.out - f.used - f.back })).filter(f => f.left > 0).sort((a, b2) => String(a.date).localeCompare(String(b2.date)))
}

/** What the store OWES each runner (spent beyond the float, less what has been settled), keyed by the case-folded name. */
export function runnerOwed(st, upToDate) {
  const b = acctBalances(st, upToDate)
  const out = {}
  const slot = name => { const k = runnerKey(name); if (!k) return null; return out[k] = out[k] || { key: k, name, over: 0, paid: 0, owed: 0 } }
  for (const f of Object.values(b.floats)) {
    const over = Math.max(0, f.used + f.back - f.out)
    if (over) { const r = slot(f.person); if (r) r.over += over }
  }
  for (const e of acctLive(st)) {
    if (e.type !== 'runner_pay') continue
    if (upToDate && e.date > upToDate) continue
    const r = slot(e.person); if (r) r.paid += Math.round(e.amount || 0)
  }
  for (const r of Object.values(out)) r.owed = Math.max(0, r.over - r.paid)
  return out
}
export function runnerOwedTo(st, name) { const r = runnerOwed(st)[runnerKey(name)]; return r ? r.owed : 0 }
export function totalRunnerOwed(st) { return Object.values(runnerOwed(st)).reduce((s, r) => s + r.owed, 0) }
export function totalPayables(st) { const b = acctBalances(st); return Object.values(b.payables).reduce((s, v) => s + Math.max(0, v), 0) }
export function vendorBalance(st, vendorId) { const b = acctBalances(st); return Math.round(b.payables[vendorId] || 0) }

/** FIFO aging: payments settle the oldest credit purchases first. `today` is passed in (the old file read the clock). */
export function vendorAging(st, vendorId, today) {
  const v = vendorOf(st, vendorId)
  const mode = v && v.terms && v.terms.mode
  const days = mode === 'credit' ? (parseInt(v.terms.creditDays) || 0) : (mode === 'monthly' ? 30 : (mode === 'weekly' ? 7 : 0))
  const cl = lastClose(st)
  const items = []
  const opening = cl ? (cl.payables && cl.payables[vendorId] || 0) : 0
  if (opening > 0) items.push({ id: '__close', date: cl.month + '-01', amount: opening, open: opening, label: 'Balance at ' + monthLabel(cl.month) + ' close' })
  let paid = 0
  for (const e of acctLive(st).slice().reverse()) {
    if (e.vendorId !== vendorId) continue
    const fx = acctEffect(e)
    if (fx.payable > 0) items.push({ id: e._id, date: e.date, amount: fx.payable, open: fx.payable, label: e.type === 'opening' ? 'Opening balance' : (e.ref ? 'Bill ' + e.ref : 'Purchase') })
    else if (fx.payable < 0) paid += -fx.payable
  }
  for (const it of items) { if (paid <= 0) break; const take = Math.min(it.open, paid); it.open -= take; paid -= take }
  const t = today || acctToday()
  let overdue = 0, oldest = null
  for (const it of items) {
    if (it.open <= 0) continue
    if (!oldest) oldest = it.date
    if (days > 0 && daysBetween(it.date, t) > days) overdue += it.open
  }
  const balance = items.reduce((s, i) => s + i.open, 0) - paid
  return { balance: Math.round(balance), overdue: Math.round(overdue), oldest, creditDays: days, unpaid: items.filter(i => i.open > 0), advance: paid > 0 ? Math.round(paid) : 0 }
}

/** The rate card from purchase lines (this vendor's, or everyone's when vendorId is null). Closed months are included. */
export function rateCard(st, vendorId) {
  const card = {}
  for (const e of acctLive(st, true).slice().reverse()) {
    if (e.type !== 'purchase' || (vendorId && e.vendorId !== vendorId)) continue
    for (const l of (e.lines || [])) {
      const k = l.itemCode || ('~' + String(l.desc || '').trim().toLowerCase())
      if (!k || k === '~') continue
      const c = card[k] = card[k] || { key: k, itemCode: l.itemCode || '', desc: l.desc || l.itemCode, unit: l.unit || '', n: 0, min: null, max: null, rate: 0, date: '', vendorId: e.vendorId, vendorName: vendorName(st, e), qty: 0 }
      const r = Number(l.rate) || 0
      c.n++; c.qty += Number(l.qty) || 0; c.rate = r; c.date = e.date; c.vendorId = e.vendorId; c.vendorName = vendorName(st, e)
      c.min = c.min == null ? r : Math.min(c.min, r); c.max = c.max == null ? r : Math.max(c.max, r)
    }
  }
  return Object.values(card).sort((a, b) => String(a.desc).localeCompare(String(b.desc)))
}
/** The latest rate paid for a store item: from this vendor if they supplied it, else from anyone. */
export function latestRate(st, itemCode, vendorId) {
  if (!itemCode) return null
  const own = vendorId ? rateCard(st, vendorId).find(c => c.itemCode === itemCode) : null
  if (own) return { rate: own.rate, date: own.date, vendorName: own.vendorName }
  const any = rateCard(st, null).find(c => c.itemCode === itemCode)
  return any ? { rate: any.rate, date: any.date, vendorName: any.vendorName } : null
}

/** The purchase form's total: an expense bill is its one amount; a stock bill is the sum of qty x rate per line, each line rounded to a rupee.
 *  (The old _acctFormTotal reads the form's DOM; here kind / expenseAmount / lines are arguments.) */
export function formTotal(kind, expenseAmount, lines) {
  if (kind === 'expense') return Math.round(Number(expenseAmount) || 0)
  return (lines || []).reduce((s, l) => s + Math.round((Number(l.qty) || 0) * (Number(l.rate) || 0)), 0)
}

/** What an entry is flagged for at posting time. Warn, never block. */
export function reviewFlags(st, e) {
  const s = acctSettings(st); const f = []
  if (s.approvalLimit > 0 && Math.abs(e.amount || 0) > s.approvalLimit && e.type !== 'cash_in' && e.type !== 'transfer' && e.type !== 'float_in') f.push('over limit')
  if (s.receiptRequiredAbove > 0 && (e.type === 'purchase' || e.type === 'payment' || e.type === 'runner_pay') && Math.abs(e.amount || 0) > s.receiptRequiredAbove && !e.photo && !e.meterKey) f.push('no receipt')
  if (e.type === 'adjust') f.push('adjustment')
  return f
}
