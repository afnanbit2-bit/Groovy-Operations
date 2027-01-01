<script setup lang="ts">
// HR and the owners are asked to confirm an expected holiday from 5 days before it until somebody does, also after the day has passed. A worker never sees this.
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useHolidaysStore } from '@/stores/holidays'
import { holidaySpan, whenLabel } from '@/logic/holidays'

const hs = useHolidaysStore()
const route = useRoute()
const here = computed(() => route?.path === '/holidays')
</script>

<template>
  <div v-for="g in hs.due" :key="g.name + g.date" class="bn amber" role="status" data-testid="holiday-due">
    <span><b>{{ g.name }} is still expected, {{ holidaySpan(g) }} ({{ whenLabel(g.date, hs.today).toLowerCase() }}).</b> {{ hs.isOwner ? 'Confirm it, or move it by a day.' : 'Ask Afnan or Ammar to confirm it.' }} Payslips for that period can't be approved until then. <RouterLink v-if="!here" to="/holidays">Open Holidays</RouterLink></span>
  </div>
</template>
