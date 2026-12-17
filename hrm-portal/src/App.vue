<script setup lang="ts">
import { watch } from 'vue'
import { useSession } from '@/auth/session'
import { redirectToSignIn } from '@/auth/leave'
import Shell from '@/components/Shell.vue'

const session = useSession()
// No session on this origin: send the person to the main app's sign-in ("/").
watch(
  session.status,
  (s) => {
    if (s === 'signedOut') redirectToSignIn()
  },
  { immediate: true },
)
</script>

<template>
  <Shell v-if="session.status.value === 'signedIn'" />
  <div v-else class="gate" role="status" data-testid="gate">
    <div class="gmark">G</div>
    <p v-if="session.status.value === 'loading'">Loading your session</p>
    <p v-else>No session. Taking you to sign in. <a href="/">Go now</a></p>
  </div>
</template>
