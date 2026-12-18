<script setup lang="ts">
// Header buttons for a screen (the mock's `actions`): teleported into the shell header slot on desktop, drawn inline on a phone
// (where the shell has no header action area).
import { onMounted, ref } from 'vue'

const target = ref(false)
onMounted(() => {
  target.value = !!document.getElementById('page-actions')
})
</script>

<template>
  <Teleport v-if="target" to="#page-actions"><slot /></Teleport>
  <div v-else class="krow"><slot /></div>
</template>
