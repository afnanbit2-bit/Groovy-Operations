<script setup lang="ts">
// One leave request as a card (mock leaveCard): who, type, dates, days, reason, status, history. Actions come through the slot.
import { computed } from 'vue'
import { LEAVE_TYPE_INFO, todayKarachi, type LeaveRow } from '@/logic/leave'
import { whenText } from '@/logic/dates'
import { staffLabel } from '@/logic/staffLabel'
import { useSession } from '@/auth/session'
import { useLeaveStore } from '@/stores/leave'

const props = defineProps<{ row: LeaveRow; showWho?: boolean }>()
// a worker never sees which staff member sent or decided: the card says HR (staff keep the names)
const session = useSession()
const lv = useLeaveStore()
const staff = computed(() => session.role.value !== 'worker')
// neutral pills: pending is the one orange outline, approved an outline, the rest plain grey (the leave screens use no hue)
const THEME: Record<string, string> = { pending: 'a', approved: 'o', rejected: 'n', cancelled: 'n' }
const label = computed(() => props.row.status[0].toUpperCase() + props.row.status.slice(1))
const span = computed(() => (props.row.to !== props.row.from ? `${whenText(props.row.from)} to ${whenText(props.row.to)}` : whenText(props.row.from)))
const sentBy = computed(() => {
  const n = props.row.requestedByName || props.row.requestedBy
  return n ? (props.row.onBehalf ? staffLabel(n, staff.value) : n) : ''
})
const history = computed(() => {
  const r = props.row
  const out = [`Sent ${whenText(todayKarachi(r.createdAt))}${sentBy.value ? ' by ' + sentBy.value : ''}${r.onBehalf && sentBy.value ? ' for them' : ''}`]
  for (const e of r.edits || []) out.push(`${e.status[0].toUpperCase() + e.status.slice(1)} by ${staffLabel(e.decidedByName || e.decidedBy, staff.value)}${e.note ? ': ' + e.note : ''}`)
  return out
})
</script>

<template>
  <article class="sb-req" :data-leave="row._id">
    <div class="hd">
      <b v-if="showWho">{{ lv.nameOf(row) }}</b>
      <b v-else>{{ LEAVE_TYPE_INFO[row.type]?.label || row.type }}</b>
      <span class="la-pill" :class="THEME[row.status]" :data-status="row.status">{{ label }}</span>
    </div>
    <div class="sb-kv">
      <span v-if="showWho"><b>{{ LEAVE_TYPE_INFO[row.type]?.label || row.type }}</b></span>
      <span>{{ span }}</span><span>{{ row.halfDay ? 'Half day' : row.days + ' day' + (row.days === 1 ? '' : 's') }}</span>
    </div>
    <p>{{ row.reason }}</p>
    <div class="hist">{{ history.join('. ') }}</div>
    <slot />
  </article>
</template>
