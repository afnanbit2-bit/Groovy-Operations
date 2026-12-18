// The pure half of the Policy Engine EDITS (js/policy-engine-c.js, Phase C): saving the loan table, loan rules, deduction order and discount ladder (ppeSavePolicy), and
// re-grading people when the grade bands change or on a first-run / manual check (ppeRegradePreview, ppeBandsPreview, ppeRegradeApply). No database, no clock, no session:
// the store (stores/policy.ts) reads, calls these, and writes in ONE transaction. Every validator is the one in ./ppol (the port of js/payroll-policy.js), never a second copy.
// Each function below says which legacy function it follows; tests/ppolEdit.parity.test.ts runs the ORIGINAL file in a vm against these on random inputs.
import { PPOL_DEFAULTS, ppolPolicy, ppolValidate, ppolBandsHash, ppolRegradePlan, ppolBandsFromMaxes } from './ppol'

export const PPE_GRADES = ['P1', 'P2', 'P3', 'P4', 'P5'] as const
/** The only keys the engine saves one at a time (PPE_KEYS). The grade bands go through the re-grade, never alone. */
export const PPE_KEYS = ['loanTable', 'loanRules', 'deductionOrder', 'discountLadder'] as const
export const PPE_TRIGGERS = ['bands', 'first-run', 'manual'] as const
/** A re-grade larger than this is refused: one transaction must stay far under the 500-write limit (PPE_MAX_ROWS). */
export const PPE_MAX_ROWS = 400
/** _HRM_REASON_MAX of js/hrm.js. */
export const PPE_REASON_MAX = 300
export type PpeTrigger = (typeof PPE_TRIGGERS)[number]

export interface PpeFail { ok: false; code: string; error: string }
export const ppeFail = (code: string, error: string): PpeFail => ({ ok: false, code, error })

type Any = any // the ported ppol functions are untyped (ts-nocheck, line-for-line copies); their rows stay loose here too
export interface PpePlan { rows: Any[]; unchanged: number; skipped: Any[]; signature: string; ppeBase?: { paygradesKey: string; bandsHash: string } }
export interface PpePreview { ok: true; plan: PpePlan; polNew: { paygrades: Any } | null; trigger: PpeTrigger; oldPaygrades: Any; newPaygrades: Any; bandsChanged: boolean }

/** _ppeCleanReason */
export const ppeCleanReason = (s: unknown): string => String(s == null ? '' : s).replace(/\s+/g, ' ').trim()
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o))

/** The reason check every save and apply starts with (empty, then too long). */
export function ppeReasonCheck(reason: unknown): { ok: true; why: string } | PpeFail {
  const why = ppeCleanReason(reason)
  if (!why) return ppeFail('reason', 'A reason is required.')
  if (why.length > PPE_REASON_MAX) return ppeFail('reason', 'The reason must be ' + PPE_REASON_MAX + ' characters or fewer.')
  return { ok: true, why }
}

