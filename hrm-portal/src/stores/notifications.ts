// The bell. Lists ONLY what is addressed to the signed-in person (two queries: forUser == my login name, forRole in my roles),
// like js/hrm.js _myHRMNotifs. Dismiss writes only `readBy` (my name added), like hrmDismissNotif.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { storedRow } from '@/data/registry'
import { useSession } from '@/auth/session'
import * as N from '@/logic/notifications'

export const useNotificationsStore = defineStore('notifications', () => {
  const store = useStore()
  const session = useSession()
  const all = ref<N.Notice[]>([])
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const unread = computed(() => N.mine(all.value, session.username.value || '', session.role.value))
  async function load(force = false) {
    if (!force && status.value !== 'idle') return
    status.value = 'loading'
    const u = session.username.value || ''
    try {
      const byUser = u ? await store.value.list<Record<string, unknown>>('Notification', { for_user: u }) : []
      const byRole = await store.value.list<Record<string, unknown>>('Notification', { for_role: N.rolesFor(session.role.value) })
      all.value = N.merge(byUser.map((r) => storedRow<N.Notice>('Notification', r)), byRole.map((r) => storedRow<N.Notice>('Notification', r)))
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
  }
  async function dismiss(id: string) {
    const n = all.value.find((x) => x._id === id)
    const u = session.username.value || ''
    if (!n || !u) return false
    const readBy = N.withReader(n.readBy, u)
    try {
      await store.value.updateSelf('Notification', id, { readBy })
      n.readBy = readBy
      all.value = [...all.value]
      return true
    } catch {
      return false
    }
  }
  return { all, unread, status, load, dismiss }
})
