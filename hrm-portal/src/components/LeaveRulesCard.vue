<script setup lang="ts">
// The Leave card of Policy Engine (leave rules v2 mock "Edit leave rules"): days a year, half-days (count and a monthly cap), what happens on an absence (auto-deduct, the fixed
// order), when leave opens and the leave year, who approves, and the Change Log. Everyone who can open Policy sees it; only owners edit. Every change is saved ONE KEY AT A TIME
// through the policy store's saveCard (the same parse, reason, change log and notice as every other setting), so each key has its own line in the Change Log.
// Nothing about probation, pro-rating, carry-over, payout, notice or a doctor's note lives here: the owner rejected them.
import { computed, onMounted, ref } from 'vue'
import Icon from './Icon.vue'
import { useDefsStore } from '@/stores/policy'
import { useEmployeesStore } from '@/stores/employees'
import { useToast } from '@/composables'
import { ANNUAL_AFTER_MAX, APPROVERS_MAX, approversOf, leaveCan, leavePolicy, leaveYearStartOf } from '@/logic/leave'
import { PAID_TYPES, MONTH_NAMES, TYPE_NAME, daysInMonthMax, halfDayRule, yearRule } from '@/logic/leaveBoard'
import { fmtDate } from '@/logic/format'
import { isActiveEmployee } from '@/logic/active'

const ps = useDefsStore()
const emps = useEmployeesStore()
const toast = useToast()
const KEYS = { annual: 'leaveDaysAnnual', casual: 'leaveDaysCasual', sick: 'leaveDaysSick' } as const
const LEAVE_LOG = new Set(['leaveActive', 'leaveFrom', 'leaveYearStart', 'leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick', 'leaveHalfDayValue', 'leaveHalfDayMonthlyCap', 'leaveAutoDeduct', 'leaveAnnualAfterMonths', 'leaveApprovers'])
const LABEL: Record<string, string> = { leaveActive: 'Leave Active', leaveFrom: 'Leave opens on', leaveYearStart: 'Leave year starts on', leaveDaysAnnual: 'Annual days a year', leaveDaysCasual: 'Casual days a year', leaveDaysSick: 'Sick days a year', leaveHalfDayValue: 'A half-day counts as', leaveHalfDayMonthlyCap: 'Most half-days a month', leaveAutoDeduct: 'Auto-deduct absences', leaveAnnualAfterMonths: 'Annual leave starts after (months)', leaveApprovers: 'Who approves leave' }

onMounted(() => { void emps.load() })

const pol = computed(() => leavePolicy(ps.doc))
const editing = ref(false)
const reason = ref('')
const err = ref('')
const busy = ref(false)
const pick = ref(false)
const pq = ref('')
const draft = ref({ on: false, from: '', annual: 0, casual: 0, sick: 0, month: 1, day: 1, hv: '0.5', cap: 1, auto: true, after: 12, appr: [] as string[] })

const stored = computed(() => ({
  on: ps.valueOf('leaveActive') === true,
  from: String(ps.valueOf('leaveFrom') ?? ''),
  annual: Number(ps.valueOf(KEYS.annual)) || 0,
  casual: Number(ps.valueOf(KEYS.casual)) || 0,
  sick: Number(ps.valueOf(KEYS.sick)) || 0,
  ys: leaveYearStartOf(ps.valueOf('leaveYearStart')),
  hv: pol.value.halfDayValue === 1 ? '1' : '0.5',
  cap: pol.value.halfDayMonthlyCap,
  auto: pol.value.autoDeduct,
  after: pol.value.annualAfter,
  appr: pol.value.approvers.slice(),
}))
const shown = computed(() => (editing.value ? draft.value : { on: stored.value.on, from: stored.value.from, annual: stored.value.annual, casual: stored.value.casual, sick: stored.value.sick, hv: stored.value.hv, cap: stored.value.cap, auto: stored.value.auto, after: stored.value.after, appr: stored.value.appr }))
const tileDays = (t: 'annual' | 'casual' | 'sick') => shown.value[t]
const ysDraft = computed(() => String(draft.value.month).padStart(2, '0') + '-' + String(draft.value.day).padStart(2, '0'))
// the rule lines follow what is being edited, so the owner sees the effect before saving
const viewPol = computed(() => leavePolicy({ ...ps.doc, leaveActive: shown.value.on, leaveFrom: shown.value.from, leaveDaysAnnual: shown.value.annual, leaveDaysCasual: shown.value.casual, leaveDaysSick: shown.value.sick, leaveHalfDayValue: shown.value.hv, leaveHalfDayMonthlyCap: shown.value.cap, leaveYearStart: editing.value ? ysDraft.value : stored.value.ys }))
const yr = computed(() => yearRule(viewPol.value))
const yearNow = computed(() => yr.value.title.replace('The leave year starts on ', '').replace('The leave year is the calendar year', '1 Jan'))
const canEdit = computed(() => ps.isOwner)
const dayOptions = computed(() => Array.from({ length: daysInMonthMax(draft.value.month) }, (_, i) => i + 1))

