<script setup lang="ts">
// Balances tab of the Leave workspace (approved mock "Leave balances"): one row per active person with used / pending / left for each paid type as half-day squares,
// half-days taken and unpaid days. Search, department filter and "Needs attention". A row opens the person's drawer (rings and history).
// Adjusting a balance needs a stored adjustment record and rules for it; neither exists, so the button is shown disabled and says so.
import { computed, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import Dialog from './Dialog.vue'
import Icon from './Icon.vue'
import LeaveAv from './LeaveAv.vue'
import LeaveCells from './LeaveCells.vue'
import LeaveRing from './LeaveRing.vue'
import { useLeaveStore } from '@/stores/leave'
import { useSession } from '@/auth/session'
import { LEAVE_TYPE_INFO, leaveYearWords, type LeaveRow } from '@/logic/leave'
import { PAID_TYPES, TYPE_NAME, boardFilter, boardRows, boardStats, halfDaysFromDays, nf, plural, type BoardRow } from '@/logic/leaveBoard'
import { whenText } from '@/logic/dates'
import type { EmployeeRecord } from '@/data/types'

const props = defineProps<{ people: EmployeeRecord[] }>()
const lv = useLeaveStore()
const session = useSession()
const router = useRouter()
const isOwner = computed(() => session.role.value === 'owner')
const NEEDS_RULES = 'Needs a rules change'

const all = computed(() =>
  boardRows(
    props.people.map((e) => ({ id: e.name, name: e.employee_name, dept: e.department || 'No department', role: e.designation || '' })),
    lv.rows,
    lv.policy,
    lv.year,
  ).sort((a, b) => a.person.name.localeCompare(b.person.name)),
)
const stats = computed(() => boardStats(all.value))
const f = reactive({ q: '', dept: '', need: false })
const depts = computed(() => [...new Set(all.value.map((r) => r.person.dept))].sort())
const list = computed(() => boardFilter(all.value, f))
const open = ref('')
const sel = computed(() => all.value.find((r) => r.person.id === open.value) || null)
const history = computed(() => lv.rows.filter((r) => r.employeeId === open.value).slice().sort((a, b) => String(b.from).localeCompare(String(a.from))))
const pol = computed(() => lv.policy)
const sub = computed(() => {
  const a = (t: 'annual' | 'casual' | 'sick') => (pol.value.allowance[t] == null ? 'no' : String(pol.value.allowance[t]))
  return `Leave year ${leaveYearWords(lv.year, pol.value.yearStart)}. Each person gets ${a('annual')} Annual, ${a('casual')} Casual and ${a('sick')} Sick days. Each square is a half-day.`
})
const lc = (r: BoardRow, t: (typeof PAID_TYPES)[number]) => (r.zero.includes(t) ? 'z' : r.low.includes(t) ? 'lo' : '')
const names = (ts: string[]) => ts.map((t) => TYPE_NAME[t as keyof typeof TYPE_NAME]).join(', ')
const span = (r: LeaveRow) => (r.to !== r.from ? `${whenText(r.from)} to ${whenText(r.to)}` : whenText(r.from))
const STATUS: Record<string, [string, string]> = { approved: ['Approved', 'o'], pending: ['Pending', 'a'], rejected: ['Declined', 'n'], cancelled: ['Cancelled', 'n'] }
const clear = () => Object.assign(f, { q: '', dept: '', need: false })
</script>

<template>
  <div class="la-stack" data-testid="leave-balances">
    <div class="la-phead">
      <div>
        <div class="la-eyebrow">Leave</div>
        <h2>Leave balances</h2>
        <p class="la-sub">{{ sub }}</p>
      </div>
      <button class="btn out" type="button" data-testid="to-policy" @click="router.push('/policy')"><Icon name="sliders" :size="14" />Allowance rules</button>
    </div>
    <div class="la-g4">
      <div class="la-stat"><div class="la-eyebrow">People</div><div class="v la-num">{{ stats.people }}</div><div class="s">in {{ stats.departments }} {{ stats.departments === 1 ? 'department' : 'departments' }}</div></div>
      <div class="la-stat" :class="{ hot: stats.noneLeft }"><div class="la-eyebrow">None left</div><div class="v la-num">{{ stats.noneLeft }}</div><div class="s">out of paid days in a type</div></div>
      <div class="la-stat"><div class="la-eyebrow">Pending</div><div class="v la-num">{{ stats.pending }}</div><div class="s">requests to decide</div></div>
      <div class="la-stat"><div class="la-eyebrow">Half-days taken</div><div class="v la-num">{{ stats.halves }}</div><div class="s">approved, all types</div></div>
    </div>
    <div class="la-fbar">
      <input v-model="f.q" class="inp q" type="search" placeholder="Search people" aria-label="Search people" data-testid="bal-search" />
      <select v-model="f.dept" class="inp" aria-label="Department" data-testid="bal-dept"><option value="">All departments</option><option v-for="d in depts" :key="d" :value="d">{{ d }}</option></select>
      <button class="chp" :class="{ on: f.need }" type="button" :aria-pressed="f.need" data-testid="bal-need" @click="f.need = !f.need">Needs attention</button>
      <div class="la-legend"><span><i />Used</span><span><i class="p" />Pending</span><span><i class="l" />Left</span></div>
    </div>
    <div class="la-list" role="list">
      <div v-if="!list.length" class="la-empty" data-testid="bal-empty"><b>No one matches</b>Try a different name or department.<div style="margin-top: 12px"><button class="btn out" type="button" @click="clear">Clear filters</button></div></div>
      <template v-else>
        <div class="la-thead" aria-hidden="true"><span>Person</span><span>Annual</span><span>Casual</span><span>Sick</span><span>Half-days</span><span>Unpaid</span><span /></div>
        <button v-for="r in list" :key="r.person.id" class="la-brow" type="button" role="listitem" :data-person="r.person.id" :aria-label="'Open ' + r.person.name" @click="open = r.person.id">
          <div class="la-who">
            <LeaveAv :name="r.person.name" :size="36" />
            <div class="t">
              <b>{{ r.person.name }}</b><small>{{ r.person.dept }}{{ r.person.role ? ' · ' + r.person.role : '' }}</small>
              <div class="la-flags">
                <span v-if="r.zero.length" class="la-pill r">None left: {{ names(r.zero) }}</span>
                <span v-else-if="r.low.length" class="la-pill a">Low: {{ names(r.low) }}</span>
                <span v-if="r.pendingRequests" class="la-pill o">{{ r.pendingRequests }} pending</span>
              </div>
            </div>
          </div>
          <div v-for="t in PAID_TYPES" :key="t" class="la-bc">
            <span class="lbl">{{ TYPE_NAME[t] }}</span>
            <LeaveCells :line="r.bal[t]" :type="t" size="sm" />
            <span class="cap">
              <b class="la-num" :class="lc(r, t)">{{ r.bal[t].allowance == null ? 'Not set' : nf(Math.max(0, r.bal[t].remaining ?? 0)) + ' left' }}</b>
              <span class="la-num">{{ r.bal[t].used ? nf(r.bal[t].used) + ' used' : '' }}{{ r.bal[t].pending ? ' · ' + nf(r.bal[t].pending) + ' pending' : '' }}</span>
            </span>
          </div>
          <div class="la-hc"><small>Half-days</small><b class="la-num">{{ r.halves }}</b></div>
          <div class="la-hc"><small>Unpaid</small><b class="la-num">{{ r.unpaid ? nf(r.unpaid) + ' d' : '0' }}</b></div>
          <span v-if="isOwner" class="la-rowact" aria-hidden="true"><Icon name="pencil" :size="15" /></span>
          <span v-else class="la-rowact" aria-hidden="true"><Icon name="back" :size="15" style="transform: rotate(180deg)" /></span>
        </button>
      </template>
    </div>
    <div v-if="!isOwner" class="la-note"><Icon name="lock" :size="16" /><span>Only owners adjust balances. Open a person to see their history.</span></div>

    <Dialog v-if="sel" :title="sel.person.name + ' leave'" drawer @close="open = ''">
      <div class="la-stack" data-testid="leave-drawer">
        <div class="la-who"><LeaveAv :name="sel.person.name" :size="42" /><div class="t"><b style="font-size: 15px">{{ sel.person.name }}</b><small>{{ sel.person.dept }}{{ sel.person.role ? ' · ' + sel.person.role : '' }}</small></div></div>
        <div v-if="sel.zero.length || sel.low.length || sel.pendingRequests" class="la-flags">
          <span v-if="sel.zero.length" class="la-pill r">None left: {{ names(sel.zero) }}</span>
          <span v-else-if="sel.low.length" class="la-pill a">Low: {{ names(sel.low) }}</span>
          <span v-if="sel.pendingRequests" class="la-pill o">{{ sel.pendingRequests }} pending</span>
        </div>
        <div class="la-rings">
          <div v-for="t in PAID_TYPES" :key="t" class="la-rg">
            <LeaveRing :line="sel.bal[t]" />
            <span class="tt la-tag" :style="{ '--c': `var(--la-t-${t})`, '--hz': `var(--la-hz-${t})` }"><i />{{ TYPE_NAME[t] }}</span>
            <span class="hh la-num">{{ sel.bal[t].allowance == null ? 'Not set' : nf(halfDaysFromDays(sel.bal[t].remaining ?? 0)) + ' half-days left' }}</span>
            <span class="hh la-num" style="color: var(--muted)">{{ sel.halvesBy[t] }} taken</span>
          </div>
        </div>
        <div class="la-note"><Icon name="info" :size="16" /><span>{{ sel.halves }} approved half-days this leave year{{ sel.unpaid ? '. Unpaid: ' + plural(sel.unpaid, 'day') + ' docked' : '' }}. Pending counts against the balance.</span></div>
        <div v-if="isOwner">
          <button class="btn out" type="button" disabled :title="NEEDS_RULES" data-testid="adjust-balance"><Icon name="pencil" :size="14" />Adjust balance</button>
          <p class="la-hint" style="margin: 6px 0 0">{{ NEEDS_RULES }}: an adjustment needs a stored record and its own rules, and neither exists yet.</p>
        </div>
        <div v-else class="la-note"><Icon name="lock" :size="16" /><span>Only owners adjust balances.</span></div>
        <div>
          <h3 style="margin: 0 0 6px; font-size: 15px">History</h3>
          <div class="la-hist">
            <div v-for="r in history" :key="r._id" class="la-hr">
              <span class="la-tag" :style="{ '--c': `var(--la-t-${r.type})`, '--hz': `var(--la-hz-${r.type})` }"><i /><b>{{ LEAVE_TYPE_INFO[r.type]?.label || r.type }} · {{ span(r) }}</b></span>
              <span class="la-pill" :class="STATUS[r.status]?.[1] || 'n'">{{ STATUS[r.status]?.[0] || r.status }}</span>
              <small>{{ r.halfDay ? 'Half day (0.5)' : plural(r.days, 'day') }}</small>
            </div>
            <div v-if="!history.length" class="la-empty" style="padding: 16px 0"><b>No leave yet</b>Requests show here once they are made.</div>
          </div>
        </div>
      </div>
    </Dialog>
  </div>
</template>
