<script setup lang="ts">
// The ring on My leave and in the person drawer: days left in black, pending in a soft orange, the rest empty. Under one day left the ring turns orange.
import { computed } from 'vue'
import type { BalanceLine } from '@/logic/leave'
import { nf } from '@/logic/leaveBoard'

const props = defineProps<{ line: BalanceLine }>()
const R = 40
const C = 2 * Math.PI * R
const allow = computed(() => Math.max(props.line.allowance ?? 0, 0.0001))
const left = computed(() => Math.max(0, props.line.remaining ?? 0))
const a1 = computed(() => (left.value / allow.value) * C)
const a2 = computed(() => (Math.min(props.line.pending, allow.value) / allow.value) * C)
const low = computed(() => (props.line.allowance ?? 0) > 0 && left.value <= 1)
</script>

<template>
  <span class="la-ring">
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" :r="R" fill="none" stroke="var(--la-off)" stroke-width="11" />
      <circle v-if="a2 > 0" cx="50" cy="50" :r="R" fill="none" stroke="var(--la-accent)" stroke-opacity=".45" stroke-width="11" :stroke-dasharray="`${a2} ${C}`" :stroke-dashoffset="-a1" />
      <circle v-if="a1 > 0" cx="50" cy="50" :r="R" fill="none" :stroke="low ? 'var(--la-accent)' : 'var(--text)'" stroke-width="11" :stroke-dasharray="`${a1} ${C}`" />
    </svg>
    <span class="c"><span><b class="la-num">{{ nf(left) }}</b><small>days left</small></span></span>
  </span>
</template>
