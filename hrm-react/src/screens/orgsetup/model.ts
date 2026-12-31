// Org-chart setup: the pure part. Problem checks are the portal's own buildHierarchy (logic/hierarchy.ts), nothing is re-implemented here; this file only turns its issues into the
// sentences the screen shows and works out which store actions a Save must call. The writes themselves are the stores' (stores/org.ts setLead/upsertSeat/removeSeat, stores/employees.ts setReportsTo).
import { buildHierarchy, type HierEmployee, type Issue, type Leads, type Seat } from '@hrm/logic/hierarchy'

export interface Person { id: string; name: string; title: string; department: string; username: string; reportsTo: string }
export interface Draft { leads: Leads; seats: Seat[]; rt: Record<string, string> }
export interface Line { code: Issue['code']; id: string; text: string; blocks: boolean }

export const asEmployees = (people: Person[], rt: Record<string, string>): HierEmployee[] =>
  people.map((p) => ({ id: p.id, name: p.name, username: p.username, designation: p.title, department: p.department, reportsTo: rt[p.id] || '', status: 'active' }))

/** buildHierarchy's issues with the words the mockup uses. Loops and too-deep chains block saving, the rest are allowed and flagged. */
export function problems(people: Person[], d: Draft): Line[] {
  const name = (id: string) => people.find((p) => p.id === id)?.name ?? id
  const seat = (id: string) => d.seats.find((s) => s.id === id)?.title ?? id
  return buildHierarchy(asEmployees(people, d.rt), d.leads, d.seats).issues.map((i) => {
    const m = /lead of "(.*?)"(?: works in "(.*)")?/.exec(i.detail)
    const who = people.some((p) => p.id === i.id) ? name(i.id) : seat(i.id)
    const text =
      i.code === 'dangling-reports-to' ? `${who} reports to somebody who is not in the chart.`
      : i.code === 'cycle' ? `${who} is in a reporting loop.`
      : i.code === 'too-deep' ? `${who} is more than 8 levels down. The chart draws at most 8.`
      : i.code === 'lead-unknown-person' ? `The lead of ${m?.[1] ?? 'a department'} matches nobody active.`
      : i.code === 'lead-outside-department' ? `${who} leads ${m?.[1] ?? 'a department'} but works in ${m?.[2] || 'no department'}.`
      : `${who}: ${i.detail}.`
    return { code: i.code, id: i.id, text, blocks: i.code === 'cycle' || i.code === 'too-deep' }
  })
}

export type Step =
  | { kind: 'reportsTo'; id: string; to: string | null }
  | { kind: 'lead'; dept: string; id: string | null }
  | { kind: 'seat'; seat: Seat }
  | { kind: 'removeSeat'; id: string }

/** What Save must call, as store arguments, changed items only. Reporting lines first so the worker copy is rebuilt from the final lines; then leads, then seats. */
export function steps(base: Draft, d: Draft, ids: string[]): Step[] {
  const out: Step[] = []
  for (const id of ids) if ((base.rt[id] || '') !== (d.rt[id] || '')) out.push({ kind: 'reportsTo', id, to: d.rt[id] || null })
  for (const dept of new Set([...Object.keys(base.leads), ...Object.keys(d.leads)])) if ((base.leads[dept] || '') !== (d.leads[dept] || '')) out.push({ kind: 'lead', dept, id: d.leads[dept] || null })
  for (const s of d.seats) if (JSON.stringify(base.seats.find((b) => b.id === s.id)) !== JSON.stringify(s)) out.push({ kind: 'seat', seat: s })
  for (const b of base.seats) if (!d.seats.some((s) => s.id === b.id)) out.push({ kind: 'removeSeat', id: b.id })
  return out
}

/** Fold one saved step into the baseline, so a partly failed save keeps only the failed steps as changes. */
export function applyStep(base: Draft, s: Step): Draft {
  if (s.kind === 'reportsTo') return { ...base, rt: { ...base.rt, [s.id]: s.to || '' } }
  if (s.kind === 'lead') { const leads = { ...base.leads }; if (s.id) leads[s.dept] = s.id; else delete leads[s.dept]; return { ...base, leads } }
  if (s.kind === 'seat') return { ...base, seats: base.seats.some((x) => x.id === s.seat.id) ? base.seats.map((x) => (x.id === s.seat.id ? s.seat : x)) : [...base.seats, s.seat] }
  return { ...base, seats: base.seats.filter((x) => x.id !== s.id) }
}
