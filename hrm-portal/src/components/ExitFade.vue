<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { onExitFade } from '@/auth/leave'
// Back to GRVY Ops: the page fades to the main app's page colour (see shell.css), then the browser navigates to "/" (the main app).
const on = ref(false)
onMounted(() => onExitFade((v) => (on.value = v)))
onBeforeUnmount(() => onExitFade(null))
</script>

<template>
  <div id="exitfade" data-testid="exitfade" :class="{ on }" :aria-hidden="!on" />
</template>
