// Company hierarchy as data: ONE reporting line per person (`reportsTo`), a lead per department (settings/hrm_departments.leads), and a seats list for
// vacant seats, undecided people and outside partners. Pure functions, no Firestore, no screens. Every new field is optional: an employee with none of them
// is just a person with no line yet, and an old document keeps working. The parent links are resolved by logic/orgchart.ts (id, uid or username), so the chart,
// the validation and the scope can never disagree. Nothing is stored for scope: it is derived from the tree every time.
import { resolveParents, type Linkable } from './orgchart'
import { isActiveEmployee } from './active'
import { normaliseDept } from './departments'

export const OFFICES = ['1', '2', '3'] as const
export type Office = (typeof OFFICES)[number]
export const SEAT_STATES = ['vacant', 'undecided', 'partner'] as const
export type SeatState = (typeof SEAT_STATES)[number]

/** What the tree reads from an employee document. Extra fields (pay, grade, CNIC, phone) may be present and are never copied. */
export interface HierEmployee {
  id: string
  name?: string
  username?: string
  designation?: string
  department?: string
  reportsTo?: string
  office?: string
  status?: string
  active?: boolean
}
/** One vacant seat, undecided person or outside partner. Partners never get logins. */
export interface Seat {
  id: string
  title: string
  department: string
  reportsTo: string
  office: string
  state: SeatState
}
/** settings/hrm_departments.leads: department name (plain string) to the lead's employee id. */
export type Leads = Record<string, string>

export type IssueCode =
  | 'dangling-reports-to' // reportsTo points at nobody (or at the person themself)
  | 'cycle' // reportsTo closed a loop; that one link is ignored
  | 'lead-unknown-person' // a department lead id matches nobody active
  | 'lead-outside-department' // allowed, flagged: the lead works in another department
  | 'partner-has-login' // a partner seat whose id is also an employee with a login
  | 'seat-filled' // a seat id is also an employee: the person wins, the seat is not drawn
  | 'duplicate-seat-id'
  | 'bad-seat-state'
  | 'bad-office'
export interface Issue {
  code: IssueCode
  id: string
  detail: string
}

export interface HierNode {
  id: string
  kind: 'person' | 'seat'
  /** Seats only. */
  state?: SeatState
  name: string
  title: string
  department: string
  office: Office | ''
  /** Parent node id, or null for a top node. */
  parentId: string | null
  children: string[]
  /** True when this person is the registered lead of their own department. */
  lead: boolean
}
export interface Hierarchy {
  nodes: HierNode[]
  byId: Map<string, HierNode>
  roots: string[]
  /** Cleaned person-to-person links (loops and dangling links removed), by node id. Seats are not in it. */
  parentOf: Map<string, string>
  issues: Issue[]
}

const deptKey = (s: unknown): string => normaliseDept(String(s ?? '')).toLowerCase()
const str = (x: unknown): string => (typeof x === 'string' ? x : '')
const asOffice = (x: unknown): Office | '' => (OFFICES as readonly string[]).includes(str(x)) ? (str(x) as Office) : ''

interface Person extends Linkable {
  e: HierEmployee
}
const personOf = (e: HierEmployee): Person => ({ id: e.id, empId: e.id, username: str(e.username), reportsTo: str(e.reportsTo), e })

/** Active people only; a blank status counts as active (logic/active.ts). */
const activeOnly = (employees: readonly HierEmployee[]): HierEmployee[] => employees.filter((e) => !!e && typeof e.id === 'string' && e.id !== '' && isActiveEmployee(e))

