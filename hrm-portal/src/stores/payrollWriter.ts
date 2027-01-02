// Payroll writes (Phase 7): approve a stored draft, set it back to a draft, mark paid (one payslip, or several). Plain functions over a ScopedStore so they run the same in the screens and in tests
// over the fake adapter. Each one is a port of the main app's writer, read in full:
//   approve     js/payroll-individual.js _pindApprove     (the stored draft as it is; the checks of an approval through save)
//   unapprove   js/payroll-individual.js _pindUnapprove
//   mark paid   js/hrm.js _payMarkPaidTx + js/payroll-individual.js _pindPayCore, with the two mark-paid extensions
//               (js/purchases.js PBUY_TX_EXT bills purchases, js/payroll-individual.js PIND_PIECE_EXT locks gate passes)
// The refusal codes and sentences are the original's. ONE transaction: it re-reads the payslip, the person, every overlapping and carry payslip, the loans, the advance requests and the extension
// records INSIDE the transaction, decides, then writes everything or nothing.
//   save / recalculate a draft   js/payroll-individual.js _pindSave (not the approve branch): saveDraft, recalculateDraft below. The attendance comes from logic/attendance.ts through env.readSpan.
// NOT here (and why, DECISIONS.md P7): a PIECE draft or approval (it re-reads the gate passes and rates with the piece model), and a draft or approval when overtime counts for its period (the
// approvals of each day are re-read). Those stay in GRVY Ops, HRM, Payroll; the writer refuses them with a sentence that says so, and never guesses.
import { rolHas } from '@/auth/rolesTable'
import { payHoldText } from '@/logic/holidays'
import type { ScopedStore, DocTx } from '@/data/scope'
import { isDenied } from '@/data/types'
import { pp, pc, pi, pm } from '@/logic/payAny'
const { _pindNo, _pindErr, _pindFail, _pindDedCtx, PIND_NOT_PAYABLE, pindPurActive, pindPurPlan, pindPurDiffers, pindCarryCandidateIds, pindCarryProblem, setPageLists, PBUY_TX_EXT } = pi
const { _payAddDays, _payDocPeriod, _paySamePeriod, _payPaidOverlaps, _payOverlap, _payOverlapSlipIds, _payTodayPkt, _payBadDay, _payLeft, _payPlain, _payAllocate, _payLoanTargets, _payAdvanceTargets, _payClearedAt, setLoadedPolicies } = pp
const { pcorePayable, pcoreValidatePaid, pcorePayBasisChanged } = pc
import { pindPieceExt } from '@/logic/pieceExt'
import { shiftPolicy, otActiveOn, otEligible } from '@/logic/shifts'
const { pbuyTooMany, PBUY_MAX_ITEMS_PER_SLIP } = pm
import { payResultNotes, fmtPKR } from '@/logic/payroll'
import { clean, draftParts, makeStamp, stampOf, staleness, STALE_TEXT, inputOfDraft, readCountedAttendance, type SpanReader, type DraftInputs, type DraftStamp, type DraftPart } from '@/logic/payrollDraft'

export type Row = Record<string, any>
export interface Refused { ok: false; code: string; message: string; short?: string }
export interface PayEnv {
  store: ScopedStore
  /** The login name and display name (the main app's session.u / session.name). */
  u: string
  name: string
  /** The same person's role codes. */
  codes?: readonly string[]
  /** afnan, ammar, mustafa: the main app's _canManagePayslips. */
  canManage: boolean
  /** afnan, ammar: _canProcessPayroll. */
  canProcess: boolean
  /** VITE_PAYROLL_WRITE. */
  writeOn: boolean
  /** The lists the page holds (payslips and employees, stored names, each row with `_id`) and the loaded hrm_policies/main. */
  lists: () => { slips: Row[]; emps: Row[]; policies: Row | null }
  /** Best effort, after the write (the main app's logActivity). */
  log?: (action: string, detail: string) => Promise<void>
  /** Save / recalculate / the stale check: a FRESH reader of the attendance inputs of a day span (logic/payrollDraft.ts freshSpanReader). Without it those refuse with `att-unavailable`. */
  readSpan?: SpanReader
  /** Karachi today and the clock; tests pin them. */
  today?: () => string
  now?: () => number
  /** js/hrm-exit.js hexitPayrollGuard(empId, period): a person with an exit is not paid after the last working day. The exit code is another module's: it is injected, and without it nothing is checked (open item). */
  exitGuard?: (empId: string, period: Row) => Promise<{ code: string; message: string } | null>
}
/** js/hrm.js _canCheckPayslips: only afnan and ammar may check a payslip (a second pair of eyes between preparing and paying). The ONE place the portal says so. */
export function canCheckPayslips(u: string | null | undefined, codes: readonly string[] = []): boolean { return u === 'afnan' || u === 'ammar' || rolHas(codes, 'own') }   // not pck: the rules take no payslip write from a checker yet
/** js/hrm.js _payUnchecked: an APPROVED payslip with no valid check (no check, or the net moved since the checker saw it). A draft, a paid or an outside slip is never judged. */
export function payUnchecked(slip: Row | null | undefined): boolean {
  return !!slip && slip.status === 'approved' && (!slip.checkedBy || Number(slip.checkedNet) !== Number(slip.netPayable))
}
/** js/hrm.js _payNoCheckReason: the reason typed to pay an unchecked slip, trimmed, 5 to 200 characters, else null. */
export function payNoCheckReason(raw: unknown): string | null {
  const r = typeof raw === 'string' ? raw.trim() : ''
  return r.length >= 5 && r.length <= 200 ? r : null
}
/** js/hrm.js _payCheckGate: why an APPROVED payslip may not be paid yet (null = fine). A slip with a valid check pays as always; one WITHOUT pays only with a reason from a payer (`canPay`). */
export function payCheckGate(slip: Row | null | undefined, reason?: unknown, canPay = true): { code: string; message: string; short: string } | null {
  if (!payUnchecked(slip)) return null
  if (payNoCheckReason(reason) && canPay) return null
  return { code: 'not-checked', message: 'Not checked. Add a reason to pay it anyway.', short: 'not checked yet' }
}
/** js/hrm.js _payZeroReasonGate: a simple piece payslip of PKR 0 is paid only with the reason typed when it was approved (null = fine). */
export function zeroReasonGate(slip: Row | null | undefined): { code: string; message: string; short: string } | null {
  if (!slip || slip.payType !== 'piecesimple' || Math.round(Number(slip.grossSalary) || 0) !== 0) return null
  if (String(slip.zeroPayReason == null ? '' : slip.zeroPayReason).trim().length >= 5) return null
  return { code: 'zero-pay-reason', message: 'This piece payslip is for PKR 0 and has no reason. Set it back to a draft, type the reason and approve it again. Nothing was paid.', short: 'PKR 0 with no reason' }
}
/** Shown when a payslip or a settlement is approved after the person\'s pay type, basic or cycle moved since it was prepared. */
export const PAY_BASIS_CHANGED_TEXT = 'Pay details changed since this was prepared. Rebuild it before approving.'
const refusal = (code: string, message: string, extra?: { short?: string }): Refused => _pindNo(code, message, extra) as Refused
export const SWITCH_OFF_TEXT = 'Payroll changes are switched off in this build (VITE_PAYROLL_WRITE). Nothing was changed. Use GRVY Ops, HRM, Payroll, for now.'

function begin(env: PayEnv): Refused | null {
  if (!env.canManage) return refusal('forbidden', 'Owners and Mustafa only.')
  if (!env.writeOn) return refusal('switch-off', SWITCH_OFF_TEXT)
  const l = env.lists()
  setLoadedPolicies(l.policies)
  setPageLists(l.slips, l.emps, env.canProcess, l.policies)
  return null
}
function beginDry(env: PayEnv): Refused | null {
  if (!env.canManage) return refusal('forbidden', 'Owners and Mustafa only.')
  const l = env.lists()
  setLoadedPolicies(l.policies)
  setPageLists(l.slips, l.emps, true, l.policies)
  return null
}
/** A transaction stand-in for a preview: reads the live documents (stored names, `id` not `_id`, like the real one) and drops every write. */
function dryTx(store: ScopedStore) {
  return async <T>(body: (tx: DocTx) => Promise<T>): Promise<T> => body({
    get: async (doctype, id) => {
      const r = await store.getRaw<Row>(doctype, id)
      if (!r) return null
      const { _id, ...rest } = r
      return { id: _id, ...rest } as never
    },
    set: () => {}, update: () => {}, newId: () => '',
  })
}
function fail(e: unknown): Refused {
  if (e && (e as { code?: string }).code && !(e as { pind?: boolean }).pind) {
    const x = e as { code: string; message: string; short?: string }
    return refusal(x.code, x.message, { short: x.short })
  }
  if (isDenied(e)) return refusal('refused', 'Could not save. You do not have permission for this change. Tell HR. Nothing was changed.')
  return _pindFail(e) as Refused
}
const stamp = (id: string, d: Row): Row => ({ ...d, _id: id })

