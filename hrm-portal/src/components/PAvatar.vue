<script setup lang="ts">
// The mock's avatar: a photo, or initials on a hashed colour (portal-mock/kit.js kit.avatar). Colours are the mock's own list.
import { computed } from 'vue'

const props = withDefaults(defineProps<{ name: string; size?: number; photo?: string }>(), { size: 32, photo: '' })
const HUES = ['#4f6d8f', '#7a5c8f', '#8f6a4f', '#4f8f7a', '#8f4f64', '#6b8f4f', '#5a5fa8']
const bg = computed(() => {
  let h = 0
  for (const ch of props.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return HUES[h % HUES.length]
})
const initials = computed(() => {
  const p = (props.name || '?').split(' ')
  return ((p[0] || '?')[0] + (p[1] ? p[1][0] : '')).toUpperCase()
})
const safePhoto = computed(() => {
  if (!/^https:\/\/res\.cloudinary\.com\/|^blob:/.test(props.photo)) return ''
  // Safe inside url('...'): quotes, brackets, backslashes, spaces and control characters cannot end the url early.
  return props.photo.replace(/['"()\\\s\u0000-\u001f]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'))
})
</script>

<template>
  <span
    v-if="safePhoto"
    class="av img"
    :style="{ width: size + 'px', height: size + 'px', backgroundImage: `url('${safePhoto}')` }"
    role="img"
    :aria-label="name"
  />
  <span v-else class="av" :style="{ width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.38) + 'px', background: bg }" aria-hidden="true">{{ initials }}</span>
</template>
