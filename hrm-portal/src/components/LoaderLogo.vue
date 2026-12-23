<script setup lang="ts">
// The animated G wing logo as the portal's loader. Always BARE: no box, card, pill or backing colour, and no
// visible text (the label is visually hidden, announced as a status). The animated WebP is served by the main site
// (/assets/groovy-loader.webp, same origin as /hrm/), like the portal's reused /assets/icons.
// Bound as a string, not a literal src: Vite would otherwise try to resolve an absolute template URL as a bundled asset
// (and fail: the file lives in the main site's /assets, outside this project).
const LOADER_SRC = '/assets/groovy-loader.webp'
withDefaults(defineProps<{ label?: string; size?: number; inline?: boolean }>(), { label: 'Loading', size: 64, inline: false })
</script>

<template>
  <span class="loaderlogo" :class="{ inl: inline }" role="status" data-testid="loader-logo" :style="{ '--ll': size + 'px' }">
    <img class="llimg" :src="LOADER_SRC" alt="" decoding="async" />
    <span class="ll-sr" data-testid="loader-label">{{ label }}</span>
  </span>
</template>