// ── bands as stored ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** _ppeEffPaygrades: the stored paygrades read the way the policy reads them (invalid or absent = the decided defaults), every min re-derived. */
export function ppeEffPaygrades(doc: Any): Any {
  const r: Any = ppolValidate('paygrades', doc && doc.paygrades)
  return r.ok ? r.value : clone(PPOL_DEFAULTS.paygrades)
}
/** _ppePgKey: a canonical text of paygrades, equality only. */
export function ppePgKey(pg: Any): string {
  return PPE_GRADES.map((g) => {
    const r = (pg && pg[g]) || {}
    return g + ':' + [r.label, r.salaryMin, r.salaryMax, r.incrementPercent, r.active].join(',')
  }).join('|')
}
/** _ppeBase: what a preview was built against; an apply compares it with the live policy. */
export function ppeBase(doc: Any): { paygradesKey: string; bandsHash: string } {
  return { paygradesKey: ppePgKey(ppeEffPaygrades(doc)), bandsHash: ppolBandsHash(ppolPolicy(doc).bands) }
}
/** _ppeEmpFp: the five employee fields a grade depends on; a person who changed since the preview fails this. */
export function ppeEmpFp(e: Any): string {
  e = e || {}
  const f = (v: unknown) => (v === undefined ? null : v)
  return JSON.stringify([f(e.basicSalary), f(e.payType), f(e.referenceIncome), f(e.status), f(e.paygrade)])
}
/** _ppeNewPaygrades: `polNew` -> the new paygrades object, null (none given), or undefined (given but not valid). Accepts {paygrades:{...}} or a bare {P1..P5}. */
export function ppeNewPaygrades(polNew: Any): Any {
  if (polNew === null || polNew === undefined) return null
  if (typeof polNew !== 'object') return undefined
  const pg = polNew.paygrades && typeof polNew.paygrades === 'object' ? polNew.paygrades : polNew.P1 ? polNew : null
  if (!pg) return undefined
  const r: Any = ppolValidate('paygrades', pg)
  return r.ok ? r.value : undefined
}

// ── saving one of the four keys (_ppeSaveKeys / ppeSavePolicy) ────────────────────────────────────────────────────────────
export interface PpeEntry { key: string; value: unknown; expectOld?: string | null }
export interface PpeClean { key: string; value: Any; expectOld: string | null }
/** The checks _ppeSaveKeys makes before it touches the database (after the owner gate): something to save, a reason, each key allowed once, each value valid. */
export function ppeSaveCheck(entries: unknown, reason: unknown): { ok: true; why: string; clean: PpeClean[] } | PpeFail {
  if (!Array.isArray(entries) || !entries.length) return ppeFail('invalid', 'Nothing to save.')
  const r = ppeReasonCheck(reason)
  if (!r.ok) return r
  const clean: PpeClean[] = []
  const seen: Record<string, boolean> = {}
  for (let i = 0; i < entries.length; i++) {
    const en = (entries[i] || {}) as PpeEntry
    if ((PPE_KEYS as readonly string[]).indexOf(en.key) < 0 || seen[en.key]) return ppeFail('invalid', '"' + String(en.key) + '" cannot be saved here.')
    seen[en.key] = true
    const v: Any = ppolValidate(en.key, en.value)
    if (!v.ok) return ppeFail('invalid', v.error)
    clean.push({ key: en.key, value: v.value, expectOld: typeof en.expectOld === 'string' ? en.expectOld : null })
  }
  return { ok: true, why: r.why, clean }
}
export interface PpeWritten { key: string; value: Any; old: Any }
/** What the transaction decides on the policy it just re-read: stale when the value the person saw has moved, 'nochange' when nothing differs (unless `force`). */
export function ppeSaveDecide(clean: PpeClean[], liveDoc: Any, force = false): { ok: true; written: PpeWritten[]; patch: Record<string, unknown>; mirrorLadder: Any } | PpeFail {
  const eff = ppolPolicy(liveDoc || {}) as Any
  const patch: Record<string, unknown> = {}
  const written: PpeWritten[] = []
  let mirrorLadder: Any = null
  for (const en of clean) {
    const old = eff[en.key]
    if (en.expectOld !== null && JSON.stringify(old) !== en.expectOld) return ppeFail('stale', 'This policy changed since you opened it. Reload the page and try again — nothing was saved.')
    if (JSON.stringify(old) === JSON.stringify(en.value) && !force) continue
    patch[en.key] = en.value
    written.push({ key: en.key, value: en.value, old })
  }
  if (!written.length) return ppeFail('nochange', 'No change.')
  for (const w of written) if (w.key === 'discountLadder') mirrorLadder = w.value
  return { ok: true, written, patch, mirrorLadder }
}
/** _ppeLog: the policy_change_log document (the id is the caller's; legacy uses the auto id of the new document). */
export function ppeLogRow(id: string, key: string, oldValue: unknown, newValue: unknown, reason: string, now: number, by: string, affected: number, extra?: Record<string, unknown>): Record<string, unknown> {
  return Object.assign({ id, policyKey: key, oldValue, newValue, changedBy: by, changedAt: now, reason, affectedEmployees: affected, notificationsSent: [] }, extra || {})
}
/** The bell message _ppeAfterWrite sends for one saved key. */
export const ppeSaveMessage = (key: string, old: unknown, value: unknown, why: string): string => `${key} changed from ${JSON.stringify(old)} to ${JSON.stringify(value)}. ${why || ''}`.trim()

