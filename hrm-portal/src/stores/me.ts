// The signed-in person's own records: their Employee document (grade, designation, joined, shift) and their user_profiles row
// (about, photo, banner, ask-me). Both are read through ScopedStore, so a worker only ever issues own-document reads.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import type { EmployeeRecord, ProfileRecord } from '@/data/types'
import { gradeNumber } from '@/logic/grade'
import { ABOUT_MAX, photoUrlOk, sanitizeAsk, sanitizeBanner, trimField, type Banner } from '@/logic/profile'

export interface ProfileEdit {
  about: string
  photoUrl: string
  banner: Banner | null
  askMe: string[]
}

export const useMeStore = defineStore('me', () => {
  const store = useStore()
  const employee = ref<EmployeeRecord | null>(null)
  const profile = ref<ProfileRecord | null>(null)
  const status = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const error = ref('')
  let forKey = ''

  const grade = computed(() => (employee.value ? gradeNumber(employee.value.grade) : null))

  async function load(force = false) {
    const s = store.value
    const key = `${s.actor.uid}|${s.actor.role}`
    if (!force && status.value !== 'idle' && forKey === key) return
    forKey = key
    status.value = 'loading'
    error.value = ''
    employee.value = null
    profile.value = null
    // Two independent reads: a refused or missing one must not hide the other.
    const [e, p] = await Promise.allSettled([s.getOwn<EmployeeRecord>('Employee'), s.getOwn<ProfileRecord>('User Profile')])
    if (e.status === 'fulfilled') employee.value = e.value
    if (p.status === 'fulfilled') profile.value = p.value
    if (e.status === 'rejected' && p.status === 'rejected') {
      status.value = 'error'
      error.value = 'Could not load your profile. Check your connection and try again.'
    } else status.value = 'ready'
  }

  /** Save the edit drawer. Sanitised exactly as js/profile.js would; written to user_profiles/{uid} only, merged. */
  async function saveProfile(d: ProfileEdit) {
    const patch = {
      about: trimField(d.about, ABOUT_MAX),
      photo_url: photoUrlOk(d.photoUrl),
      banner: sanitizeBanner(d.banner),
      ask_me: sanitizeAsk(d.askMe),
    }
    await store.value.saveOwn('User Profile', patch)
    profile.value = { ...(profile.value || ({} as ProfileRecord)), ...patch } as ProfileRecord
  }

  return { employee, profile, status, error, grade, load, saveProfile }
})
