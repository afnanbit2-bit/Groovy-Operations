import { createMemoryHub } from '@/logic/hub-data.js'
import { CONV, GROUPS, HERE, REPLIES } from './data'

// Phase 0's made-up conversation, put into the same in-memory "server" the tests use (createMemoryHub), so the screen has ONE code path for sample and
// live data. Only used when no real backend is handed in (the real site, until the owners switch hub-db on). Names and messages are invented.
const DAY = 86400000
const mins = (t: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t); return m ? Number(m[1]) * 60 + Number(m[2]) : 0 }

export function makeDemo(me: string) {
  const hub = createMemoryHub()
  const d0 = new Date(); d0.setHours(0, 0, 0, 0)
  // the sample day ends at 15:22; when it is earlier than that now, move the whole sample back so a message sent now is always the newest
  const lastMin = Math.max(...Object.values(CONV).flat().map((m) => (m.day ? 0 : mins(m.t))))
  const base = d0.getTime() + Math.min(0, Date.now() - (d0.getTime() + lastMin * 60000) - 5 * 60000)
  const idMs: Record<string, number> = {}
  GROUPS.forEach((g) => {
    hub.addGroup(g.id, g.n, g.m)
    let offset = 0; let n = 0
    const docs: { id: string; author: string; text: string; replyTo: string | null; createdAtMs: number; reactions: Record<string, string>; fwd: string | null; demo: Record<string, unknown> }[] = []
    for (const m of CONV[g.id]) {
      if (m.day) { offset = m.day === 'Yesterday' ? -1 : 0; continue }   // a day row sets the day of the messages under it
      const ms = base + offset * DAY + mins(m.t) * 60000 + (n++) * 1000
      idMs[m.id] = ms
      const reactions: Record<string, string> = {}
      ;(m.r ?? []).forEach(([e, who]) => who.forEach((u) => { reactions[u] = e }))
      const demo: Record<string, unknown> = {}
      for (const k of ['voice', 'ph', 'file', 'order', 'card', 'sys', 'agent'] as const) if (m[k] !== undefined) demo[k] = m[k]
      docs.push({ id: m.id, author: m.a, text: m.x ?? '', replyTo: m.q ?? null, createdAtMs: ms, reactions, fwd: m.fwd ?? null, demo })
    }
    hub.seed(g.id, docs)
    const last = docs[docs.length - 1]
    hub.setMarker(g.id, me, g.lastRead ? idMs[g.lastRead] : last ? last.createdAtMs : 0)
  })
  hub.allAccess(me)   // the sample owner sees all four groups
  return { hub, backend: hub.backendFor(me), here: HERE, replies: REPLIES, clock: () => Date.now() }
}