// ── the re-grade preview (ppeRegradePreview) ────────────────────────────────────────────────────────────────────────────
/** A preview from MEMORY (reads and writes nothing). `loaded` false = the HR data has not been read yet. `polNew` null = judge against the stored bands (first run / manual check); {paygrades} = the bands as proposed. */
export function ppeRegradePreview(input: { emps: Any[] | null; doc: Any; loans: Any[]; loaded?: boolean }, polNew: Any, trigger: unknown): PpePreview | PpeFail {
  const { emps, doc: doc0 } = input
  if (!emps || !doc0 || input.loaded === false) return ppeFail('unread', 'The HR data has not loaded yet. Reload the page and try again.')
  if ((PPE_TRIGGERS as readonly string[]).indexOf(trigger as string) < 0) return ppeFail('invalid', 'Unknown re-grade type.')
  const nu = ppeNewPaygrades(polNew)
  if (nu === undefined) return ppeFail('invalid', 'The new grade bands are not valid.')
  if ((trigger === 'bands') !== (nu !== null)) return ppeFail('invalid', 'A band save needs the new bands; a re-grade check must not carry any.')
  const merged = nu ? Object.assign({}, doc0, { paygrades: nu }) : doc0
  const plan = ppolRegradePlan(emps, ppolPolicy(merged), { loans: input.loans || [], polOld: ppolPolicy(doc0) }) as PpePlan
  plan.ppeBase = ppeBase(doc0)
  const oldPg = ppeEffPaygrades(doc0)
  return { ok: true, plan, polNew: nu ? { paygrades: nu } : null, trigger: trigger as PpeTrigger, oldPaygrades: oldPg, newPaygrades: nu, bandsChanged: !!nu && ppePgKey(nu) !== ppePgKey(oldPg) }
}

/** ppeBandsPreview's maths: the four "up to" boxes and the per-grade annual % / active switch -> the new paygrades, or the reason in words ("No change." included, as a code). */
export function ppeBandsFromInputs(
  doc0: Any,
  inp: { maxes: Record<string, unknown>; extra: Record<string, { incrementPercent: number; active: boolean }> },
): { ok: true; paygrades: Any; oldPaygrades: Any } | PpeFail {
  const oldPg = ppeEffPaygrades(doc0)
  const r: Any = ppolBandsFromMaxes(inp.maxes, oldPg)
  if (!r.ok) return ppeFail('invalid', r.error)
  const merged = clone(r.paygrades)
  for (const g of PPE_GRADES) {
    merged[g].incrementPercent = inp.extra[g].incrementPercent
    merged[g].active = inp.extra[g].active
  }
  const v: Any = ppolValidate('paygrades', merged)
  if (!v.ok) return ppeFail('invalid', v.error)
  if (ppePgKey(v.value) === ppePgKey(oldPg)) return ppeFail('nochange', 'No change.')
  return { ok: true, paygrades: v.value, oldPaygrades: oldPg }
}
/** _ppeReadBandInputs' checks: each grade's annual % must be a number, 0 or more (the screen passes its raw text). */
export function ppeBandExtras(raw: Record<string, { incrementPercent: unknown; active: unknown }>): { ok: true; extra: Record<string, { incrementPercent: number; active: boolean }> } | PpeFail {
  const extra: Record<string, { incrementPercent: number; active: boolean }> = {}
  for (const g of PPE_GRADES) {
    const p = String((raw[g] || {}).incrementPercent ?? '').trim()
    const n = Number(p)
    if (p === '' || !isFinite(n) || n < 0) return ppeFail('invalid', g + ' annual % must be a number, 0 or more.')
    extra[g] = { incrementPercent: n, active: (raw[g] || {}).active === true || (raw[g] || {}).active === 'true' }
  }
  return { ok: true, extra }
}

