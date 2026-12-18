<script setup lang="ts">
// The honest state for a Phase 2 screen whose server side is not switched on: a feature flag turned off in the build, or rules the server has
// not been given yet. Nothing is read or written from here. See DECISIONS.md "Phase 2: what Ammar runs".
defineProps<{ title: string; text: string; flag?: string }>()
</script>

<template>
  <div class="kcard" data-testid="needs-rules">
    <div class="kcb">
      <div class="emp">
        <span class="ei"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true" style="width: 20px; height: 20px"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg></span>
        <b>{{ title }}</b>
        <p>{{ text }}</p>
        <p v-if="flag" class="muted" style="font-size: 12px">Switch: <span class="se-mono">{{ flag }}</span> is on by default; it needs the rules published on the server. Set it to <span class="se-mono">off</span> at build time to hide this.</p>
        <slot />
      </div>
    </div>
  </div>
</template>
