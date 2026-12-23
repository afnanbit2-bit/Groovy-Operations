<script setup lang="ts">
// My Profile > Security. Change password (moved here from the main app header; same reauthenticate + updatePassword) and the
// "Sign-in devices" card from the mock.
//
// Sign-in devices is READ-ONLY in Phase 1. It shows HR's switch (`user_accounts.fingerprintAllowed`, a doc the auth thread has not
// created yet; a missing or denied read shows "unknown"). Adding a device is NOT built: registering a passkey needs the sign-up
// thread's server changes (the existing netlify/functions/passkey.js neither checks that switch nor limits a person to 3 devices, and
// there is no list-devices action), so the add flow is a clearly labelled "coming with sign-up" state.
import { onMounted, reactive, ref } from 'vue'
import { useSession } from '@/auth/session'
import { useStore } from '@/data/provider'
import type { AccountRecord } from '@/data/types'
import { changePassword } from '@/auth/password'
import { READ_ONLY_TEXT } from '@/data/readOnly'
import LoaderLogo from '@/components/LoaderLogo.vue'

const session = useSession()
const store = useStore()
const f = reactive({ current: '', next: '', confirm: '' })
const err = ref('')
const ok = ref(false)
const busy = ref(false)
const fp = ref<'loading' | 'allowed' | 'off' | 'unknown'>('loading')

onMounted(async () => {
  try {
    const acct = await store.value.getOwn<AccountRecord>('User Account')
    fp.value = acct && typeof acct.fingerprint_allowed === 'boolean' ? (acct.fingerprint_allowed ? 'allowed' : 'off') : 'unknown'
  } catch {
    fp.value = 'unknown'
  }
})

async function submit() {
  err.value = ''
  ok.value = false
  busy.value = true
  const msg = await changePassword({ ...f, email: session.email.value, username: session.username.value, name: session.name.value, readOnly: session.isQa.value })
  busy.value = false
  if (msg) {
    err.value = msg
    return
  }
  ok.value = true
  f.current = f.next = f.confirm = ''
}
</script>

<template>
  <div data-testid="tab-security">
    <div v-if="session.isQa.value" class="card about" data-testid="pw-readonly"><h3 class="sech" style="margin: 0">Change password</h3><p class="tag" style="margin: 0">{{ READ_ONLY_TEXT }}</p></div>
    <form v-else class="card about" autocomplete="off" @submit.prevent="submit">
      <h3 class="sech" style="margin: 0">Change password</h3>
      <div class="field"><label for="p0">Current password</label><input id="p0" v-model="f.current" class="inp" type="password" autocomplete="current-password" placeholder="Current password" /></div>
      <div class="field"><label for="p1">New password</label><input id="p1" v-model="f.next" class="inp" type="password" autocomplete="new-password" placeholder="New password" /></div>
      <div class="field"><label for="p2">Confirm new password</label><input id="p2" v-model="f.confirm" class="inp" type="password" autocomplete="new-password" placeholder="Confirm new password" /></div>
      <p class="tag" style="margin: 0">At least 12 characters, with 3 of: capital letter, small letter, number, symbol. Pasting is fine.</p>
      <p v-if="err" class="se-err" role="alert" data-testid="pw-error">{{ err }}</p>
      <p v-if="ok" class="se-ok" role="status" data-testid="pw-ok">Password changed. Use your new password next time you sign in.</p>
      <div><button class="btn pri" type="submit" :disabled="busy" data-testid="pw-submit">{{ busy ? 'Changing' : 'Update password' }}</button></div>
    </form>

    <div class="card about fpd-card" style="gap: 12px" data-testid="devices-card">
      <div class="fpd-top">
        <h3 class="sech" style="margin: 0">Sign-in devices</h3>
        <span v-if="fp === 'off'" class="pill amber">Switched off by HR</span>
        <span v-else-if="fp === 'allowed'" class="pill green">Allowed by HR</span>
      </div>
      <LoaderLogo v-if="fp === 'loading'" label="Checking your fingerprint sign-in setting" :size="40" />
      <p v-else-if="fp === 'off'" class="fpd-note" data-testid="fp-off">Fingerprint sign-in is off for your account. Ask HR.</p>
      <p v-else-if="fp === 'unknown'" class="fpd-note" data-testid="fp-unknown">HR switches fingerprint sign-in on for each person. This page cannot show your setting yet.</p>
      <template v-else>
        <p class="fpd-note">Use your fingerprint or screen lock instead of typing your password. Only on your own phone or laptop. Up to 3 devices.</p>
      </template>
      <div v-if="fp === 'allowed' || fp === 'unknown'" class="krow" style="align-items: center">
        <button class="btn pri" type="button" disabled data-testid="add-device"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>Add this device</button>
        <span class="fpd-note">Adding a device arrives with sign-up. Your registered devices will be listed here then.</span>
      </div>
    </div>
  </div>
</template>
