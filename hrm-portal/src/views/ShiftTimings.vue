<script setup lang="ts">
// Shift Timings (mock shift-timings). Department defaults (seven templates), who has none, who has a personal shift, and the rules in plain words.
// Reads hrm_policies/main always. SAVE writes it exactly as the main app does (stores/shifts.ts) and only runs with VITE_SHIFT_SETTINGS_WRITE
// (default ON, =off turns it off); owners only (Afnan, Ammar). Managers read.
import { computed, onMounted, reactive, ref, watch } from 'vue'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import { useShiftsStore } from '@/stores/shifts'
import { useDepartmentsStore } from '@/stores/departments'
import { useAttendanceStore } from '@/stores/attendance'
import { useSession } from '@/auth/session'
import { useToast } from '@/composables'
import { whyOff } from '@/data/offReasons'
import * as S from '@/logic/shifts'
import * as D from '@/logic/departments'
import { fmtDate } from '@/logic/format'
import { isActiveEmployee } from '@/logic/active'
import LoaderLogo from '@/components/LoaderLogo.vue'

const sh = useShiftsStore()
const att = useAttendanceStore()
const ds = useDepartmentsStore()
const session = useSession()
const toast = useToast()
const DAYS: Array<[number, string]> = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']]
interface Form { start: string; end: string; lunchStart: string; lunchMinutes: number | string; chai1: string; chai2: string; chaiMin: number | string; graceLate: number | string; graceEarly: number | string; days: number[]; chaiTouched: boolean }
const forms = reactive<Record<string, Form>>({})
const reason = ref('')
const askFor = ref<S.TemplateKey | null>(null)
const err = ref('')
const busy = ref(false)

function fill() {
  for (const k of S.TEMPLATE_ORDER) {
    const t = sh.policy.templates[k]
    forms[k] = { start: t.start, end: t.end, lunchStart: t.lunchStart, lunchMinutes: t.lunchMinutes, chai1: t.chai[0]?.at ?? '', chai2: t.chai[1]?.at ?? '', chaiMin: t.chai[0]?.minutes ?? 20, graceLate: t.graceLate, graceEarly: t.graceEarly, days: [...t.workDays], chaiTouched: false }
  }
}
onMounted(async () => {
  await Promise.all([sh.load(), ds.load(true)])
  fill()
})
watch(() => att.rawPolicy, fill)

const num = (v: number | string) => (v === '' || v === null ? NaN : Number(v))
function build(): Record<string, S.TemplateInput> {
  const out: Record<string, S.TemplateInput> = {}
  for (const k of S.TEMPLATE_ORDER) {
    const f = forms[k],
      orig = sh.policy.templates[k]
    const chai: S.Chai[] = []
    ;[f.chai1, f.chai2].forEach((at, i) => {
      if (!at && !orig.chai[i]) return
      chai.push({ at, minutes: f.chaiTouched || !orig.chai[i] ? num(f.chaiMin) : orig.chai[i].minutes })
    })
    out[k] = { start: f.start, end: f.end, lunchStart: f.lunchStart, lunchMinutes: num(f.lunchMinutes), chai, workDays: [...f.days].sort(), graceLate: num(f.graceLate), graceEarly: num(f.graceEarly) }
  }
  return out
}
const preview = (k: S.TemplateKey) => {
  const f = forms[k]
  if (!f || !S.timeOk(f.start) || !S.timeOk(f.end)) return 'Fill in the start and end.'
  const early = S.minOf(f.end) - (num(f.graceEarly) || 0)
  const hm = (m: number) => S.time12(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'))
  return `Currently ${S.time12(f.start)} to ${S.time12(f.end)}. Late after ${hm((S.minOf(f.start) + (num(f.graceLate) || 0)) % 1440)}.` + (num(f.graceEarly) ? ` Early leave counts before ${hm(early)}.` : ` Leaving before ${S.time12(f.end)} counts as an early leave.`)
}
// Built-in departments plus every stored one, under the template it really uses (stores/departments.ts holds the Departments page's document; a change there shows here at once).
const groups = computed(() => D.shiftGroups(ds.config))
const deptsOf = (k: S.TemplateKey) => groups.value.byTemplate[k]
const countOf = (k: S.TemplateKey) => att.people.filter((p) => isActiveEmployee(p) && S.matchDept(p.department, sh.policy)?.template === k).length
const toggleDay = (k: string, d: number) => {
  const f = forms[k]
  f.days = f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d]
}

