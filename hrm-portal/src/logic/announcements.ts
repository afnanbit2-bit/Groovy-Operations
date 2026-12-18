// Announcements (mock: portal-mock/screens-g.js). NEW collections `announcements` and `announcement_reads`; shapes and rules:
// rules/announcements.rules.txt (PROPOSED, not published). Pure logic: validation, audience, visibility, read tracking, auto items.
import { addDays, clean, isDay } from './leave'

export const TITLE_MAX = 120
export const BODY_MAX = 1000
export const GRADE_BANDS = [
  { name: 'Grades P1 and P2', lo: 1, hi: 2 },
  { name: 'Grade P3', lo: 3, hi: 3 },
  { name: 'Grades P4 and P5', lo: 4, hi: 5 },
] as const
export const WHO_POSTS = 'Who can post: the owners (Afnan and Ammar) and Mustafa, who is HR for now. Other managers can read and see who has read.'

export interface Announcement {
  _id?: string
  title: string
  body: string
  audience: string
  pinned: boolean
  important: boolean
  postedBy: string
  postedByName: string
  createdAt: number
  expiresOn: string
  expired: boolean
  rev: number
}
export interface AnnouncementRead {
  announcementId: string
  username: string
  readAt: number
}

export const readId = (announcementId: string, username: string) => `${announcementId}_${username}`

export function audienceOptions(departments: string[]): Array<{ value: string; label: string }> {
  return [{ value: 'Everyone', label: 'Everyone' }, ...departments.map((d) => ({ value: d, label: d + ' (department)' })), ...GRADE_BANDS.map((b) => ({ value: b.name, label: b.name + ' (grade band)' }))]
}
export function audienceKind(a: string, departments: string[]): string {
  if (a === 'Everyone') return 'Everyone'
  if (departments.includes(a)) return a + ' team'
  return a
}
/** Does this person belong to the audience? Posters see every notice (the screen decides); this is the worker's filter. */
export function inAudience(a: string, who: { department: string; grade: number | null }): boolean {
  if (a === 'Everyone') return true
  if (who.department && a === who.department) return true
  const band = GRADE_BANDS.find((b) => b.name === a)
  return !!band && who.grade != null && who.grade >= band.lo && who.grade <= band.hi
}

export interface PostInput {
  title?: unknown
  body?: unknown
  audience?: unknown
  expiresOn?: unknown
  pinned?: unknown
  important?: unknown
}
export function validatePost(i: PostInput, today: string, departments: string[]): { ok: true; value: Pick<Announcement, 'title' | 'body' | 'audience' | 'expiresOn' | 'pinned' | 'important'> } | { ok: false; error: string } {
  const title = clean(i.title)
  const body = typeof i.body === 'string' ? i.body.replace(/\r/g, '').trim() : ''
  if (!title) return { ok: false, error: 'Add a title first.' }
  if (title.length > TITLE_MAX) return { ok: false, error: `The title can be at most ${TITLE_MAX} characters.` }
  if (!body) return { ok: false, error: 'Add a message first.' }
  if (body.length > BODY_MAX) return { ok: false, error: `The message can be at most ${BODY_MAX} characters.` }
  const audience = typeof i.audience === 'string' ? i.audience : 'Everyone'
  const known = audience === 'Everyone' || departments.includes(audience) || GRADE_BANDS.some((b) => b.name === audience)
  if (!known) return { ok: false, error: 'Pick who the notice is for.' }
  if (!isDay(i.expiresOn) || i.expiresOn < today) return { ok: false, error: 'Pick an expiry date that is today or later.' }
  return { ok: true, value: { title, body, audience, expiresOn: i.expiresOn, pinned: i.pinned === true, important: i.important === true } }
}
export function buildPost(v: ReturnType<typeof validatePost> & { ok: true }, by: string, byName: string, at: number): Omit<Announcement, '_id'> {
  return { ...v.value, postedBy: by, postedByName: byName.slice(0, 60), createdAt: at, expired: false, rev: 1 }
}
export function applyEdit(prev: Announcement, v: ReturnType<typeof validatePost> & { ok: true }): Omit<Announcement, '_id'> {
  const d = { ...prev, ...v.value, expired: false, rev: prev.rev + 1 }
  delete (d as { _id?: string })._id
  return d
}
export const togglePin = (prev: Announcement): Omit<Announcement, '_id'> => strip({ ...prev, pinned: !prev.pinned, rev: prev.rev + 1 })
export const expireNow = (prev: Announcement): Omit<Announcement, '_id'> => strip({ ...prev, expired: true, rev: prev.rev + 1 })
export const repost = (prev: Announcement, today: string, days = 14): Omit<Announcement, '_id'> => strip({ ...prev, expired: false, expiresOn: addDays(today, days), rev: prev.rev + 1 })
function strip(a: Announcement): Omit<Announcement, '_id'> {
  const d = { ...a }
  delete (d as { _id?: string })._id
  return d
}