// who approves: 'owners' and login names. The picker lists the active people who have a login.
const people = computed(() => emps.rows.filter((e) => isActiveEmployee(e) && e.username).map((e) => ({ u: String(e.username).toLowerCase(), n: e.name || String(e.username), d: e.department || '' })))
const nameOf = (a: string) => (a === 'owners' ? 'Owners' : people.value.find((x) => x.u === a)?.n || a)
const pickList = computed(() => {
  const q = pq.value.trim().toLowerCase()
  const all = [{ u: 'owners', n: 'Owners', d: 'Afnan and Ammar' }, ...people.value]
  return all.filter((x) => draft.value.appr.indexOf(x.u) < 0 && (x.n + ' ' + x.u).toLowerCase().indexOf(q) >= 0).slice(0, 30)
})
const canSave = (u: string) => u === 'owners' || leaveCan(u)
const lastOne = computed(() => draft.value.appr.length <= 1)
const unsaveable = computed(() => shown.value.appr.filter((a) => !canSave(a)))
function addApprover(u: string) {
  if (draft.value.appr.length >= APPROVERS_MAX || draft.value.appr.indexOf(u) >= 0) return
  draft.value = { ...draft.value, appr: [...draft.value.appr, u] }
  pick.value = false
  pq.value = ''
}
function removeApprover(u: string) {
  if (lastOne.value) return
  draft.value = { ...draft.value, appr: draft.value.appr.filter((x) => x !== u) }
}

const changes = computed(() => {
  const out: Array<[string, string]> = []
  const d = draft.value
  const s = stored.value
  if (d.on !== s.on) out.push(['leaveActive', String(d.on)])
  if (d.from !== s.from) out.push(['leaveFrom', d.from])
  if (ysDraft.value !== s.ys) out.push(['leaveYearStart', ysDraft.value])
  for (const t of PAID_TYPES) if (d[t] !== s[t]) out.push([KEYS[t], String(d[t])])
  if (d.hv !== s.hv) out.push(['leaveHalfDayValue', d.hv])
  if (d.cap !== s.cap) out.push(['leaveHalfDayMonthlyCap', String(d.cap)])
  if (d.auto !== s.auto) out.push(['leaveAutoDeduct', String(d.auto)])
  if (d.after !== s.after) out.push(['leaveAnnualAfterMonths', String(d.after)])
  if (d.appr.join(',') !== s.appr.join(',')) out.push(['leaveApprovers', d.appr.join(',')])
  return out
})
const logRows = computed(() => ps.log.filter((l) => LEAVE_LOG.has(l.policyKey)).slice(0, 12))
const fmtVal = (k: string, v: unknown) => (k === 'leaveApprovers' ? approversOf(v).map(nameOf).join(', ') : k === 'leaveAutoDeduct' || k === 'leaveActive' ? (v === true || v === 'true' ? 'on' : 'off') : k === 'leaveHalfDayValue' ? (String(v) === '1' ? '1 full day' : '0.5 day') : k === 'leaveFrom' && v ? fmtDate(String(v)) : String(v === '' || v == null ? 'not set' : v))
const logWhen = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

function start() {
  const [m, d] = stored.value.ys.split('-').map(Number)
  draft.value = { on: stored.value.on, from: stored.value.from, annual: stored.value.annual, casual: stored.value.casual, sick: stored.value.sick, month: m, day: d, hv: stored.value.hv, cap: stored.value.cap, auto: stored.value.auto, after: stored.value.after, appr: stored.value.appr.slice() }
  reason.value = ''
  err.value = ''
  pick.value = false
  editing.value = true
}
function cancel() {
  editing.value = false
  pick.value = false
  err.value = ''
}
function step(t: 'annual' | 'casual' | 'sick', by: number) {
  draft.value = { ...draft.value, [t]: Math.max(0, Math.min(366, draft.value[t] + by)) }
}
function stepCap(by: number) {
  draft.value = { ...draft.value, cap: Math.max(0, Math.min(31, draft.value.cap + by)) }
}
function stepAfter(by: number) {
  draft.value = { ...draft.value, after: Math.max(0, Math.min(ANNUAL_AFTER_MAX, draft.value.after + by)) }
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
  const list = changes.value
  if (!list.length) {
    editing.value = false
    return toast('No change.')
  }
  if (!reason.value.trim()) {
    err.value = 'A reason is needed. It goes in the Change Log. Nothing was saved.'
    return
  }
  busy.value = true
  err.value = ''
  let done = 0
  for (const [k, v] of list) {
    const r = await ps.saveCard(k, v, reason.value)
    if (!r.ok) {
      err.value = (done ? done + ' of ' + list.length + ' changes were saved. ' : '') + r.message
      busy.value = false
      return
    }
    done++
  }
  busy.value = false
  editing.value = false
  toast(list.length === 1 ? 'Leave rules saved.' : list.length + ' leave rules saved.')
}
</script>