// ---- server reads (never the page's lists; a failed read is 'unread' and nothing is judged on a guess) ----
async function srv<T>(what: string, run: () => Promise<T>, code = 'unread'): Promise<T> {
  try {
    return await run()
  } catch (e) {
    throw _pindErr(code, `Could not read ${what} (${(e as Error)?.message || 'read failed'}) — nothing was changed.`)
  }
}
const fetchSlips = (s: ScopedStore, empId: string) => srv("this person's payslips", () => s.listRaw<Row>('Payslip Record', { employeeId: empId }, { fresh: true }))
const fetchLoans = (s: ScopedStore, empId: string) => srv("this person's loans", () => s.listRaw<Row>('Loan', { employeeId: empId }, { fresh: true }))
const fetchPurchases = (s: ScopedStore, empId: string) => srv("this person's purchases", () => s.listRaw<Row>('Employee Purchase', { employeeId: empId }, { fresh: true }))
const fetchAdvances = (s: ScopedStore, empId: string) => srv("this person's advance requests", () => s.listRaw<Row>('Advance Request', { employee: empId }, { fresh: true }))

/** _payFetchPaidSlips(employeeId): the server's paid payslips of the person, plus any the page holds that the read did not return. */
async function fetchPaid(env: PayEnv, empId: string): Promise<Row[]> {
  const all = await srv("the latest payslips", () => env.store.listRaw<Row>('Payslip Record', { employeeId: empId }, { fresh: true }))
  const ids = new Set(all.map((s) => s._id))
  return all.filter((s) => s.status === 'paid').concat(env.lists().slips.filter((s) => s.status === 'paid' && !ids.has(s._id) && s.employeeId === empId))
}

const DOCTYPE_OF: Record<string, string> = {
  employee_purchases: 'Employee Purchase', gatepasses: 'Gate Pass', piece_paid: 'Piece Paid', pay_rates: 'Pay Rate', pos: 'Purchase Order', employees: 'Employee Record', payslips: 'Payslip Record', loans: 'Loan', advance_requests: 'Advance Request',
}
const snapOf = (id: string, raw: Row | null) => ({ id, exists: () => !!raw, data: () => (raw ? { ...raw } : undefined) })

/** The extensions of mark paid (js/hrm.js PAY_TX_EXT). The purchases one is the ported PBUY_TX_EXT; the piece one is pieceExt.ts. */
function extensions(env: PayEnv) {
  return [PBUY_TX_EXT, pindPieceExt(() => env.lists().emps, env.u)] as Array<{ id: string; wants: (l: Row) => boolean; preIds: (l: Row) => Record<string, string[]>; check: (l: Row, s: Row, c: Row) => null | { code?: string; message?: string; short?: string }; writes: (tx: DocTx, l: Row, s: Row, c: Row) => Array<{ coll: string; id: string; patch: Row }> }>
}
const PAY_TX_GUARD_FIELDS = ['purchaseIds', 'creditIds', 'piecePassIds']
const markErr = (code: string, message: string, short?: string) => Object.assign(new Error(message), { code, short })

// gatepasses and pos are NOT HRM collections: with the second database on, the payslip transaction runs on the hrm database and cannot read them.
// They are read with a plain (non-transactional) get instead, once per attempt, right here (the callback re-runs on a conflict). The non-transactional
// read is intentional (cross-database); the checks on the values are unchanged.
const PLAIN_READ_COLLS = new Set(['gatepasses', 'pos'])

async function txExtRead(tx: DocTx, live: Row, exts: ReturnType<typeof extensions>, plain: Pick<ScopedStore, 'getRaw'>) {
  const runs: Array<{ ext: (typeof exts)[number]; snaps: Row }> = []
  for (const ext of exts) {
    let want: boolean, pre: Record<string, string[]> = {}
    try {
      want = !!ext.wants(live)
      if (want) pre = ext.preIds(live) || {}
    } catch (e) {
      throw markErr('extension-failed', `This payslip could not be checked (${(e as Error)?.message || ext.id}). Nothing was paid.`)
    }
    if (!want) continue
    const snaps: Row = {}
    for (const coll of Object.keys(pre)) {
      if (!/^[A-Za-z0-9_]{1,60}$/.test(coll) || !DOCTYPE_OF[coll]) throw markErr('extension-failed', 'This payslip could not be checked (a bad collection name). Nothing was paid.')
      snaps[coll] = {}
      const ids = Array.isArray(pre[coll]) ? pre[coll] : []
      if (ids.length > 200) throw markErr('extension-failed', 'This payslip lists too many records to bill in one payment. Nothing was paid.')
      for (const id of ids) {
        if (typeof id !== 'string' || !id || id.indexOf('/') >= 0) throw markErr('extension-failed', 'This payslip could not be checked (a bad record id). Nothing was paid.')
        if (snaps[coll][id]) continue
        if (PLAIN_READ_COLLS.has(coll)) { const r = await plain.getRaw<Row>(DOCTYPE_OF[coll], id); snaps[coll][id] = snapOf(id, r ? { ...r, id } : null) }
        else snaps[coll][id] = snapOf(id, (await tx.get(DOCTYPE_OF[coll], id)) as Row | null)
      }
    }
    runs.push({ ext, snaps })
  }
  const lists = PAY_TX_GUARD_FIELDS.filter((k) => Array.isArray(live && live[k]) && live[k].length > 0)
  if (lists.length && !runs.length)
    throw markErr('extension-missing', 'This payslip lists employee purchases, credits or gate passes, but this page cannot bill them. Nothing was paid. Reload the page and try again.', 'lists purchases that cannot be billed here — reload and try again')
  return runs
}

/** Phase D: how many purchases of the person are still owed (recorded and not billed up to periodEnd, plus credits not applied yet), from a server read. */
function purPending(recs: Row[], empId: string, periodEnd: string) {
  const n = recs.filter((p) => p && p.employeeId === empId && ((p.status === 'recorded' && (typeof p.date !== 'string' || typeof periodEnd !== 'string' || p.date <= periodEnd)) || (p.status === 'void' && p.creditOpen === true && !(p.creditAmount === 0 && p.finalPrice === 0)))).length
  return { pending: n }
}

// ================================================================================================================
// mark paid
// ================================================================================================================
export interface PaidResult { slip: Row; advance: number; loan: number; asked: { advance: number; loan: number }; loans: Array<{ id: string; patch: Row; amount: number; completed: boolean }>; advances: Array<{ id: string; patch: Row; amount: number; completed: boolean }>; empMissing: boolean; loanRest: number; advanceRest: number; differs: boolean; extWrites?: Array<{ ext: string; coll: string; id: string; patch: Row }> }
const busy = new Set<string>()

