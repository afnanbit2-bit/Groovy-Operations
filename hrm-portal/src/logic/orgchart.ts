// Org chart tree from `reportsTo`. NO hierarchy is invented: a person is on the chart only if they have a valid `reportsTo` (a
// person in the list) or someone reports to them. With no such link at all, `hasHierarchy` is false and the screen shows
// "Hierarchy not set up yet" (Ammar builds the master hierarchy with us later). Layout is d3-hierarchy `tree` (ISC), cards are HTML.
import { hierarchy, tree, type HierarchyNode } from 'd3-hierarchy'
import type { PublicPerson } from '@/data/types'

/** Deepest level followed (a top person is level 1). */
export const MAX_DEPTH = 8
export const NODE_W = 184
export const NODE_H = 60
const GAP_X = 24
const GAP_Y = 40

export interface OrgNode {
  person: PublicPerson
  x: number // left edge, px
  y: number // top edge, px
  depth: number
}
export interface OrgLink {
  from: string
  to: string
  x1: number
  y1: number
  x2: number
  y2: number
}
export interface OrgLayout {
  hasHierarchy: boolean
  nodes: OrgNode[]
  links: OrgLink[]
  width: number
  height: number
  /** Ids that had a `reportsTo` that points nowhere, or that closed a loop; they are left off the chart, not guessed. */
  skipped: string[]
}

interface Item {
  p: PublicPerson | null // null = the virtual root joining several top people
  kids: Item[]
}

/** The fields a reporting link needs. Anything with these four can be linked: a PublicPerson, an Employee doc, a hierarchy person. */
export type Linkable = Pick<PublicPerson, 'id' | 'empId' | 'username' | 'reportsTo'>
export interface ResolvedLinks<T extends Linkable> {
  byId: Map<string, T>
  parentOf: Map<string, string>
  /** `reportsTo` pointed nowhere (or at the person) and was dropped. */
  dangling: string[]
  /** Ids whose `reportsTo` closed a loop and was dropped. */
  looped: string[]
  /** Ids deeper than MAX_DEPTH levels (top = 1); their link is dropped, they are not followed. */
  tooDeep: string[]
  /** Any alias (id, empId, username, case-insensitive) to the one person's id, or undefined. */
  resolve: (r: string) => string | undefined
}

/** Resolve each person's single parent. Shared with logic/hierarchy.ts so the chart and the validation can never disagree. */
export function resolveParents<T extends Linkable>(people: readonly T[]): ResolvedLinks<T> {
  const byId = new Map<string, T>()
  for (const p of people) if (!byId.has(p.id)) byId.set(p.id, p)
  // A `reportsTo` may be an Employee doc id, a uid or a username; all resolve to the one person. On a clash an employee doc id always wins;
  // between two non-id aliases the lowest person id wins, so the list order never decides.
  const alias = new Map<string, string>()
  for (const p of byId.values()) alias.set(p.id, p.id)
  for (const p of [...byId.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))) {
    for (const a of [p.empId, p.username.toLowerCase()]) if (a && !alias.has(a)) alias.set(a, p.id)
  }
  const resolve = (r: string) => alias.get(r) ?? alias.get(r.toLowerCase())
  const dangling: string[] = []
  const looped: string[] = []
  const tooDeep: string[] = []

  // Resolve each parent once. A missing parent, a self-parent or a loop is dropped (and reported), never repaired.
  const parentOf = new Map<string, string>()
  for (const p of byId.values()) {
    const r = p.reportsTo
    if (!r) continue
    const par = resolve(r)
    if (!par || par === p.id) {
      dangling.push(p.id)
      continue
    }
    parentOf.set(p.id, par)
  }
  // Loops: every person has at most one parent, so each loop is found once. Drop exactly one link per loop: the loop member with the
  // lowest id (string compare), whatever the list order. People hanging below a loop are never cut; the cut member becomes the loop's top.
  const state = new Map<string, number>() // 1 = on the current walk, 2 = finished
  for (const start of byId.keys()) {
    if (state.has(start)) continue
    const walk: string[] = []
    let cur: string | undefined = start
    while (cur && !state.has(cur)) {
      state.set(cur, 1)
      walk.push(cur)
      cur = parentOf.get(cur)
    }
    if (cur && state.get(cur) === 1) {
      const loop = walk.slice(walk.indexOf(cur))
      looped.push(loop.reduce((m, id) => (id < m ? id : m)))
    }
    for (const id of walk) state.set(id, 2)
  }
  for (const id of looped) parentOf.delete(id)
  looped.sort()
  // Depth: the top of a chain is level 1. Anyone deeper than MAX_DEPTH is not followed: their link is dropped and they are reported.
  const depthOf = (id: string): number => {
    let d = 1
    for (let cur = parentOf.get(id); cur; cur = parentOf.get(cur)) d++
    return d
  }
  for (const id of [...parentOf.keys()]) {
    if (depthOf(id) > MAX_DEPTH) tooDeep.push(id)
  }
  for (const id of tooDeep) parentOf.delete(id)
  return { byId, parentOf, dangling, looped, tooDeep, resolve }
}

