// The writer for loan_limits/{employeeId} (logic/loanLimit.ts): owners and managers only, never throws. Run after a loan or grade policy save (every active person's figure may have moved) and when staff open
// Loans (fills in what is missing or differs). It writes a person's document only when it is missing or its content differs (the stamp does not count), and never touches or deletes anything else.
// A refusal (rules not published yet, offline) stops it at once: the worker then sees "No loan available right now", and the next run tries again.
import type { ScopedStore } from '@/data/scope'
import { isActiveEmployee } from '@/logic/active'
import { loanLimitOf, loanLimitSame } from '@/logic/loanLimit'

/** Returns how many documents were written. */
export async function syncLoanLimits(store: ScopedStore, emps: ReadonlyArray<Record<string, unknown>>, policy: Record<string, unknown> | null | undefined, by: string): Promise<number> {
  try {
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
