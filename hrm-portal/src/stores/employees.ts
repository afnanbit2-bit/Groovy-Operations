// Employees (Phase 6): the list, the form, the detail drawer, the Login column (user_accounts) and the owner-only fingerprint switch.
// SAVE mirrors js/hrm.js hrmSaveEmployee and runs only with VITE_EMPLOYEES_WRITE (default ON, =off turns it off; the gate refuses it too):
//   edit    update employees/{id} with the form's fields (+ grade fields ONLY when the bands say the grade moves, after a first "Confirm and save" press), then the audit rows
//   create  add employees/{auto id} with the form's fields + id, createdBy, createdAt, grade from the bands, zero balances
// No delete, no duplicate cleanup and no staff-directory rebuild here (they stay in GRVY Ops: DECISIONS.md P6-4). The fingerprint switch writes ONE field,
// user_accounts/{uid}.fingerprintAllowed, owners only (afnan, ammar); the collection has no rules today (proposed: rules/user_accounts.rules.txt).
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { featureOn } from '@/config/flags'
import { isDenied } from '@/data/types'
import { todayKarachi } from '@/logic/leave'
import { employeeUsernameError, employeeSalaryError } from '@/logic/employeeIdentity'
import * as E from '@/logic/employees'
import { ppolPolicy, ppolGradeFor } from '@/logic/ppol'
import { QA_EMPLOYEE_EDIT_KEYS } from '@/data/readOnly'
import { fail, ok, refused, useActor, logActivity } from './p6'
import type { Done } from './leave'
import { isActiveEmployee } from '@/logic/active'
import { dobError } from '@/logic/birthdays'
import { useBirthdaysStore } from './birthdays'
import { syncLoanLimitOf } from './loanLimits'
import { useOrgStore } from './org'
import { buildHierarchy, descendantsOf } from '@/logic/hierarchy'
import { toHierRows } from '@/logic/orgSync'

export interface Emp { _id: string; name?: string; username?: string; designation?: string; department?: string; basicSalary?: number; joinDate?: string; k40UserId?: string | number; shiftStart?: string; shiftEnd?: string
  phone?: string; cnic?: string; bankAccount?: string; status?: string; address?: string; notes?: string; payCycle?: string; payType?: string; onPayroll?: boolean; paygrade?: string
  loanMonthlyDeduction?: number; advanceBalance?: number; loanBalance?: number; cutMasterAlias?: string; dateOfBirth?: string; reportsTo?: string; office?: string; referenceIncome?: number; createdAt?: number; updatedAt?: number }
export interface Account { _id: string; username?: string; email?: string; employeeId?: string; status?: string; role?: string; fingerprintAllowed?: boolean }
export interface Increment { _id: string; employeeId: string; oldSalary: number; newSalary: number; incrementAmount: number; incrementPercent: number; reason: string; approvedBy: string; approvedAt: number; effectiveFrom: string; type: string; wasOverridden?: boolean }
export interface FormInput { name: string; username: string; designation: string; department: string; salary: string; joinDate: string; k40UserId: string; shiftStart: string; shiftEnd: string; phone: string; cnic: string; bankAccount: string
  status: string; address: string; notes: string; payCycle: string; payType: string; onPayroll: boolean; cutMasterAlias: string; dateOfBirth?: string }
export const PAY_CYCLES: Record<string, string> = { monthly: 'Monthly', fortnightly: 'Every 15 days', weekly: 'Weekly' }
const cycleOf = (x: unknown) => (typeof x === 'string' && x.trim().toLowerCase() in PAY_CYCLES ? x.trim().toLowerCase() : 'monthly')

