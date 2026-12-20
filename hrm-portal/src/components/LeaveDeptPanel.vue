<script setup lang="ts">
// The two department panels of the Leave report (approved mock "Reports"): days taken by department, stacked by type, and half-day usage by department.
// Works on the report's own rows, so the filters and the range apply to it too.
import { computed } from 'vue'
import { PAID_TYPES, TYPE_NAME, nf } from '@/logic/leaveBoard'

const props = defineProps<{ rows: Array<Record<string, any>> }>()
const KEY = { annual: 'ann', casual: 'cas', sick: 'sick' } as const
const depts = computed(() => {
  const by = new Map<string, { d: string; n: number; annual: number; casual: number; sick: number; auto: number; halves: number; paid: number }>()
  for (const r of props.rows) {
    const o = by.get(r.dept) || { d: r.dept as string, n: 0, annual: 0, casual: 0, sick: 0, auto: 0, halves: 0, paid: 0 }
    o.n++
    o.annual += +r.ann || 0; o.casual += +r.cas || 0; o.sick += +r.sick || 0; o.auto += +r.au || 0; o.halves += +r.hd || 0
    by.set(r.dept, o)
  }
  return [...by.values()].map((o) => ({ ...o, paid: o.annual + o.casual + o.sick })).sort((a, b) => a.d.localeCompare(b.d))
})
const maxT = computed(() => Math.max(0.0001, ...depts.value.map((d) => d.paid)))
const maxH = computed(() => Math.max(1, ...depts.value.map((d) => d.halves)))
const empty = computed(() => depts.value.every((d) => !d.paid))
const share = (d: { paid: number; halves: number }) => (d.paid ? Math.round(((d.halves * 0.5) / d.paid) * 100) : 0)
</script>

<template>
  <div class="la-g2" data-testid="leave-dept">
    <section class="la-card">
      <h3>Days taken by department</h3><p class="la-hint">Leave in the range, including days taken automatically.</p>
      <div v-if="empty" class="la-empty" style="padding: 26px 0"><b>No leave taken in this range</b>Pick a longer range to see more.</div>
      <template v-else>
        <div class="la-lg"><span v-for="t in PAID_TYPES" :key="t" class="la-tag" :style="{ '--c': `var(--la-t-${t})`, '--hz': `var(--la-hz-${t})` }"><i />{{ TYPE_NAME[t] }}</span></div>
        <div class="la-bars">
          <div v-for="d in depts" :key="d.d" class="la-brr">
            <div class="nm"><b>{{ d.d }}</b><small>{{ d.n }} {{ d.n === 1 ? 'person' : 'people' }}</small></div>
            <div class="la-stk" :style="{ width: Math.max((d.paid / maxT) * 100, d.paid ? 4 : 0) + '%' }">
              <template v-for="t in PAID_TYPES" :key="t"><i v-if="d[t]" :style="{ '--c': `var(--la-t-${t})`, '--hz': `var(--la-hz-${t})`, flex: d[t] }" :title="`${d.d}, ${TYPE_NAME[t]}: ${nf(d[t])} days`" /></template>
            </div>
            <div class="tv la-num">{{ nf(d.paid) }} d<small v-if="d.auto">{{ nf(d.auto) }} automatic</small></div>
          </div>
        </div>
      </template>
    </section>
    <section class="la-card">
      <h3>Half-day usage by department</h3><p class="la-hint">Number of half-days, and their share of days taken.</p>
      <div v-if="empty" class="la-empty" style="padding: 26px 0"><b>No half-days in this range</b>Nothing to compare yet.</div>
      <div v-else class="la-bars">
        <div v-for="d in depts" :key="d.d" class="la-brr">
          <div class="nm"><b>{{ d.d }}</b><small>{{ d.n }} {{ d.n === 1 ? 'person' : 'people' }}</small></div>
          <div class="la-hb"><i :style="{ width: (d.halves / maxH) * 100 + '%' }" :title="`${d.d}: ${d.halves} half-days`" /></div>
          <div class="tv la-num">{{ d.halves }}<small>{{ share(d) }}% of days</small></div>
        </div>
      </div>
    </section>
  </div>
</template>
