// Departments: the names added by hand, plus each department's default shift (the Departments page). Pure functions, no Firestore.
// The shared list is ONE document, settings/hrm_departments { names, shifts?, custom?, updatedBy, updatedAt }. Departments are matched without regard to capital letters.
// `shifts` and `custom` were added later and are optional: an older document with only `names` stays valid, and a department with no entry uses the built-in table in logic/shifts.ts.
import { DEPARTMENTS, TEMPLATE_ORDER, TEMPLATE_LABELS, DEFAULT_TEMPLATES, timeOk, minOf, time12, type TemplateKey } from './shifts'
import { isActiveEmployee } from './active'

export const DEPT_MAX = 40
export const DEPT_DOC_ID = 'hrm_departments'

/** A department's own times when its default shift is "Custom". */
export interface CustomShift {
  start: string
  end: string
  lunchMinutes: number
}
export type ShiftChoice = TemplateKey | 'custom'
export interface DeptConfig {
  names: string[]
  shifts: Record<string, ShiftChoice>
  custom: Record<string, CustomShift>
  /** Additive (hierarchy): department name to its lead's employee id, and the seats list (logic/hierarchy.ts). Carried through every write so a shift edit never drops them. */
  leads?: Record<string, string>
  seats?: unknown[]
}
export interface DeptDoc {
  names: string[]
  shifts?: Record<string, ShiftChoice>
  custom?: Record<string, CustomShift>
  leads?: Record<string, string>
  seats?: unknown[]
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

/** The `return` query of the Departments page: an in-app path only ('/openings'), never an address on another site. '' = none or refused. */
export function safeReturn(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return /^\/(?!\/)[A-Za-z0-9\-_/]*$/.test(raw) ? raw : ''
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

/** Without `extra` the document keeps its old shape (names only), so the hiring request form writes exactly what it always did. */
export const buildDeptDoc = (names: string[], by: string, now: number, extra?: { shifts: Record<string, ShiftChoice>; custom: Record<string, CustomShift> }, org?: { leads?: Record<string, string>; seats?: unknown[] }): DeptDoc => ({
  names: mergeDepts(names),
  ...(extra ? { shifts: extra.shifts, custom: extra.custom } : {}),
  ...(org?.leads && Object.keys(org.leads).length ? { leads: org.leads } : {}),
  ...(org?.seats && org.seats.length ? { seats: org.seats } : {}),
  updatedBy: by,
  updatedAt: now,
})

const isTemplate = (v: unknown): v is TemplateKey => typeof v === 'string' && (TEMPLATE_ORDER as readonly string[]).includes(v)
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Validate custom times: 24-hour HH:MM start before end, lunch a whole number of minutes from 0 to 240 (text digits are accepted). */
export function checkCustom(raw: { start: unknown; end: unknown; lunchMinutes: unknown }): { ok: true; custom: CustomShift } | { ok: false; error: string } {
  if (!timeOk(raw.start) || !timeOk(raw.end)) return { ok: false, error: 'Enter a start and an end time.' }
  if (minOf(raw.end) <= minOf(raw.start)) return { ok: false, error: 'The end time must be after the start time.' }
  const l = typeof raw.lunchMinutes === 'string' && raw.lunchMinutes.trim() !== '' ? Number(raw.lunchMinutes) : raw.lunchMinutes
  if (typeof l !== 'number' || !isFinite(l) || Math.floor(l) !== l || l < 0 || l > 240) return { ok: false, error: 'Lunch must be a whole number of minutes from 0 to 240.' }
  return { ok: true, custom: { start: raw.start, end: raw.end, lunchMinutes: l } }
}

/** What a stored document holds. Old documents (names only) give empty maps; a broken entry is dropped, never thrown. */
export function configOf(d: unknown): DeptConfig {
  const r = isObj(d) ? d : {}
  const names = namesOf(r)
  const custom: Record<string, CustomShift> = {}
  if (isObj(r.custom)) for (const [k, v] of Object.entries(r.custom)) if (isObj(v)) { const c = checkCustom(v as never); if (c.ok) custom[k] = c.custom }
  const shifts: Record<string, ShiftChoice> = {}
  if (isObj(r.shifts)) for (const [k, v] of Object.entries(r.shifts)) if (isTemplate(v) || (v === 'custom' && custom[k])) shifts[k] = v as ShiftChoice
  const leads: Record<string, string> = {}
  if (isObj(r.leads)) for (const [k, v] of Object.entries(r.leads)) if (typeof v === 'string' && v) leads[k] = v
  const seats = Array.isArray(r.seats) ? r.seats.filter(isObj) : []
  return { names, shifts, custom, ...(Object.keys(leads).length ? { leads } : {}), ...(seats.length ? { seats } : {}) }
}

/** Same name rules as checkNewDept, with the Departments page's wording for a duplicate. */
export function checkDeptName(raw: string, existing: string[]): { ok: true; name: string } | { ok: false; error: string } {
  const v = checkNewDept(raw, existing)
  const hit = existing.find((x) => key(x) === key(raw))
  if (!v.ok && hit) return { ok: false, error: `A department called ${hit} already exists` }
  return v
}

/** Active people whose department is this name (any letter case, spaces squeezed). Inactive records are not counted. */
export const peopleIn = (name: string, employees: ReadonlyArray<{ department?: unknown; status?: unknown }>): number =>
  employees.filter((e) => isActiveEmployee(e) && key(String(e.department ?? '')) === key(name)).length

export const NO_SHIFT = 'No shift set, uses default'
/** The line for a department's default shift, 12-hour times. */
export function shiftText(choice: ShiftChoice | '' | undefined, custom: CustomShift | undefined): string {
  if (choice === 'custom' && custom) return `Custom: ${time12(custom.start)} to ${time12(custom.end)}, ${custom.lunchMinutes} minutes lunch`
  if (isTemplate(choice)) { const t = DEFAULT_TEMPLATES[choice]; return `${TEMPLATE_LABELS[choice]}: ${time12(t.start)} to ${time12(t.end)}` }
  return NO_SHIFT
}

/** In the built-in table (logic/shifts.ts DEPARTMENTS): never stored in names, so it cannot be renamed or removed. */
export const isBuiltIn = (name: string): boolean => DEPARTMENTS.some((d) => key(d.label) === key(name))

export interface DeptRow {
  name: string
  /** the shift in force: a stored choice, else the built-in table's, else '' (no shift: people follow the Policy default) */
  shift: ShiftChoice | ''
  custom?: CustomShift
  people: number
  /** in the built-in table (cannot be renamed or removed) */
  builtIn: boolean
  /** in the stored names list */
  stored: boolean
  /** the shift shown comes from the built-in table, not the stored map */
  fromDefault: boolean
}
const lookup = <T>(m: Record<string, T>, name: string): T | undefined => { const k = Object.keys(m).find((x) => key(x) === key(name)); return k === undefined ? undefined : m[k] }

/** Every department the page lists: built-in table, stored names, and names only found on people. A to Z. */
export function rowsFor(cfg: DeptConfig, employees: ReadonlyArray<{ department?: unknown; status?: unknown }>): DeptRow[] {
  const builtIn = DEPARTMENTS.map((d) => d.label)
  const fromPeople = employees.filter(isActiveEmployee).map((e) => String(e.department ?? ''))
  return mergeDepts(builtIn, cfg.names, Object.keys(cfg.shifts), fromPeople).map((name) => {
    const built = DEPARTMENTS.find((d) => key(d.label) === key(name))
    const st = lookup(cfg.shifts, name)
    const shift: ShiftChoice | '' = st ?? (built ? (built.template as TemplateKey) : '')
    return { name, shift, custom: st === 'custom' ? lookup(cfg.custom, name) : undefined, people: peopleIn(name, employees), builtIn: !!built, stored: cfg.names.some((x) => key(x) === key(name)), fromDefault: !st && !!built }
  })
}

export interface ShiftGroups {
  /** every department using each template, built-in or stored, A to Z */
  byTemplate: Record<TemplateKey, string[]>
  /** departments with their own times */
  custom: Array<{ name: string; start: string; end: string; lunchMinutes: number }>
  /** departments with no shift: people follow the Policy default */
  useDefault: string[]
}

/** The per-template view of the Policy area's Shift Timings: where each department really sits (a stored shift beats the built-in table, as matchDept does). People-only names are not listed (the "No shift assigned" card has them). */
export function shiftGroups(cfg: DeptConfig): ShiftGroups {
  const byTemplate = Object.fromEntries(TEMPLATE_ORDER.map((k) => [k, [] as string[]])) as unknown as Record<TemplateKey, string[]>
  const custom: ShiftGroups['custom'] = []
  const useDefault: string[] = []
  for (const r of rowsFor(cfg, [])) {
    if (r.shift === 'custom' && r.custom) custom.push({ name: r.name, ...r.custom })
    else if (r.shift && r.shift !== 'custom') byTemplate[r.shift].push(r.name)
    else useDefault.push(r.name)
  }
  return { byTemplate, custom, useDefault }
}