/** js/hrm.js _payMarkPaidTx (opts requireApproved is always on here, as _pindPayCore passes it). */
async function markPaidTx(env: PayEnv, slipId: string, opts: { paidOn?: string; handedOverBy?: string; skipVariable?: boolean; paidWithoutCheckReason?: string }): Promise<PaidResult> {
  const mem = env.lists().slips.find((s) => s._id === slipId)
  if (!mem) throw markErr('missing', 'Payslip not found.')
  if (mem.status === 'paid') throw markErr('already-paid', 'Already paid.')
  if (mem.status !== 'approved') throw markErr('not-approved', 'This payslip is not approved yet. Approve it first.')
  { const g = payCheckGate(mem, opts.paidWithoutCheckReason, env.canManage); if (g) throw markErr(g.code, g.message, g.short) }   // second check: an approved payslip is paid once checked, or with a typed reason (re-judged inside the transaction below)
  if (opts.paidOn !== undefined && opts.paidOn !== null && (typeof opts.paidOn !== 'string' || _payBadDay(opts.paidOn))) throw markErr('invalid', 'The "paid on" date is not a real day.')
  const paidOnDay = typeof opts.paidOn === 'string' && opts.paidOn ? opts.paidOn : null
  const handedOverBy = opts.handedOverBy !== undefined && opts.handedOverBy !== null && String(opts.handedOverBy).trim() !== '' ? String(opts.handedOverBy).trim() : null
  const empId = mem.employeeId, period = _payDocPeriod(mem)
  if (!period || !empId) throw markErr('invalid', 'This payslip has no employee or pay period.')
  const store = env.store
  // 1. paid for overlapping days? read from the server now. The four server reads are independent, so they go out together (they were four round trips one after the other).
  const wantPur = !!(mem.deductionDetail && Array.isArray(mem.deductionDetail.order))
  const reads = await Promise.allSettled([fetchPaid(env, empId), fetchLoans(store, empId), fetchAdvances(store, empId), wantPur ? fetchPurchases(store, empId) : Promise.resolve(null)])
  if (reads[0].status === 'rejected') throw markErr('unread-records', (reads[0].reason as Error).message)
  const paid = reads[0].value
  const hit = _payPaidOverlaps(empId, period, paid.filter((x) => x._id !== slipId))
  if (hit.length) { const ls = hit.map((h: Row) => _payDocPeriod(h).label).join(', '); throw markErr('overlap', `${mem.employeeName || 'This employee'} already has a paid payslip for ${ls}, which overlaps ${period.label}.`, `already paid for ${ls}, which overlaps this period`) }
  const ovIds = new Set<string>(_payOverlapSlipIds(empId, period))
  paid.concat(env.lists().slips).forEach((x) => {
    const xp = x && _payDocPeriod(x)
    if (xp && x.employeeId === empId && x._id !== slipId && _payOverlap(xp, period) && !_paySamePeriod(xp, period)) ovIds.add(x._id)
  })
  ovIds.delete(slipId)
  const carryIds: string[] = pindCarryCandidateIds(empId, period, slipId, paid)
  if (reads[1].status === 'rejected' || reads[2].status === 'rejected') {
    const why = (reads[1].status === 'rejected' ? reads[1].reason : (reads[2] as PromiseRejectedResult).reason) as Error
    throw markErr('unread-records', `Could not read this employee's loans and advance requests (${why?.message || 'read failed'}) — nothing was changed.`)
  }
  const loansRead: Row[] = reads[1].value, advRead: Row[] = reads[2].value
  let purPend: { pending: number } | null = null
  if (wantPur) {
    if (reads[3].status === 'rejected') throw markErr('unread-records', (reads[3].reason as Error)?.message || "Could not read this employee's purchases — nothing was changed.")
    purPend = purPending(reads[3].value as Row[], empId, period.periodEnd)
  }
  const loanIds = loansRead.filter((l) => l.status !== 'removed' && l.status !== 'completed' && _payLeft(l, 'totalAmount') > 0).map((l) => l._id)
  const advIds = advRead.filter((a) => (a.status === 'approved' || a.status === 'paid') && _payLeft(a, 'amount') > 0).map((a) => a._id)
  const exts = extensions(env)

  return store.transactStaff(async (tx) => {
    // every read first
    const sRaw = await tx.get('Payslip Record', slipId)
    if (!sRaw) throw markErr('missing', 'This payslip no longer exists. Reload the page.')
    const live = stamp(slipId, sRaw as Row)
    if (live.status === 'paid') throw markErr('already-paid', 'Already paid.')
    if (live.status !== 'approved') throw markErr('not-approved', 'This payslip is not approved (any more). Reload the page.')
    { const g = payCheckGate(live, opts.paidWithoutCheckReason, env.canManage); if (g) throw markErr(g.code, g.message, g.short) }
    { const g = zeroReasonGate(live); if (g) throw markErr(g.code, g.message, g.short) }
    if (live.employeeId !== empId) throw markErr('invalid', 'This payslip belongs to another employee now. Reload the page.')
    if (opts.skipVariable && live.loanVariable) throw markErr('variable', 'loan installment not entered')
    // every read at once (they were four sequential loops of one round trip per document)
    const snapsOf = (doctype: string, ids: Iterable<string>) => Promise.all([...ids].map(async (id) => snapOf(id, (await tx.get(doctype, id)) as Row | null)))
    const [eRaw, ovSnaps, carrySnaps, lSnaps, aSnaps] = await Promise.all([tx.get('Employee Record', empId), snapsOf('Payslip Record', ovIds), snapsOf('Payslip Record', carryIds), snapsOf('Loan', loanIds), snapsOf('Advance Request', advIds)])
    const extRuns = exts.length || PAY_TX_GUARD_FIELDS.some((k) => Array.isArray(live[k]) && live[k].length) ? await txExtRead(tx, live, exts, store) : []
    const eSnap = eRaw as Row | null
    // decide
    for (const sn of ovSnaps) {
      if (!sn.exists()) continue
      const d: Row = { ...sn.data(), _id: sn.id }, dp = _payDocPeriod(d)
      if (d.employeeId === empId && d.status === 'paid' && dp && !_paySamePeriod(dp, period) && _payOverlap(dp, period))
        throw markErr('overlap', `${mem.employeeName || 'This employee'} already has a paid payslip for ${dp.label}, which overlaps ${period.label}.`, `already paid for ${dp.label}, which overlaps this period`)
    }
    const carryProblem = pindCarryProblem(live, slipId, empId, period, paid, carrySnaps, eSnap ? { ...eSnap } : null, purPend)
    if (carryProblem) throw markErr(carryProblem.code || 'carry-changed', carryProblem.message, carryProblem.short)
    const emp = eSnap ? { ...eSnap } : null
    const asked = { advance: Math.round(_payPlain(live.advanceDeduction)), loan: Math.round(_payPlain(live.loanDeduction)) }
    const advRaw = emp ? Math.max(0, Number(emp.advanceBalance) || 0) : 0, loanRaw = emp ? Math.max(0, Number(emp.loanBalance) || 0) : 0
    if (emp) {
      const short: string[] = [], which: string[] = []
      if (asked.advance - advRaw >= 1) { short.push(`${fmtPKR(asked.advance)} advance but only ${fmtPKR(Math.round(advRaw))} remains`); which.push('advance') }
      if (asked.loan - loanRaw >= 1) { short.push(`${fmtPKR(asked.loan)} loan but only ${fmtPKR(Math.round(loanRaw))} remains`); which.push('loan') }
      if (short.length)
        throw markErr('balance-changed', `${mem.employeeName || 'This employee'}'s payslip withholds ${short.join(' and ')} — edit the payslip's ${which.join(' and ')} deduction${which.length > 1 ? 's' : ''}, then mark it paid.`, `withholds ${short.join(' and ')} — edit the payslip first`)
    }
    const advBal = Math.round(advRaw), loanBal = Math.round(loanRaw)
    const advance = emp ? Math.min(asked.advance, advBal) : 0, loan = emp ? Math.min(asked.loan, loanBal) : 0
    const loanDocs = lSnaps.filter((x) => x.exists()).map((x) => ({ ...x.data(), _id: x.id }))
    const advDocs = aSnaps.filter((x) => x.exists()).map((x) => ({ ...x.data(), _id: x.id }))
    const la = emp ? _payAllocate(_payLoanTargets(loanDocs, empId), loan) : { parts: [], rest: 0 }
    const aa = emp ? _payAllocate(_payAdvanceTargets(advDocs, empId, _payClearedAt(emp)), advance) : { parts: [], rest: 0 }
    const ddl = live.deductionDetail && live.deductionDetail.loan
    if (emp && la.rest > 0 && ddl && ddl.calc === true)
      throw markErr('loan-changed', `${mem.employeeName || 'This employee'}'s payslip withholds ${fmtPKR(asked.loan)} for a loan, but ${fmtPKR(la.rest)} of it has no active loan to go on any more (the loan was paused, finished or reduced since the payslip was made). Nothing was paid. Set the payslip back to a draft, recalculate it and approve it again.`, 'the loan changed since the payslip was made — recalculate it')
    const now = Date.now()
    const today = _payTodayPkt()
    const extWrites: Array<{ ext: string; coll: string; id: string; patch: Row }> = []
    if (extRuns.length) {
      const ectx = { slipId, empId, period, now, paidOn: paidOnDay || today, emp, mem }
      for (const r of extRuns) {
        let pr
        try { pr = r.ext.check(live, r.snaps, ectx) } catch (e) { throw markErr('extension-failed', `This payslip could not be checked (${(e as Error)?.message || r.ext.id}). Nothing was paid.`) }
        if (pr) throw markErr(pr.code || 'extension-failed', pr.message || 'This payslip cannot be paid.', pr.short)
      }
      for (const r of extRuns) {
        let ws
        try { ws = r.ext.writes(tx, live, r.snaps, ectx) } catch (e) { throw markErr('extension-failed', `This payslip could not be billed (${(e as Error)?.message || r.ext.id}). Nothing was paid.`) }
        if (!Array.isArray(ws) || ws.some((w) => !w || typeof w.coll !== 'string' || typeof w.id !== 'string' || !w.coll || !w.id || !w.patch || typeof w.patch !== 'object'))
          throw markErr('extension-failed', 'This payslip could not be billed (an extension returned something unusable). Nothing was paid.')
        ws.forEach((w) => extWrites.push({ ext: r.ext.id, coll: w.coll, id: w.id, patch: w.patch }))
      }
    }
    const slipPatch: Row = {
      status: 'paid', paidOn: paidOnDay || today, paidBy: env.name, paidAt: now,
      appliedLoans: la.parts.map((p: Row) => ({ loanId: p.doc._id, amount: p.amount })),
      appliedAdvances: aa.parts.map((p: Row) => ({ requestId: p.doc._id, amount: p.amount })),
      applied: { at: now, by: env.u, advance, loan },
    }
    if (handedOverBy !== null) slipPatch.handedOverBy = handedOverBy
    // Paid with no valid check (judged on the LIVE slip): the slip says so, with who, when and why, and the history gets a line
    if (payUnchecked(live)) {
      slipPatch.paidWithoutCheck = true; slipPatch.paidWithoutCheckReason = payNoCheckReason(opts.paidWithoutCheckReason)
      slipPatch.paidWithoutCheckBy = env.u; slipPatch.paidWithoutCheckByName = env.name; slipPatch.paidWithoutCheckAt = now
      slipPatch.manualAdjustments = (Array.isArray(live.manualAdjustments) ? live.manualAdjustments : []).concat([{ by: env.name, at: now, reason: 'paid without check', changes: {} }])
    }
    // then write
    tx.update('Payslip Record', slipId, slipPatch)
    let empPatch: Row | null = null
    if (emp && (advance > 0 || loan > 0)) {
      empPatch = { advanceBalance: Math.max(0, (Number(emp.advanceBalance) || 0) - advance), loanBalance: Math.max(0, (Number(emp.loanBalance) || 0) - loan), updatedAt: now }
      tx.update('Employee Record', empId, empPatch)
    }
    const loanPatches = la.parts.map((p: Row) => {
      const l = p.doc
      const patch: Row = { remainingBalance: p.remainingAfter, paymentHistory: (Array.isArray(l.paymentHistory) ? l.paymentHistory : []).concat([{ month: period.month, period: period.label, slipId, amountDeducted: p.amount, remainingAfter: p.remainingAfter }]) }
      if (p.remainingAfter <= 0) { patch.remainingBalance = 0; patch.status = 'completed'; patch.completedAt = now }
      tx.update('Loan', l._id, patch)
      return { id: l._id as string, patch, amount: p.amount as number, completed: p.remainingAfter <= 0 }
    })
    const advPatches = aa.parts.map((p: Row) => {
      const a = p.doc
      const patch: Row = { remainingBalance: p.remainingAfter }
      if (p.remainingAfter <= 0) { patch.remainingBalance = 0; patch.status = 'paid'; patch.repaidAt = now; if (!a.paidOn) patch.paidOn = slipPatch.paidOn }
      tx.update('Advance Request', a._id, patch)
      return { id: a._id as string, patch, amount: p.amount as number, completed: p.remainingAfter <= 0 }
    })
    extWrites.forEach((w) => tx.update(DOCTYPE_OF[w.coll], w.id, w.patch))
    return { slip: { ...mem, ...slipPatch }, advance, loan, asked, loans: loanPatches, advances: advPatches, empMissing: !emp, loanRest: la.rest, advanceRest: aa.rest, differs: advance !== asked.advance || loan !== asked.loan, ...(extWrites.length ? { extWrites } : {}) }
  })
}

