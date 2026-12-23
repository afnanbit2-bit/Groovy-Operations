<script setup lang="ts">
// The leave form shared by "Ask for leave" (a worker, for themselves) and "New request" (an approver, for a person).
// The preview line and the errors come from validateLeave, the TS port of hleaveValidate (parity-tested), so what the person sees
// is what the save will check. It writes nothing itself: `submit` is the store call.
import { computed, ref } from 'vue'
import { useLeaveStore, type Done } from '@/stores/leave'
import { LEAVE_TYPES, LEAVE_TYPE_INFO, addDays, validateLeave, type LeaveInput } from '@/logic/leave'
import { useToast } from '@/composables'
import { useSession } from '@/auth/session'

const props = defineProps<{ empId: string; empName: string; submit: (i: LeaveInput) => Promise<Done>; testid?: string; tip?: string }>()
const lv = useLeaveStore()
const toast = useToast()
const session = useSession()
/** A worker asking for themselves cannot start before today (owners and HR enter earlier days for a person). */
const noPast = computed(() => session.role.value === 'worker')
const type = ref<string>('')
const from = ref('')
const to = ref('')
const half = ref(false)
const reason = ref('')
const busy = ref(false)
const msg = ref('')
const touched = ref(false)

const input = computed<LeaveInput>(() => ({ type: type.value, from: from.value, to: half.value ? from.value : to.value || from.value, halfDay: half.value, reason: reason.value }))
const check = computed(() =>
  validateLeave(input.value, {
    emp: { _id: props.empId, name: props.empName },
    policy: lv.policy,
    holidayOf: lv.holidayOf,
    today: lv.today,
    requests: lv.rows.filter((r) => r.employeeId === props.empId),
    join: lv.joinOf(props.empId),
    noPast: noPast.value,
    afterAbsences: noPast.value,
    // the days already taken automatically for absences count against the balance, like on the tiles
    ...(lv.autoFor(props.empId) || {}),
  }),
)
const preview = computed(() => {
  const v = check.value.value
  if (!from.value || !v.days) return ''
  const skipped = v.skipped.length ? ` ${v.skipped.length} day${v.skipped.length === 1 ? '' : 's'} skipped (${[...new Set(v.skipped.map((s) => s.why))].join(', ')}).` : ''
  return `${v.days} day${v.days === 1 ? '' : 's'} of ${LEAVE_TYPE_INFO[type.value as keyof typeof LEAVE_TYPE_INFO]?.label.toLowerCase() || 'leave'}.${skipped}`
})
/** Annual is not offered to a person whose Annual leave has not started (validateLeave still refuses it for any day before their start). */
const types = computed(() => LEAVE_TYPES.filter((t) => t !== 'annual' || !lv.annualHeld(props.empId)))
const max = computed(() => addDays(lv.today, 366))

async function send() {
  touched.value = true
  msg.value = ''
  if (!check.value.ok) return
  busy.value = true
  const r = await props.submit(input.value)
  busy.value = false
  if (r.ok) {
    toast(r.message)
    type.value = ''
    from.value = ''
    to.value = ''
    half.value = false
    reason.value = ''
    touched.value = false
  } else msg.value = r.message
}
</script>

<template>
  <form class="kform" style="grid-template-columns: 1fr" :data-testid="testid || 'leave-form'" @submit.prevent="send">
    <div class="kf">
      <label id="lf-type">Type of leave</label>
      <div class="krow" role="group" aria-labelledby="lf-type">
        <button v-for="t in types" :key="t" class="chp" :class="{ on: type === t }" type="button" :aria-pressed="type === t" :data-type="t" @click="type = t">{{ LEAVE_TYPE_INFO[t].label }}</button>
      </div>
    </div>
    <div class="sb-dates">
      <div class="kf"><label for="lf-from">{{ half ? 'Day' : 'From' }}</label><input id="lf-from" v-model="from" class="inp" type="date" :min="lv.policy.from || undefined" :max="max" /></div>
      <div v-if="!half" class="kf"><label for="lf-to">To</label><input id="lf-to" v-model="to" class="inp" type="date" :min="from || undefined" :max="max" /></div>
    </div>
    <label class="krow" style="gap: 8px; font-size: 13px"><input v-model="half" type="checkbox" /> Half day (one day only)</label>
    <div class="kf"><label for="lf-reason">Reason</label><textarea id="lf-reason" v-model="reason" class="inp ta" rows="3" maxlength="300" placeholder="At least 5 characters" /></div>
    <div v-if="preview" class="sb-prev" data-testid="leave-preview">{{ preview }}</div>
    <div v-if="touched && check.errors.length" class="sb-errs" role="alert" data-testid="leave-errors"><div v-for="e in check.errors" :key="e">{{ e }}</div></div>
    <div v-if="msg" class="sb-errs" role="alert" data-testid="leave-msg">{{ msg }}</div>
    <div class="krow"><button class="btn pri" type="submit" :disabled="busy" :title="tip" data-testid="leave-send">{{ busy ? 'Sending' : 'Send request' }}</button></div>
  </form>
</template>
