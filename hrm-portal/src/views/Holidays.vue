<script setup lang="ts">
// Holidays (mock `holidays`). The list is hrm_policies/main.holidays, the same field the leave and attendance maths read. Everyone reads it; owners (Afnan, Ammar)
// can suggest a year from the `date-holidays` package, add by hand and save. A date that follows the moon can be saved as expected, then confirmed or moved a day on the saved list. SAVE runs only with VITE_HOLIDAYS_WRITE
// (default ON, =off turns it off). A worker sees the list without edit controls, read from the shared copy hrm_public/holidays (see stores/holidays.ts); until the worker-read rules are published a real worker session gets the "needs rules" state.
import { computed, onMounted, ref, watch } from 'vue'
import Dialog from '@/components/Dialog.vue'
import HolidayReminder from '@/components/HolidayReminder.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PageActions from '@/components/PageActions.vue'
import { whyOff } from '@/data/offReasons'
import Icon from '@/components/Icon.vue'
import { useHolidaysStore } from '@/stores/holidays'
import { useToast } from '@/composables'
import * as H from '@/logic/holidays'
import { fmtDate } from '@/logic/format'
import { stamp } from '@/logic/dates'
import LoaderLogo from '@/components/LoaderLogo.vue'

const hs = useHolidaysStore()
const toast = useToast()
const year = ref('')
const view = ref<'list' | 'calendar'>('list')
const calMonth = ref('')
const draft = ref<H.Draft | null>(null)
const busy = ref(false)
const askReason = ref(false)
const reason = ref('')
const err = ref('')

onMounted(async () => {
  await hs.load()
  year.value = hs.today.slice(0, 4)
  calMonth.value = hs.today.slice(0, 7)
  void hs.loadLog()
})
const years = computed(() => H.yearsOf(hs.list, hs.today))
const countOf = (y: string) => H.holidayGroups(hs.list).filter((g) => g.date.slice(0, 4) === y).length
const rows = computed(() => H.holidayGroups(hs.list).filter((g) => g.date.slice(0, 4) === year.value))
const canEdit = computed(() => hs.isOwner)
const isMoon = (g: H.HolidayGroup) => !!g.status || H.isMoonName(g.name)
const isPast = (g: H.HolidayGroup) => H.lastDay(g) < hs.today
const daysTxt = (n: number) => n + (n === 1 ? ' day' : ' days')
watch(year, (y) => {
  if (draft.value && draft.value.year !== y) draft.value = null
  if (y && calMonth.value.slice(0, 4) !== y) calMonth.value = y + '-' + (hs.today.slice(0, 4) === y ? hs.today.slice(5, 7) : '01')
})