export const isExpired = (n: Pick<Announcement, 'expired' | 'expiresOn'>, today: string) => n.expired === true || n.expiresOn < today
/** What a viewer sees: posters see every notice, others only their own audience. Pinned first, then newest. */
export function visible(list: Announcement[], opts: { poster: boolean; who: { department: string; grade: number | null }; today: string; expired: boolean }): Announcement[] {
  return list
    .filter((n) => isExpired(n, opts.today) === opts.expired && (opts.poster || inAudience(n.audience, opts.who)))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt)
}

// ---- read tracking ----------------------------------------------------------------------------------------------------
/** The set of announcement ids this person has read, from their announcement_reads documents. */
export function readSet(reads: Array<{ announcementId: string }>): Set<string> {
  return new Set(reads.map((r) => r.announcementId))
}
/** Important, active, in my audience and not yet acknowledged: the banner on Home until "Got it". */
export function unreadImportant(list: Announcement[], read: Set<string>, who: { department: string; grade: number | null }, today: string): Announcement[] {
  return list.filter((n) => n.important && !isExpired(n, today) && inAudience(n.audience, who) && !!n._id && !read.has(n._id)).sort((a, b) => b.createdAt - a.createdAt)
}
export function buildRead(announcementId: string, username: string, at: number): AnnouncementRead {
  return { announcementId, username, readAt: at }
}
/** "n of total seen" for a poster: reads counted once per person. Total is null when head counts are not readable. */
export function seenCount(reads: AnnouncementRead[], announcementId: string): number {
  return new Set(reads.filter((r) => r.announcementId === announcementId).map((r) => r.username)).size
}
export function audienceSize(a: string, staff: Array<{ department: string; grade: number | null; active: boolean }>): number {
  const act = staff.filter((s) => s.active)
  if (a === 'Everyone') return act.length
  const band = GRADE_BANDS.find((b) => b.name === a)
  if (band) return act.filter((s) => s.grade != null && s.grade >= band.lo && s.grade <= band.hi).length
  return act.filter((s) => s.department === a).length
}

// ---- birthdays and anniversaries (auto items) -------------------------------------------------------------------------
export interface Occasion {
  name: string
  department: string
  iso: string
  years: number
}
const dayDiff = (iso: string, today: string) => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 864e5)
export function whenText(iso: string, today: string): string {
  const d = dayDiff(iso, today)
  return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : `In ${d} days`
}
/** The next work anniversary of each person (a joining date in a past year), soonest first. A person who joins this year has none yet. */
export function anniversaries(people: Array<{ name: string; department: string; joinDate: string; active?: boolean }>, today: string, limit = 5): Occasion[] {
  const y = +today.slice(0, 4)
  const out: Occasion[] = []
  for (const p of people) {
    if (p.active === false || !isDay(p.joinDate)) continue
    let d = `${y}-${p.joinDate.slice(5)}`
    if (!isDay(d)) d = `${y}-${p.joinDate.slice(5, 7)}-28` // 29 Feb joiner in a common year: 28 Feb, never a made-up date
    if (d < today) d = `${y + 1}-${p.joinDate.slice(5)}`
    if (!isDay(d)) d = `${y + 1}-${p.joinDate.slice(5, 7)}-28`
    const years = +d.slice(0, 4) - +p.joinDate.slice(0, 4)
    if (years > 0) out.push({ name: p.name, department: p.department, iso: d, years })
  }
  return out.sort((a, b) => (a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : 0)).slice(0, limit)
}
/** Birthdays need a birth date, which no staff record holds today (verified: no dob/birth field in js/ or the rules), so this takes whatever is passed. */
export function birthdays(people: Array<{ name: string; department: string; birthDate?: string }>, today: string, limit = 6): Occasion[] {
  const y = +today.slice(0, 4)
  const out: Occasion[] = []
  for (const p of people) {
    if (!isDay(p.birthDate)) continue
    let d = `${y}-${p.birthDate.slice(5)}`
    if (!isDay(d)) d = `${y}-${p.birthDate.slice(5, 7)}-28`
    if (d < today) d = `${y + 1}-${p.birthDate.slice(5)}`
    if (!isDay(d)) d = `${y + 1}-${p.birthDate.slice(5, 7)}-28`
    out.push({ name: p.name, department: p.department, iso: d, years: 0 })
  }
  return out.sort((a, b) => (a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : 0)).slice(0, limit)
}
