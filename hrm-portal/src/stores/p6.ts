// Shared helpers of the Phase 6 stores (people records and money): who is acting, the refusal wording, and the two best-effort follow-ups every main-app write ends with
// (an activity row, js/shared.js logActivity; a bell notification, js/hrm.js _hrmNotify). A failed follow-up never changes the result of a write that landed.
import { computed, ref, type Ref } from 'vue'
import { useSession } from '@/auth/session'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { featureOn, type FeatureKey } from '@/config/flags'
import { useToast } from '@/composables'
import type { Done } from './leave'

export const OWNERS = ['afnan', 'ammar'] as const
export const OM = ['afnan', 'ammar', 'mustafa'] as const

export function useActor() {
  const session = useSession()
  /** The login name the main app compares (session.u): in the dev simulation owner is afnan and manager is mustafa. */
  const u = computed(() => {
    const raw = session.username.value || ''
    // the dev simulation has no real logins: dev-owner is afnan, dev-manager is mustafa. A simulated session that names a real login (tests: Arfat) keeps it.
    // The read-only QA account looks at every page the way an owner would; every write is refused elsewhere (data/readOnly.ts, flags, ScopedStore).
    if (session.isQa.value) return 'afnan'
    if (session.isDev.value && (!raw || raw.startsWith('dev-'))) return session.role.value === 'owner' ? 'afnan' : session.role.value === 'manager' ? 'mustafa' : 'dev-worker'
    return raw
  })
  const name = computed(() => session.name.value)
  const isStaff = computed(() => session.role.value !== 'worker')
  const isOwner = computed(() => isStaff.value && ((OWNERS as readonly string[]).includes(u.value) || session.has('own')))
  const isOm = computed(() => isStaff.value && ((OM as readonly string[]).includes(u.value) || session.has('own', 'opm')))
  /** isHrmExcuser() in the rules: HR decisions on attendance and leave. */
  const isHr = computed(() => isOm.value || (isStaff.value && session.has('hra')))
  const on = (k: FeatureKey) => featureOn(k, { dev: session.isDev.value, readOnly: session.isQa.value })
  const readOnly = computed(() => session.isQa.value)
  return { session, u, name, isStaff, isOwner, isOm, isHr, codes: session.codes, readOnly, on, actor: computed(() => ({ u: u.value, name: name.value })) }
}

export const fail = (message: string): Done => ({ ok: false, message })
export const ok = (message: string): Done => ({ ok: true, message })
export function refused(e: unknown, what = 'Not saved'): Done {
  if (isDenied(e)) return fail(`${what}: you do not have permission for this change. Tell HR.`)
  const m = (e as Error)?.message || 'try again'
  return fail(`${what}: ${m}`)
}

/** Best effort, AFTER the write: the activity row the main app's logActivity writes. */
export async function logActivity(action: string, detail: string, actor: { u: string; name: string }, role: string): Promise<void> {
  try {
    const store = useStore().value
    await store.addStaff('Activity', () => ({ user: actor.name, u: actor.u, role, action, detail, ts: Date.now(), date: new Date().toLocaleDateString('en-GB') }))
  } catch {
    /* the write stands */
  }
}
/** Best effort: js/hrm.js _hrmNotify (a document in hrm_notifications). */
export async function notify(n: { type: string; title: string; message: string; forUser?: string; forRole?: string; relatedTo?: string; priority?: string; actionRequired?: boolean; actionUrl?: string }): Promise<void> {
  try {
    const store = useStore().value
    await store.addStaff('Notification', (id) => ({
      id, type: n.type, title: n.title, message: n.message, forUser: n.forUser || '', forRole: n.forRole || '', relatedTo: n.relatedTo || '', createdAt: Date.now(), readBy: [],
      priority: n.priority || 'normal', actionRequired: !!n.actionRequired, actionUrl: n.actionUrl || '',
    }))
  } catch {
    /* the write stands */
  }
}
export const money = (n: unknown) => 'PKR ' + (Math.round(Number(n) || 0)).toLocaleString('en-PK')

/** Fire-and-forget follow-up (notify, logActivity): never awaited, never throws, never blocks the UI. */
export function later(...jobs: Array<Promise<unknown> | (() => Promise<unknown> | void)>): void {
  for (const j of jobs) {
    try {
      const p = typeof j === 'function' ? j() : j
      if (p && typeof (p as Promise<unknown>).catch === 'function') (p as Promise<unknown>).catch(() => {})
    } catch {
      /* the write stands */
    }
  }
}

/** Per-row "saving" marker: rows whose write is in flight (spinner/disabled on that row only, never the whole list). */
export function usePending(): Ref<Set<string>> {
  return ref(new Set<string>())
}

export type Settled = Done & { settled: Promise<Done> }
/**
 * Optimistic status flip. Validate against local rows BEFORE calling (return fail() yourself), then:
 *   1. `apply()` flips the local row at once and `key` joins `pending`;
 *   2. `write()` is fired without being awaited; the caller gets `{ok:true,message:ok}` right away (the success toast shows at once);
 *   3. on rejection `rollback()` restores the snapshot and an error toast shows; `settled` resolves with the real outcome;
 *   4. `after()` (notify, logActivity) runs fire-and-forget once the write was acked, errors swallowed.
 * A second call for a key that is still pending is refused ("Already saving."). Never refetch after a write.
 */
export function optimistic(o: { pending: Ref<Set<string>>; key: string; apply: () => void; rollback: () => void; write: () => Promise<unknown>; ok: string; failWhat: string; after?: () => void }): Settled | Done {
  if (o.pending.value.has(o.key)) return fail('Already saving.')
  o.pending.value.add(o.key)
  o.apply()
  const settled = (async (): Promise<Done> => {
    try {
      await o.write()
      o.pending.value.delete(o.key)
      if (o.after) later(o.after)
      return ok(o.ok)
    } catch (e) {
      o.pending.value.delete(o.key)
      o.rollback()
      const r = refused(e, o.failWhat)
      useToast()(r.message)
      return r
    }
  })()
  return Object.assign(ok(o.ok), { settled })
}