export type PayOutcome = { ok: true; code: 'ok'; message: string; id: string; slip: Row; result: PaidResult; notes: string[] } | Refused
/** js/payroll-individual.js _pindPayCore + pindMarkPaid. */
/** The cheap local checks of mark paid (switch, role, slip known and approved-or-not, paid-on and handed-over-by wording). No read, no write: the store runs it BEFORE the optimistic flip so a plain refusal never flashes "Paid". */
export function paidPreflight(env: PayEnv, slipId: string, opts: { paidOn?: string; handedOverBy?: string; paidWithoutCheckReason?: string } = {}): Refused | { ok: true; paidOn: string | null; handedOverBy: string | null } {
  const b = begin(env)
  if (b) return b
  const mem = env.lists().slips.find((s) => s._id === slipId)
  if (!mem) return refusal('missing', 'Payslip not found. Reload the page.')
  if (mem.status === 'paid') return refusal('already-paid', 'Already paid.')
  { const g = payCheckGate(mem, opts.paidWithoutCheckReason, env.canManage); if (g) return refusal(g.code, g.message, { short: g.short }) }   // a refusal here never flashes "Paid"
  const v = pcoreValidatePaid({ paidOn: opts.paidOn, handedOverBy: opts.handedOverBy }, mem, _payTodayPkt())
  if (!v.ok) return refusal(v.code, v.message)
  return { ok: true, paidOn: v.paidOn, handedOverBy: v.handedOverBy }
}
/** The activity row is best effort and never changes the result, so it is NOT awaited: the caller gets its answer as soon as the write has landed. */
function logLater(env: PayEnv, action: string, detail: string) {
  if (env.log) void Promise.resolve(env.log(action, detail)).catch(() => {})
}
export async function markPaid(env: PayEnv, slipId: string, opts: { paidOn?: string; handedOverBy?: string; skipVariable?: boolean; paidWithoutCheckReason?: string } = {}): Promise<PayOutcome> {
  try {
    const v = paidPreflight(env, slipId, opts)
    if (!v.ok) return v
    if (busy.has(slipId)) return refusal('busy', 'This payslip is being paid right now.')
    busy.add(slipId)
    try {
      const r = await markPaidTx(env, slipId, { paidOn: v.paidOn ?? undefined, handedOverBy: v.handedOverBy ?? undefined, skipVariable: !!opts.skipVariable, paidWithoutCheckReason: opts.paidWithoutCheckReason })
      logLater(env, 'Payslip paid', `${r.slip.employeeName || slipId} · ${fmtPKR(r.slip.netPayable)}`)
      if (r.slip.paidWithoutCheck === true) logLater(env, 'Payslip paid without check', `${r.slip.employeeName || slipId} · ${r.slip.paidWithoutCheckReason || ''}`)
      return { ok: true, code: 'ok', message: 'Paid.', id: slipId, slip: r.slip, result: r, notes: payResultNotes(r) }
    } catch (e) {
      return fail(e)
    } finally {
      busy.delete(slipId)
    }
  } catch (e) {
    return fail(e)
  }
}

/** The "Pay selected" loop (js/hrm.js 'Mark all'): one at a time, skipping a payslip whose loan installment was never entered. */
export async function paySelected(env: PayEnv, ids: string[], opts: { paidOn: string; handedOverBy: string; paidWithoutCheckReason?: string }): Promise<Array<{ id: string; r: PayOutcome }>> {
  const out: Array<{ id: string; r: PayOutcome }> = []
  for (const id of ids) out.push({ id, r: await markPaid(env, id, { ...opts, skipVariable: true }) })
  return out
}