export function buildHierarchy(employees: readonly HierEmployee[], leads: Leads = {}, seats: readonly Seat[] = []): Hierarchy {
  const issues: Issue[] = []
  const people = activeOnly(employees).map(personOf)
  const { byId: pById, parentOf, dangling, looped, resolve } = resolveParents(people)
  for (const id of dangling) issues.push({ code: 'dangling-reports-to', id, detail: `reportsTo "${pById.get(id)!.reportsTo}" matches nobody active` })
  for (const id of looped) issues.push({ code: 'cycle', id, detail: 'reportsTo closes a loop; this link is ignored' })

  const nodes: HierNode[] = []
  const byId = new Map<string, HierNode>()
  const leadOfDept = new Map<string, string>() // department key to lead person id
  for (const [dept, ref] of Object.entries(leads || {})) {
    const id = typeof ref === 'string' ? resolve(ref) : undefined
    if (!id) {
      issues.push({ code: 'lead-unknown-person', id: String(ref ?? ''), detail: `lead of "${dept}" matches nobody active` })
      continue
    }
    leadOfDept.set(deptKey(dept), id)
    if (deptKey(pById.get(id)!.e.department) !== deptKey(dept)) {
      issues.push({ code: 'lead-outside-department', id, detail: `lead of "${dept}" works in "${normaliseDept(str(pById.get(id)!.e.department))}"` })
    }
  }

  for (const p of pById.values()) {
    const office = asOffice(p.e.office)
    if (str(p.e.office) !== '' && !office) issues.push({ code: 'bad-office', id: p.id, detail: `office "${str(p.e.office)}" is not 1, 2 or 3` })
    const node: HierNode = {
      id: p.id,
      kind: 'person',
      name: str(p.e.name),
      title: str(p.e.designation),
      department: normaliseDept(str(p.e.department)),
      office,
      parentId: parentOf.get(p.id) ?? null,
      children: [],
      lead: leadOfDept.get(deptKey(p.e.department)) === p.id,
    }
    nodes.push(node)
    byId.set(p.id, node)
  }

  const seen = new Set<string>()
  for (const s of seats || []) {
    if (!s || typeof s.id !== 'string' || s.id === '') continue
    if (seen.has(s.id)) {
      issues.push({ code: 'duplicate-seat-id', id: s.id, detail: 'a second seat with this id is ignored' })
      continue
    }
    seen.add(s.id)
    if (!(SEAT_STATES as readonly string[]).includes(s.state)) {
      issues.push({ code: 'bad-seat-state', id: s.id, detail: `state "${String(s.state)}" is not vacant, undecided or partner` })
      continue
    }
    const filled = pById.get(s.id)
    if (filled) {
      // Filling a seat is a data change only: add the person with the seat's id (or any id) and remove the seat. If the seat is still listed, the person wins.
      issues.push({ code: s.state === 'partner' && str(filled.e.username) ? 'partner-has-login' : 'seat-filled', id: s.id, detail: s.state === 'partner' ? 'a partner has an employee record' + (str(filled.e.username) ? ' with a login' : '') : 'the seat is also an employee; the person is drawn, the seat is not' })
      continue
    }
    const office = asOffice(s.office)
    if (str(s.office) !== '' && !office) issues.push({ code: 'bad-office', id: s.id, detail: `office "${str(s.office)}" is not 1, 2 or 3` })
    const par = s.reportsTo ? resolve(s.reportsTo) : undefined
    if (s.reportsTo && !par) issues.push({ code: 'dangling-reports-to', id: s.id, detail: `reportsTo "${s.reportsTo}" matches nobody active` })
    const node: HierNode = { id: s.id, kind: 'seat', state: s.state, name: '', title: str(s.title), department: normaliseDept(str(s.department)), office, parentId: par ?? null, children: [], lead: false }
    nodes.push(node)
    byId.set(s.id, node)
  }
  // A person who is also an employee id under a different seat id cannot clash; a seat id that matches an employee alias (username) is not checked: ids are doc ids.

  const roots: string[] = []
  for (const n of nodes) {
    if (n.parentId && byId.has(n.parentId)) byId.get(n.parentId)!.children.push(n.id)
    else roots.push(n.id)
  }
  return { nodes, byId, roots, parentOf, issues }
}

