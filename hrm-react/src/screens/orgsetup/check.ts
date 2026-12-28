// Stand-in problem checks for the org-chart setup screen (the real ones are logic/hierarchy.ts buildHierarchy on branch claude/project-thread-psrj35, not on this branch).
// Same four findings the mockup shows: a reports-to line that matches nobody, a loop, a chain deeper than 8, a lead who is outside the department. Pure, no store.
export const MAX_DEPTH = 8
export type IssueCode = 'dangling' | 'cycle' | 'too-deep' | 'lead-outside-department' | 'lead-missing'
export interface Issue { code: IssueCode; id: string; text: string }
export interface P { id: string; name: string; department: string }

export function checkTree(people: P[], rt: Record<string, string>, leads: Record<string, string>): Issue[] {
  const byId = new Map(people.map((p) => [p.id, p]))
  const out: Issue[] = []
  const name = (id: string) => byId.get(id)?.name ?? id
  for (const p of people) {
    const par = rt[p.id] || ''
    if (!par) continue
    if (!byId.has(par) || par === p.id) { out.push({ code: 'dangling', id: p.id, text: `${p.name} reports to somebody who is not in the chart.` }); continue }
    const seen = new Set([p.id])
    let cur: string | undefined = par, depth = 1, loop = false
    while (cur) {
      if (seen.has(cur)) { loop = true; break }
      seen.add(cur); depth++
      cur = rt[cur] && byId.has(rt[cur]) ? rt[cur] : undefined
    }
    if (loop) out.push({ code: 'cycle', id: p.id, text: `${p.name} is in a reporting loop.` })
    else if (depth > MAX_DEPTH) out.push({ code: 'too-deep', id: p.id, text: `${p.name} is ${depth} levels down. The chart draws at most ${MAX_DEPTH}.` })
  }
  for (const [dept, id] of Object.entries(leads)) {
    if (!id) continue
    const p = byId.get(id)
    if (!p) out.push({ code: 'lead-missing', id, text: `The lead of ${dept} matches nobody active.` })
    else if (p.department !== dept) out.push({ code: 'lead-outside-department', id, text: `${p.name} leads ${dept} but works in ${p.department || 'no department'}.` })
  }
  return out
}