// ================================================================================================================
// approve a stored draft / set an approved payslip back to a draft
// ================================================================================================================
/** Does overtime count for this payslip's period and person (js/payroll-individual.js pindOtPrepare returns non-null)? The writer then refuses: it cannot re-read the days' approvals. */
export function overtimeCounts(emp: Row, period: { periodStart: string; periodEnd: string }, policies: Row | null): boolean {
  const pol = shiftPolicy(policies || {})
  if (!otActiveOn(pol, period.periodEnd)) return false
  if (!otEligible(emp, policies || {}).eligible) return false
  if (String(emp.k40UserId == null ? '' : emp.k40UserId).trim() === '') return false
  const start = period.periodStart > pol.ot.from ? period.periodStart : pol.ot.from
  return start <= period.periodEnd
}
export const OT_IN_MAIN_TEXT = 'Overtime counts for this pay period, and approving it has to re-read each day with its overtime approval. Approve this one in GRVY Ops, HRM, Payroll. Nothing was changed.'
export const PIECE_IN_MAIN_TEXT = 'Piece payslips are approved in GRVY Ops, HRM, Payroll for now: approving one re-reads every gate pass and rate. Nothing was changed. (Paying an approved piece payslip works here.)'

export type StepOutcome = { ok: true; code: 'ok'; message: string; id: string; rev: number; status: string } | Refused
/** js/payroll-individual.js _pindApprove: approve the STORED draft as it is, after the checks an approval through save makes. */
export async function approveSlip(env: PayEnv, slipId: string, opts: { expectedRev?: number | null } = {}): Promise<StepOutcome> {
  try {
    const b = begin(env)
    if (b) return b
    const lists = env.lists()
    const mem = lists.slips.find((s) => s._id === slipId)
    if (!mem) return refusal('missing', 'This payslip was not found. Reload the page.')
    const empId = mem.employeeId
    const emp0 = lists.emps.find((e) => e && e._id === empId)
    if (!emp0) return refusal('missing', "This payslip's employee was not found. Reload the page.")
    const pay = pcorePayable(emp0)
    if (!pay.ok) return refusal('not-payable', `${emp0.name || 'This person'} cannot be paid here: ${(PIND_NOT_PAYABLE as Record<string, string>)[pay.reason] || pay.reason}.`)
    const period = _payDocPeriod(mem)
    if (!period) return refusal('bad-period', 'This payslip has no pay period.')
    if (mem.payType === 'piece') return refusal('piece-in-main', PIECE_IN_MAIN_TEXT)
    if (mem.payType === 'piecesimple') return refusal('piece-in-main', PIECE_SIMPLE_IN_MAIN_TEXT)
    if (overtimeCounts(emp0, period, lists.policies)) return refusal('ot-in-main', OT_IN_MAIN_TEXT)
    const slips = await fetchSlips(env.store, empId)
    if (slips.some((x) => x._id !== slipId && x.status === 'paid' && (() => { const xp = _payDocPeriod(x); return !!xp && _paySamePeriod(xp, period) })()))
      return refusal('already-paid', `${emp0.name || 'This person'} is already paid for ${period.label}.`)
    const hit = _payPaidOverlaps(empId, period, slips.filter((x) => x._id !== slipId))
    if (hit.length) return refusal('overlap', `${emp0.name || 'This person'} already has a paid payslip for ${hit.map((h: Row) => _payDocPeriod(h).label).join(', ')}, which overlaps ${period.label}.`)
    const dedCtx = _pindDedCtx(slips, period, empId)
    const purPlan = pindPurActive(dedCtx) ? pindPurPlan(await fetchPurchases(env.store, empId), empId, period.periodEnd) : null
    // A draft the portal saved carries a stamp of the inputs it was made from. If any input differs now, it is not approved: the approver would be approving figures that are no longer true.
    const storedDraft = slips.find((x) => x._id === slipId) || mem
    if (storedDraft.status === 'draft' && stampOf(storedDraft)) {
      const st = await staleCheck(env, emp0, period, slips, storedDraft)
      if (!st.ok) return st
      if (st.stale) return refusal('stale-draft', STALE_TEXT(st.changed), { short: 'inputs changed since the draft — recalculate it' })
    }
    const patch = await env.store.transactStaff(async (tx) => {
      // _pindHolidayHold: no approval while a holiday of the period is still expected. Read here, so one confirmed or moved a second ago counts.
      const hold = payHoldText(((await tx.get('Policy', 'main')) as Row | null)?.holidays, period.periodStart, period.periodEnd)
      if (hold) throw _pindErr('holiday-expected', hold)
      const sn = (await tx.get('Payslip Record', slipId)) as Row | null
      const e = (await tx.get('Employee Record', empId)) as Row | null
      if (!sn) throw _pindErr('missing', 'This payslip no longer exists. Reload the page.')
      if (!e) throw _pindErr('missing', 'This employee record no longer exists. Reload the page.')
      // the person as they are NOW: someone taken off payroll or made inactive since the page loaded is not approved
      const payNow = pcorePayable({ ...emp0, ...e })
      if (!payNow.ok) throw _pindErr('not-payable', `${emp0.name || 'This person'} cannot be paid here: ${(PIND_NOT_PAYABLE as Record<string, string>)[payNow.reason] || payNow.reason}.`)
      const live = sn
      if (live.status === 'paid') throw _pindErr('already-paid', 'This payslip is already paid.')
      if (live.status === 'approved') throw _pindErr('not-draft', 'This payslip is already approved.')
      if (live.employeeId !== empId) throw _pindErr('stale', 'This payslip belongs to someone else now. Reload the page.')
      const rev = Number(live.rev) || 0
      if (opts.expectedRev !== undefined && opts.expectedRev !== null && Number(opts.expectedRev) !== rev) throw _pindErr('stale', 'This payslip was changed since you opened it. Reload it and try again.')
      const a = live.attendance
      if (a && a.tracked && Array.isArray(a.failedDays) && a.failedDays.length) throw _pindErr('att-unread', 'Attendance could not be read for some days when this payslip was made. Save it again (Recalculate) before approving.')
      const dd = live.deductionDetail
      // neither kind of piece payslip is approved here (the main app does it): a slip that became one, or a person who is one now, since this page loaded
      // (the person's own type is judged for the simple kind only, as js/payroll-individual.js _pindApprove does: an old-style piece person keeps the behaviour it had)
      if (live.payType === 'piece' || live.payType === 'piecesimple' || e.payType === 'piecesimple') throw _pindErr('stale', 'This payslip changed type while you were approving it. Reload the page.')
      // approve-time consistency check: the pay type, basic or cycle the draft was prepared from must still be the person's (read in this transaction)
      if (pcorePayBasisChanged(live, { ...emp0, ...e })) throw _pindErr('changed', PAY_BASIS_CHANGED_TEXT)
      // overtime on the draft must be what the days give now: with overtime not counting for the period, the draft must hold none
      if ((Math.round(Number(live.overtimePay) || 0)) !== 0 || (Math.round(Number(live.overtimeMinutes) || 0)) !== 0)
        throw _pindErr('changed', 'The overtime for this period changed since this payslip was made (a day was approved, reduced or rejected) — recalculate it before approving.')
      if (live.overtimeUnread === true) throw _pindErr('changed', 'This payslip was made while overtime could not be read — recalculate it before approving.')
      if (dd && dd.advance && dd.loan) {
        const ab = Math.max(0, Math.round(Number(e.advanceBalance) || 0)), lb = Math.max(0, Math.round(Number(e.loanBalance) || 0))
        if (ab !== Number(dd.advance.balanceBefore) || lb !== Number(dd.loan.balanceBefore)) throw _pindErr('changed', 'Balances changed since this payslip was made — recalculate it before approving.')
      }
      if (dd && dd.order && dedCtx.carryIn) {
        const was = dd.carryIn || {}, now = dedCtx.carryIn
        if ((Number(was.loan) || 0) !== now.loan || (Number(was.purchases) || 0) !== now.purchases) throw _pindErr('changed', 'An earlier payslip was paid since this one was made — recalculate it before approving.')
      }
      if (dd && dd.order && purPlan && Array.isArray(live.purchaseIds) && Array.isArray(live.creditIds) && pbuyTooMany(live.purchaseIds, live.creditIds))
        throw _pindErr('too-many-purchases', `This payslip lists ${live.purchaseIds.length + live.creditIds.length} purchase lines, more than one payment can bill (${PBUY_MAX_ITEMS_PER_SLIP}). Nothing was changed. Set it back to a draft and recalculate it: the rest will wait for the next payslip.`)
      if (dd && dd.order && purPlan && pindPurDiffers(live, purPlan)) throw _pindErr('changed', 'The purchases due on this payslip changed since it was made (a purchase was recorded, voided or billed) — recalculate it before approving.')
      const now = Date.now()
      const p = { status: 'approved', approvedBy: env.u, approvedByName: env.name, approvedAt: now, rev: rev + 1, updatedBy: env.u, updatedAt: now }
      tx.update('Payslip Record', slipId, p)
      return p
    })
    logLater(env, 'Payslip approved', `${mem.employeeName || slipId} · ${period.label}`)
    return { ok: true, code: 'ok', message: 'Approved.', id: slipId, rev: patch.rev, status: 'approved' }
  } catch (e) {
    return fail(e)
  }
}

