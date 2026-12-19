<script setup lang="ts">
// One square per half-day of a paid type: used squares take the type's shade or stripes, pending squares are an orange hatch, the rest are empty.
import { computed } from 'vue'
import type { BalanceLine, LeaveType } from '@/logic/leave'
import { TYPE_NAME, nf } from '@/logic/leaveBoard'

const props = withDefaults(defineProps<{ line: BalanceLine; type: LeaveType; size?: 'sm' | 'md' | 'lg' }>(), { size: 'md' })
const MAX = 40
const total = computed(() => Math.min(MAX, Math.max(0, Math.round((props.line.allowance ?? 0) * 2))))
const used = computed(() => Math.round(props.line.used * 2))
const pend = computed(() => Math.round(props.line.pending * 2))
const style = computed(() => ({ '--c': `var(--la-t-${props.type})`, '--hz': `var(--la-hz-${props.type})` }))
const label = computed(() => `${TYPE_NAME[props.type]}: ${nf(props.line.used)} used, ${nf(props.line.pending)} pending, ${nf(Math.max(0, props.line.remaining ?? 0))} left of ${nf(props.line.allowance ?? 0)} days`)
</script>

<template>
  <span v-if="!total" class="la-cells none">Not set</span>
  <span v-else class="la-cells" :class="size" :style="style" role="img" :aria-label="label">
    <i v-for="n in total" :key="n" :class="n <= used ? 'u' : n <= used + pend ? 'p' : ''" />
  </span>
</template>
