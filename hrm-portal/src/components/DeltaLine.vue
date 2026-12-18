<script setup lang="ts">
// "Up 5% vs 1 Nov to 17 Nov" with the mock's small arrow (rpDelta / rpArrow). Nothing is drawn when there is no earlier period to compare with.
import { computed } from 'vue'
import { FMT } from '@/logic/charts'
import { deltaOf, type Stat2 } from '@/logic/reports'

const props = defineProps<{ stat: Stat2; vs?: string }>()
const d = computed(() => deltaOf(props.stat, (f, v) => FMT[f](v)))
const up = computed(() => d.value.text.startsWith('Up'))
</script>

<template>
  <span v-if="d.kind === 'none'" class="sc-dc">No earlier period</span>
  <template v-else>
    <span class="sc-dl" :class="d.kind" data-testid="delta">
      <svg v-if="d.kind !== 'flat' || d.text !== 'No change'" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path :d="up ? 'M5 1.5 9 7.5H1z' : 'M5 8.5 1 2.5h8z'" fill="currentColor" />
      </svg>{{ d.text }}</span>
    <span v-if="vs" class="sc-dc">{{ vs }}</span>
  </template>
</template>
