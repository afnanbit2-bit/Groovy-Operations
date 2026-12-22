// The writer for loan_limits/{employeeId} (logic/loanLimit.ts): owners and managers only, never throws. Run after a loan or grade policy save (every active person's figure may have moved) and when staff open
// Loans (fills in what is missing or differs), and for one person after their employee record is saved (salary, pay type, grade or status moved). It writes a person's document only when it is missing or its content differs (the stamp does not count), and never touches or deletes anything else.
// A refusal (rules not published yet, offline) stops it at once: the worker then sees "No loan available right now", and the next run tries again.
import type { ScopedStore } from '@/data/scope'
import { isActiveEmployee } from '@/logic/active'
import { loanLimitOf, loanLimitSame } from '@/logic/loanLimit'

/** Returns how many documents were written. */
export async function syncLoanLimits(store: ScopedStore, emps: ReadonlyArray<Record<string, unknown>>, policy: Record<string, unknown> | null | undefined, by: string): Promise<number> {
  try {
    if (!policy) return 0 // the policy was not read: never write figures worked out from the defaults
    const have = new Map<string, Record<string, unknown>>()
    for (const d of await store.listRaw<Record<string, unknown>>('Loan Limit', {}, { fresh: true })) have.set(String(d._id), d)
    const now = Date.now()
    const todo: Array<[string, Record<string, unknown>]> = []
    for (const e of emps) {
      if (!e || !isActiveEmployee(e) || typeof e._id !== 'string') continue
      const next = loanLimitOf(e, policy, now, by)
      if (next && !loanLimitSame(have.get(e._id), next)) todo.push([e._id, next])
    }
    let n = 0
    for (let i = 0; i < todo.length; i += 10) {
      await Promise.all(todo.slice(i, i + 10).map(([id, d]) => store.setStaff('Loan Limit', id, d)))
      n += Math.min(10, todo.length - i)
    }
    return n
  } catch {
    return 0
  }
}

/** One person: after their employee record is saved. Same rules as syncLoanLimits (active only, only when missing or different, never throws); true when a document was written. */
export async function syncLoanLimitOf(store: ScopedStore, emp: Record<string, unknown> | null | undefined, policy: Record<string, unknown> | null | undefined, by: string): Promise<boolean> {
  try {
    if (!policy) return false
    if (!emp || !isActiveEmployee(emp) || typeof emp._id !== 'string') return false
    const next = loanLimitOf(emp, policy, Date.now(), by)
    if (!next) return false
    const have = await store.getRaw<Record<string, unknown>>('Loan Limit', emp._id)
    if (loanLimitSame(have, next)) return false
    await store.setStaff('Loan Limit', emp._id, next)
    return true
  } catch {
    return false
  }
}
