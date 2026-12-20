// The bell: hrm_notifications addressed to the signed-in person. A port of js/hrm.js _myHRMNotifs (:4271) and hrmDismissNotif (:4281).
// A notification is for a person when forUser is their login name, or its forRole covers their role. Unread = their name is not in readBy.
// Rules (firestore.rules:1681): any signed-in user reads and updates; the portal lists only what is addressed to the person and, when
// dismissing, writes ONLY `readBy` with their own name added.

export interface Notice {
  _id?: string
  type: string
  title: string
  message: string
  forUser: string
  forRole: string
  relatedTo: string
  createdAt: number
  readBy: string[]
  priority: string
  actionRequired: boolean
  actionUrl: string
}

/** The forRole values that reach a role (the original compares session.role; owner/manager here are the portal roles). */
export function rolesFor(role: 'owner' | 'manager' | 'worker'): string[] {
  const base = ['all', role]
  if (role === 'owner' || role === 'manager') base.push('owner_manager')
  return base
}
/** _myHRMNotifs, applied to a list already narrowed by the two queries. */
export function mine(rows: Notice[], username: string, role: 'owner' | 'manager' | 'worker'): Notice[] {
  const roles = rolesFor(role)
  return rows.filter((n) => {
    if ((n.readBy || []).includes(username)) return false
    if (n.forUser && n.forUser === username) return true
    return !!n.forRole && roles.includes(n.forRole)
  })
}
export function merge(a: Notice[], b: Notice[]): Notice[] {
  const m = new Map<string, Notice>()
  for (const n of [...a, ...b]) m.set(n._id || `${n.createdAt}${n.title}`, n)
  return [...m.values()].sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0))
}
export function withReader(readBy: string[] | undefined, username: string): string[] {
  const r = Array.isArray(readBy) ? readBy.slice() : []
  if (!r.includes(username)) r.push(username)
  return r
}
export function timeAgo(ts: number, now = Date.now()): string {
  if (!ts) return ''
  const d = now - ts
  if (d < 60000) return 'just now'
  if (d < 3600000) return Math.floor(d / 60000) + 'm ago'
  if (d < 86400000) return Math.floor(d / 3600000) + 'h ago'
  return Math.floor(d / 86400000) + 'd ago'
}
/** actionUrl in the main app is a page id of GRVY Ops (e.g. 'hrm-leave'); the portal maps the ones it has built, else it links nowhere. */
const URL_MAP: Record<string, string> = { 'hrm-leave': '/leave', 'hrm-advances': '/advances', 'hrm-payslips': '/payslips' }
/** Pages a worker may open (nav `worker: true`); the worker's own leave screen replaces the managers' Leave. */
const WORKER_PAGES = new Set(['/leave-self', '/advances', '/payslips'])
/** Where a notice's link goes for this role: managers and owners open the page itself; a worker gets their own screen where there is one (hrm-leave -> /leave-self) and Home for a page they cannot open. Null = the portal has no such page. */
export function portalRoute(actionUrl: string, role: string = 'owner'): string | null {
  const to = URL_MAP[actionUrl]
  if (!to) return null
  if (role !== 'worker') return to
  if (to === '/leave') return '/leave-self'
  return WORKER_PAGES.has(to) ? to : '/home'
}
export const PRIORITY_THEME: Record<string, string> = { high: 'hi', normal: 'md', low: 'lo' }