/** Every id below `id` through reportsTo, cycle-safe (the cleaned links have no loops, and a visited set guards anyway). Does not include `id`. */
export function descendantsOf(id: string, parentOf: ReadonlyMap<string, string>): string[] {
  const kids = new Map<string, string[]>()
  for (const [c, p] of parentOf) kids.set(p, [...(kids.get(p) ?? []), c])
  const out: string[] = []
  const seen = new Set<string>([id])
  const stack = [...(kids.get(id) ?? [])]
  while (stack.length) {
    const cur = stack.pop()!
    if (seen.has(cur)) continue
    seen.add(cur)
    out.push(cur)
    stack.push(...(kids.get(cur) ?? []))
  }
  return out
}

export type ScopeKind = 'self' | 'branch' | 'all'
export interface Scope {
  kind: ScopeKind
  /** The people this scope covers: the viewer, everyone below them, or everyone. Employee ids. */
  ids: ReadonlySet<string>
}
export interface Viewer {
  role: 'owner' | 'manager' | 'worker'
  /** Employee doc id, uid or username, as orgchart.ts resolves it. */
  key: string
}

/**
 * Derived, never stored. Owners see all. Anyone with people below them sees their branch (themself and everyone below, through reportsTo). Everyone else sees themself.
 * Who has people below is a fact of the data, not a role, so a vacant lead seat or a new hire changes scope with no code change.
 */
export function deriveScope(viewer: Viewer, employees: readonly HierEmployee[]): Scope {
  const people = activeOnly(employees).map(personOf)
  const { byId, parentOf, resolve } = resolveParents(people)
  if (viewer.role === 'owner') return { kind: 'all', ids: new Set(byId.keys()) }
  const me = resolve(viewer.key)
  if (!me) return { kind: 'self', ids: new Set(viewer.key ? [viewer.key] : []) }
  const below = descendantsOf(me, parentOf)
  return below.length ? { kind: 'branch', ids: new Set([me, ...below]) } : { kind: 'self', ids: new Set([me]) }
}
export const scopeIncludes = (s: Scope, id: string): boolean => s.ids.has(id)

/** What a worker may read about the tree. No pay, grade, CNIC, phone, username or status: only these keys are ever copied. */
export interface OrgCopyNode {
  id: string
  name: string
  title: string
  department: string
  /** Parent node id, or '' for a top node. */
  reportsTo: string
  office: string
  lead: boolean
}
export interface OrgCopy {
  nodes: OrgCopyNode[]
  leads: Leads
  seats: Seat[]
  updatedAt: number
  updatedBy: string
}

/** The one small document planned at hrm_public/org (owner write only). Built only from whitelisted fields, so a new field on an employee can never leak into it. */
export function buildOrgCopy(employees: readonly HierEmployee[], leads: Leads, seats: readonly Seat[], by: string, now: number): OrgCopy {
  const h = buildHierarchy(employees, leads, seats)
  const drawnSeatIds = new Set(h.nodes.filter((n) => n.kind === 'seat').map((n) => n.id))
  const idFor = new Map(h.nodes.map((n) => [n.id, n.id]))
  const nodes: OrgCopyNode[] = h.nodes
    .filter((n) => n.kind === 'person')
    .map((n) => ({ id: n.id, name: n.name, title: n.title, department: n.department, reportsTo: n.parentId ? (idFor.get(n.parentId) ?? '') : '', office: n.office, lead: n.lead }))
  const leadsOut: Leads = {}
  const resolvable = new Set(nodes.map((n) => n.id))
  for (const [dept, id] of Object.entries(leads || {})) if (typeof id === 'string' && resolvable.has(id)) leadsOut[dept] = id
  const seatsOut: Seat[] = (seats || [])
    .filter((s) => drawnSeatIds.has(s.id))
    .map((s) => ({ id: s.id, title: str(s.title), department: normaliseDept(str(s.department)), reportsTo: str(s.reportsTo), office: str(s.office), state: s.state }))
  return { nodes, leads: leadsOut, seats: seatsOut, updatedAt: now, updatedBy: by }
}