export function buildOrg(people: PublicPerson[]): OrgLayout {
  const empty: OrgLayout = { hasHierarchy: false, nodes: [], links: [], width: 0, height: 0, skipped: [] }
  const { byId, parentOf, dangling, looped, tooDeep } = resolveParents(people)
  const skipped = [...dangling, ...looped, ...tooDeep]
  if (!parentOf.size) return { ...empty, skipped }

  const items = new Map<string, Item>()
  const onChart = new Set<string>()
  for (const [c, par] of parentOf) {
    onChart.add(c)
    onChart.add(par)
  }
  for (const id of onChart) items.set(id, { p: byId.get(id)!, kids: [] })
  const roots: Item[] = []
  // Stable order: the order people came in.
  for (const id of byId.keys()) {
    if (!onChart.has(id)) continue
    const par = parentOf.get(id)
    if (par) items.get(par)!.kids.push(items.get(id)!)
    else roots.push(items.get(id)!)
  }
  const top: Item = roots.length === 1 ? roots[0] : { p: null, kids: roots }

  const h: HierarchyNode<Item> = hierarchy(top, (d) => d.kids)
  const layout = tree<Item>().nodeSize([NODE_W + GAP_X, NODE_H + GAP_Y]).separation((a, b) => (a.parent === b.parent ? 1 : 1.25))
  layout(h)
  const all = h.descendants().filter((n) => n.data.p)
  let minX = Infinity
  let maxX = -Infinity
  for (const n of all) {
    minX = Math.min(minX, n.x!)
    maxX = Math.max(maxX, n.x!)
  }
  const yOff = top.p ? 0 : 1 // the virtual root takes row 0; start the real top row at y = 0
  const nodes: OrgNode[] = all.map((n) => ({
    person: n.data.p!,
    x: n.x! - minX,
    y: (n.depth - yOff) * (NODE_H + GAP_Y),
    depth: n.depth - yOff,
  }))
  const pos = new Map(nodes.map((n) => [n.person.id, n]))
  const links: OrgLink[] = []
  for (const n of nodes) {
    const par = parentOf.get(n.person.id)
    const pn = par ? pos.get(par) : null
    if (pn) links.push({ from: pn.person.id, to: n.person.id, x1: pn.x + NODE_W / 2, y1: pn.y + NODE_H, x2: n.x + NODE_W / 2, y2: n.y })
  }
  return {
    hasHierarchy: true,
    nodes,
    links,
    width: maxX - minX + NODE_W,
    height: Math.max(...nodes.map((n) => n.y)) + NODE_H,
    skipped,
  }
}

/** Elbow path between a link's two ends, as in the mock (vertical, horizontal at mid-height, vertical). */
export function linkPath(l: OrgLink): string {
  const m = (l.y1 + l.y2) / 2
  return `M${l.x1} ${l.y1}V${m}H${l.x2}V${l.y2}`
}
