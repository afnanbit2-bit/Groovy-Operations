<script setup lang="ts">
// The Leave card of Policy Engine (approved mock "Policy"): the three yearly allowances as tiles, how days are counted, and the switch, start date and leave year start.
// Everyone who can open Policy sees it; only owners edit. Every change is saved ONE KEY AT A TIME through the policy store's saveCard (the same parse, reason, change log
// and notice as every other setting), so each key has its own line in the Change Log.
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import { useDefsStore } from '@/stores/policy'
import { useToast } from '@/composables'
import { leavePolicy, leaveYearStartOf } from '@/logic/leave'
import { PAID_TYPES, MONTH_NAMES, TYPE_NAME, daysInMonthMax, halfDayRule, yearRule } from '@/logic/leaveBoard'
import { fmtDate } from '@/logic/format'

const ps = useDefsStore()
const toast = useToast()
const KEYS = { annual: 'leaveDaysAnnual', casual: 'leaveDaysCasual', sick: 'leaveDaysSick' } as const

const pol = computed(() => leavePolicy(ps.doc))
const editing = ref(false)
const reason = ref('')
const err = ref('')
const busy = ref(false)
const draft = ref({ on: false, from: '', annual: 0, casual: 0, sick: 0, month: 1, day: 1 })

const stored = computed(() => ({
  on: ps.valueOf('leaveActive') === true,
  from: String(ps.valueOf('leaveFrom') ?? ''),
  annual: Number(ps.valueOf(KEYS.annual)) || 0,
  casual: Number(ps.valueOf(KEYS.casual)) || 0,
  sick: Number(ps.valueOf(KEYS.sick)) || 0,
  ys: leaveYearStartOf(ps.valueOf('leaveYearStart')),
}))
const shown = computed(() => {
  if (!editing.value) return { on: stored.value.on, from: stored.value.from, annual: stored.value.annual, casual: stored.value.casual, sick: stored.value.sick }
  return draft.value
})
const tileDays = (t: 'annual' | 'casual' | 'sick') => shown.value[t]
const ysDraft = computed(() => String(draft.value.month).padStart(2, '0') + '-' + String(draft.value.day).padStart(2, '0'))
// the rule lines follow what is being edited, so the owner sees the effect before saving
const viewPol = computed(() => {
  const p = leavePolicy({ ...ps.doc, leaveActive: shown.value.on, leaveFrom: shown.value.from, leaveDaysAnnual: shown.value.annual, leaveDaysCasual: shown.value.casual, leaveDaysSick: shown.value.sick, leaveYearStart: editing.value ? ysDraft.value : stored.value.ys })
  return p
})
const yr = computed(() => yearRule(viewPol.value))
const countsFrom = computed(() => (shown.value.from ? fmtDate(shown.value.from) : ''))
const canEdit = computed(() => ps.isOwner)
const dayOptions = computed(() => Array.from({ length: daysInMonthMax(draft.value.month) }, (_, i) => i + 1))

function start() {
  const [m, d] = stored.value.ys.split('-').map(Number)
  draft.value = { on: stored.value.on, from: stored.value.from, annual: stored.value.annual, casual: stored.value.casual, sick: stored.value.sick, month: m, day: d }
  reason.value = ''
  err.value = ''
  editing.value = true
}
function cancel() {
  editing.value = false
  err.value = ''
}
function step(t: 'annual' | 'casual' | 'sick', by: number) {
  draft.value = { ...draft.value, [t]: Math.max(0, Math.min(366, draft.value[t] + by)) }
}
function setMonth(m: number) {
  draft.value = { ...draft.value, month: m, day: Math.min(draft.value.day, daysInMonthMax(m)) }
}
const mirrorBusy = ref(false)
async function syncMirror() {
  mirrorBusy.value = true
  const r = await ps.syncLeaveMirror()
  mirrorBusy.value = false
  toast(r.message)
}
async function save() {
  if (busy.value) return
  const changes: Array<[string, string]> = []
  if (draft.value.on !== stored.value.on) changes.push(['leaveActive', String(draft.value.on)])
  if (draft.value.from !== stored.value.from) changes.push(['leaveFrom', draft.value.from])
  if (ysDraft.value !== stored.value.ys) changes.push(['leaveYearStart', ysDraft.value])
  for (const t of PAID_TYPES) if (draft.value[t] !== stored.value[t]) changes.push([KEYS[t], String(draft.value[t])])
  if (!changes.length) {
    editing.value = false
    return toast('No change.')
  }
  if (!reason.value.trim()) {
    err.value = 'Write the reason for the change. Nothing was saved.'
    return
  }
  busy.value = true
  err.value = ''
  let done = 0
  for (const [k, v] of changes) {
    const r = await ps.saveCard(k, v, reason.value)
    if (!r.ok) {
      err.value = (done ? done + ' of ' + changes.length + ' changes were saved. ' : '') + r.message
      busy.value = false
      return
    }
    done++
  }
  busy.value = false
  editing.value = false
  toast(changes.length === 1 ? 'Leave rules saved.' : changes.length + ' leave rules saved.')
}
</script>

