// hrm_public/org: ONE small document. `leads` {department name: employee id} and `seats` [{id, title, department, reportsTo, office, state}] are the edited source (ids and titles only);
// `nodes` is derived from the employees by logic/hierarchy.ts buildOrgCopy (whitelisted keys, no pay or personal data). Pure functions: the store (stores/org.ts) does the reading and writing.
// Every part is optional on read, so a missing or old document is just an empty tree.
import { buildOrgCopy, OFFICES, SEAT_STATES, type HierEmployee, type Leads, type OrgCopyNode, type Seat } from './hierarchy'
import { isActiveEmployee } from './active'

export const ORG_DOC_ID = 'org'
/** What is stored. `updatedAt` and `updatedBy` are stamped on every write. */
export interface OrgDoc {
  leads: Leads
  seats: Seat[]
  nodes: OrgCopyNode[]
  updatedAt?: number
  updatedBy?: string
}
/** The part people edit; the writer always carries the live values of both, so one edit never drops the other. */
export interface OrgSource {
  leads: Leads
  seats: Seat[]
}
export type Change = { next: OrgSource } | { error: string }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (x: unknown): string => (typeof x === 'string' ? x : '')

export function cleanLeads(raw: unknown): Leads {
  const out: Leads = {}
  if (isObj(raw)) for (const [k, v] of Object.entries(raw)) if (k.trim() && typeof v === 'string' && v.trim()) out[k] = v
  return out
}
/** Keeps every seat that has an id, as stored (a seat with an unknown state is kept: the tree flags it, the writer never drops it). */
export function cleanSeats(raw: unknown): Seat[] {
  const out: Seat[] = []
  if (Array.isArray(raw)) for (const s of raw) if (isObj(s) && str(s.id).trim()) out.push({ id: str(s.id), title: str(s.title), department: str(s.department), reportsTo: str(s.reportsTo), office: str(s.office), state: s.state as Seat['state'] })
  return out
}
function cleanNodes(raw: unknown): OrgCopyNode[] {
  const out: OrgCopyNode[] = []
  if (Array.isArray(raw)) for (const n of raw) if (isObj(n) && str(n.id)) out.push({ id: str(n.id), name: str(n.name), title: str(n.title), department: str(n.department), reportsTo: str(n.reportsTo), office: str(n.office), lead: n.lead === true })
  return out
}
export function orgDocOf(raw: unknown): OrgDoc {
  const r = isObj(raw) ? raw : {}
  return { leads: cleanLeads(r.leads), seats: cleanSeats(r.seats), nodes: cleanNodes(r.nodes) }
}

/** Employee rows as the stores hold them (`_id`) or as documents (`id`), to what the tree reads. */
export const toHierRows = (rows: ReadonlyArray<Record<string, unknown>>): HierEmployee[] => rows.map((e) => ({ ...(e as unknown as HierEmployee), id: str(e._id) || str(e.id) }))

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
/** Order-independent text of what a worker would see: used to decide whether a write is needed at all. */
export function orgKey(d: { leads: Leads; seats: Seat[]; nodes: OrgCopyNode[] }): string {
  return JSON.stringify({ leads: Object.entries(d.leads).sort(([a], [b]) => (a < b ? -1 : 1)), seats: d.seats, nodes: [...d.nodes].sort(byId) })
}

/**
 * The document to write, or null when nothing a reader sees would change (idempotent: the same people and the same source write nothing).
 * `live` is what is stored now; `next` is the source after the edit (the live source for a plain resync).
 */
export function planOrgWrite(employees: readonly HierEmployee[], live: OrgDoc, next: OrgSource, by: string, now: number): OrgDoc | null {
  const nodes = buildOrgCopy(employees, next.leads, next.seats).sort(byId)
  if (orgKey(live) === orgKey({ ...next, nodes })) return null
  return { leads: next.leads, seats: next.seats, nodes, updatedAt: now, updatedBy: by }
}

const activeIds = (emps: readonly HierEmployee[]): Set<string> => new Set(emps.filter((e) => e && e.id && isActiveEmployee(e)).map((e) => e.id))

/** Set (or clear, with null) the lead of a department. The lead must be an active person; the department name stays a plain string. */
export function withLead(live: OrgSource, department: string, employeeId: string | null, emps: readonly HierEmployee[]): Change {
  const dept = department.trim()
  if (!dept) return { error: 'Choose a department.' }
  const leads = { ...live.leads }
  if (employeeId === null || employeeId === '') {
    delete leads[dept]
  } else {
    if (!activeIds(emps).has(employeeId)) return { error: 'The lead must be an active person.' }
    leads[dept] = employeeId
  }
  return { next: { leads, seats: live.seats } }
}
/** Add a seat, or replace the seat with the same id. */
export function withSeat(live: OrgSource, seat: Seat, emps: readonly HierEmployee[]): Change {
  const id = str(seat?.id).trim()
  if (!id) return { error: 'A seat needs an id.' }
  if (!str(seat.title).trim()) return { error: 'A seat needs a title.' }
  if (!(SEAT_STATES as readonly string[]).includes(seat.state)) return { error: 'A seat is vacant, undecided or a partner.' }
  if (str(seat.office) !== '' && !(OFFICES as readonly string[]).includes(str(seat.office))) return { error: 'The office is 1, 2 or 3.' }
  const people = activeIds(emps)
  if (people.has(id)) return { error: 'That id belongs to a person, not a seat.' }
  if (str(seat.reportsTo) !== '' && !people.has(str(seat.reportsTo))) return { error: 'A seat reports to an active person.' }
  const clean: Seat = { id, title: str(seat.title).trim(), department: str(seat.department).trim(), reportsTo: str(seat.reportsTo), office: str(seat.office), state: seat.state }
  const at = live.seats.findIndex((s) => s.id === id)
  const seats = at < 0 ? [...live.seats, clean] : live.seats.map((s, i) => (i === at ? clean : s))
  return { next: { leads: live.leads, seats } }
}
export function withoutSeat(live: OrgSource, id: string): Change {
  return { next: { leads: live.leads, seats: live.seats.filter((s) => s.id !== id) } }
}
