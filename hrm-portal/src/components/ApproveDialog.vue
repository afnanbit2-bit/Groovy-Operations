<script setup lang="ts">
// Approve dialog (mock: openApprove). Role + username. The username rules run here as a hint (logic/username.ts) and again on the
// server, which is the authority. Approval itself is a server call; this dialog only collects the two inputs.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Dialog from './Dialog.vue'
import { checkUsername } from '@/logic/username'
import { SIGNUP_ROLE_OPTIONS, roleLabel, type SignupRole } from '@/api/signup'

const props = defineProps<{ name: string; requestId: string; suggested: SignupRole; availability: (u: string, id: string) => Promise<boolean>; busy?: boolean; error?: string }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'approve', v: { role: SignupRole; username: string }): void }>()

const role = ref<SignupRole>(props.suggested)
const username = ref('')
const avail = ref<'idle' | 'checking' | 'yes' | 'no' | 'error'>('idle')
const checkErr = ref('')
let seq = 0
let timer: ReturnType<typeof setTimeout> | null = null
onBeforeUnmount(() => timer && clearTimeout(timer))

const local = computed(() => checkUsername(username.value.trim()))
const msg = computed(() => local.value.msg || (avail.value === 'no' ? 'That username is taken' : avail.value === 'error' ? checkErr.value : ''))
const good = computed(() => local.value.ok && avail.value === 'yes')

watch(username, (v) => {
  avail.value = 'idle'
  checkErr.value = ''
  if (timer) clearTimeout(timer)
  const t = v.trim()
  if (!checkUsername(t).ok) return
  avail.value = 'checking'
  const mine = ++seq
  timer = setTimeout(async () => {
    try {
      const ok = await props.availability(t, props.requestId)
      if (mine === seq) avail.value = ok ? 'yes' : 'no'
    } catch (e) {
      // Never leave the check pending: say why it failed. Approve stays off until a check succeeds (edit the name to try again).
      if (mine === seq) {
        avail.value = 'error'
        checkErr.value = `Could not check the username${e instanceof Error && e.message ? ': ' + e.message.replace(/\.$/, '') : ''}. Change a letter to try again.`
      }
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
        <select id="se-arole" v-model="role" class="inp kin"><option v-for="o in SIGNUP_ROLE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option></select>
        <span class="hnt">Suggested from the department: {{ roleLabel(suggested) }}.</span>
      </div>
      <div class="kf">
        <label for="se-un">Username</label>
        <input id="se-un" v-model="username" class="inp kin" type="text" placeholder="for example worker.a" autocomplete="off" autocapitalize="none" spellcheck="false" :aria-invalid="msg ? 'true' : 'false'" aria-describedby="se-uerr se-uok" @keydown.enter.prevent="go" />
      </div>
    </div>
    <div class="se-uh">
      <div id="se-uerr" class="se-err" role="alert" aria-live="polite" data-testid="username-error">{{ msg }}</div>
      <div id="se-uok" class="se-ok" aria-live="polite" data-testid="username-ok">{{ good ? 'Username is available.' : avail === 'checking' ? 'Checking.' : '' }}</div>
      <p class="se-note">Cannot be changed after approval.</p>
      <p class="se-note">3 to 20 characters. Lowercase letters, digits, dot and underscore only. On activation the worker sees the username read-only, then chooses a password.</p>
      <p v-if="error" class="se-err" role="alert" data-testid="approve-error">{{ error }}</p>
    </div>
    <template #footer>
      <button class="btn out" type="button" data-close @click="emit('close')">Cancel</button>
      <button class="btn pri" type="button" :disabled="!good || busy" data-testid="approve-confirm" @click="go">Approve</button>
    </template>
  </Dialog>
</template>
