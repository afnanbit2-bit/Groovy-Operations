<script setup lang="ts">
import { computed } from 'vue'
import { ICONS } from '@/nav'
const props = withDefaults(defineProps<{ name: string; size?: number }>(), { size: 16 })
const body = computed(() => ICONS[props.name] || ICONS.dot)
</script>

<template>
  <!-- ICONS is a fixed table in nav.ts (static strings), never user input -->
  <svg class="ic" viewBox="0 0 24 24" aria-hidden="true" :style="{ width: size + 'px', height: size + 'px' }" v-html="body" />
</template>
