<script setup lang="ts">
// The overtime time ruler: starts at the shift end; the first threshold minutes are hatched (unpaid); the computed minutes are tinted; the approved
// ones are filled; a tick marks the punch-out. On a waiting day it is a slider: click or drag, or Left / Right (a step each), Home / End.
// The maths (snap to the step, never above what the day computed) is logic/overtime.ts snapMinutes.
import { ref } from 'vue'
import * as O from '@/logic/overtime'
import * as S from '@/logic/shifts'
import { fmtTime12 } from '@/logic/format'

const props = defineProps<{ item: O.DayItem; geo: O.RulerGeo; minutes: number; editable: boolean; label: string }>()
const emit = defineEmits<{ (e: 'update:minutes', v: number): void }>()
const el = ref<HTMLElement | null>(null)
let dragging = false
function fromPointer(ev: PointerEvent) {
  const r = el.value!.getBoundingClientRect()
  emit('update:minutes', O.snapMinutes((ev.clientX - r.left) / (r.width || 1), props.geo, props.item.computed))
}
function down(ev: PointerEvent) {
  if (!props.editable) return
  dragging = true
  el.value!.setPointerCapture?.(ev.pointerId)
  fromPointer(ev)
}
function move(ev: PointerEvent) {
  if (dragging) fromPointer(ev)
}
function up(ev: PointerEvent) {
  dragging = false
  el.value?.releasePointerCapture?.(ev.pointerId)
}
function key(ev: KeyboardEvent) {
  if (!props.editable) return
  const k = ev.key
  let v: number | null = null
  if (k === 'ArrowRight' || k === 'ArrowUp') v = O.nudgeMinutes(props.minutes, 1, props.geo, props.item.computed)
  else if (k === 'ArrowLeft' || k === 'ArrowDown') v = O.nudgeMinutes(props.minutes, -1, props.geo, props.item.computed)
  else if (k === 'Home') v = 0
  else if (k === 'End') v = props.item.computed
  if (v === null) return
  ev.preventDefault()
  emit('update:minutes', v)
}
</script>

<template>
  <div
    ref="el"
    class="otm-rl"
    :class="{ lock: !editable }"
    :role="editable ? 'slider' : 'img'"
    :tabindex="editable ? 0 : undefined"
    :aria-label="editable ? 'Approved minutes for ' + label : label + ': ' + S.otHM(item.state === 'approved' ? item.minutes : item.computed) + (item.state === 'approved' ? ' approved' : '')"
    :aria-valuemin="editable ? 0 : undefined"
    :aria-valuemax="editable ? item.computed : undefined"
    :aria-valuenow="editable ? minutes : undefined"
    :aria-valuetext="editable ? S.otHM(minutes) + ' of ' + S.otHM(item.computed) : undefined"
    data-testid="ot-ruler"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="up"
    @keydown="key"
  >
    <div class="otm-tr">
      <div v-if="geo.hatch" class="otm-un" :style="{ width: (geo.hatch / geo.span) * 100 + '%' }" />
      <div class="otm-cm" :style="{ left: (geo.hatch / geo.span) * 100 + '%', width: (item.computed / geo.span) * 100 + '%' }" />
      <div
        v-if="item.state !== 'rejected'"
        class="otm-ap"
        :class="item.state"
        :style="{ left: (geo.hatch / geo.span) * 100 + '%', width: ((editable ? minutes : item.minutes) / geo.span) * 100 + '%' }"
      />
    </div>
    <div class="otm-out" :style="{ left: 'calc(' + geo.outPct + '% - 1px)' }" :title="'Punched out ' + fmtTime12(item.x.last)" />
  </div>
</template>
