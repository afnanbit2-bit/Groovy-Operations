<script setup lang="ts">
// A report tile (mock sc-rt): the hub grid and the Home card. One headline figure with its change, and little bars by department.
// A stubbed report (Payroll register, Advances and loans) shows when it arrives instead of a figure it cannot compute yet.
import { computed } from 'vue'
import Icon from './Icon.vue'
import DeltaLine from './DeltaLine.vue'
import { FMT, miniBars } from '@/logic/charts'
import * as R from '@/logic/reports'
import { stamp } from '@/logic/dates'
import type { Run } from '@/stores/reports'

const props = defineProps<{ def: R.ReportDef; run?: Run; fav?: boolean; last?: number; home?: boolean }>()
const emit = defineEmits<{ (e: 'open'): void; (e: 'fav'): void }>()
const stat = computed(() => (props.run && props.def.kind !== 'stub' && props.def.kind !== 'link' ? R.statsOf(props.def, props.run.cur, props.run.prev)[0] : null))
const viz = computed(() => {
  const r = props.run
  if (!r || props.def.kind === 'stub' || props.def.kind === 'link') return ''
  const depts = R.deptList(r.cur)
  return miniBars(depts.map((d) => props.def.cm.f(r.cur.filter((x) => x.dept === d))))
})
const caption = computed(() => 'By department')
const lastText = computed(() => (props.last ? (props.home ? 'Last run ' : 'Opened ') + stamp(props.last) : props.home ? 'Never run' : 'Never opened'))
</script>

<template>
  <article class="sc-rt" tabindex="0" role="button" :aria-label="'Open ' + def.title" :data-rep="def.id" @click="emit('open')" @keydown.enter.self.prevent="emit('open')" @keydown.space.self.prevent="emit('open')">
    <div class="top">
      <span class="ri2"><Icon :name="def.icon" :size="18" /></span><b>{{ def.title }}</b>
      <button v-if="!home" class="sc-star" :class="{ on: fav }" type="button" :data-fav="def.id" :aria-pressed="!!fav" :aria-label="(fav ? 'Remove ' : 'Add ') + def.title + (fav ? ' from favourites' : ' to favourites')" @click.stop="emit('fav')">
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" :fill="fav ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" /></svg>
      </button>
    </div>
    <p>{{ def.desc }}</p>
    <div class="viz">
      <template v-if="def.kind === 'link'"><div class="hd"><span class="k">Opens in Payroll</span><span class="n" style="font-size: 14px">Period sheet</span></div></template>
      <template v-else-if="def.kind === 'stub'"><div class="hd"><span class="k">Not built yet</span><span class="n" style="font-size: 14px">Arrives in {{ def.stub }}</span></div></template>
      <template v-else-if="stat">
        <div class="hd">
          <span class="k">{{ stat.l }}</span><span class="n">{{ FMT[stat.fmt](stat.v) }}</span>
          <DeltaLine v-if="!home" :stat="stat" :vs="run?.range.vs" />
        </div>
        <div class="sp"><span v-html="viz" /><small>{{ caption }}</small></div>
      </template>
      <div v-else class="hd"><span class="k muted">Loading</span></div>
    </div>
    <div class="ft"><span class="sc-sm">{{ lastText }}</span><button v-if="!home" class="btn out sm" type="button" :data-open="def.id" @click.stop="emit('open')">Open</button></div>
  </article>
</template>