<template>
  <div class="la-stack" data-testid="leave-card">
    <div class="la-phead">
      <div>
        <div class="la-eyebrow">Policy Engine</div>
        <h2>Leave</h2>
        <p class="la-sub">Every leave rule in one place. Everyone who can open Policy sees it. Only owners change it, with a reason, and each change goes in the Change Log.</p>
      </div>
      <button v-if="canEdit && !editing" class="btn pri" type="button" data-testid="leave-edit" :disabled="!ps.writeOn" :title="ps.writeOn ? '' : 'Saving from here is switched off'" @click="start"><Icon name="pencil" :size="14" />Edit leave rules</button>
    </div>

    <div v-if="ps.mirrorNotice || (ps.mirrorStale && canEdit)" class="la-note" role="status" data-testid="mirror-notice" style="flex-wrap: wrap">
      <Icon name="info" :size="16" />
      <span style="flex: 1 1 220px">{{ ps.mirrorNotice || 'Workers cannot see the current leave rules yet. Update the copy they read so My leave and Home show them.' }}</span>
      <button v-if="canEdit" class="btn out sm" type="button" data-testid="mirror-sync" :disabled="!ps.writeOn || mirrorBusy" @click="syncMirror">Update worker copy</button>
    </div>
    <div v-if="!canEdit" class="la-note" role="status"><Icon name="lock" :size="16" /><span>Read only for you. Owners change these rules.</span></div>

    <div class="la-card" data-testid="rules-days">
      <h3>Days a year</h3>
      <p class="la-hint">Paid days each person gets. Pending requests count against the balance.</p>
      <div class="la-g3">
        <div v-for="t in PAID_TYPES" :key="t" class="la-tile" :data-tile="t" :style="{ '--c': `var(--la-t-${t})`, '--hz': `var(--la-hz-${t})` }">
          <div class="tn"><span class="la-sw" /> {{ TYPE_NAME[t] }} leave</div>
          <div class="big la-num">{{ tileDays(t) }}<small>days a year</small></div>
          <span v-if="tileDays(t) > 0" class="la-cells full" :style="{ '--c': `var(--la-t-${t})`, '--hz': `var(--la-hz-${t})` }" aria-hidden="true"><i v-for="n in Math.min(tileDays(t) * 2, 40)" :key="n" /></span>
          <div v-else class="la-note warn"><Icon name="alert" :size="16" /><span>0 means not set. This type cannot be requested.</span></div>
          <div v-if="editing" class="la-step" role="group" :aria-label="TYPE_NAME[t] + ' days'">
            <button type="button" aria-label="One day less" :disabled="draft[t] <= 0" @click="step(t, -1)"><Icon name="minus" :size="16" /></button>
            <output class="la-num">{{ draft[t] }}</output>
            <button type="button" aria-label="One day more" :disabled="draft[t] >= 366" @click="step(t, 1)"><Icon name="plus" :size="16" /></button>
          </div>
        </div>
      </div>
      <div class="la-frow" data-testid="annual-after">
        <div class="l"><b>Annual leave starts after</b><span>Months of continuous service. 0 means from day one. Casual and Sick start on day one.</span></div>
        <div v-if="editing" class="la-step inline" role="group" aria-label="Annual leave starts after">
          <button type="button" aria-label="One month less" :disabled="draft.after <= 0" @click="stepAfter(-1)"><Icon name="minus" :size="16" /></button>
          <output class="la-num" data-testid="annual-after-val">{{ draft.after }}</output>
          <button type="button" aria-label="One month more" :disabled="draft.after >= ANNUAL_AFTER_MAX" @click="stepAfter(1)"><Icon name="plus" :size="16" /></button>
          <span class="la-hint" style="margin: 0">months</span>
        </div>
        <b v-else class="la-num" data-testid="annual-after-shown">{{ stored.after }} {{ stored.after === 1 ? 'month' : 'months' }}</b>
      </div>
    </div>

    <div class="la-card" data-testid="rules-half">
      <h3>Half-days</h3>
      <p class="la-hint">A half-day takes part of a day from the type the person picks. {{ halfDayRule(viewPol) }}</p>
      <div class="la-frow">
        <div class="l"><b>A half-day counts as</b><span>Taken from the yearly days of that type.</span></div>
        <select v-if="editing" v-model="draft.hv" class="inp" aria-label="A half-day counts as" data-testid="half-value"><option value="0.5">0.5 day</option><option value="1">1 full day</option></select>
        <b v-else class="la-num">{{ stored.hv === '1' ? '1 full day' : '0.5 day' }}</b>
      </div>
      <div class="la-frow">
        <div class="l"><b>Most half-days a month</b><span>For each person. A second one in the same month is refused.</span></div>
        <div v-if="editing" class="la-step inline" role="group" aria-label="Most half-days a month">
          <button type="button" aria-label="One less" :disabled="draft.cap <= 0" @click="stepCap(-1)"><Icon name="minus" :size="16" /></button>
          <output class="la-num" data-testid="half-cap">{{ draft.cap }}</output>
          <button type="button" aria-label="One more" :disabled="draft.cap >= 31" @click="stepCap(1)"><Icon name="plus" :size="16" /></button>
          <span class="la-hint" style="margin: 0">a month</span>
        </div>
        <b v-else class="la-num" data-testid="half-cap-shown">{{ stored.cap }} a month</b>
      </div>
    </div>

    <div class="la-card" data-testid="rules-absent">
      <h3>When someone is absent</h3>
      <p class="la-hint">A full day with no punch and no request. Late and short days are never taken from leave.</p>
      <div class="la-frow">
        <div class="l"><b>Auto-deduct absences from leave</b><span>With no request, 1 day comes off Annual, then Casual.</span></div>
        <button v-if="editing" class="la-sw-btn" type="button" role="switch" :aria-checked="draft.auto" aria-label="Auto-deduct absences from leave" data-testid="auto-on" @click="draft = { ...draft, auto: !draft.auto }" />
        <span v-else class="la-pill" :class="stored.auto ? 'o' : 'n'">{{ stored.auto ? 'On' : 'Off' }}</span>
      </div>
      <div class="la-frow" :class="{ dim: !shown.auto }" data-testid="auto-order">
        <div class="l"><b>Order days are taken</b><span>Fixed. It follows the order below.</span></div>
        <ol class="la-chain">
          <li><i>1</i><b>Annual</b><span>Taken first, 1 day, once Annual has started</span></li>
          <li><i>2</i><b>Casual</b><span>Taken when Annual is used up, 1 day</span></li>
          <li><i>3</i><b>Absence</b><span>Both used up: the day is an absence and pay is cut</span></li>
        </ol>
      </div>
      <div class="la-note"><Icon name="info" :size="16" /><span>Sick leave is only by request. It is never taken automatically.</span></div>
    </div>

    <div class="la-card" data-testid="rules-year">
      <h3>Leave year and opening</h3>
      <p class="la-hint">Leave is built now but not served to anyone before the opening date.</p>
      <div class="la-frow">
        <div class="l"><b>Leave opens on</b><span>Workers see their days left from this date.</span></div>
        <input v-if="editing" v-model="draft.from" class="inp" type="date" aria-label="Leave opens on" data-testid="leave-from" />
        <b v-else class="la-num">{{ stored.from ? fmtDate(stored.from) : 'Not set' }}</b>
      </div>
      <div class="la-frow">
        <div class="l"><b>Leave year starts on</b><span data-testid="year-rule">Balances start fresh on this day each year. Now: {{ yearNow }}.</span></div>
        <div v-if="editing" style="display: flex; gap: 8px" role="group" aria-label="Leave year start">
          <select class="inp" aria-label="Month" data-testid="ys-month" :value="draft.month" @change="setMonth(+($event.target as HTMLSelectElement).value)"><option v-for="(m, i) in MONTH_NAMES" :key="m" :value="i + 1">{{ m }}</option></select>
          <select v-model.number="draft.day" class="inp" aria-label="Day" data-testid="ys-day"><option v-for="d in dayOptions" :key="d" :value="d">{{ d }}</option></select>
        </div>
        <b v-else class="la-num" data-testid="ys-shown">{{ yearNow }}</b>
      </div>
      <div class="la-frow">
        <div class="l"><b>Leave Active</b><span>When off, attendance and payroll behave exactly as before. Nothing already approved is deleted.</span></div>
        <button v-if="editing" class="la-sw-btn" type="button" role="switch" :aria-checked="draft.on" aria-label="Leave Active" data-testid="leave-on" @click="draft = { ...draft, on: !draft.on }" />
        <span v-else class="la-pill" :class="stored.on ? 'o' : 'n'">{{ stored.on ? 'On' : 'Off' }}</span>
      </div>
    </div>

    <div class="la-card" data-testid="rules-approvers">
      <h3>Who approves leave</h3>
      <p class="la-hint">{{ editing ? 'Anyone listed sees the approvals. Only Ammar, Afnan and Mustafa can save a decision or reverse an auto-deducted absence. At least one person is needed.' : 'Anyone listed sees the approvals. Only Ammar, Afnan and Mustafa can save a decision or reverse an auto-deducted absence.' }}</p>
      <div class="la-chips">
        <span v-for="a in shown.appr" :key="a" class="la-chip" :data-approver="a">{{ nameOf(a) }}<button v-if="editing" type="button" :aria-label="'Remove ' + nameOf(a)" :disabled="lastOne" @click="removeApprover(a)"><Icon name="x" :size="12" /></button></span>
        <button v-if="editing" class="btn out sm" type="button" data-testid="appr-add" :disabled="draft.appr.length >= APPROVERS_MAX" @click="pick = !pick"><Icon name="plus" :size="13" />Add person</button>
      </div>
      <p v-if="editing && lastOne" class="la-hint" style="margin: 8px 0 0">This is the last approver, so it cannot be removed. Add someone else first.</p>
      <div v-if="editing && pick" class="la-pick" data-testid="appr-pick">
        <input v-model="pq" class="inp" type="search" placeholder="Search people" aria-label="Search people" />
        <button v-for="x in pickList" :key="x.u" type="button" class="prow" :data-pick="x.u" @click="addApprover(x.u)"><span>{{ x.n }}</span><small>{{ x.u === 'owners' ? x.d : canSave(x.u) ? x.d : (x.d ? x.d + ' · ' : '') + 'Needs a rules change to save' }}</small><Icon name="plus" :size="14" /></button>
        <div v-if="!pickList.length" class="la-hint" style="padding: 10px 4px; margin: 0">{{ pq.trim() ? 'Nobody matches "' + pq.trim() + '".' : 'Everyone is already an approver.' }}</div>
      </div>
      <div v-if="unsaveable.length" class="la-note warn" data-testid="appr-rules-note"><Icon name="alert" :size="16" /><span>{{ unsaveable.map(nameOf).join(', ') }} can see the approval queue, but the database rules still only let Afnan, Ammar and Mustafa save a decision. This list is enforced on the screens, not in the rules.</span></div>
    </div>

    <div v-if="editing" class="la-card" data-testid="rules-save">
      <div class="la-frow" style="align-items: flex-end">
        <div class="l" style="flex: 1 1 260px">
          <b><label for="la-why">Reason for the change*</label></b><span>Saved in the Change Log. {{ changes.length ? changes.length + ' change' + (changes.length === 1 ? '' : 's') + ' not saved yet.' : 'No changes yet.' }}</span>
          <input id="la-why" v-model="reason" class="inp" style="width: 100%; margin-top: 6px" maxlength="300" placeholder="For example: Ammar set the days to 7, 5 and 7" data-testid="leave-reason" />
          <div v-if="err" class="la-err" role="alert" data-testid="leave-err">{{ err }}</div>
        </div>
        <div style="display: flex; gap: 8px"><button class="btn out" type="button" @click="cancel">Cancel</button><button class="btn pri" type="button" data-testid="leave-save" :disabled="busy" @click="save">Save changes</button></div>
      </div>
    </div>

    <div class="la-card" data-testid="rules-log">
      <h3>Change Log</h3>
      <p class="la-hint">Latest first. Includes absences reversed by an approver.</p>
      <div v-if="!logRows.length" class="la-empty" style="padding: 18px 0"><b>No leave rule has been changed yet</b>Changes show here with who made them and why.</div>
      <div v-for="l in logRows" :key="l._id" class="la-logrow"><b>{{ LABEL[l.policyKey] || l.policyKey }}</b><span>{{ fmtVal(l.policyKey, l.oldValue) }} to {{ fmtVal(l.policyKey, l.newValue) }}</span><small>{{ l.changedBy }} · {{ logWhen(l.changedAt) }}{{ l.reason ? ' · ' + l.reason : '' }}</small></div>
    </div>
  </div>
</template>