function ask(k: S.TemplateKey) {
  err.value = ''
  const p = sh.plan(build())
  if (!p.ok) {
    toast(p.errors[0])
    return
  }
  if (!p.changed.length) {
    toast('No change.')
    return
  }
  reason.value = ''
  askFor.value = k
}
async function confirm() {
  busy.value = true
  const r = await sh.save(build(), reason.value)
  busy.value = false
  if (r.ok) {
    askFor.value = null
    toast(r.message)
    fill()
  } else err.value = r.message
}
const changedNames = computed(() => {
  const p = sh.plan(build())
  return p.ok ? p.changed.map((k) => S.TEMPLATE_LABELS[k]).join(', ') : ''
})
const pol = computed(() => sh.policy)
const rules = computed(() => {
  const p = pol.value
  const o = p.ot
  return [
    'Work week is Monday to Saturday by default. Sunday and public holidays are off, and nobody is marked absent or late on them.',
    `Late grace is ${p.graceLate} minutes after the shift start unless a department says otherwise. ${p.lateCountBeforeAbsent} lates count as 1 absent.`,
    `An early leave is an exit before the shift end, less the early-leave grace. The exit is the last punch typed Out (an In after it means no exit). When the machine sent only In punches, the last punch counts as the exit only from the middle of the shift on; an earlier last punch is a lunch or chai punch and the day is a missing punch-out, not an early leave. One early leave counts at most ${p.earlyLeaveMaxMinutes} minutes; a longer day is still one early leave and is marked needs review. ${p.earlyLeaveCountBeforeAbsent} early leaves count as 1 absent, and so do ${p.missingOutCountBeforeAbsent} missing punch-outs.` + (p.earlyLeaveDeductFrom ? ` These are deducted for days from ${fmtDate(p.earlyLeaveDeductFrom)}.` : ' They are not deducted yet: no deduction start date is set.'),
    'Lunch time is taken off the day when the hourly rate is worked out. Chai breaks are paid and not tracked.',
    `Overtime counts only when the last punch-out is more than ${o.thresholdMinutes} minutes after the shift end. It is counted ${o.countFrom === 'afterThreshold' ? 'after those minutes' : 'from the shift end'}, rounded down to ${o.roundMinutes} minutes, and every day waits for Mustafa, Ammar or Afnan to approve it. It does not apply to piece-rate staff, to people with no grade, or to grade ${o.minGrade} and above.`,
    'A personal shift on the employee record beats the department shift, which beats the default (' + S.time12(p.rawDefaultStart) + ' to ' + S.time12(p.rawDefaultEnd) + ').',
  ]
})
</script>