/** js/payroll-individual.js _pindCheck: the second check of an APPROVED payslip (afnan or ammar, never the person who approved it, never twice). `seen` is the net pay the checker was looking at. */
export async function checkSlip(env: PayEnv, slipId: string, opts: { expectedRev?: number | null; seen?: { netPayable?: number } } = {}): Promise<StepOutcome> {
  try {
    if (!canCheckPayslips(env.u, env.codes)) return refusal('forbidden', 'Only Afnan or Ammar can check a payslip.')
    const b = begin(env)
    if (b) return b
    const mem = env.lists().slips.find((s) => s._id === slipId)
    if (!mem) return refusal('missing', 'This payslip was not found. Reload the page.')
    const seenNet = opts.seen && opts.seen.netPayable !== undefined ? Number(opts.seen.netPayable) : Number(mem.netPayable)
    const patch = await env.store.transactStaff(async (tx) => {
      const live = (await tx.get('Payslip Record', slipId)) as Row | null
      if (!live) throw _pindErr('missing', 'This payslip no longer exists. Reload the page.')
      if (live.status === 'paid') throw _pindErr('already-paid', 'This payslip is already paid.')
      if (live.status !== 'approved') throw _pindErr('not-approved', 'Only an approved payslip can be checked.')
      if (live.checkedBy) throw _pindErr('already-checked', 'This payslip is already checked.')
      if (live.approvedBy && live.approvedBy === env.u) throw _pindErr('same-person', 'Someone else must check this: you approved it.')
      const rev = Number(live.rev) || 0
      if (opts.expectedRev !== undefined && opts.expectedRev !== null && Number(opts.expectedRev) !== rev) throw _pindErr('stale', 'This payslip was changed since you opened it. Reload it and try again.')
      if (Number(live.netPayable) !== seenNet) throw _pindErr('changed', 'The net pay is not what you saw. Reload the payslip and look again.')
      const now = Date.now()
      const p = {
        checkedBy: env.u, checkedByName: env.name, checkedAt: now, checkedNet: Number(live.netPayable), rev: rev + 1, updatedBy: env.u, updatedAt: now,
        manualAdjustments: (Array.isArray(live.manualAdjustments) ? live.manualAdjustments : []).concat([{ by: env.name, at: now, reason: 'checked', changes: {} }]),
      }
      tx.update('Payslip Record', slipId, p)
      return p
    })
    logLater(env, 'Payslip checked', `${mem.employeeName || slipId} · ${(_payDocPeriod(mem) || {}).label || ''}`)
    return { ok: true, code: 'ok', message: 'Checked.', id: slipId, rev: patch.rev, status: 'approved' }
  } catch (e) {
    return fail(e)
  }
}

/** js/payroll-individual.js _pindUnapprove. */
export async function unapproveSlip(env: PayEnv, slipId: string, opts: { expectedRev?: number | null } = {}): Promise<StepOutcome> {
  try {
    const b = begin(env)
    if (b) return b
    const patch = await env.store.transactStaff(async (tx) => {
      const live = (await tx.get('Payslip Record', slipId)) as Row | null
      if (!live) throw _pindErr('missing', 'This payslip no longer exists. Reload the page.')
      if (live.status === 'paid') throw _pindErr('already-paid', 'This payslip is already paid.')
      if (live.status !== 'approved') throw _pindErr('not-approved', 'This payslip is not approved.')
      const rev = Number(live.rev) || 0
      if (opts.expectedRev !== undefined && opts.expectedRev !== null && Number(opts.expectedRev) !== rev) throw _pindErr('stale', 'This payslip was changed since you opened it. Reload it and try again.')
      const now = Date.now()
      const p: Row = {
        status: 'draft', approvedBy: null, approvedByName: null, approvedAt: null, rev: rev + 1, updatedBy: env.u, updatedAt: now,
        manualAdjustments: (Array.isArray(live.manualAdjustments) ? live.manualAdjustments : []).concat([{ by: env.name, at: now, reason: 'unapproved', changes: {} }]),
      }
      // the second check goes with the approval, and the history says so
      if (live.checkedBy) { p.checkedBy = null; p.checkedByName = null; p.checkedAt = null; p.checkedNet = null; p.manualAdjustments = p.manualAdjustments.concat([{ by: env.name, at: now, reason: 'check cleared', changes: {} }]) }
      tx.update('Payslip Record', slipId, p)
      return p
    })
    const mem = env.lists().slips.find((s) => s._id === slipId)
    logLater(env, 'Payslip unapproved', `${(mem && mem.employeeName) || slipId} · ${(mem && (_payDocPeriod(mem) || {}).label) || ''}`)
    return { ok: true, code: 'ok', message: 'Back to a draft.', id: slipId, rev: patch.rev, status: 'draft' }
  } catch (e) {
    return fail(e)
  }
}

// ================================================================================================================
// save a draft / recalculate a draft (js/payroll-individual.js _pindSave, the non-approve branch)
// ================================================================================================================
export const PIECE_SIMPLE_IN_MAIN_TEXT = 'Piece-rate payslips (pieces x price) are approved in GRVY Ops, HRM, Payroll: the pieces and prices are typed there. Nothing was changed. (Paying an approved one works here.)'
export const PIECE_SIMPLE_DRAFT_IN_MAIN_TEXT = 'Piece-rate payslips (pieces x price) are made in GRVY Ops, HRM, Payroll: the pieces cut and the price of each variant are typed there. Nothing was changed.'
export const PIECE_DRAFT_IN_MAIN_TEXT = 'Piece payslips are made in GRVY Ops, HRM, Payroll for now: a piece draft re-reads every gate pass, rate and cutting master name. Nothing was changed.'
export const OT_DRAFT_IN_MAIN_TEXT = 'Overtime counts for this pay period, and a draft with overtime has to read each day with its overtime approval. A draft saved here would leave the overtime out, so it is not saved. Make this one in GRVY Ops, HRM, Payroll. Nothing was changed.'
export const NO_READER_TEXT = 'The attendance of this period cannot be read from this page (no attendance reader is connected). Nothing was changed.'
export const OWNERS_ONLY_TEXT = 'Owners only: saving or recalculating a payslip draft.'

const todayOf = (env: PayEnv) => (env.today ? env.today() : _payTodayPkt())
const nowOf = (env: PayEnv) => (env.now ? env.now() : Date.now())
const cycleLabel = (c: string) => (pp.HRM_PAY_CYCLES[c] ? pp.HRM_PAY_CYCLES[c].label : c)
const noId = (l: Row) => { const { id: _id, ...rest } = l; return rest }

/** Everything a draft reads, from the SERVER, for one person and period (a failed read is 'unread'; nothing is ever judged on the page's lists). `strictAtt`: an attendance read that throws is a refusal (the stale check) instead of a draft of unread days. */
async function readDraftInputs(env: PayEnv, emp0: Row, period: Row, slips: Row[], today: string, strictAtt: boolean) {
  const empId = emp0._id
  const pol = pi._pindPol()
  const win = pc.pcoreAttendanceWindow(period, today, pol)
  let att: Row | null = null
  let failedDays: string[] = []
  if (!env.readSpan) throw _pindErr('att-unavailable', NO_READER_TEXT)
  try {
    const a = await readCountedAttendance(env.readSpan, empId, win, today)
    att = a.att
    failedDays = a.failedDays
  } catch (e) {
    // A read that throws blocks APPROVAL, not a draft: the draft is saved with every counted day recorded as unread, which keeps Approve off until it is recalculated.
    if (strictAtt) throw _pindErr('att-unread', `Attendance could not be read (${(e as Error)?.message || 'read failed'}) — nothing was changed. Try again later.`)
    att = null
    failedDays = []
    for (let d = win.countedFrom, i = 0; d && d <= win.countedTo && i < 400; d = _payAddDays(d, 1), i++) failedDays.push(d)
  }
  const loanRecs = await fetchLoans(env.store, empId)
  const advRecs = await fetchAdvances(env.store, empId) // the repayment plans (pcore _pcoreAdvanceDeferred)
  const dedCtx = _pindDedCtx(slips, period, empId)
  const purPlan = pindPurActive(dedCtx) ? pindPurPlan(await fetchPurchases(env.store, empId), empId, period.periodEnd) : null
  return { pol, win, att, failedDays, loanRecs, advRecs, dedCtx, purPlan }
}
const inputsFor = (emp: Row, env: PayEnv, r: { win: Row; att: Row | null; failedDays: string[]; dedCtx: Row; purPlan: Row | null }, loans: Row[]): DraftInputs => ({
  emp, rawPolicies: env.lists().policies, win: r.win, att: r.att, failedDays: r.failedDays, loans: loans.map(noId), carryIn: r.dedCtx.carryIn, purchasesCtx: r.purPlan ? r.purPlan.ctx : null,
})

