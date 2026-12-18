<script setup lang="ts">
// Employee Checkin (mock checkins): the raw K40 punches for a day, newest first. READ-ONLY by construction: the attendance source has no write.
// Owner and manager see everyone; a worker sees only their own punches (a single-person read).
import { computed, onMounted, ref, watch } from 'vue'
import { useAttendanceStore, type DayBundle } from '@/stores/attendance'
import { useSession } from '@/auth/session'
import { addDays } from '@/logic/leave'
import { fmtDate, fmtTime12 } from '@/logic/format'

const att = useAttendanceStore()
const session = useSession()
const staff = computed(() => session.role.value !== 'worker')
const date = ref('')
const pid = ref('')
const type = ref('')
const rows = ref<Array<{ time: string; name: string; type: string; id: string; k40: string }>>([])
const status = ref<'loading' | 'ready' | 'error'>('loading')
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const dates = computed(() =>
  Array.from({ length: 14 }, (_, i) => {
    const d = addDays(att.today, -i)
    return { value: d, label: (i === 0 ? 'Today' : i === 1 ? 'Yesterday' : DOW[new Date(d + 'T00:00:00Z').getUTCDay()]) + ' · ' + fmtDate(d) }
  }),
)
const people = computed(() => att.people.filter((p) => String(p.k40UserId || '').trim()).sort((a, b) => String(a.name).localeCompare(String(b.name))))
const shown = computed(() =>
  rows.value
    .filter((r) => (!pid.value || r.k40 === pid.value) && (!type.value || r.type === type.value))
    .sort((a, b) => b.time.localeCompare(a.time)),
)

async function load() {
  status.value = 'loading'
  try {
    await att.loadBase()
    if (!date.value) date.value = att.today
    if (staff.value) {
      const b: DayBundle = await att.loadDay(date.value)
      if (b.unread) throw new Error('unread')
      rows.value = b.punchLog.map((p) => ({ time: p.time || '', name: p.empName, type: String(p.type || '').toUpperCase(), id: p.key, k40: p.k40 }))
    } else {
      const me = att.people[0]
      rows.value = (await att.ownDay(date.value)).map((p) => ({ time: p.time || '', name: me?.name || '', type: String(p.type || '').toUpperCase(), id: p.key, k40: String(me?.k40UserId || '') }))
    }
    status.value = 'ready'
  } catch {
    status.value = 'error'
  }
}
onMounted(() => void load())
watch(date, () => void load())
</script>

<template>
  <div class="pgw" data-testid="checkins">
    <div class="bn blue" role="status"><span>Punches come from the K40 sync. They cannot be edited here.</span></div>
    <div class="kfb">
      <select v-model="date" class="inp" aria-label="Date" data-testid="date-filter"><option v-for="d in dates" :key="d.value" :value="d.value">{{ d.label }}</option></select>
      <select v-if="staff" v-model="pid" class="inp" aria-label="Person"><option value="">All people</option><option v-for="p in people" :key="p._id" :value="String(p.k40UserId).trim()">{{ p.name }}</option></select>
      <select v-model="type" class="inp" aria-label="Log type"><option value="">IN and OUT</option><option>IN</option><option>OUT</option></select>
      <span class="sp" /><span class="cnt2">{{ shown.length }} {{ shown.length === 1 ? 'checkin' : 'checkins' }}</span>
    </div>
    <div v-if="status === 'error'" class="bn red" role="alert"><span>Could not read the K40 punches for this day. This is not the same as nobody punching. Try again.</span></div>
    <div v-else class="tw"><table class="kt" data-testid="checkin-table"><thead><tr><th scope="col">Time</th><th scope="col">Person</th><th scope="col">Log type</th><th scope="col">Device</th><th scope="col">Machine ID</th></tr></thead><tbody>
      <tr v-if="status === 'loading'"><td colspan="5" class="muted">Loading.</td></tr>
      <tr v-else-if="!shown.length"><td colspan="5" style="height: auto; position: static"><div class="emp"><b>No checkins</b><p>The K40 recorded no punches for these filters. Sunday and holidays have none.</p></div></td></tr>
      <tr v-for="r in shown" :key="r.id"><td>{{ fmtTime12(r.time) }}</td><td>{{ r.name }}</td><td><span class="pill" :class="r.type === 'IN' ? 'green' : 'gray'">{{ r.type }}</span></td><td>K40</td><td class="se-mono">{{ r.k40 || '-' }}</td></tr>
    </tbody></table></div>
    <p class="muted" style="font-size: 12px; margin: 0">To fix a missing or wrong punch, use an attendance request. It makes a separate correction record and never edits a punch. Punches are shown as stored, under the day the K40 sync filed them.</p>
  </div>
</template>
