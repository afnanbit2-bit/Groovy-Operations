<script setup lang="ts">
import { watch, onBeforeUnmount } from 'vue'
import { useSession, getIdToken } from '@/auth/session'
import { redirectToSignIn, goToMainApp } from '@/auth/leave'
import { useGate, runGate, refreshGate, retryGate, type GateDeps } from '@/auth/gate'
import Shell from '@/components/Shell.vue'
import LoaderLogo from '@/components/LoaderLogo.vue'

const session = useSession()
const gate = useGate()

function deps(): GateDeps {
  return { fetch: window.fetch.bind(window), getToken: getIdToken, reload: () => window.location.reload(), dev: session.isDev.value }
}
let timer: ReturnType<typeof setInterval> | null = null
let started = false
// No session on this origin: send the person to the main app's sign-in ("/").
// Signed in: ask the server gate. The edge function already refuses the bundle to a role the switch does not allow,
// so reaching this code means a cookie was valid at load; the check also renews it and shows the refusal page when
// the switch is tightened while the portal is open. The nav below is cosmetic; the edge and the rules are the fences.
watch(
  session.status,
  (s) => {
    if (s === 'signedOut') redirectToSignIn()
    if (s === 'signedIn' && !started && gate.state.status === 'checking') {
      started = true
      void runGate(deps())
      timer = setInterval(() => void refreshGate(deps()), 20 * 60 * 1000)
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => timer && clearInterval(timer))
</script>

<template>
  <Shell v-if="session.status.value === 'signedIn' && gate.state.status === 'ok'" />
  <div v-else-if="session.status.value === 'signedIn' && gate.state.status === 'denied'" class="gate" role="status" data-testid="not-available">
    <div class="gmark">G</div>
    <h1 class="gtitle">Not available yet</h1>
    <p>The HR portal is not open to your role yet. You will be told when it is.</p>
    <button type="button" class="gbtn" data-testid="back-to-ops" @click="goToMainApp({ fade: false })">Back to GRVY Ops</button>
  </div>
  <div v-else-if="session.status.value === 'signedIn' && gate.state.status === 'error'" class="gate" role="status" data-testid="gate-error">
    <div class="gmark">G</div>
    <p>Could not check your access just now. Check your connection and try again.</p>
    <button type="button" class="gbtn" data-testid="gate-retry" @click="void retryGate(deps())">Try again</button>
    <button type="button" class="gbtn" data-testid="back-to-ops" @click="goToMainApp({ fade: false })">Back to GRVY Ops</button>
  </div>
  <div v-else class="gate" data-testid="gate">
    <!-- Loading: the bare G wing logo, no tile and no visible text (hidden label for screen readers). -->
    <LoaderLogo v-if="session.status.value !== 'signedOut'" :size="120" label="Loading your session" />
    <template v-else>
      <div class="gmark">G</div>
      <p role="status">No session. Taking you to sign in. <a href="/">Go now</a></p>
    </template>
  </div>
</template>