export const useEmployeesStore = defineStore('employees', () => {
  const store = useStore()
  const who = useActor()
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const rows = ref<Emp[]>([])
  const accounts = ref<Account[]>([])
  const accountsState = ref<'unknown' | 'ready' | 'denied'>('unknown')
  const policy = ref<Record<string, unknown>>({})
  /** true once the policy document was actually read (an empty `policy` can also mean the read failed) */
  const policyRead = ref(false)
  const increments = ref<Record<string, Increment[]>>({})
  const gradeAck = ref('')
  // The read-only test account may edit an existing employee's details (one logged write, data/readOnly.ts): for it the switch is the build's own, not forced off.
  const writeOn = computed(() => who.on('employeesWrite') || (who.readOnly.value && featureOn('employeesWrite', { dev: who.session.isDev.value })))
  const canEdit = computed(() => who.isStaff.value)
  const isOwner = computed(() => who.isOwner.value)
  /** Ammar, 18 Dec 2026: the Login column is read by the owners and Mustafa (rules: user_accounts read). Arfat never reads it, so it is not shown to him. Only owners switch the fingerprint field. */
  const canSeeLogin = computed(() => who.isOm.value)

  async function load(force = false) {
    if (!force && status.value === 'ready') return
    status.value = 'loading'
    dayTick.value++
    try {
      rows.value = await store.value.listRaw<Emp>('Employee Record', {}, { fresh: true })
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
      return
    }
    try { policy.value = (await store.value.getRaw<Record<string, unknown>>('Policy', 'main')) || {}; policyRead.value = true } catch { policy.value = {}; policyRead.value = false }
    if (!canSeeLogin.value) { accounts.value = []; accountsState.value = 'denied'; return }
    try {
      accounts.value = await store.value.listRaw<Account>('User Account', {}, { fresh: true })
      accountsState.value = 'ready'
    } catch {
      accounts.value = []
      accountsState.value = 'denied'
    }
  }
  async function loadIncrements(empId: string) {
    try {
      increments.value = { ...increments.value, [empId]: (await store.value.listRaw<Increment>('Increment Log', { employeeId: empId })).sort((a, b) => (b.approvedAt || 0) - (a.approvedAt || 0)) }
    } catch {
      increments.value = { ...increments.value, [empId]: [] }
    }
  }
  const byId = (id: string) => rows.value.find((e) => e._id === id) || null
  /** The login of a person: the user_accounts document that names them (employeeId, else the same login name). */
  function accountOf(e: Emp): Account | null {
    const un = String(e.username || '').trim().toLowerCase()
    return accounts.value.find((a) => a.employeeId === e._id) || (un ? accounts.value.find((a) => String(a.username || (a.email || '').split('@')[0]).toLowerCase() === un) : null) || null
  }
  /** Login column: 'None' | 'Active' | 'Disabled' | 'Not known' (the collection cannot be read yet). */
  function loginOf(e: Emp): 'None' | 'Active' | 'Disabled' | 'Not known' {
    if (accountsState.value !== 'ready') return 'Not known'
    const a = accountOf(e)
    if (!a) return 'None'
    return a.status === 'disabled' || a.status === 'suspended' ? 'Disabled' : 'Active'
  }
  const duplicates = computed(() => E.hrmFindDuplicateEmployees(rows.value))
  /** `today` is re-read on every load, and the writes below call todayKarachi() at the moment they run, so a page left open across midnight never judges by yesterday */
  const dayTick = ref(0)
  const today = computed(() => (dayTick.value, todayKarachi()))
  const provisional = computed(() => E.provisionalJoinDateValue(rows.value))
  const isProvisional = (e: Emp) => E.isProvisionalJoinDate(e, provisional.value, rows.value)
  const archived = (e: Emp) => !isActiveEmployee(e)

  /** The grade notice of an edit: the same target the main app computes (paygrade from the salary bands). */
  function gradeTarget(base: Emp | null, over: Record<string, unknown>) {
    return E.hrmGradeTarget(base, over, policy.value)
  }
  function toData(f: FormInput) {
    return {
      name: f.name.trim(), username: f.username.trim(), designation: f.designation.trim(), department: f.department.trim(), basicSalary: Number(f.salary || 0), joinDate: f.joinDate.trim(),
      k40UserId: f.k40UserId.trim(), shiftStart: f.shiftStart.trim(), shiftEnd: f.shiftEnd.trim(), phone: f.phone.trim(), cnic: f.cnic.trim(), bankAccount: f.bankAccount.trim(),
      status: f.status.trim() || 'active', address: f.address.trim(), notes: f.notes.trim(),
    }
  }
  /** hrmSaveEmployee. `id` empty = a new employee. Returns needsConfirm on the first press when the grade will move. */
  async function save(id: string, f: FormInput, hasPayEdit = true): Promise<Done> {
    if (!canEdit.value) return fail('Owners and managers only.')
    if (who.readOnly.value && !id) return fail('The test login cannot add employees.')
    if (!writeOn.value) return fail('Saving an employee here needs the switch turned on first (VITE_EMPLOYEES_WRITE). Nothing was changed. Use GRVY Ops, HRM, Employees, for now.')
    const data: Record<string, unknown> = { ...toData(f), updatedAt: Date.now() }
    if (!data.name || !data.username) return fail('Name and username are required.')
    const base = id ? byId(id) : null
    const idErr = employeeUsernameError(String(data.username), String(base?.username || ''), rows.value.filter((x) => x._id !== id)) || employeeSalaryError(f.salary, base?.basicSalary, !base)
    if (idErr) return fail(idErr)
    const err = E.hrmEmployeeFormError(data, f.salary, base, rows.value.filter((x) => x._id !== id), todayKarachi())
    if (err) return fail(err)
    // Date of birth (optional). It travels in the write only when it changed, so every other save is exactly what it was before this field existed.
    const dob = String(f.dateOfBirth || '').trim()
    const dobErr = dobError(dob, todayKarachi())
    if (dobErr) return fail(dobErr)
    const dobChanged = dob !== String(base?.dateOfBirth || '').trim()
    if (dobChanged && (id || dob)) data.dateOfBirth = dob
    data.payCycle = cycleOf(f.payCycle)
    data.payType = f.payType === 'piece' || f.payType === 'piecesimple' ? f.payType : 'fixed'
    data.onPayroll = f.onPayroll !== false
    // Owner-only keys (firestore.rules pieceOwnerKeys): a manager's save never carries the cutting master name.
    if (isOwner.value) {
      const alias = f.cutMasterAlias.replace(/\s+/g, ' ').trim()
      if (alias.length > 40) return fail('The cutting master name must be 40 characters or fewer.')
      if (alias !== String(base?.cutMasterAlias || '')) data.cutMasterAlias = alias
    }
    let gradeChange: ReturnType<typeof gradeTarget> = null
    let gradeWhy = ''
    const now = Date.now()
    if (id && base) {
      const g = gradeTarget(base, { basicSalary: data.basicSalary, payType: data.payType, status: data.status })
      if (g && g.change) {
        const key = id + '|' + g.from + '>' + g.to
        if (gradeAck.value !== key) {
          gradeAck.value = key
          return { ok: false, needsConfirm: true, message: E.hrmGradeChangeText(g, ' Press "Confirm and save" to apply it.') }
        }
        Object.assign(data, { paygrade: g.to, paygradeBasis: g.basis, paygradeFrom: g.from, paygradeSetAt: now, paygradeSetBy: who.u.value })
        gradeChange = g
        gradeWhy = (base.basicSalary || 0) !== data.basicSalary ? 'salary edit' : 'employee edit'
      }
    } else {
      const g = gradeTarget(null, { basicSalary: data.basicSalary, payType: data.payType, status: data.status })
      if (g) {
        data.paygrade = g.to
        if (g.to) Object.assign(data, { paygradeBasis: g.basis, paygradeFrom: '', paygradeSetAt: now, paygradeSetBy: who.u.value })
      } else data.paygrade = ppolGradeFor(Number(data.basicSalary) || 0, ppolPolicy(policy.value)) || ''
      Object.assign(data, { loanMonthlyDeduction: 0, purchasingDeduction: 0, advanceBalance: 0, loanBalance: 0, createdBy: who.name.value, createdAt: now })
    }
    void hasPayEdit
    let dobSkipped = false
    /** A refusal of the date of birth must not lose the rest of the save: try once more without it and say so. */
    const withoutDob = async (run: (d: Record<string, unknown>) => Promise<unknown>) => {
      try {
        await run(data)
      } catch (e) {
        if (!('dateOfBirth' in data) || !isDenied(e)) throw e
        const { dateOfBirth: _skip, ...rest } = data
        void _skip
        await run(rest)
        delete data.dateOfBirth
        dobSkipped = true
      }
    }
    try {
      if (id && who.readOnly.value) return await saveAsTestLogin(id, base, data, now)
      if (id) {
        await withoutDob((d) => store.value.updateStaff('Employee Record', id, d))
        rows.value = rows.value.map((e) => (e._id === id ? { ...e, ...data } : e))
        await syncOwnLoanLimit(id) // what this person may ask for (loan_limits) follows their salary, grade and status
        gradeAck.value = ''
        const role = who.session.title.value
        if (gradeChange) await logActivity('Grade changed', `${data.name}: ${gradeChange.from || '-'} to ${gradeChange.to} (${gradeWhy})`, who.actor.value, role)
        if (base) {
          const lines: Array<[string, string]> = []
          if ((Number(base.basicSalary) || 0) !== data.basicSalary) lines.push(['Employee salary changed', `${data.name} (${id}): salary ${Number(base.basicSalary) || 0} to ${data.basicSalary}`])
          if (String(base.bankAccount || '').trim() !== data.bankAccount) lines.push(['Employee bank details changed', `${data.name} (${id}): bank account ${E.hrmMaskLast4(base.bankAccount)} to ${E.hrmMaskLast4(data.bankAccount)}`])
          if (String(base.cnic || '').trim() !== data.cnic) lines.push(['Employee CNIC changed', `${data.name} (${id}): CNIC ${E.hrmMaskLast4(base.cnic)} to ${E.hrmMaskLast4(data.cnic)}`])
          if ((base.status || 'active') !== data.status) lines.push(['Employee status changed', `${data.name} (${id}): status ${base.status || 'active'} to ${data.status}`])
          for (const [a, d] of lines) await logActivity(a, d, who.actor.value, role)
        }
        return ok('Employee updated.' + (await finish(base, data, dobSkipped)))
      }
      let newId = ''
      await withoutDob(async (d) => (newId = await store.value.addStaff('Employee Record', (nid) => ({ ...d, id: nid }))))
      rows.value = [...rows.value, { ...(data as unknown as Emp), _id: newId }]
      await syncOwnLoanLimit(newId)
      return ok('Employee created.' + (await finish(null, data, dobSkipped)))
    } catch (e) {
      return refused(e, 'Save failed')
    }
  }
  /** The value of one field the way a save compares it (a missing pay cycle, pay type, status or on-payroll flag means its default). */
  function norm(k: string, rec: Record<string, unknown> | null) {
    const v = rec?.[k]
    if (k === 'payCycle') return cycleOf(v as string)
    if (k === 'payType') return v === 'piece' ? 'piece' : 'fixed'
    if (k === 'onPayroll') return v !== false
    if (k === 'status') return String(v || 'active').trim()
    if (k === 'basicSalary') return Number(v || 0)
    return typeof v === 'number' ? v : String(v ?? '').trim()
  }
  /** The read-only test login's save of an existing record: ONLY the fields that changed, and only ones it may change, plus its audit row, in one transaction (data/readOnly.ts, firestore.rules qaEmpEdit). */
  async function saveAsTestLogin(id: string, base: Emp | null, data: Record<string, unknown>, now: number): Promise<Done> {
    const was = base as unknown as Record<string, unknown> | null
    const changed = Object.keys(data).filter((k) => k !== 'updatedAt' && norm(k, data) !== norm(k, was))
    const bad = changed.filter((k) => !(QA_EMPLOYEE_EDIT_KEYS as readonly string[]).includes(k))
    if (bad.length) return fail('Not saved: the test login cannot change ' + bad.join(', ') + '.')
    if (!changed.length) return ok('Nothing was changed.')
    const patch: Record<string, unknown> = { updatedAt: now }
    for (const k of changed) patch[k] = data[k]
    const detail = changed.filter((k) => k !== 'paygradeSetAt').map((k) => `${k} ${String(norm(k, was))} to ${String(norm(k, data))}`).join('; ')
    const row = { user: who.name.value, role: who.session.title.value, action: changed.includes('basicSalary') ? 'Employee salary changed' : 'Employee details changed', detail: `${data.name} (${id}): ${detail}`, ts: now, date: new Date().toLocaleDateString('en-GB') }
    await store.value.qaUpdateEmployee(id, patch, row)
    rows.value = rows.value.map((e) => (e._id === id ? { ...e, ...patch } : e))
    gradeAck.value = ''
    return ok('Employee updated.')
  }
  /** Owners and Mustafa only (the rules): refresh the one person's loan_limits document after their record was saved. Quiet when refused. */
  async function syncOwnLoanLimit(id: string): Promise<void> {
    if (!who.isOm.value) return
    let pol: Record<string, unknown> | null = null
    try { pol = await store.value.getRaw<Record<string, unknown>>('Policy', 'main') } catch { pol = null }
    if (!pol) return // the policy could not be read: never write figures worked out from the defaults
    await syncLoanLimitOf(store.value, rows.value.find((e) => e._id === id) as never, pol, who.name.value)
  }
  /** After a save: keep the worker-readable birthdays copy in step (owners only, only when the name, date of birth, department or status changed) and word the date-of-birth refusal. */
  async function finish(base: Emp | null, data: Record<string, unknown>, dobSkipped: boolean): Promise<string> {
    let note = dobSkipped ? ' The date of birth was not saved: you do not have permission for that change. Tell HR. Everything else was saved.' : ''
    const was = (k: string) => String((base as unknown as Record<string, unknown> | null)?.[k] ?? '').trim()
    const moved = base ? ['name', 'department', 'status', 'dateOfBirth'].some((k) => k in data && String(data[k] ?? '').trim() !== was(k)) : !!data.dateOfBirth
    if (moved && isOwner.value) {
      const bs = useBirthdaysStore()
      if (bs.canWrite && !(await bs.write(rows.value))) note += ' The birthday list workers see could not be updated yet.'
    }
    // The company tree workers see (hrm_public/org nodes) follows the fields it shows: name, designation, department, reporting line, office and whether the person is active.
    const orgMoved = !base || ['name', 'designation', 'department', 'status', 'reportsTo', 'office'].some((k) => k in data && String(data[k] ?? '').trim() !== was(k))
    if (orgMoved) {
      const r = await useOrgStore().sync(rows.value as unknown as Array<Record<string, unknown>>)
      if (!r.ok && !r.skipped) note += ' The company tree workers see could not be updated yet.'
    }
    return note
  }
  /**
   * Set (or clear, with null) the one person a person reports to. Owners and managers; the parent must be an active person and must not be the person or anyone below them (that would close a loop).
   * Writes ONLY reportsTo (and updatedAt) on the employee, then brings hrm_public/org up to date.
   */
  async function setReportsTo(employeeId: string, parentId: string | null): Promise<Done> {
    if (!canEdit.value) return fail('Owners and managers only.')
    if (!writeOn.value) return fail('Saving an employee here needs the switch turned on first (VITE_EMPLOYEES_WRITE). Nothing was changed.')
    const me = byId(employeeId)
    if (!me) return fail('That person was not found.')
    const parent = parentId ? byId(parentId) : null
    if (parentId) {
      if (!parent || archived(parent)) return fail('The person to report to must be an active person.')
      if (parentId === employeeId) return fail('Nobody reports to themself.')
      const h = buildHierarchy(toHierRows(rows.value as unknown as Array<Record<string, unknown>>))
      if (descendantsOf(employeeId, h.parentOf).includes(parentId)) return fail('That would make a loop: that person already reports, directly or not, to this one.')
    }
    if (String(me.reportsTo || '') === (parentId || '')) return ok('Nothing to change.')
    try {
      const patch = { reportsTo: parentId || '', updatedAt: Date.now() }
      await store.value.updateStaff('Employee Record', employeeId, patch)
      rows.value = rows.value.map((e) => (e._id === employeeId ? { ...e, ...patch } : e))
      await logActivity('Reporting line changed', `${me.name} (${employeeId}): reports to ${parent ? parent.name : 'nobody'}`, who.actor.value, who.session.title.value)
      const r = await useOrgStore().sync(rows.value as unknown as Array<Record<string, unknown>>)
      return ok('Reporting line saved.' + (!r.ok && !r.skipped ? ' The company tree workers see could not be updated yet.' : ''))
    } catch (e) {
      return refused(e, 'Not saved')
    }
  }
  /** The owner-only switch. One field on user_accounts/{uid}; refused for anyone else, and when there is no login to switch. */
  async function setFingerprint(e: Emp, allowed: boolean): Promise<Done> {
    if (!isOwner.value) return fail('Only the owner can change this.')
    if (!writeOn.value) return fail('Changing this needs the switch turned on first (VITE_EMPLOYEES_WRITE). Nothing was changed.')
    const a = accountOf(e)
    if (!a) return fail('This person has no login yet, so there is nothing to switch.')
    try {
      await store.value.updateStaff('User Account', a._id, { fingerprintAllowed: allowed })
      accounts.value = accounts.value.map((x) => (x._id === a._id ? { ...x, fingerprintAllowed: allowed } : x))
      await logActivity('Fingerprint sign-in changed', `${e.name} (${e._id}): ${allowed ? 'allowed' : 'not allowed'}`, who.actor.value, who.session.title.value)
      return ok(`Fingerprint sign-in is ${allowed ? 'on' : 'off'} for ${e.name}.`)
    } catch (err) {
      return refused(err, 'Not changed')
    }
  }
  return { status, rows, accounts, accountsState, policy, policyRead, increments, gradeAck, writeOn, canEdit, isOwner, canSeeLogin, today, load, loadIncrements, byId, accountOf, loginOf, duplicates, isProvisional, archived, gradeTarget, save, setReportsTo, setFingerprint }
})
