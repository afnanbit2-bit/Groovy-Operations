// The half-filled hiring request form, kept in sessionStorage while the owner goes to the Departments page to create a department, then handed back once.
// Nothing is written to the server. take() clears it; a value that cannot be read counts as no draft. Same tab only (sessionStorage), gone when the tab closes.
import { defineStore } from 'pinia'
import { newForm, type JobForm } from '@/logic/recruitment'

export const JOB_DRAFT_KEY = 'hrm.postjob.draft'
export interface JobDraft { form: JobForm; editId: string }

/** Only the fields the form has, each of the right kind: a draft kept by an older version of the form (or a damaged one) cannot put stray keys on it. */
function known(raw: Record<string, unknown>): JobForm {
  const base = newForm() as unknown as Record<string, unknown>
  for (const k of Object.keys(base)) {
    const v = raw[k]
    if (Array.isArray(base[k])) {
      if (Array.isArray(v)) base[k] = v.filter((x) => typeof x === 'string')
    } else if (typeof v === 'string' || typeof v === 'number') base[k] = String(v)
  }
  return base as unknown as JobForm
}

export const useJobDraftStore = defineStore('jobDraft', () => {
  function save(d: JobDraft) {
    try { sessionStorage.setItem(JOB_DRAFT_KEY, JSON.stringify(d)) } catch { /* storage full or blocked: the form is then simply not kept */ }
  }
  function clear() {
    try { sessionStorage.removeItem(JOB_DRAFT_KEY) } catch { /* nothing to clear */ }
  }
  /** The saved draft, left in place (null when there is none or it is damaged; a damaged one is removed). */
  function peek(): JobDraft | null {
    let raw: string | null = null
    try { raw = sessionStorage.getItem(JOB_DRAFT_KEY) } catch { return null }
    if (!raw) return null
    try {
      const v = JSON.parse(raw) as Partial<JobDraft>
      if (v && typeof v === 'object' && v.form && typeof v.form === 'object') return { form: known(v.form as unknown as Record<string, unknown>), editId: String(v.editId ?? '') }
    } catch { /* fall through */ }
    clear()
    return null
  }
  /** The saved draft, removed from storage. */
  function take(): JobDraft | null {
    const d = peek()
    clear()
    return d
  }
  return { save, peek, take, clear }
})
