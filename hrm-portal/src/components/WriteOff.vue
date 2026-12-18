<script setup lang="ts">
// The note shown where a screen's writes are unavailable (a build switch set to off, or a missing rule). The read-only QA account is read only
// by design and the shell already says so on every screen, so it gets no second note blaming a switch.
import { useSession } from '@/auth/session'
withDefaults(defineProps<{ text: string; testid?: string }>(), { testid: 'write-off' })
const session = useSession()
</script>

<template>
  <div v-if="!session.isQa.value" class="bn blue" role="status" :data-testid="testid"><span>{{ text }}</span></div>
</template>
