<script setup lang="ts">
// One overtime day: select box, date and punch-out, the time ruler, minutes and rupees with - / +, and Approve / Reject (waiting) or the decision (decided).
import { computed } from 'vue'
import OtRuler from './OtRuler.vue'
import * as O from '@/logic/overtime'
import * as S from '@/logic/shifts'
import { fmtTime12 } from '@/logic/format'
import { whyOff } from '@/data/offReasons'

const props = defineProps<{ item: O.DayItem; geo: O.RulerGeo; minutes: number; selected: boolean; canApprove: boolean; writeOff?: boolean; mult: number; dayLabel: string }>()
const emit = defineEmits<{
  (e: 'update:minutes', v: number): void
  (e: 'select', v: boolean): void
  (e: 'approve'): void
  (e: 'reject'): void
  (e: 'hist'): void
}>()
const waiting = computed(() => props.item.state === 'pending')
const editable = computed(() => waiting.value && props.canApprove && !props.item.locked)
const act = computed(() => (props.canApprove ? O.historyAct(props.item) : null))
const kind = computed(() => O.KIND_TEXT[props.item.x.k])
</script>

<template>
  <div class="otm-dy" :data-day="item.key">
    <input class="otm-ck" type="checkbox" :aria-label="'Select ' + dayLabel" :checked="selected" :disabled="!editable" @change="emit('select', ($event.target as HTMLInputElement).checked)" />
    <div class="otm-dt"><b>{{ dayLabel }}</b><small>out {{ fmtTime12(item.x.last) }}<template v-if="kind"> · {{ kind }}</template></small></div>
    <OtRuler :item="item" :geo="geo" :minutes="minutes" :editable="editable" :label="dayLabel" @update:minutes="emit('update:minutes', $event)" />
    <div class="otm-mm">
      <template v-if="waiting">
        <b>{{ S.otHM(minutes) }} <span>of {{ S.otHM(item.computed) }}</span></b>
        <small>
          <span data-testid="ot-day-pkr">{{ O.rs(O.dayPkr(item, minutes, mult)) }}</span>
          <span v-if="editable" class="otm-nudge">
            <button class="btn out sm" type="button" aria-label="15 minutes less" :disabled="minutes <= 0" @click="emit('update:minutes', O.nudgeMinutes(minutes, -1, geo, item.computed))">&minus;</button>
            <button class="btn out sm" type="button" aria-label="15 minutes more" :disabled="minutes >= item.computed" @click="emit('update:minutes', O.nudgeMinutes(minutes, 1, geo, item.computed))">+</button>
          </span>
        </small>
      </template>
      <template v-else>
        <span class="otm-st" :class="item.state">{{ item.state === 'approved' ? 'Approved ' + S.otHM(item.minutes) : 'Rejected' }}</span>
        <small>{{ item.state === 'approved' ? O.rs(O.dayPkr(item, item.minutes, mult)) : 'Not paid' }}<template v-if="item.ap"> · by {{ item.ap.byName || item.ap.by }}</template></small>
      </template>
    </div>
    <div class="otm-act">
      <template v-if="item.locked"><span class="otm-lk" data-testid="ot-locked">Locked, pay run closed</span></template>
      <template v-else-if="waiting && canApprove">
        <button class="btn pri sm" type="button" :data-ap="item.key" :disabled="minutes <= 0" :title="whyOff({ off: writeOff })" @click="emit('approve')">Approve</button>
        <button class="btn out sm" type="button" :data-rj="item.key" :title="whyOff({ off: writeOff })" @click="emit('reject')">Reject</button>
      </template>
      <button v-else-if="act" class="btn out sm" type="button" :data-undo="item.key" :title="whyOff({ off: writeOff })" @click="emit('hist')">{{ act.label }}</button>
    </div>
  </div>
</template>