async function suggest() {
  err.value = ''
  busy.value = true
  try {
    draft.value = await hs.suggest(year.value)
    toast('Suggested from the date-holidays package, from today on. Dates that depend on the moon are marked Expected: you can save now and confirm later.')
  } catch {
    toast('Could not load the holiday suggestions. Add the days by hand, or try again.')
  } finally {
    busy.value = false
  }
}
function addRow() {
  // Start from the saved list of this year (as Suggest does), never empty: an empty draft would remove every saved holiday on Save.
  if (!draft.value) draft.value = H.startDraft(year.value, hs.list, [])
  draft.value.rows.push(H.blankRow())
}
function edit(id: string, f: (r: H.DraftRow) => H.DraftRow) {
  if (!draft.value) return
  draft.value.rows = draft.value.rows.map((r) => (r.id === id ? f(r) : r))
  err.value = ''
}
const remove = (id: string) => draft.value && (draft.value.rows = draft.value.rows.filter((r) => r.id !== id))
function discard() {
  draft.value = null
  err.value = ''
}
function save() {
  const d = draft.value
  if (!d) return
  err.value = ''
  ask.value = null
  const p = H.planSave(hs.list, d, hs.today)
  if (!p.ok) {
    err.value = p.errors[0]
    return
  }
  if (!p.changed) {
    toast('No change.')
    return
  }
  reason.value = ''
  askReason.value = true
}
const plan = computed(() => (draft.value ? H.planSave(hs.list, draft.value, hs.today) : null))
/** Why Save is off, in words beside the button. '' = it can be pressed. */
const whySave = computed(() => {
  if (busy.value) return 'Saving now.'
  if (!hs.writeOn) return whyOff({ off: true }) || 'Saving is switched off here.'
  if (!plan.value) return ''
  if (!plan.value.ok) return "Can't save yet: " + plan.value.errors[0].replace(/\.?$/, '.')
  return plan.value.changed ? '' : 'Nothing has changed yet.'
})
// ---- confirm or move a saved holiday ----
const ask = ref<{ g: H.HolidayGroup; by: -1 | 0 | 1 } | null>(null)
const askErr = ref('')
const isAsked = (g: H.HolidayGroup) => !!ask.value && ask.value.g.name === g.name && ask.value.g.date === g.date
function askFor(g: H.HolidayGroup, by: -1 | 0 | 1) {
  askErr.value = ''
  ask.value = { g, by }
}
const movedTo = computed(() => (ask.value ? { ...ask.value.g, date: H.addDays(ask.value.g.date, ask.value.by) } : null))
async function go(status: H.HolidayStatus) {
  if (!ask.value || busy.value) return
  busy.value = true
  const r = await hs.mark(ask.value.g, ask.value.by, status)
  busy.value = false
  if (r.ok) {
    ask.value = null
    toast(r.message)
  } else askErr.value = r.message
}
const logText = (l: { oldValue?: unknown; newValue?: unknown }) => {
  const o = H.storedList({ holidays: l.oldValue })
  const n = H.storedList({ holidays: l.newValue })
  return H.holidayNotice(o, n) || H.holidaySummary(o, n)
}
const showLog = ref(5)
async function confirmSave() {
  if (!draft.value) return
  busy.value = true
  const r = await hs.save(draft.value, reason.value)
  busy.value = false
  if (r.ok) {
    askReason.value = false
    draft.value = null
    toast(r.message)
  } else err.value = r.message
}

const sourceTxt: Record<H.Source, [string, string]> = { saved: ['Saved', 'gray'], suggested: ['Suggested', 'blue'], manual: ['Added by hand', 'gray'] }

// ---- calendar month ----
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const calTitle = computed(() => (calMonth.value ? MONTHS[+calMonth.value.slice(5, 7) - 1] + ' ' + calMonth.value.slice(0, 4) : ''))
function moveMonth(by: number) {
  const [y, m] = calMonth.value.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  const next = d.toISOString().slice(0, 7)
  year.value = next.slice(0, 4)
  calMonth.value = next
}
const holMap = computed(() => {
  const m: Record<string, { name: string; exp: boolean }> = {}
  hs.list.forEach((h) => (m[h.date] = { name: m[h.date] ? m[h.date].name + ' and ' + h.name : h.name, exp: h.status === 'expected' || !!m[h.date]?.exp }))
  return m
})
const cells = computed(() => {
  if (!calMonth.value) return []
  const [y, m] = calMonth.value.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1))
  const lead = (first.getUTCDay() + 6) % 7 // Monday first
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const out: Array<{ iso: string; n: number; sun: boolean; hol?: { name: string; exp: boolean } } | null> = Array(lead).fill(null)
  for (let d = 1; d <= days; d++) {
    const iso = calMonth.value + '-' + String(d).padStart(2, '0')
    out.push({ iso, n: d, sun: H.isSunday(iso), hol: holMap.value[iso] })
  }
  return out
})
</script>