<template>
  <div class="pgw" data-testid="shift-timings">
    <LoaderLogo v-if="sh.status === 'loading' || sh.status === 'idle'" label="Loading shift timings" />
    <NeedsRules v-else-if="att.baseStatus === 'denied'" title="This login cannot read the shift settings" text="The rules let owners and managers read hrm_policies." />
    <div v-else-if="sh.status === 'error'" class="bn red" role="alert"><span>Could not load the shift timings. Check your connection and try again.</span></div>
    <template v-else>
      <div v-if="!pol.active" class="bn amber" role="status" data-testid="tpl-off"><span>Shift templates are OFF. Everyone follows the old fixed times, so the timings below are shown but not used until the switch is on in GRVY Ops, Policy Engine.</span></div>
      <div v-if="!sh.countFrom.matches" class="bn amber" role="status" data-testid="ot-countfrom"><span>{{ sh.countFrom.text }}</span></div>
      <div v-if="pol.invalid.length" class="bn amber" role="status"><span>{{ pol.invalid.length }} saved setting(s) could not be read and use the decided default: {{ pol.invalid.slice(0, 3).join(', ') }}.</span></div>

      <div class="kcols2">
        <section v-for="k in S.TEMPLATE_ORDER" :key="k" class="kcard" :data-tpl="k">
          <div class="kch"><b>{{ S.TEMPLATE_LABELS[k] }} (<span :data-testid="'tpl-depts-' + k">{{ deptsOf(k).length ? deptsOf(k).join(', ') : 'no departments' }}</span>)</b></div>
          <div v-if="forms[k]" class="kcb">
            <div class="kform">
              <div class="kf"><label :for="k + '-s'">Start</label><input :id="k + '-s'" v-model="forms[k].start" class="inp" type="time" :disabled="!sh.isOwner" /></div>
              <div class="kf"><label :for="k + '-e'">End</label><input :id="k + '-e'" v-model="forms[k].end" class="inp" type="time" :disabled="!sh.isOwner" /></div>
              <div class="kf"><label :for="k + '-l'">Lunch at</label><input :id="k + '-l'" v-model="forms[k].lunchStart" class="inp" type="time" :disabled="!sh.isOwner" /></div>
              <div class="kf"><label :for="k + '-lm'">Lunch minutes</label><input :id="k + '-lm'" v-model="forms[k].lunchMinutes" class="inp" type="number" min="0" max="240" :disabled="!sh.isOwner" /></div>
              <div class="kf"><label :for="k + '-c1'">Chai 1 at</label><input :id="k + '-c1'" v-model="forms[k].chai1" class="inp" type="time" :disabled="!sh.isOwner" /></div>
              <div class="kf"><label :for="k + '-c2'">Chai 2 at</label><input :id="k + '-c2'" v-model="forms[k].chai2" class="inp" type="time" :disabled="!sh.isOwner" /></div>
              <div class="kf"><label :for="k + '-cm'">Chai minutes (each)</label><input :id="k + '-cm'" v-model="forms[k].chaiMin" class="inp" type="number" min="0" max="120" :disabled="!sh.isOwner" @input="forms[k].chaiTouched = true" /><span class="hnt">Paid, not tracked</span></div>
              <div class="kf"><label :for="k + '-g'">Late grace (minutes)</label><input :id="k + '-g'" v-model="forms[k].graceLate" class="inp" type="number" min="0" max="240" :disabled="!sh.isOwner" /></div>
              <div class="kf"><label :for="k + '-ge'">Early-leave grace (minutes)</label><input :id="k + '-ge'" v-model="forms[k].graceEarly" class="inp" type="number" min="0" max="240" :disabled="!sh.isOwner" /><span class="hnt">0 = no grace</span></div>
            </div>
            <div style="margin-top: 12px"><span class="muted" style="font-size: 12px">Work days</span><div class="krow" style="gap: 4px 12px; margin-top: 4px"><label v-for="d in DAYS" :key="d[0]" class="chk"><input type="checkbox" :checked="forms[k].days.includes(d[0])" :disabled="!sh.isOwner" @change="toggleDay(k, d[0])" /> {{ d[1] }}</label></div></div>
            <div class="sb-prev" data-prev style="margin-top: 12px">{{ preview(k) }}</div>
            <div class="krow" style="margin-top: 12px"><button class="btn pri" type="button" :disabled="!sh.isOwner" :title="whyOff({ ownerOnly: !sh.isOwner, off: !sh.writeOn })" :data-save="k" @click="ask(k)">Save</button><span class="muted" style="font-size: 12px">{{ countOf(k) }} {{ countOf(k) === 1 ? 'person uses' : 'people use' }} this shift</span></div>
          </div>
        </section>
      </div>

      <section class="kcard" data-testid="tpl-custom"><div class="kch"><b>Custom ({{ groups.custom.length }})</b></div><div class="kcb">
        <div v-for="c in groups.custom" :key="c.name" class="sb-row" :data-custom-dept="c.name"><div class="g"><b>{{ c.name }}</b><small>{{ S.time12(c.start) }} to {{ S.time12(c.end) }}, {{ c.lunchMinutes }} minutes lunch</small></div></div>
        <div v-if="!groups.custom.length" class="muted" style="font-size: 12.5px">No department has its own custom times. Set one on the Departments page.</div>
      </div></section>
      <section class="kcard" data-testid="tpl-default"><div class="kch"><b>Uses default ({{ groups.useDefault.length }})</b></div><div class="kcb">
        <div v-for="n in groups.useDefault" :key="n" class="sb-row" :data-default-dept="n"><div class="g"><b>{{ n }}</b><small>No shift set: {{ S.time12(pol.rawDefaultStart) }} to {{ S.time12(pol.rawDefaultEnd) }} (Policy default)</small></div></div>
        <div v-if="!groups.useDefault.length" class="muted" style="font-size: 12.5px">Every department has a shift.</div>
      </div></section>
      <section class="kcard"><div class="kch"><b>No shift assigned ({{ sh.noShift.length }})</b></div><div class="kcb" data-testid="no-shift">
        <div v-for="p in sh.noShift" :key="p.id" class="sb-row"><div class="g"><b>{{ p.name }}</b><small>{{ p.department || 'No department' }}: {{ p.reason }}</small></div></div>
        <div v-if="!sh.noShift.length" class="emp"><b>Everyone has a department shift</b></div>
        <p class="muted" style="font-size: 12px; margin: 8px 0 0">People without a department that matches a shift follow the default shift until one is set on their employee record in GRVY Ops.</p>
      </div></section>
      <section class="kcard"><div class="kch"><b>Personal shifts ({{ sh.overrides.length }})</b></div><div class="kcb" data-testid="overrides">
        <div v-for="p in sh.overrides" :key="p.id" class="sb-row"><div class="g"><b>{{ p.name }}</b><small>{{ p.department }}</small></div><span class="t2" style="font-size: 12.5px">{{ S.time12(p.start) }} to {{ S.time12(p.end) }}</span></div>
        <div v-if="!sh.overrides.length" class="emp"><b>No personal shifts</b></div>
        <p class="muted" style="font-size: 12px; margin: 8px 0 0">A personal shift is set on the employee record and beats the department shift. Shown here to read, set in GRVY Ops.</p>
      </div></section>
      <section class="kcard"><div class="kch"><b>Rules in force</b></div><div class="kcb"><ul style="margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; font-size: 13px; line-height: 1.45" data-testid="rules"><li v-for="r in rules" :key="r">{{ r }}</li></ul></div></section>
    </template>

    <Dialog v-if="askFor" :title="`Change shift timings for ${changedNames}?`" @close="askFor = null">
      <p style="margin: 0 0 10px; font-size: 13px">This will notify all employees. Write why.</p>
      <div class="kform" style="grid-template-columns: 1fr"><div class="kf"><label for="st-reason">Reason</label><textarea id="st-reason" v-model="reason" class="inp ta" rows="3" maxlength="300" /></div></div>
      <div v-if="err" class="se-err" role="alert" data-testid="save-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-close @click="askFor = null">Back</button><button class="btn pri" type="button" :disabled="busy" data-testid="save-ok" :title="whyOff({ off: !sh.writeOn })" @click="confirm">Save shift timings</button></template>
    </Dialog>
  </div>
</template>
