<script setup lang="ts">
// Initials on a neutral grey (the leave screens use no hue).
import { computed } from 'vue'

const props = withDefaults(defineProps<{ name: string; size?: number }>(), { size: 36 })
const SHADES = ['#4a4a4a', '#5c5c5c', '#6e6e6e', '#3a3a3a', '#555555', '#676767']
const bg = computed(() => {
  let h = 0
  for (const ch of props.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return SHADES[h % SHADES.length]
})
const initials = computed(() => {
  const p = (props.name || '?').trim().split(/\s+/)
  return ((p[0] || '?')[0] + (p[1] ? p[1][0] : '')).toUpperCase()
})
</script>

<template>
  <span class="la-av" :style="{ width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.38) + 'px', background: bg }" aria-hidden="true">{{ initials }}</span>
</template>