<template>
  <div class="pgw hol-pg" data-testid="holidays">
    <PageActions v-if="canEdit && hs.status === 'ready'">
      <button class="btn out" type="button" data-testid="add-holiday" @click="addRow">Add holiday</button>
      <button class="btn pri" type="button" data-testid="suggest" :disabled="busy" @click="suggest">Suggest holidays for {{ year }}</button>
    </PageActions>

    <LoaderLogo v-if="hs.status === 'loading' || hs.status === 'idle'" label="Loading holidays" />
    <NeedsRules v-else-if="hs.status === 'denied'" title="This login cannot read the holiday list" text="The list is shared from hrm_public/holidays, which needs the worker-read rules published first. Ask an owner to check your access." />
    <div v-else-if="hs.status === 'error'" class="bn red" role="alert"><span>Could not load the holidays. Check your connection and try again.</span></div>
    <template v-else>
      <div v-if="hs.isStaff && !hs.templatesOn" class="bn amber" role="status" data-testid="templates-off"><span>Shift templates are OFF, so the saved holidays are not applied yet: they only count on the days the department shift templates are in force (Shift Timings).</span></div>

      <HolidayReminder />

      <div class="sb-top">
        <div style="flex: 1; min-width: 0">
          <div class="tabs" role="tablist">
            <button v-for="y in years" :key="y" class="tab" :class="{ on: year === y }" role="tab" :aria-selected="year === y" type="button" :data-tab="y" @click="year = y">{{ y }}<span class="tc">{{ countOf(y) }}</span></button>
          </div>
        </div>
        <span class="sb-vt" role="group" aria-label="View"><button type="button" data-view="list" :class="{ on: view === 'list' }" @click="view = 'list'">List</button><button type="button" data-view="calendar" :class="{ on: view === 'calendar' }" @click="view = 'calendar'">Calendar</button></span>
      </div>

      <section v-if="draft && canEdit" class="kcard" data-testid="draft">
        <div class="kch"><b>Draft holiday list for {{ draft.year }}</b></div>
        <div class="kcb">
          <div style="margin-top: 10px">
            <div v-for="r in draft.rows" :key="r.id" class="sb-hol" :data-row="r.id" :data-moon="r.moon ? '1' : '0'">
              <label class="hol-f hol-n">Holiday<input class="inp" :value="r.name" aria-label="Holiday name" placeholder="Holiday name" maxlength="60" @input="edit(r.id, (x) => H.setRowName(x, ($event.target as HTMLInputElement).value))" /></label>
              <label class="hol-f">First day<input class="inp" type="date" :value="r.date" :aria-label="'Date for ' + (r.name || 'new holiday')" @change="edit(r.id, (x) => ({ ...x, date: ($event.target as HTMLInputElement).value }))" /></label>
              <label class="hol-f">Days<input class="inp" type="number" inputmode="numeric" min="1" :max="H.MAX_DAYS" :value="r.days" :aria-label="'Number of days for ' + (r.name || 'new holiday')" @input="edit(r.id, (x) => ({ ...x, days: Number(($event.target as HTMLInputElement).value) }))" /></label>
              <span class="hol-info">
                <span v-if="r.moon || r.source === 'manual'" class="hol-seg" role="group" :aria-label="'Is the date of ' + (r.name || 'this holiday') + ' certain?'">
                  <button type="button" data-expected :aria-pressed="r.expected" @click="edit(r.id, (x) => H.setRowExpected(x, true))">Expected</button>
                  <button type="button" data-confirmed :aria-pressed="!r.expected" @click="edit(r.id, (x) => H.setRowExpected(x, false))">Confirmed</button>
                </span>
                <span v-else class="pill gray">Fixed date</span>
                <small class="muted" style="font-size: 12px"><span data-source>{{ sourceTxt[r.source][0] }}</span>{{ r.date ? ', ' + H.dayName(r.date) : '' }}{{ r.moon && r.suggestedDate && r.date !== r.suggestedDate ? ', usual date ' + fmtDate(r.suggestedDate) : '' }}{{ r.date && r.days === 1 && H.isSunday(r.date) ? ', already a Sunday off' : '' }}</small>
              </span>
              <button class="btn out sm" type="button" data-remove :aria-label="'Remove ' + (r.name || 'row')" @click="remove(r.id)"><Icon name="x" :size="13" />Remove</button>
            </div>
            <div v-if="!draft.rows.length" class="emp"><b>No rows</b><p>Add a row to start.</p></div>
          </div>
          <div class="se-err" role="alert" data-testid="draft-error">{{ err }}</div>
          <div class="krow" style="margin-top: 12px">
            <button class="btn out" type="button" @click="addRow"><Icon name="plus" :size="14" />Add row</button>
            <span style="flex: 1" />
            <button class="btn out" type="button" data-testid="discard" @click="discard">Discard</button>
            <button class="btn pri" type="button" data-testid="save" :disabled="!!whySave" :aria-describedby="whySave ? 'hol-why' : undefined" @click="save">Save holidays</button>
          </div>
          <p v-if="whySave" id="hol-why" class="hol-why" role="status" data-testid="why-save">{{ whySave }}</p>
        </div>
      </section>

      <template v-if="view === 'list'">
        <section v-if="rows.length" class="kcard hol-list" data-testid="holiday-table">
          <div v-for="g in rows" :key="g.name + g.date" class="hol-row" :class="{ past: isPast(g) }" :data-date="g.date">
            <div class="hol-w"><b>{{ g.name }}</b><span class="muted">{{ H.dayName(g.date).slice(0, 3) }} {{ fmtDate(g.date) }}<template v-if="g.days > 1"> to {{ H.dayName(H.lastDay(g)).slice(0, 3) }} {{ fmtDate(H.lastDay(g)) }}</template>, {{ daysTxt(g.days) }}{{ g.days === 1 && H.isSunday(g.date) ? ' (Sunday off anyway)' : '' }}. {{ H.whenLabel(g.date, hs.today) }}.</span></div>
            <div class="hol-s" data-status>
              <template v-if="g.status === 'expected'"><span class="pill amber">{{ H.EXPECTED_EN }}</span><span class="hol-ur" lang="ur" dir="rtl">{{ H.EXPECTED_UR }}</span></template>
              <template v-else-if="isMoon(g)"><span class="pill green">Confirmed</span><span class="hol-ur" lang="ur" dir="rtl">{{ H.CONFIRMED_UR }}</span></template>
              <span v-else class="pill gray">Fixed date</span>
            </div>
            <div v-if="canEdit && isMoon(g)" class="hol-a" role="group" :aria-label="g.name">
              <button class="btn out" type="button" data-shift="-1" :aria-label="g.name + ', one day earlier'" @click="askFor(g, -1)">-1 day</button>
              <button v-if="g.status === 'expected'" class="btn pri" type="button" data-confirm :aria-label="'Confirm ' + g.name" @click="askFor(g, 0)">Confirm</button>
              <button class="btn out" type="button" data-shift="1" :aria-label="g.name + ', one day later'" @click="askFor(g, 1)">+1 day</button>
            </div>
            <div v-if="isAsked(g) && ask && movedTo" class="hol-ask" role="alertdialog" :aria-label="ask.by ? 'Move ' + g.name : 'Confirm ' + g.name" data-testid="hol-ask">
              <b>{{ ask.by ? 'Move ' + g.name + ' to ' : 'Confirm ' + g.name + ', ' }}{{ H.holidaySpan(movedTo) }}?</b>
              <span>{{ ask.by ? 'It moves the same holiday. Everyone gets a notice. Payslips already approved for these days do not change by themselves.' : 'Everyone gets a notice.' }}</span>
              <span v-if="askErr" class="se-err" role="alert" data-testid="ask-error">{{ askErr }}</span>
              <div class="hol-b">
                <template v-if="ask.by"><button class="btn pri" type="button" data-go="expected" :disabled="busy" @click="go('expected')">Move, still expected</button><button class="btn out" type="button" data-go="confirmed" :disabled="busy" @click="go('confirmed')">Move and confirm</button></template>
                <button v-else class="btn pri" type="button" data-go="confirmed" :disabled="busy" @click="go('confirmed')">Yes, confirm</button>
                <button class="btn out" type="button" data-go="no" @click="ask = null">Cancel</button>
              </div>
            </div>
          </div>
        </section>
        <section v-else-if="!draft" class="kcard"><div class="kcb"><div class="emp"><b>No holidays for {{ year }} yet</b><p>{{ canEdit ? 'Press "Suggest holidays for ' + year + '" to propose the public holidays. Dates that depend on the moon can be saved as expected.' : (hs.shared ? 'HR has not set them yet.' : 'HR has not shared the list yet.') }}</p></div></div></section>
      </template>
      <section v-else class="kcard" data-testid="calendar"><div class="kch"><b>{{ calTitle }}</b><span class="krow" style="gap: 6px"><button class="btn out sm" type="button" data-testid="cal-prev" @click="moveMonth(-1)">Previous</button><button class="btn out sm" type="button" data-testid="cal-next" @click="moveMonth(1)">Next</button></span></div>
        <div class="kcb"><div class="hol-cal" role="grid" :aria-label="calTitle">
          <span v-for="d in ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']" :key="d" class="hol-h" role="columnheader">{{ d }}</span>
          <template v-for="(c, i) in cells" :key="i">
            <span v-if="!c" class="hol-c blank" role="gridcell" />
            <span v-else class="hol-c" :class="{ sun: c.sun, hol: !!c.hol, today: c.iso === hs.today }" role="gridcell" :data-day="c.iso"><b>{{ c.n }}</b><small v-if="c.hol">{{ c.hol.name }}{{ c.hol.exp ? ' (expected)' : '' }}</small><small v-else-if="c.sun" class="muted">Off</small></span>
          </template>
        </div></div></section>

      <section v-if="hs.isStaff && hs.log && hs.log.length" class="kcard" data-testid="holiday-log"><div class="kch"><b>Change log</b></div><div class="kcb">
        <div v-for="(l, i) in hs.log.slice(0, showLog)" :key="l._id || i" class="hol-log"><b>{{ logText(l) }}</b><span class="muted">{{ l.reason }}. {{ l.changedBy }}{{ l.changedAt ? ', ' + stamp(l.changedAt) : '' }}</span></div>
        <button v-if="hs.log.length > showLog" class="btn out" type="button" @click="showLog += 20">Show older changes</button>
      </div></section>

      <p class="muted" style="font-size: 12px; margin: 0">Holidays are paid days off. They do not use leave and are not marked absent. Sunday is already the weekly off. An expected date already counts as a holiday.</p>
      <p class="muted" style="font-size: 12px; margin: 0" data-testid="attribution">Suggestions use the <a href="https://github.com/commenthol/date-holidays" target="_blank" rel="noopener noreferrer">date-holidays</a> package (code under the ISC licence; holiday data under CC BY-SA 4.0).</p>
    </template>

    <Dialog v-if="askReason" title="Change the public holidays?" @close="askReason = false">
      <p style="margin: 0 0 10px; font-size: 13px" data-testid="summary">{{ plan && plan.ok ? plan.notice || plan.summary : '' }}.</p>
      <p style="margin: 0 0 10px; font-size: 13px" data-testid="notify-note">{{ plan && plan.ok && plan.notice === '' ? 'Workers get no notice now: they are told when an expected date is confirmed or moved. Write why you are saving.' : 'Saving adds a notice to the Notifications list of every employee, with this summary and your reason. Write why.' }}</p>
      <div class="kform" style="grid-template-columns: 1fr"><div class="kf"><label for="hol-reason">Reason</label><textarea id="hol-reason" v-model="reason" class="inp ta" rows="3" maxlength="300" /></div></div>
      <div v-if="err" class="se-err" role="alert" data-testid="save-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-close @click="askReason = false">Back</button><button class="btn pri" type="button" :disabled="busy" data-testid="save-ok" :title="whyOff({ off: !hs.writeOn })" @click="confirmSave">Save holidays</button></template>
    </Dialog>
  </div>
</template>