<template>
  <div class="la-stack" data-testid="leave-card">
    <div class="la-phead">
      <div>
        <div class="la-eyebrow">Policy Engine</div>
        <h2>Leave</h2>
        <p class="la-sub">Yearly paid days for each type and how half-days are counted. Everyone who can open Policy sees this. Only owners change it.</p>
      </div>
      <button v-if="canEdit && !editing" class="btn pri" type="button" data-testid="leave-edit" :disabled="!ps.writeOn" :title="ps.writeOn ? '' : 'Saving from here is switched off'" @click="start"><Icon name="pencil" :size="14" />Edit leave rules</button>
    </div>

    <div v-if="ps.mirrorNotice || (ps.mirrorStale && canEdit)" class="la-note" role="status" data-testid="mirror-notice" style="flex-wrap: wrap">
      <Icon name="info" :size="16" />
      <span style="flex: 1 1 220px">{{ ps.mirrorNotice || 'Workers cannot see their leave days yet. Update the copy they read so My leave shows days left.' }}</span>
      <button v-if="canEdit" class="btn out sm" type="button" data-testid="mirror-sync" :disabled="!ps.writeOn || mirrorBusy" @click="syncMirror">Update worker copy</button>
    </div>

    <div class="la-card">
      <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 14px; flex-wrap: wrap">
        <span class="la-dot" :class="{ off: !shown.on }" />
        <b>{{ shown.on ? 'Leave is on' : 'Leave is off' }}</b>
        <span class="la-sub" style="margin: 0">{{ shown.on ? (countsFrom ? 'since ' + countsFrom : 'from the first day') : 'nothing can be requested' }}</span>
      </div>
      <div class="la-g3">
        <div v-for="t in PAID_TYPES" :key="t" class="la-tile" :data-tile="t" :style="{ '--c': `var(--la-t-${t})`, '--hz': `var(--la-hz-${t})` }">
          <div class="tn"><span class="la-sw" /> {{ TYPE_NAME[t] }} leave</div>
          <div class="big la-num">{{ tileDays(t) }}<small>days a year</small></div>
          <template v-if="tileDays(t) > 0">
            <span class="la-cells full" :style="{ '--c': `var(--la-t-${t})`, '--hz': `var(--la-hz-${t})` }" aria-hidden="true"><i v-for="n in Math.min(tileDays(t) * 2, 40)" :key="n" /></span>
            <div class="eq">Half-day = 0.5 day, so up to <b>{{ tileDays(t) * 2 }} half-days</b> a year</div>
          </template>
          <div v-else class="la-note warn"><Icon name="alert" :size="16" /><span>0 means not set. This type cannot be requested.</span></div>
          <div v-if="editing" class="la-step" role="group" :aria-label="TYPE_NAME[t] + ' days'">
            <button type="button" aria-label="One day less" :disabled="draft[t] <= 0" @click="step(t, -1)"><Icon name="minus" :size="16" /></button>
            <output class="la-num">{{ draft[t] }}</output>
            <button type="button" aria-label="One day more" :disabled="draft[t] >= 366" @click="step(t, 1)"><Icon name="plus" :size="16" /></button>
          </div>
        </div>
      </div>
    </div>

    <div class="la-card">
      <h3>How days are counted</h3>
      <p class="la-hint">The same wording shows on My leave and the request form.</p>
      <div class="la-rules">
        <div class="la-rule"><div class="ico"><Icon name="half" :size="17" /></div><div><b>A half-day counts 0.5</b><span>{{ halfDayRule(viewPol) }}</span></div></div>
        <div class="la-rule"><div class="ico"><Icon name="coins" :size="17" /></div><div><b>Unpaid half-days have no cap</b><span>Unpaid leave has no yearly allowance. Each unpaid half-day docks 0.5 day of pay.</span></div></div>
        <div class="la-rule"><div class="ico"><Icon name="calx" :size="17" /></div><div><b>{{ countsFrom ? 'Leave counts from ' + countsFrom : 'Leave counts from the first day' }}</b><span>Days before this date are not counted. Approved paid leave is never treated as an absence.</span></div></div>
        <div class="la-rule" data-testid="year-rule"><div class="ico"><Icon name="cal" :size="17" /></div><div><b>{{ yr.title }}</b><span>{{ yr.body }}</span></div></div>
      </div>
    </div>

    <div class="la-card">
      <h3>Switch and dates</h3>
      <p class="la-hint">Turning leave off stops new requests. Nothing already approved is deleted.</p>
      <div class="la-frow">
        <div class="l"><b>Leave Active</b><span>When off, attendance and payroll behave exactly as before.</span></div>
        <button v-if="editing" class="la-sw-btn" type="button" role="switch" :aria-checked="draft.on" aria-label="Leave Active" data-testid="leave-on" @click="draft = { ...draft, on: !draft.on }" />
        <span v-else class="la-pill o">{{ stored.on ? 'On' : 'Off' }}</span>
      </div>
      <div class="la-frow">
        <div class="l"><b>Leave Starts On</b><span>Leave counts only for days on or after this date. Blank counts from the first day.</span></div>
        <input v-if="editing" v-model="draft.from" class="inp" type="date" aria-label="Leave starts on" data-testid="leave-from" />
        <b v-else class="la-num">{{ stored.from ? fmtDate(stored.from) : 'Not set' }}</b>
      </div>
      <div class="la-frow">
        <div class="l"><b>Leave year starts on</b><span>The day each leave year begins. Yearly days start fresh on it. 1 Jan is the calendar year.</span></div>
        <div v-if="editing" style="display: flex; gap: 8px" role="group" aria-label="Leave year start">
          <select class="inp" aria-label="Month" data-testid="ys-month" :value="draft.month" @change="setMonth(+($event.target as HTMLSelectElement).value)"><option v-for="(m, i) in MONTH_NAMES" :key="m" :value="i + 1">{{ m }}</option></select>
          <select v-model.number="draft.day" class="inp" aria-label="Day" data-testid="ys-day"><option v-for="d in dayOptions" :key="d" :value="d">{{ d }}</option></select>
        </div>
        <b v-else class="la-num" data-testid="ys-shown">{{ yr.title.replace('The leave year starts on ', '').replace('The leave year is the calendar year', '1 Jan') }}</b>
      </div>
      <div v-if="editing" class="la-frow" style="align-items: flex-end">
        <div class="l" style="flex: 1 1 260px">
          <b><label for="la-why">Reason for the change*</label></b><span>Saved in the Change Log.</span>
          <input id="la-why" v-model="reason" class="inp" style="width: 100%; margin-top: 6px" maxlength="300" placeholder="For example: accountant confirmed the leave year starts in April" data-testid="leave-reason" />
          <div v-if="err" class="la-err" role="alert" data-testid="leave-err">{{ err }}</div>
        </div>
        <div style="display: flex; gap: 8px"><button class="btn out" type="button" @click="cancel">Cancel</button><button class="btn pri" type="button" data-testid="leave-save" :disabled="busy" @click="save">Save changes</button></div>
      </div>
    </div>
  </div>
</template>