// ── the re-grade apply (ppeRegradeApply / _ppeRegradeRun) ────────────────────────────────────────────────────────────────
export const PPE_STALE = 'Something changed since the preview — preview again. Nothing was saved.'
/** The checks ppeRegradeApply makes on its arguments, in its order (after the owner gate): trigger, plan, reason, bands, preview base, row cap. */
export function ppeApplyCheck(a: Any): { ok: true; why: string; nu: Any; plan: PpePlan; trigger: PpeTrigger } | PpeFail {
  a = a && typeof a === 'object' ? a : {}
  const plan = a.plan
  const trigger = a.trigger
  if ((PPE_TRIGGERS as readonly string[]).indexOf(trigger) < 0) return ppeFail('invalid', 'Unknown re-grade type.')
  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.rows) || typeof plan.signature !== 'string') return ppeFail('invalid', 'There is no preview to apply. Preview again.')
  const r = ppeReasonCheck(a.reason)
  if (!r.ok) return r
  const nu = ppeNewPaygrades(a.polNew)
  if (nu === undefined) return ppeFail('invalid', 'The new grade bands are not valid.')
  if ((trigger === 'bands') !== (nu !== null)) return ppeFail('invalid', 'A band save needs the new bands; a re-grade check must not carry any.')
  if (!plan.ppeBase || typeof plan.ppeBase !== 'object') return ppeFail('stale', 'This preview is out of date. Preview again — nothing was saved.')
  if (plan.rows.length > PPE_MAX_ROWS) return ppeFail('too-many', 'Too many people to move at once (' + plan.rows.length + '). Nothing was changed.')
  return { ok: true, why: r.why, nu, plan, trigger }
}
export interface PpeReplan { ok: true; re: PpePlan; merged: Any; oldPg: Any }
/** Steps 2 and 3 of _ppeRegradeRun on the data read from the SERVER: the bands must still be the ones previewed, and the re-plan on the live people must carry the previewed signature. */
export function ppeRegradeReplan(liveDoc: Any, emps: Any[], plan: PpePlan, nu: Any, trigger: string): PpeReplan | PpeFail {
  const base = ppeBase(liveDoc)
  const pb = plan.ppeBase as { paygradesKey: string; bandsHash: string }
  if (base.paygradesKey !== pb.paygradesKey || base.bandsHash !== pb.bandsHash) return ppeFail('stale', PPE_STALE)
  const oldPg = ppeEffPaygrades(liveDoc)
  if (trigger === 'bands' && ppePgKey(nu) === ppePgKey(oldPg)) return ppeFail('nochange', 'No change.')
  const merged = nu ? Object.assign({}, liveDoc, { paygrades: nu }) : liveDoc
  const re = ppolRegradePlan(emps, ppolPolicy(merged), { loans: [], polOld: ppolPolicy(liveDoc) }) as PpePlan
  if (re.signature !== plan.signature) return ppeFail('stale', PPE_STALE)
  if (re.rows.length > PPE_MAX_ROWS) return ppeFail('too-many', 'Too many people to move at once (' + re.rows.length + '). Nothing was changed.')
  return { ok: true, re, merged, oldPg }
}
/** Step 4's re-checks inside the transaction: the policy bands and every mover must still be what the re-plan used. null = fine. `txEmps[i]` is the document read for `re.rows[i]` (null when gone). */
export function ppeRegradeTxCheck(txPolicy: Any, txEmps: Array<Any | null>, re: PpePlan, byId: Record<string, Any>, plan: PpePlan): PpeFail | null {
  if (!txPolicy) return ppeFail('missing', 'The policy document was not found.')
  const b2 = ppeBase(txPolicy)
  const pb = plan.ppeBase as { paygradesKey: string; bandsHash: string }
  if (b2.paygradesKey !== pb.paygradesKey || b2.bandsHash !== pb.bandsHash) return ppeFail('stale', PPE_STALE)
  for (let i = 0; i < re.rows.length; i++) {
    const e = txEmps[i]
    if (!e || ppeEmpFp(e) !== ppeEmpFp(byId[re.rows[i].employeeId])) return ppeFail('stale', PPE_STALE)
  }
  return null
}
export interface PpeRegradeWrites {
  empPatches: Array<{ id: string; patch: Record<string, unknown> }>
  policyPatch: Record<string, unknown>
  logs: Array<{ id: string; data: Record<string, unknown> }>
  changes: Array<{ employeeId: string; employeeName: string; from: string; to: string; basis: string }>
}
/** Everything step 4 writes, as data. `u` is the login name (session.u), `name` the display name; `newId` makes the log ids. The activity count `affected` of a band-less log is the movers. */
export function ppeRegradeWrites(re: PpePlan, nu: Any, oldPg: Any, merged: Any, why: string, trigger: string, now: number, u: string, name: string, newId: () => string): PpeRegradeWrites {
  const empPatches = re.rows.map((r) => ({ id: r.employeeId as string, patch: { paygrade: r.to, paygradeBasis: r.basis, paygradeFrom: r.from, paygradeSetAt: now, paygradeSetBy: u, updatedAt: now } as Record<string, unknown> }))
  const policyPatch: Record<string, unknown> = { regradeLastRunAt: now, regradeLastRunBy: u, lastUpdatedBy: name, lastUpdatedAt: now }
  const logs: PpeRegradeWrites['logs'] = []
  const changes = re.rows.map((r) => ({ employeeId: r.employeeId, employeeName: r.name, from: r.from, to: r.to, basis: r.basis }))
  if (nu) {
    policyPatch.paygrades = nu
    const id = newId()
    logs.push({ id, data: ppeLogRow(id, 'paygrades', oldPg, nu, why, now, name, re.rows.length) })
  }
  const id2 = newId()
  logs.push({ id: id2, data: ppeLogRow(id2, 'regrade', null, { count: re.rows.length, bandsHash: ppolBandsHash(ppolPolicy(merged).bands) }, why, now, name, re.rows.length, { changes, affectedEmployees: re.rows.length, trigger }) })
  return { empPatches, policyPatch, logs, changes }
}

