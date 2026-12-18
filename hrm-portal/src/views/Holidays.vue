<script setup lang="ts">
// Holidays (mock `holidays`). The list is hrm_policies/main.holidays, the same field the leave and attendance maths read. Everyone reads it; owners (Afnan, Ammar)
// can suggest a year from the `date-holidays` package, confirm or shift the moon-dependent days, add by hand and save. SAVE runs only with VITE_HOLIDAYS_WRITE
// (default ON, =off turns it off). A worker sees the list without edit controls; on today's rules a worker cannot read hrm_policies, so a real worker session gets the "needs rules" state.
import { computed, onMounted, ref, watch } from 'vue'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PageActions from '@/components/PageActions.vue'
import Icon from '@/components/Icon.vue'
import { useHolidaysStore } from '@/stores/holidays'
import { useToast } from '@/composables'
import * as H from '@/logic/holidays'
import { fmtDate } from '@/logic/format'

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
})
const years = computed(() => H.yearsOf(hs.list, hs.today))
const countOf = (y: string) => hs.list.filter((h) => h.date.slice(0, 4) === y).length
const rows = computed(() => hs.list.filter((h) => h.date.slice(0, 4) === year.value))
const canEdit = computed(() => hs.isOwner)
const pending = computed(() => (draft.value ? H.unconfirmed(draft.value) : []))
watch(year, (y) => {
  if (draft.value && draft.value.year !== y) draft.value = null
  if (y && calMonth.value.slice(0, 4) !== y) calMonth.value = y + '-' + (hs.today.slice(0, 4) === y ? hs.today.slice(5, 7) : '01')
})

async function suggest() {
  err.value = ''
  busy.value = true
  try {
    draft.value = await hs.suggest(year.value)
    toast('Suggested from the date-holidays package, from today on. Confirm the moon dates, then save.')
  } catch {
    toast('Could not load the holiday suggestions. Add the days by hand, or try again.')
  } finally {
    busy.value = false
  }
}
function addRow() {
  if (!draft.value) draft.value = { year: year.value, rows: [], err: '' }
  draft.value.rows.push(H.blankRow())
}
function edit(id: string, f: (r: H.DraftRow) => H.DraftRow) {
  if (!draft.value) return
  draft.value.rows = draft.value.rows.map((r) => (r.id === id ? f(r) : r))
  err.value = ''
}
const remove = (id: string) => draft.value && (draft.value.rows = draft.value.rows.filter((r) => r.id !== id))
function rename(id: string, name: string) {
  edit(id, (r) => ({ ...r, name, moon: r.source === 'manual' ? H.isMoonName(name) || r.moon : r.moon }))
}
function discard() {
  draft.value = null
  err.value = ''
}
function save() {
  const d = draft.value
  if (!d) return
  err.value = ''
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

const sourceTxt: Record<H.Source, [string, string]> = { confirmed: ['Confirmed by HR', 'green'], suggested: ['Suggested', 'blue'], manual: ['Added by hand', 'gray'] }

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
  const m: Record<string, { name: string; moon: boolean; draft: boolean }> = {}
  hs.list.forEach((h) => (m[h.date] = { name: h.name, moon: H.isMoonName(h.name), draft: false }))
  return m
})
const cells = computed(() => {
  if (!calMonth.value) return []
  const [y, m] = calMonth.value.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1))
  const lead = (first.getUTCDay() + 6) % 7 // Monday first
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const out: Array<{ iso: string; n: number; sun: boolean; hol?: { name: string; moon: boolean } } | null> = Array(lead).fill(null)
  for (let d = 1; d <= days; d++) {
    const iso = calMonth.value + '-' + String(d).padStart(2, '0')
    out.push({ iso, n: d, sun: H.isSunday(iso), hol: holMap.value[iso] })
  }
  return out
})
</script>