/** The inputs of a stored draft as they are NOW, compared with its stamp. Used by approve; also the detector a screen asks ("inputs changed since draft"). */
async function staleCheck(env: PayEnv, emp0: Row, period: Row, slips: Row[], slip: Row): Promise<{ ok: true; stamped: boolean; stale: boolean; changed: DraftPart[] } | Refused> {
  try {
    const fresh = await env.store.getRaw<Row>('Employee Record', emp0._id).catch(() => null)
    const emp = { ...emp0, ...(fresh || {}), _id: emp0._id }
    const r = await readDraftInputs(env, emp, period, slips, todayOf(env), true)
    const res = staleness(stampOf(slip), draftParts(inputsFor(emp, env, r, r.loanRecs)))
    return { ok: true, ...res }
  } catch (e) {
    return fail(e)
  }
}
export type DraftStatus = { ok: true; code: 'ok'; id: string; stamped: boolean; stale: boolean; changed: DraftPart[]; words: string; calculatedAt: number | null; recalculatedAt: number | null } | Refused
/** "Inputs changed since this draft?" for one stored draft. Reads only. `stamped:false` = a draft made in GRVY Ops (the portal cannot tell). Refuses `not-draft` for anything but a draft. */
export async function draftStatus(env: PayEnv, slipId: string): Promise<DraftStatus> {
  try {
    if (!env.canManage) return refusal('forbidden', 'Owners and Mustafa only.')
    const l = env.lists()
    setLoadedPolicies(l.policies)
    setPageLists(l.slips, l.emps, env.canProcess, l.policies)
    const mem = l.slips.find((s) => s._id === slipId)
    if (!mem) return refusal('missing', 'This payslip was not found. Reload the page.')
    if (mem.status !== 'draft') return refusal('not-draft', 'Only a draft can be checked for changed inputs.')
    const emp0 = l.emps.find((e) => e && e._id === mem.employeeId)
    const period = _payDocPeriod(mem)
    if (!emp0 || !period) return refusal('missing', "This payslip's employee or period was not found. Reload the page.")
    const slips = await fetchSlips(env.store, mem.employeeId)
    const st = await staleCheck(env, emp0, period, slips, slips.find((x) => x._id === slipId) || mem)
    if (!st.ok) return st
    const stamp = stampOf(mem)
    return { ok: true, code: 'ok', id: slipId, stamped: st.stamped, stale: st.stale, changed: st.changed, words: st.stale ? STALE_TEXT(st.changed) : '', calculatedAt: stamp ? stamp.calculatedAt : null, recalculatedAt: stamp ? stamp.recalculatedAt : null }
  } catch (e) {
    return fail(e)
  }
}

export type SaveOutcome = { ok: true; code: 'ok'; message: string; id: string; rev: number; status: 'draft'; created: boolean; recalculated: boolean; slip: Row } | Refused
export interface SaveOpts { expectedRev?: number | null; cycle?: string | null; /** a recalculation: the draft must already exist */ recalc?: boolean; /** compute only (previewDraft): reads, never writes or logs, needs no write switch and no owner */ dry?: boolean }
type SaveInput = Record<string, unknown>

