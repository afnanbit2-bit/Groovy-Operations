<script setup lang="ts">
// Public profile (mock: portal-mock/views-core.js public-profile): what a colleague may see and nothing private: name, title,
// department, grade badge, about, photo, ask-me-about, reports-to. Read from the profile directory every signed-in user can read.
import { computed, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import ProfileHero from '@/components/ProfileHero.vue'
import { useDirectoryStore } from '@/stores/directory'
import { useMeStore } from '@/stores/me'
import { useSession } from '@/auth/session'
import LoaderLogo from '@/components/LoaderLogo.vue'

const route = useRoute()
const dir = useDirectoryStore()
const me = useMeStore()
const session = useSession()
onMounted(() => {
  void me.load()
  void dir.load()
})
const person = computed(() => dir.people.find((p) => p.id === String(route.params.pid)) || null)
const self = computed(() => !!person.value && (person.value.id === session.uid.value || (!!me.employee && person.value.empId === me.employee.name)))
const boss = computed(() => {
  const r = person.value?.reportsTo
  if (!r) return '—'
  return dir.people.find((p) => p.id === r || p.empId === r || p.username.toLowerCase() === r.toLowerCase())?.name || '—'
})
const facts = computed<Array<[string, string]>>(() => {
  const p = person.value
  if (!p) return []
  const out: Array<[string, string]> = [['Department', p.department || '—'], ['Reports to', boss.value]]
  if (p.grade) out.push(['Grade', 'P' + p.grade])
  return out
})
</script>

<template>
  <div class="pg" data-testid="public-profile">
    <LoaderLogo v-if="dir.status === 'loading' || dir.status === 'idle'" label="Loading" />
    <div v-else-if="dir.status === 'error'" class="bn red" role="alert" data-testid="profile-error"><span>{{ dir.error }}</span><button class="btn out sm" type="button" data-testid="profile-retry" style="margin-left: auto" @click="dir.load()">Try again</button></div>
    <div v-else-if="!person" class="kcard" data-testid="profile-missing">
      <div class="kcb">
        <div class="emp">
          <span class="ei"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true" style="width: 20px; height: 20px"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg></span>
          <b>Profile not found</b><p>Pick a person on the org chart.</p>
        </div>
        <div class="krow" style="justify-content: center; margin-top: 10px"><router-link class="btn out" to="/my-team">Back to My Team</router-link></div>
      </div>
    </div>
    <ProfileHero
      v-else
      :name="person.name"
      :role="person.title"
      :grade="person.grade"
      :about="person.about"
      :ask-me="person.askMe"
      :banner="person.banner"
      :photo="person.photoUrl"
      :facts="facts"
      :self="self"
    >
      <template #acts><router-link class="btn out" to="/my-team">Back to My Team</router-link></template>
    </ProfileHero>
  </div>
</template>