<template>
  <div class="pgw" data-testid="holidays">
    <PageActions v-if="canEdit && hs.status === 'ready'">
      <button class="btn out" type="button" data-testid="add-holiday" @click="addRow">Add holiday</button>
      <button class="btn pri" type="button" data-testid="suggest" :disabled="busy" @click="suggest">Suggest holidays for {{ year }}</button>
    </PageActions>

    <div v-if="hs.status === 'loading' || hs.status === 'idle'" class="muted">Loading holidays.</div>
    <NeedsRules v-else-if="hs.status === 'denied'" title="This login cannot read the holiday list" text="The holiday list lives in the policy document, which the rules let owners and managers read. Showing it to everyone needs a rules change first." />
    <div v-else-if="hs.status === 'error'" class="bn red" role="alert"><span>Could not load the holidays. Check your connection and try again.</span></div>
    <template v-else>
      <div class="bn blue" role="status" data-testid="effect"><span>Mon-Sat week, Sunday off. Leave and attendance skip these days.</span></div>
      <div v-if="!hs.templatesOn" class="bn amber" role="status" data-testid="templates-off"><span>Shift templates are OFF, so the saved holidays are not applied yet: they only count on the days the department shift templates are in force (Shift Timings).</span></div>
      <div v-if="!canEdit && hs.isStaff" class="bn gray" role="status"><span>Only owners change the holiday list. You can read it here.</span></div>
      <div v-else-if="canEdit && !hs.writeOn" class="bn blue" role="status" data-testid="write-off"><span>Saving from here is switched off until the switch is turned on (VITE_HOLIDAYS_WRITE). You can suggest and check a list; change the saved holidays in GRVY Ops, Policy Engine, for now.</span></div>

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
          <div class="bn blue" role="status"><span>Proposed from the date-holidays package. Eid, Ashura and Mawlid depend on moon sighting, so HR confirms them. Nothing is applied until you press Save.</span></div>
          <div style="margin-top: 10px">
            <div v-for="r in draft.rows" :key="r.id" class="sb-hol" :data-row="r.id" :data-moon="r.moon ? '1' : '0'">
              <input class="inp" :value="r.name" aria-label="Holiday name" placeholder="Holiday name" maxlength="80" @input="rename(r.id, ($event.target as HTMLInputElement).value)" />
              <input class="inp" type="date" :value="r.date" :aria-label="'Date for ' + (r.name || 'new holiday')" @change="edit(r.id, (x) => H.setRowDate(x, ($event.target as HTMLInputElement).value))" />
              <span class="hol-info">
                <span class="hol-b">
                  <span class="pill" :class="sourceTxt[r.source][1]" data-source>{{ sourceTxt[r.source][0] }}</span>
                  <span v-if="r.moon && !r.confirmed" class="pill amber" data-moon-flag>Date depends on moon sighting: HR confirms</span>
                  <span v-else-if="r.moon" class="pill gray">Moon date confirmed</span>
                </span>
                <span v-if="r.moon" class="hol-b" role="group" :aria-label="'Confirm ' + r.name">
                  <button class="btn out sm" type="button" data-shift="-1" :aria-label="'Move ' + r.name + ' one day earlier'" @click="edit(r.id, (x) => H.shiftRow(x, -1))">-1 day</button>
                  <button class="btn out sm" type="button" data-confirm :aria-label="'Confirm ' + r.name + ' on ' + fmtDate(r.date)" :disabled="!r.date" @click="edit(r.id, H.confirmRow)">Confirm</button>
                  <button class="btn out sm" type="button" data-shift="1" :aria-label="'Move ' + r.name + ' one day later'" @click="edit(r.id, (x) => H.shiftRow(x, 1))">+1 day</button>
                </span>
                <small v-if="r.moon && r.suggestedDate" class="muted" style="font-size: 11.5px">Usual date {{ fmtDate(r.suggestedDate) }}{{ r.date !== r.suggestedDate && r.date ? ', now ' + H.dayName(r.date) + ' ' + fmtDate(r.date) : '' }}</small>
                <small v-else-if="r.date" class="muted" style="font-size: 11.5px">{{ H.dayName(r.date) }}{{ H.isSunday(r.date) ? ', already a Sunday off' : '' }}</small>
              </span>
              <button class="btn out sm" type="button" data-remove :aria-label="'Remove ' + (r.name || 'row')" @click="remove(r.id)"><Icon name="x" :size="13" />Remove</button>
            </div>
            <div v-if="!draft.rows.length" class="emp"><b>No rows</b><p>Add a row to start.</p></div>
          </div>
          <div class="se-err" role="alert" data-testid="draft-error">{{ err }}</div>
          <div v-if="pending.length" class="muted" style="font-size: 12px" data-testid="pending">{{ pending.length }} moon-dependent {{ pending.length === 1 ? 'date is' : 'dates are' }} still to confirm: {{ pending.map((p) => p.name).join(', ') }}.</div>
          <div class="krow" style="margin-top: 12px">
            <button class="btn out" type="button" @click="addRow"><Icon name="plus" :size="14" />Add row</button>
            <span style="flex: 1" />
            <button class="btn out" type="button" data-testid="discard" @click="discard">Discard</button>
            <button class="btn pri" type="button" data-testid="save" :disabled="!!pending.length || busy" @click="save">Save holidays</button>
          </div>
        </div>
      </section>

      <template v-if="view === 'list'">
        <div v-if="rows.length" class="tw"><table class="kt" data-testid="holiday-table" style="min-width: 640px"><thead><tr><th scope="col">Date</th><th scope="col">Day</th><th scope="col">Holiday</th><th scope="col">Type</th><th scope="col">Source</th><th scope="col">When</th></tr></thead><tbody>
          <tr v-for="h in rows" :key="h.date" :data-date="h.date">
            <td>{{ fmtDate(h.date) }}</td>
            <td>{{ H.dayName(h.date) }}{{ H.isSunday(h.date) ? ' (Sunday off anyway)' : '' }}</td>
            <td>{{ h.name }}</td>
            <td><span class="pill" :class="H.isMoonName(h.name) ? 'amber' : 'gray'">{{ H.isMoonName(h.name) ? 'Moon sighting' : 'Fixed date' }}</span></td>
            <td><span class="pill green" data-source>Confirmed by HR</span></td>
            <td>{{ H.whenLabel(h.date, hs.today) }}</td>
          </tr>
        </tbody></table></div>
        <section v-else class="kcard"><div class="kcb"><div class="emp"><b>No holidays for {{ year }} yet</b><p>{{ canEdit ? 'Press "Suggest holidays for ' + year + '" to propose the public holidays. You confirm the moon dates before anything is saved.' : 'HR has not set them yet.' }}</p></div></div></section>
      </template>
      <section v-else class="kcard" data-testid="calendar"><div class="kch"><b>{{ calTitle }}</b><span class="krow" style="gap: 6px"><button class="btn out sm" type="button" data-testid="cal-prev" @click="moveMonth(-1)">Previous</button><button class="btn out sm" type="button" data-testid="cal-next" @click="moveMonth(1)">Next</button></span></div>
        <div class="kcb"><div class="hol-cal" role="grid" :aria-label="calTitle">
          <span v-for="d in ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']" :key="d" class="hol-h" role="columnheader">{{ d }}</span>
          <template v-for="(c, i) in cells" :key="i">
            <span v-if="!c" class="hol-c blank" role="gridcell" />
            <span v-else class="hol-c" :class="{ sun: c.sun, hol: !!c.hol, today: c.iso === hs.today }" role="gridcell" :data-day="c.iso"><b>{{ c.n }}</b><small v-if="c.hol">{{ c.hol.name }}</small><small v-else-if="c.sun" class="muted">Off</small></span>
          </template>
        </div></div></section>

      <p class="muted" style="font-size: 12px; margin: 0">Holidays are paid days off. They do not use leave and are not marked absent. Sunday is already the weekly off.</p>
      <p class="muted" style="font-size: 12px; margin: 0" data-testid="attribution">Suggestions use the <a href="https://github.com/commenthol/date-holidays" target="_blank" rel="noopener noreferrer">date-holidays</a> package (code under the ISC licence; holiday data under CC BY-SA 4.0).</p>
    </template>

    <Dialog v-if="askReason" title="Change the public holidays?" @close="askReason = false">
      <p style="margin: 0 0 10px; font-size: 13px" data-testid="summary">{{ plan && plan.ok ? plan.summary : '' }}.</p>
      <p style="margin: 0 0 10px; font-size: 13px">This will notify all employees. Write why.</p>
      <div class="kform" style="grid-template-columns: 1fr"><div class="kf"><label for="hol-reason">Reason</label><textarea id="hol-reason" v-model="reason" class="inp ta" rows="3" maxlength="300" /></div></div>
      <div v-if="err" class="se-err" role="alert" data-testid="save-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-close @click="askReason = false">Back</button><button class="btn pri" type="button" :disabled="busy" data-testid="save-ok" @click="confirmSave">Save holidays</button></template>
    </Dialog>
  </div>
</template>
