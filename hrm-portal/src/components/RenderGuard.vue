<script setup lang="ts">
// Catches a render error in the screen inside it and shows a message, so a bad record can never leave a blank page.
import { onErrorCaptured, ref } from 'vue'
const failed = ref(false)
onErrorCaptured((e) => {
  failed.value = true
  console.error('screen failed to render', e)
  return false
})
</script>

<template>
  <div v-if="failed" class="pgw" data-testid="render-error">
    <div class="bn red" role="alert"><span>This screen could not be shown. Go back and try again.</span></div>
    <router-link class="btn out sm" to="/signup-requests" style="margin-top: 10px">Back to Sign-up Requests</router-link>
  </div>
  <slot v-else />
</template>
