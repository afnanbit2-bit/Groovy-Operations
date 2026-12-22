<script setup lang="ts">
// Balances tab of the Leave workspace (leave rules v2 mock "Balances"): one row per active person with the three types as half-day squares (solid = requested, striped = taken
// automatically, orange hatch = pending). A row opens in place: the days taken automatically (an approver can reverse one, with a reason) and the requested leave.
// Everything comes from logic/leave.ts allocate(), the same function payroll uses.
import { computed, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import Icon from './Icon.vue'
import LeaveAv from './LeaveAv.vue'
import LeaveCells from './LeaveCells.vue'
import { useLeaveStore } from '@/stores/leave'
import { useToast } from '@/composables'
import { ASK_REVERSE, LEAVE_TYPE_INFO, dayText, type LeaveRow } from '@/logic/leave'
import { PAID_TYPES, TYPE_NAME, boardFilter, boardRows, boardStats, nf, plural, type BoardRow } from '@/logic/leaveBoard'
import { autoReason, dayShort } from '@/logic/leaveWords'
import { whenText } from '@/logic/dates'
import type { EmployeeRecord } from '@/data/types'

const props = defineProps<{ people: EmployeeRecord[] }>()
const lv = useLeaveStore()
const router = useRouter()
const toast = useToast()

const all = computed(() =>
  boardRows(
    props.people.map((e) => ({ id: e.name, name: e.employee_name, dept: e.department || 'No department', role: e.designation || '', join: lv.joinOf(e.name) })),
    lv.rows,
    lv.policy,
    lv.year,
    (id) => (lv.autoWanted && lv.autoStatus === 'ready' ? { absences: lv.absences[id] || [], adjustments: lv.adjustments } : undefined),
    lv.today,
  ).sort((a, b) => a.person.name.localeCompare(b.person.name)),
)
const stats = computed(() => boardStats(all.value))
const out = computed(() => all.value.filter(outOf).length)
const autoSum = computed(() => all.value.reduce((a, r) => a + r.auto, 0))
const f = reactive({ q: '', dept: '', need: false })
const depts = computed(() => [...new Set(all.value.map((r) => r.person.dept))].sort())
const list = computed(() => boardFilter(all.value, f))
const open = ref('')
const pol = computed(() => lv.policy)
const sub = computed(() => {
  const a = (t: 'annual' | 'casual' | 'sick') => (pol.value.allowance[t] == null ? 'no' : String(pol.value.allowance[t]))
  return `Year ${lv.year}. Each person gets ${a('annual')} Annual, ${a('casual')} Casual and ${a('sick')} Sick days. Each square is a half-day.`
})
const lc = (r: BoardRow, t: (typeof PAID_TYPES)[number]) => (r.zero.includes(t) ? 'z' : r.low.includes(t) ? 'lo' : '')
const outOf = (r: BoardRow) => (r.zero.includes('annual') || !!r.annualFrom) && r.zero.includes('casual')
const annualDone = (r: BoardRow) => r.zero.includes('annual') && !r.zero.includes('casual')
const span = (r: LeaveRow) => (r.to !== r.from ? `${whenText(r.from)} to ${whenText(r.to)}` : whenText(r.from))
const clear = () => Object.assign(f, { q: '', dept: '', need: false })
const asked = (id: string) => lv.rows.filter((r) => r.employeeId === id && r.status === 'approved').reduce((a, r) => a + (r.days || 0), 0)
const waiting = (id: string) => lv.rows.filter((r) => r.employeeId === id && r.status === 'pending').length

function toggle(id: string) {
  open.value = open.value === id ? '' : id
  rv.date = ''
  if (open.value) void lv.loadSlips(id)
}

// reversing a day taken automatically
const rv = reactive({ date: '', reason: '', err: '', busy: false, confirm: false })
function askReverse(date: string) {
  Object.assign(rv, { date, reason: '', err: '', busy: false, confirm: false })
}
async function doReverse(empId: string) {
  if (rv.busy) return
  if (rv.reason.trim().length < 5) {
    rv.err = 'A reason is needed. It goes in the Change Log.'
    return
  }
  rv.busy = true
  rv.err = ''
  const r = await lv.reverse(empId, rv.date, rv.reason, { confirmApproved: rv.confirm })
  rv.busy = false
  if (r.needsConfirm) {
    rv.confirm = true
    rv.err = r.message
    return
  }
  if (!r.ok) {
    rv.err = r.message
    return
  }
  rv.date = ''
  toast(r.message)
}
</script>

<template>
  <div class="la-stack" data-testid="leave-balances">
    <div class="la-phead">
      <div>
        <div class="la-eyebrow">Leave</div>
        <h2>Leave balances</h2>
        <p class="la-sub">{{ sub }}</p>
      </div>
      <button class="btn out" type="button" data-testid="to-policy" @click="router.push('/policy')"><Icon name="sliders" :size="14" />Leave rules</button>
    </div>
    <div class="la-g4">
      <div class="la-stat"><div class="la-eyebrow">People</div><div class="v la-num">{{ stats.people }}</div><div class="s">in {{ stats.departments }} {{ stats.departments === 1 ? 'department' : 'departments' }}</div></div>
      <div class="la-stat" :class="{ hot: out }"><div class="la-eyebrow">Out of paid leave</div><div class="v la-num">{{ out }}</div><div class="s">next absence is docked</div></div>
      <div class="la-stat"><div class="la-eyebrow">Auto-deducted</div><div class="v la-num" data-testid="auto-sum">{{ nf(autoSum) }}</div><div class="s">days, all types</div></div>
      <div class="la-stat"><div class="la-eyebrow">Pending</div><div class="v la-num">{{ stats.pending }}</div><div class="s">requests to decide</div></div>
    </div>
    <div v-if="lv.autoWanted && lv.autoStatus === 'unread'" class="la-note warn" role="status" data-testid="auto-unread"><Icon name="alert" :size="16" /><span>Some attendance days could not be read, so days taken automatically are not counted below. Balances look higher than they are. Reload to try again.</span></div>
    <div v-else-if="lv.autoWanted && lv.autoStatus !== 'ready'" class="la-note" role="status"><Icon name="info" :size="16" /><span>Reading attendance days. Days taken automatically show in a moment.</span></div>
    <div class="la-fbar">
      <input v-model="f.q" class="inp q" type="search" placeholder="Search people" aria-label="Search people" data-testid="bal-search" />
      <select v-model="f.dept" class="inp" aria-label="Department" data-testid="bal-dept"><option value="">All departments</option><option v-for="d in depts" :key="d" :value="d">{{ d }}</option></select>
      <button class="chp" :class="{ on: f.need }" type="button" :aria-pressed="f.need" data-testid="bal-need" @click="f.need = !f.need">Needs attention</button>
      <div class="la-legend"><span><i />Requested</span><span><i class="a" />Auto-deducted</span><span><i class="p" />Pending</span><span><i class="l" />Left</span></div>
    </div>
    <div class="la-list" role="list">
      <div v-if="!list.length" class="la-empty" data-testid="bal-empty"><b>No one matches</b>Try a different name or department.<div style="margin-top: 12px"><button class="btn out" type="button" @click="clear">Clear filters</button></div></div>
      <template v-else>
        <div class="la-thead" aria-hidden="true"><span>Person</span><span>Annual</span><span>Casual</span><span>Sick</span><span /></div>
        <div v-for="r in list" :key="r.person.id" class="la-brow-wrap" role="listitem">
          <button class="la-brow" type="button" :data-person="r.person.id" :aria-expanded="open === r.person.id" :aria-label="(open === r.person.id ? 'Hide' : 'Show') + ' leave for ' + r.person.name" @click="toggle(r.person.id)">
            <div class="la-who">
              <LeaveAv :name="r.person.name" :size="36" />
              <div class="t">
                <b>{{ r.person.name }}</b><small>{{ r.person.dept }}{{ r.person.role ? ' · ' + r.person.role : '' }}</small>
                <div class="la-flags">
                  <span v-if="outOf(r)" class="la-pill r">Out of paid leave: absences are docked</span>
                  <span v-else-if="annualDone(r)" class="la-pill a">Annual used up: Casual is next</span>
                  <span v-else-if="r.zero.length || r.low.length" class="la-pill a">{{ r.zero.length ? 'None left: ' : 'Low: ' }}{{ (r.zero.length ? r.zero : r.low).map((t) => TYPE_NAME[t]).join(', ') }}</span>
                  <span v-if="r.auto" class="la-pill auto" data-testid="auto-chip">{{ nf(r.auto) }} auto-deducted</span>
                  <span v-if="r.pendingRequests" class="la-pill o">{{ r.pendingRequests }} pending</span>
                </div>
              </div>
            </div>
            <div v-for="t in PAID_TYPES" :key="t" class="la-bc">
              <span class="lbl">{{ TYPE_NAME[t] }}</span>
              <span v-if="t === 'annual' && r.annualFrom" class="cap"><span class="la-pill n" data-testid="annual-from">Annual from {{ dayText(r.annualFrom) }}</span></span>
              <template v-else>
              <LeaveCells :line="r.bal[t]" :type="t" size="sm" />
              <span class="cap">
                <b class="la-num" :class="lc(r, t)">{{ r.bal[t].allowance == null ? 'Not set' : nf(Math.max(0, r.bal[t].remaining ?? 0)) + ' left' }}</b>
                <span class="la-num">{{ r.bal[t].used ? nf(r.bal[t].used) + ' requested' : '' }}{{ r.bal[t].used && r.bal[t].auto ? ', ' : '' }}{{ r.bal[t].auto ? nf(r.bal[t].auto) + ' auto' : '' }}{{ r.bal[t].pending ? (r.bal[t].used || r.bal[t].auto ? ', ' : '') + nf(r.bal[t].pending) + ' pending' : '' }}</span>
              </span>
              </template>
            </div>
            <span class="la-rowact" aria-hidden="true"><Icon name="back" :size="15" :style="{ transform: open === r.person.id ? 'rotate(-90deg)' : 'rotate(180deg)' }" /></span>
          </button>
          <div v-if="open === r.person.id" class="la-exp" :data-testid="'exp-' + r.person.id">
            <div v-for="e in lv.autoEvents(r.person.id)" :key="e.d" class="la-ev" :class="{ rev: e.reversed }" :data-auto="e.d">
              <div class="top">
                <b>
                  <span v-if="e.taken[0] || e.backOn" class="la-tag" :style="{ '--c': `var(--la-t-${e.taken[0]?.type || e.backOn})`, '--hz': `var(--la-hz-${e.taken[0]?.type || e.backOn})` }"><i /></span>
                  {{ e.taken[0] ? TYPE_NAME[e.taken[0].type] : e.backOn ? TYPE_NAME[e.backOn] : 'Absence' }} · {{ dayShort(e.d) }}
                </b>
                <span class="acts">
                  <span v-if="e.reversed" class="la-pill n">Reversed</span>
                  <template v-else-if="e.taken[0]">
                    <span class="la-pill auto">Auto-deducted</span>
                    <span v-if="lv.lockOf(r.person.id, e.d) === 'paid'" class="la-lock" data-testid="locked"><Icon name="lock" :size="12" />Locked, pay run closed</span>
                    <button v-else-if="lv.canDecide" class="btn out sm" type="button" :data-reverse="e.d" @click="askReverse(e.d)">Reverse</button>
                  </template>
                  <span v-else class="la-pill r">Cut from pay</span>
                </span>
              </div>
              <div class="sub">{{ autoReason(e, lv.policy) }}{{ e.taken[0] && !e.reversed ? '' : '' }}</div>
              <div v-if="rv.date === e.d" class="la-rev" data-testid="reverse-form">
                <label :for="'rv-' + e.d"><b>Reason for reversing*</b></label>
                <span class="la-sub" style="margin: 0">{{ e.taken.reduce((a, x) => a + x.days, 0) }} day goes back on {{ e.taken[0] ? TYPE_NAME[e.taken[0].type] : '' }}. Saved with your name.</span>
                <input :id="'rv-' + e.d" v-model="rv.reason" class="inp" maxlength="300" placeholder="For example: approved on the paper register" data-testid="reverse-reason" @keydown.enter.prevent="doReverse(r.person.id)" />
                <div v-if="rv.err" class="la-err" role="alert" data-testid="reverse-err">{{ rv.err }}</div>
                <div class="row"><button class="btn out" type="button" @click="rv.date = ''">Cancel</button><button class="btn pri" type="button" data-testid="reverse-go" :disabled="rv.busy" @click="doReverse(r.person.id)">{{ rv.confirm ? 'Reverse anyway' : 'Reverse this absence' }}</button></div>
              </div>
            </div>
            <div v-if="lv.askAnother" class="la-hint" data-testid="reverse-ask" style="margin: 8px 0 0">{{ ASK_REVERSE }}</div>
            <div v-if="lv.notListed" class="la-hint" style="margin: 8px 0 0">You are not on the list of people who approve leave, so days cannot be reversed from here.</div>
            <div class="la-ev" data-testid="requested-leave">
              <div class="top"><b>Requested leave</b><span class="la-pill o">{{ waiting(r.person.id) ? waiting(r.person.id) + ' pending' : 'Approved' }}</span></div>
              <div class="sub">{{ asked(r.person.id) ? nf(asked(r.person.id)) + ' days across all types' : 'No approved requests this year' }}</div>
              <div v-for="q in lv.rows.filter((x) => x.employeeId === r.person.id).slice(0, 5)" :key="q._id" class="sub">{{ LEAVE_TYPE_INFO[q.type]?.label || q.type }} · {{ span(q) }} · {{ q.halfDay ? 'half day' : plural(q.days, 'day') }} · {{ q.status }}</div>
            </div>
            <div v-if="outOf(r)" class="la-note warn" style="margin-top: 8px"><Icon name="alert" :size="16" /><span>{{ r.person.name }} has no {{ r.annualFrom ? '' : 'Annual or ' }}Casual left. A day without leave is an absence and pay is docked.</span></div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>
