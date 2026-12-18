// Department names added by hand ("Create new department" on Post a job). Pure functions, no Firestore.
// The shared list is ONE document, settings/hrm_departments { names, updatedBy, updatedAt }. Departments are matched without regard to capital letters.

export const DEPT_MAX = 40
export const DEPT_DOC_ID = 'hrm_departments'

export interface DeptDoc {
  names: string[]
  updatedBy: string
  updatedAt: number
}

/** Trim and squeeze runs of spaces, so " stitching  line " and "stitching line" are the same name. */
export const normaliseDept = (s: string): string => String(s ?? '').replace(/\s+/g, ' ').trim()

const key = (s: string) => normaliseDept(s).toLowerCase()

/** Check a typed name against the departments already in the list. */
export function checkNewDept(raw: string, existing: string[]): { ok: true; name: string } | { ok: false; error: string } {
  const name = normaliseDept(raw)
  if (!name) return { ok: false, error: 'Enter a department name.' }
  if (name.length > DEPT_MAX) return { ok: false, error: `Keep the name under ${DEPT_MAX + 1} characters.` }
  const hit = existing.find((x) => key(x) === key(name))
  if (hit) return { ok: false, error: `${hit} is already in the list. Pick it from the dropdown.` }
  return { ok: true, name }
}

/** Merge name lists into one, A to Z. The first spelling of a name wins; the same name in another letter case is dropped. */
export function mergeDepts(...lists: string[][]): string[] {
  const seen = new Map<string, string>()
  for (const l of lists) for (const n of l) {
    const t = normaliseDept(n)
    if (t && !seen.has(key(t))) seen.set(key(t), t)
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b))
}

/** The names a stored document holds; anything that is not a list of text is ignored. */
export const namesOf = (d: { names?: unknown } | null | undefined): string[] => (Array.isArray(d?.names) ? d!.names.filter((x): x is string => typeof x === 'string') : [])

export const buildDeptDoc = (names: string[], by: string, now: number): DeptDoc => ({ names: mergeDepts(names), updatedBy: by, updatedAt: now })
