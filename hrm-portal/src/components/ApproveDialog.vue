<script setup lang="ts">
// Approve dialog (mock: openApprove). Role + username. The username rules run here as a hint (logic/username.ts) and again on the
// server, which is the authority. Approval itself is a server call; this dialog only collects the two inputs.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Dialog from './Dialog.vue'
import { checkUsername } from '@/logic/username'
import { SIGNUP_ROLES, SIGNUP_ROLE_LABELS, type SignupRole } from '@/api/signup'

const props = defineProps<{ name: string; requestId: string; suggested: SignupRole; availability: (u: string, id: string) => Promise<boolean>; busy?: boolean; error?: string; /** names of the ticked roles; null = the roles area is off, nothing about roles is said */ roles?: string[] | null }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'approve', v: { role: SignupRole; username: string }): void }>()

const role = ref<SignupRole>(props.suggested)
const username = ref('')
const avail = ref<'idle' | 'checking' | 'yes' | 'no' | 'err'>('idle')
let seq = 0
let timer: ReturnType<typeof setTimeout> | null = null
onBeforeUnmount(() => timer && clearTimeout(timer))

const local = computed(() => checkUsername(username.value.trim()))
const msg = computed(() => local.value.msg || (avail.value === 'no' ? 'That username is taken' : avail.value === 'err' ? 'Could not check the username. Try again.' : ''))
// A failed check must not block: the server re-validates on approve. Only a known "taken" or a check in flight blocks.
const good = computed(() => local.value.ok && avail.value !== 'no' && avail.value !== 'checking')

watch(username, (v) => {
  avail.value = 'idle'
  if (timer) clearTimeout(timer)
  const t = v.trim()
  if (!checkUsername(t).ok) return
  avail.value = 'checking'
  const mine = ++seq
  timer = setTimeout(async () => {
    try {
      const ok = await props.availability(t, props.requestId)
      if (mine === seq) avail.value = ok ? 'yes' : 'no'
    } catch {
      if (mine === seq) avail.value = 'err'
    }
  }, 200)
})
function go() {
  if (good.value && !props.busy) emit('approve', { role: role.value, username: username.value.trim() })
}
</script>

<template>
  <Dialog :title="`Approve ${name}`" @close="emit('close')">
    <div class="kform" style="grid-template-columns: 1fr">
      <div class="kf">
        <label for="se-arole">Role</label>
        <select id="se-arole" v-model="role" class="inp kin"><option v-for="r in SIGNUP_ROLES" :key="r" :value="r">{{ SIGNUP_ROLE_LABELS[r] }}</option></select>
        <span class="hnt">Default: {{ SIGNUP_ROLE_LABELS[suggested] }}. An owner raises access separately.</span>
      </div>
      <div class="kf">
        <label for="se-un">Username</label>
        <input id="se-un" v-model="username" class="inp kin" type="text" placeholder="for example worker.a" autocomplete="off" autocapitalize="none" spellcheck="false" :aria-invalid="msg ? 'true' : 'false'" aria-describedby="se-uerr se-uok" @keydown.enter.prevent="go" />
      </div>
    </div>
    <div class="se-uh">
      <div id="se-uerr" class="se-err" role="alert" aria-live="polite" data-testid="username-error">{{ msg }}</div>
      <div id="se-uok" class="se-ok" aria-live="polite" data-testid="username-ok">{{ avail === 'yes' && local.ok ? 'Username is available.' : avail === 'checking' ? 'Checking.' : '' }}</div>
      <p class="se-note">Cannot be changed after approval.</p>
      <p class="se-note">3 to 20 characters. Lowercase letters, digits, dot and underscore only. On activation the worker sees the username read-only, then chooses a password.</p>
      <p v-if="roles" class="se-note" data-testid="approve-roles"><template v-if="roles.length">Roles: <b>{{ roles.join(', ') }}</b>. They start at the first sign-in.</template><template v-else>No roles ticked: a plain account with no department pages.</template></p>
      <p v-if="error" class="se-err" role="alert" data-testid="approve-error">{{ error }}</p>
    </div>
    <template #footer>
      <button class="btn out" type="button" data-close @click="emit('close')">Cancel</button>
      <button class="btn pri" type="button" :disabled="!good || busy" data-testid="approve-confirm" @click="go">Approve</button>
    </template>
  </Dialog>
</template>
