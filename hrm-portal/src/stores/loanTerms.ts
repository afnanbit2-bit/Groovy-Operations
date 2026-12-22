// Writes the worker-readable copy of the loan terms (hrm_public/loanTerms). Owners and managers only; never throws: a refusal (rules, offline) just leaves the copy as it was, and a worker then sees "No loan available right now".
import type { ScopedStore } from '@/data/scope'
import { LOAN_TERMS_DOC, loanTermsOf, loanTermsSame } from '@/logic/loanOffer'

export async function writeLoanTerms(store: ScopedStore, policy: Record<string, unknown> | null, by: string): Promise<boolean> {
  try {
    await store.setStaff('Public Loan Terms', LOAN_TERMS_DOC, loanTermsOf(policy, Date.now(), by))
    return true
  } catch {
    return false
  }
}
/** Staff opened Loans: make the copy match the policy (missing, or the policy changed somewhere else). */
export async function backfillLoanTerms(store: ScopedStore, policy: Record<string, unknown> | null, by: string): Promise<void> {
  try {
    const have = await store.getRaw<Record<string, unknown>>('Public Loan Terms', LOAN_TERMS_DOC)
    if (have && loanTermsSame(have, policy)) return
  } catch {
    return
  }
  await writeLoanTerms(store, policy, by)
}