/** js/payroll-individual.js _pindSave without `approve`. Creates the draft of the period, or overwrites the existing NON-approved, non-paid draft of the same period (never an approved or paid slip). */
export async function saveDraft(env: PayEnv, empId: string, periodStart: string, input: SaveInput = {}, opts: SaveOpts = {}): Promise<SaveOutcome> {
  try {
    const b = opts.dry ? beginDry(env) : begin(env)
    if (b) return b
    if (!opts.dry && !env.canProcess) return refusal('forbidden', OWNERS_ONLY_TEXT)
    const lists = env.lists()
    const emp0 = lists.emps.find((e) => e && e._id === empId)
    if (!emp0) return refusal('missing', 'This employee was not found. Reload the page.')
    const pay = pcorePayable(emp0)
    if (!pay.ok) return refusal('not-payable', `${emp0.name || 'This person'} cannot be paid here: ${(PIND_NOT_PAYABLE as Record<string, string>)[pay.reason] || pay.reason}.`)
    const empCycle = pp._payCycleOf(emp0)
    if (opts.cycle !== undefined && opts.cycle !== null && opts.cycle !== '' && pp._payCycleOf(opts.cycle) !== empCycle)
      return refusal('cycle-changed', `${emp0.name || 'This person'} is paid ${cycleLabel(empCycle)} now, but this payslip is for a ${cycleLabel(pp._payCycleOf(opts.cycle))} period. It cannot be saved here; change the pay cycle back or make the payslip for a period of the new cycle.`)
    const period = pp._payPeriodOf(empCycle, periodStart)
    if (!period || period.periodStart !== periodStart) return refusal('bad-period', `That is not the start of a pay period for ${emp0.name || 'this person'}.`)
    if (emp0.payType === 'piece') return refusal('piece-in-main', PIECE_DRAFT_IN_MAIN_TEXT)
    if (emp0.payType === 'piecesimple') return refusal('piece-in-main', PIECE_SIMPLE_DRAFT_IN_MAIN_TEXT)
    if (overtimeCounts(emp0, period, lists.policies)) return refusal('ot-in-main', OT_DRAFT_IN_MAIN_TEXT)
    if (env.exitGuard) {
      const xg = await env.exitGuard(empId, period)
      if (xg) return refusal(xg.code, xg.message)
    }
    const pol = pi._pindPol(), today = todayOf(env)
    const slips = await fetchSlips(env.store, empId)
    const same = slips.filter((s) => { const p = _payDocPeriod(s); return !!p && _paySamePeriod(p, period) })
    if (same.some((s) => s.status === 'paid')) return refusal('already-paid', `${emp0.name || 'This person'} is already paid for ${period.label}.`)
    const hit = _payPaidOverlaps(empId, period, slips)
    if (hit.length) return refusal('overlap', `${emp0.name || 'This person'} already has a paid payslip for ${hit.map((h: Row) => _payDocPeriod(h).label).join(', ')}, which overlaps ${period.label}.`)
    if (same.length > 1) return refusal('duplicate', `There is more than one payslip for ${period.label} for ${emp0.name || 'this person'}. Ask for them to be sorted out first.`)
    const existing = same[0] || null
    // Only a DRAFT is overwritten: an approved payslip is set back to a draft first (Unapprove), never silently replaced.
    if (existing && existing.status !== 'draft') return refusal('not-draft', `The payslip for ${period.label} is ${existing.status}. Set it back to a draft (Unapprove) first; only a draft is recalculated.`)
    if (opts.recalc && !existing) return refusal('missing', 'There is no draft to recalculate for this period. Save it as a draft first.')
    const plan = pc.pcorePersonPlan(pi._pindEmpFor(emp0), slips, today, pol)
    const prow = plan.periods.find((r: Row) => r.period.periodStart === periodStart)
    if (!prow) return refusal('not-due', `${period.label} is not a period ${emp0.name || 'this person'} is paid for yet (before their start, or still to come).`)
    if (prow.state === 'paid') return refusal('already-paid', `${period.label} is already paid.`)
    if (prow.state === 'covered' || prow.state === 'blocked') return refusal('overlap', `${period.label} overlaps days that are already paid${prow.blockedBy ? ' (' + prow.blockedBy.join(', ') + ')' : ''}.`)
    if (prow.state !== 'due') return refusal('not-due', `${period.label} is not due yet (pay day ${pi._pindDayLabel(prow.payDay)}).`)
    const targetId: string = existing ? existing._id : pp._paySlipId(pp._payRunId(period), empId)
    const preRev = existing ? Number(existing.rev) || 0 : 0
    if (opts.expectedRev !== undefined && opts.expectedRev !== null && Number(opts.expectedRev) !== preRev) return refusal('stale', 'This payslip was changed since you opened it. Reload it and try again.')
    // a recalculation keeps what was typed on the draft unless the caller types something new
    const typed: Row = { ...inputOfDraft(existing), ...input }
    const rd = await readDraftInputs(env, emp0, period, slips, today, false)

    const ovIds = new Set<string>(pp._payOverlapSlipIds(empId, period))
    slips.forEach((s) => { const sp = s && _payDocPeriod(s); if (sp && s.employeeId === empId && pp._payOverlap(sp, period)) ovIds.add(s._id) })
    ovIds.delete(targetId)
    const loanIds = rd.loanRecs.map((l) => l._id as string)
    const user = { u: env.u, name: env.name }

    const run = opts.dry ? dryTx(env.store) : (body: (tx: DocTx) => Promise<{ doc: Row; created: boolean }>) => env.store.transactStaff(body)
    const out = await run(async (tx) => {
      const tRaw = (await tx.get('Payslip Record', targetId)) as Row | null
      const eRaw = (await tx.get('Employee Record', empId)) as Row | null
      const ovSnaps: Array<ReturnType<typeof snapOf>> = []
      for (const id of ovIds) ovSnaps.push(snapOf(id, (await tx.get('Payslip Record', id)) as Row | null))
      // the loans again, inside the transaction: a loan paused or finished since the read above must not be deducted
      const loans: Row[] = []
      for (const id of loanIds) { const l = (await tx.get('Loan', id)) as Row | null; if (l) loans.push({ ...noId(l), _id: id }) }
      // the itemised purchases and credits again: one voided, billed or changed since the read above must not be itemised
      const purSnaps: Array<{ kind: 'item' | 'credit'; x: Row; raw: Row | null }> = []
      if (rd.purPlan) {
        for (const x of rd.purPlan.items) purSnaps.push({ kind: 'item', x, raw: (await tx.get('Employee Purchase', x.id)) as Row | null })
        for (const x of rd.purPlan.credits) purSnaps.push({ kind: 'credit', x, raw: (await tx.get('Employee Purchase', x.id)) as Row | null })
      }
      if (!eRaw) throw _pindErr('missing', 'This employee record no longer exists. Reload the page.')
      for (const q of purSnaps) {
        const d = q.raw
        const sameP = !!d && d.employeeId === empId && (q.kind === 'item'
          ? d.status === 'recorded' && (d.billedOnPayslip === '' || d.billedOnPayslip === undefined || d.billedOnPayslip === null) && d.finalPrice === q.x.finalPrice
          : d.status === 'void' && d.creditOpen === true && d.creditAmount === q.x.amount)
        if (!sameP) throw _pindErr('stale', `A purchase on this payslip (${q.x.id}) was voided, billed or changed while you were saving. Try again.`)
      }
      const live = tRaw ? { ...tRaw } : null
      if (live && live.status === 'paid') throw _pindErr('already-paid', `${period.label} is already paid.`)
      if (live && live.status !== 'draft') throw _pindErr('not-draft', `The payslip for ${period.label} is ${live.status} now. Reload the page.`)
      for (const sn of ovSnaps) {
        if (!sn.exists()) continue
        const d: Row = sn.data() as Row
        if (d.employeeId !== empId || d.status !== 'paid') continue
        const dp = _payDocPeriod(d)
        if (!dp) continue
        if (_paySamePeriod(dp, period)) throw _pindErr('already-paid', `${period.label} is already paid.`)
        if (pp._payOverlap(dp, period)) throw _pindErr('overlap', `${emp0.name || 'This person'} already has a paid payslip for ${dp.label}, which overlaps ${period.label}.`)
      }
      const liveRev = live ? Number(live.rev) || 0 : 0
      if (liveRev !== preRev || (live && live.employeeId && live.employeeId !== empId) ||
        (live && existing && (Array.isArray(live.manualAdjustments) ? live.manualAdjustments.length : 0) !== (Array.isArray(existing.manualAdjustments) ? existing.manualAdjustments.length : 0)))
        throw _pindErr('stale', 'This payslip was changed by someone else while you were saving. Reload it and try again.')
      // the money comes from the employee record AS IT IS NOW (the balances may have moved since the page loaded)
      const eLive: Row = { ...emp0, ...noId(eRaw), _id: empId }
      const payNow = pcorePayable(eLive)
      if (!payNow.ok) throw _pindErr('not-payable', `${emp0.name || 'This person'} cannot be paid here: ${(PIND_NOT_PAYABLE as Record<string, string>)[payNow.reason] || payNow.reason}.`)
      // neither kind of piece person is drafted here (the main app does it): a person who became one since this page loaded
      if (eLive.payType === 'piece' || eLive.payType === 'piecesimple') throw _pindErr('stale', 'This person\'s pay type changed while you were saving. Reload the page.')
      const now = nowOf(env)
      const r = pc.pcoreComputeSlip(eLive, rd.att, pol, period, typed, {
        today, loans, advances: rd.advRecs, user, now, rev: liveRev + 1, existing: live ? { ...live, _id: targetId } : null, slipId: targetId, failedDays: rd.failedDays,
        ...rd.dedCtx, ...(rd.purPlan ? { purchases: rd.purPlan.ctx } : {}),
      })
      if (r.problems && r.problems.length) throw _pindErr(r.problems[0].code, r.problems[0].message)
      const d: Row = { ...r }
      const prev = stampOf(live)
      const stamp: DraftStamp = makeStamp(inputsFor(eLive, env, { win: rd.win, att: rd.att, failedDays: rd.failedDays, dedCtx: rd.dedCtx, purPlan: rd.purPlan }, loans), now, env.u, live ? (prev ? prev.calculatedAt : Number(live.createdAt) || now) : null)
      d.deductionDetail = { ...d.deductionDetail, draftStamp: stamp }
      tx.set('Payslip Record', targetId, clean(d))
      return { doc: d, created: !live }
    })
    if (!opts.dry) logLater(env, out.created ? 'Payslip draft saved' : 'Payslip draft recalculated', `${emp0.name || empId} · ${period.label} · ${fmtPKR(out.doc.netPayable)}${out.doc.deductionDetail && out.doc.deductionDetail.capOverride ? ' · deduction cap overridden by owner: ' + out.doc.deductionDetail.capOverride.reason : ''}`)
    return { ok: true, code: 'ok', message: out.created ? 'Saved as a draft.' : 'Recalculated.', id: targetId, rev: out.doc.rev, status: 'draft', created: out.created, recalculated: !out.created, slip: { ...out.doc, _id: targetId } }
  } catch (e) {
    return fail(e)
  }
}

/** The slip the next Save draft would store for this person and period, computed in memory: the same checks and figures as saveDraft, but nothing is written, logged or locked. Any payroll viewer may ask. */
export const previewDraft = (env: PayEnv, empId: string, periodStart: string, input: SaveInput = {}): Promise<SaveOutcome> => saveDraft(env, empId, periodStart, input, { dry: true })

/** Recalculate a stored draft with the inputs as they are now (attendance, policy, balances, loans, purchases). Overwrites only a non-approved, non-paid draft; records `recalculatedAt`. */
export async function recalculateDraft(env: PayEnv, slipId: string, input: SaveInput = {}, opts: { expectedRev?: number | null } = {}): Promise<SaveOutcome> {
  try {
    const b = begin(env)
    if (b) return b
    if (!env.canProcess) return refusal('forbidden', OWNERS_ONLY_TEXT)
    const mem = env.lists().slips.find((s) => s._id === slipId)
    if (!mem) return refusal('missing', 'This payslip was not found. Reload the page.')
    if (mem.status === 'paid') return refusal('already-paid', 'This payslip is already paid.')
    if (mem.status !== 'draft') return refusal('not-draft', `This payslip is ${mem.status}. Set it back to a draft (Unapprove) first; only a draft is recalculated.`)
    const period = _payDocPeriod(mem)
    if (!period) return refusal('bad-period', 'This payslip has no pay period.')
    const rev = opts.expectedRev === undefined ? Number(mem.rev) || 0 : opts.expectedRev
    return await saveDraft(env, mem.employeeId, period.periodStart, input, { expectedRev: rev, cycle: period.cycle, recalc: true })
  } catch (e) {
    return fail(e)
  }
}