// ── the staff directory copy (js/staff-directory.js sdEntryFor / sdMirrorProblem), written for each mover after the commit ────────────────
const SD_ID_RE = /^[A-Za-z0-9_-]{1,64}$/
export const ppeSdValidId = (id: unknown): boolean => typeof id === 'string' && SD_ID_RE.test(id)
const sdStr = (x: unknown): string => String(x == null ? '' : x)
/** The first employee field the rules would refuse to copy (a stored non-text value), '' when fine. */
export function ppeSdProblem(emp: Any): string {
  const e = emp && typeof emp === 'object' ? emp : {}
  for (const k of ['name', 'department', 'designation', 'paygrade']) if (e[k] !== undefined && typeof e[k] !== 'string') return k
  return ''
}
/** The only fields a staff_directory entry may hold; nothing else of the employee (salary, bank, balances) is read. */
export function ppeSdEntry(empId: string, emp: Any, byU: string, now: number): Record<string, unknown> {
  const e = emp && typeof emp === 'object' ? emp : {}
  return { employeeId: sdStr(empId), name: sdStr(e.name), department: sdStr(e.department), designation: sdStr(e.designation), grade: sdStr(e.paygrade), active: e.status !== 'inactive', updatedAt: Math.floor(Number(now)), updatedBy: sdStr(byU) }
}
