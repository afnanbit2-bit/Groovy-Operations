// Announcements: the feed (every person), posting (owner and manager), "Got it" read tracking. Only when the `announcements` flag is on
// (rules: rules/announcements.rules.txt, PROPOSED). A worker writes exactly one thing: their OWN announcement_reads/{id}_{login} document.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { storedRow } from '@/data/registry'
import { useSession } from '@/auth/session'
import { useMeStore } from './me'
import { useActor, usePending, optimistic } from './p6'
import type { EmployeeRecord } from '@/data/types'
import * as N from '@/logic/announcements'
import { todayKarachi } from '@/logic/leave'
import type { Done } from './leave'
import { isActiveEmployee } from '@/logic/active'
import { mergeDepts } from '@/logic/departments'
import { useDepartmentsStore } from './departments'
import { useBirthdaysStore } from './birthdays'
import { upcoming } from '@/logic/birthdays'

const fail = (message: string): Done => ({ ok: false, message })

export const useAnnouncementsStore = defineStore('announcements', () => {
  const store = useStore()
  const deptStore = useDepartmentsStore()
  const bday = useBirthdaysStore()
  const session = useSession()
  const me = useMeStore()
  const list = ref<N.Announcement[]>([])
  const reads = ref<N.AnnouncementRead[]>([])
  const staff = ref<Array<{ department: string; grade: number | null; active: boolean }>>([])
  const roster = ref<Array<{ name: string; department: string; joinDate: string; active: boolean }>>([])
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const today = ref(todayKarachi())
  const actor = useActor()
  /** Staff view: every notice, and the seen counts. */
  const poster = computed(() => session.role.value !== 'worker')
  /** Ammar, 18 Dec 2026: only the owners and Mustafa post, edit, pin, expire and repost (rules: anPoster()). Arfat, a manager, reads only. */
  const canPost = computed(() => actor.isOm.value && !actor.session.isQa.value)
  const username = computed(() => session.username.value || '')
  const who = computed(() => ({ department: me.employee?.department || me.profile?.department || '', grade: me.grade }))
  const readIds = computed(() => N.readSet(reads.value))

  async function load() {
    status.value = 'loading'
    today.value = todayKarachi()
    try {
      await me.load()
      list.value = (await store.value.list<Record<string, unknown>>('Announcement')).map((r) => storedRow<N.Announcement>('Announcement', r))
      // a worker reads their own marks (by login name); a poster reads everyone's (seen counts)
      reads.value = (await store.value.list<Record<string, unknown>>('Announcement Read')).map((r) => storedRow<N.AnnouncementRead>('Announcement Read', r))
      if (poster.value) {
        void deptStore.load()
        void bday.load().then(() => bday.backfill()) // staff read the shared copy; an owner also brings it up to date
        const sd = await store.value.list<{ department?: string; grade?: string; active?: boolean }>('Staff Directory').catch(() => [])
        // join dates come from the employee list, which only owners and managers can read (a worker gets no anniversaries card)
        const emps = await store.value.list<EmployeeRecord>('Employee').catch(() => [])
        roster.value = emps.map((e) => ({ name: e.employee_name, department: e.department || '', joinDate: e.date_of_joining || '', active: isActiveEmployee(e) }))
        staff.value = sd.map((s) => ({ department: s.department || '', grade: s.grade ? Number(String(s.grade).replace(/\D/g, '')) || null : null, active: isActiveEmployee(s) }))
      }
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
  }

  /** Auto items. Anniversaries from joining dates (owner and manager only). Birthdays from the shared birthdays copy (day and month only), the next six. */
  const anniversaries = computed(() => N.anniversaries(roster.value, today.value))
  const birthdays = computed(() => upcoming(bday.items, today.value, 6, 366).map((b) => ({ name: b.name, department: b.department, iso: b.iso, years: 0 })))
  const departments = computed(() => mergeDepts(staff.value.map((s) => s.department), roster.value.map((s) => s.department), deptStore.extras))
  const active = computed(() => N.visible(list.value, { poster: poster.value, who: who.value, today: today.value, expired: false }))
  const expired = computed(() => N.visible(list.value, { poster: poster.value, who: who.value, today: today.value, expired: true }))
  const banners = computed(() => N.unreadImportant(list.value, readIds.value, who.value, today.value))
  const hasRead = (id?: string) => !!id && readIds.value.has(id)
  const seen = (id?: string) => (id ? N.seenCount(reads.value, id) : 0)

  const pendingIds = usePending()
  /** "Got it": writes only the person's OWN read marker, once (an existing marker is never rewritten). The marker shows at once and goes again if the write is refused. */
  async function markRead(id: string): Promise<Done> {
    if (!username.value) return fail('Your login name is not known, so the read mark cannot be saved.')
    if (hasRead(id)) return { ok: true, message: 'Marked as read.' }
    const r = N.buildRead(id, username.value, Date.now())
    return optimistic({
      pending: pendingIds, key: 'read:' + id, ok: 'Marked as read.', failWhat: 'Not saved',
      apply: () => (reads.value = [...reads.value, r]),
      rollback: () => (reads.value = reads.value.filter((x) => x !== r)),
      write: () => store.value.setOwnById('Announcement Read', N.readId(id, username.value), r as unknown as Record<string, unknown>),
    })
  }

  async function post(input: N.PostInput, editId?: string): Promise<Done> {
    if (!canPost.value) return fail('Only the owners and Mustafa can post announcements.')
    const v = N.validatePost(input, today.value, departments.value)
    if (!v.ok) return fail(v.error)
    try {
      if (editId) {
        // Built from a fresh read of the stored notice (a pin or expire by someone else since this page loaded is kept), never from the page's copy.
        const raw = await store.value.get<Record<string, unknown>>('Announcement', editId)
        if (!raw) return fail('That notice could not be found. Refresh the page.')
        const prev = { ...storedRow<N.Announcement>('Announcement', raw), _id: editId }
        const d = N.applyEdit(prev, v)
        await store.value.setStaff('Announcement', editId, d as unknown as Record<string, unknown>)
        list.value = list.value.map((n) => (n._id === editId ? { ...d, _id: editId } : n))
        return { ok: true, message: 'Announcement updated.' }
      }
      const d = N.buildPost(v, username.value, session.name.value, Date.now())
      const id = await store.value.createDoc('Announcement', d as unknown as Record<string, unknown>)
      list.value = [{ ...d, _id: id }, ...list.value]
      return { ok: true, message: 'Announcement posted. It is on Home now.' }
    } catch (e) {
      return fail(isDenied(e) ? 'Not saved: the announcements rules are not published yet.' : 'Not saved: ' + ((e as Error).message || 'try again'))
    }
  }
  async function change(id: string, how: 'pin' | 'expire' | 'repost'): Promise<Done> {
    if (!canPost.value) return fail('Only the owners and Mustafa can change announcements.')
    const prev = list.value.find((n) => n._id === id)
    if (!prev) return fail('That notice could not be found. Refresh the page.')
    const d = how === 'pin' ? N.togglePin(prev) : how === 'expire' ? N.expireNow(prev) : N.repost(prev, today.value)
    return optimistic({
      pending: pendingIds, key: id, failWhat: 'Not saved',
      ok: how === 'pin' ? (d.pinned ? 'Pinned to Home.' : 'Unpinned.') : how === 'expire' ? 'Expired. It has left Home.' : `Reposted until ${d.expiresOn}.`,
      apply: () => (list.value = list.value.map((n) => (n._id === id ? { ...d, _id: id } : n))),
      rollback: () => (list.value = list.value.map((n) => (n._id === id ? prev : n))),
      write: () => store.value.setStaff('Announcement', id, d as unknown as Record<string, unknown>),
    })
  }

  return { list, reads, pendingIds, staff, roster, anniversaries, birthdays, status, today, poster, canPost, who, departments, active, expired, banners, hasRead, seen, load, markRead, post, change }
})
