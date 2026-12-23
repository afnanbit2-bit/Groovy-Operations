<script setup lang="ts">
// Attendance Requests (mock att-requests). A worker: ask for a missed punch to be fixed, and see their requests. Owner or manager: the queue,
// approve or reject. Approving makes the main app's correction for that day (attendance_corrections, the same document as GRVY Ops) when
// VITE_CORRECTIONS_WRITE is on, and only marks the request when it is off (the main app has no request flow of its own). Approve is refused
// when the day is inside a paid payslip. Sending needs the `selfService` flag and new rules (none exist for this collection today).
import { computed, onMounted, ref } from 'vue'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import { useRequestsStore } from '@/stores/requests'
import { useSession } from '@/auth/session'
import { useActor } from '@/stores/p6'
import { useFeature, useToast } from '@/composables'
import { whyOff } from '@/data/offReasons'
import { ATT_FIXES, ATT_NOTE_MAX, ATT_REASONS, attFixText, attNoteText, type AttRequest } from '@/logic/requests'
import { whenText } from '@/logic/dates'
import { todayKarachi } from '@/logic/leave'
import { staffLabel } from '@/logic/staffLabel'
import LoaderLogo from '@/components/LoaderLogo.vue'

const rq = useRequestsStore()
const session = useSession()
const actor = useActor()
const toast = useToast()
const selfOn = useFeature('selfService')
const worker = computed(() => session.role.value === 'worker')
const f = ref({ day: '', reason: '', fix: '', time: '', outTime: '', note: '' })
const msg = ref('')
const busy = ref(false)
const today = todayKarachi()
const THEME: Record<string, string> = { waiting: 'amber', approved: 'green', rejected: 'red' }
const LABEL: Record<string, string> = { waiting: 'Waiting', approved: 'Approved', rejected: 'Rejected' }
const dec = ref<{ row: AttRequest; action: 'approve' | 'reject' } | null>(null)
const note = ref('')
const derr = ref('')
const waiting = computed(() => rq.att.filter((r) => r.status === 'waiting'))
const mine = computed(() => rq.att)

onMounted(() => void rq.loadAtt(selfOn.value))
async function send() {
  msg.value = ''
  busy.value = true
  const r = await rq.sendAtt(f.value, selfOn.value)
  busy.value = false
  if (r.ok) {
    toast(r.message)
    f.value = { day: '', reason: '', fix: '', time: '', outTime: '', note: '' }
  } else msg.value = r.message
}
async function decide() {
  if (!dec.value) return
  busy.value = true
  const r = await rq.decideAtt(dec.value.row._id!, dec.value.action, note.value)
  busy.value = false
  if (r.ok) {
    dec.value = null
    toast(r.message)
  } else derr.value = r.message
}
function open(row: AttRequest, action: 'approve' | 'reject') {
  dec.value = { row, action }
  note.value = ''
  derr.value = ''
}
</script>

<template>
  <div class="pgw" data-testid="att-requests">
    <LoaderLogo v-if="rq.attStatus === 'loading' || rq.attStatus === 'idle'" label="Loading requests" />
    <NeedsRules v-else-if="rq.attStatus === 'denied'" title="Attendance requests are not switched on yet" text="There is no rule for this collection yet, so the server refuses the read. Until the new rules are published, ask HR to correct a day for you." flag="VITE_SELF_SERVICE" />
    <div v-else-if="rq.attStatus === 'error'" class="bn red" role="alert"><span>Could not load requests. Check your connection and try again.</span></div>

    <template v-else-if="worker">
      <p class="sb-sub">Missed a punch or the machine failed? Ask for the day to be fixed. HR will answer. For a shift change, ask at the Kiosk.</p>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr)); gap: 24px; align-items: start">
        <div class="kcard">
          <div class="kch"><b>New attendance request</b></div>
          <div class="kcb">
            <form class="kform" style="grid-template-columns: 1fr" @submit.prevent="send">
              <div class="kf"><label for="ar-day">Day</label><input id="ar-day" v-model="f.day" class="inp" type="date" :max="today" /></div>
              <div class="kf"><label for="ar-why">What happened</label><select id="ar-why" v-model="f.reason" class="inp"><option value="">Pick one</option><option v-for="r in ATT_REASONS" :key="r" :value="r">{{ r }}</option></select></div>
              <div class="kf"><label for="ar-fix">What to fix</label><select id="ar-fix" v-model="f.fix" class="inp"><option value="">Pick one</option><option v-for="r in ATT_FIXES" :key="r" :value="r">{{ r }}</option></select></div>
              <template v-if="f.fix === 'Whole day'">
                <div class="kf"><label for="ar-in">In time</label><input id="ar-in" v-model="f.time" class="inp" type="time" /></div>
                <div class="kf"><label for="ar-out">Out time</label><input id="ar-out" v-model="f.outTime" class="inp" type="time" /></div>
              </template>
              <div v-else-if="f.fix" class="kf"><label for="ar-time">Time</label><input id="ar-time" v-model="f.time" class="inp" type="time" /></div>
              <div class="kf"><label for="ar-note">Note</label><textarea id="ar-note" v-model="f.note" class="inp ta" rows="3" :maxlength="ATT_NOTE_MAX" placeholder="At least 10 characters" /></div>
              <div v-if="msg" class="sb-errs" role="alert" data-testid="att-msg">{{ msg }}</div>
              <div class="krow"><button class="btn pri" type="submit" :disabled="busy" :title="whyOff({ off: !selfOn })" data-testid="att-send">Send request</button></div>
            </form>
          </div>
        </div>
        <div class="sb-list">
          <h3 style="margin: 4px 0 0; font-size: 14px">Your requests</h3>
          <article v-for="r in mine" :key="r._id" class="sb-req">
            <div class="hd"><b>{{ whenText(r.day) }}</b><span class="pill" :class="THEME[r.status]">{{ LABEL[r.status] }}</span></div>
            <div class="sb-kv"><span>{{ r.reason }}</span><span>{{ attFixText(r) }}</span></div>
            <p>{{ attNoteText(r) }}</p>
            <div v-if="r.decisionNote" class="hist">{{ staffLabel(r.decidedByName, !worker) }}: {{ r.decisionNote }}</div>
          </article>
          <div v-if="!mine.length" class="emp"><b>No requests yet</b><p>What you send shows here with its status.</p></div>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="tw" data-testid="att-queue">
        <table class="kt kt-cards">
          <thead><tr><th scope="col">Person</th><th scope="col">Day</th><th scope="col">What happened</th><th scope="col">Fix</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
          <tbody>
            <tr v-if="!rq.att.length"><td colspan="6" style="height: auto; position: static"><div class="emp"><b>No requests</b><p>When a worker sends one it appears here.</p></div></td></tr>
            <tr v-for="r in rq.att" :key="r._id">
              <td data-label="Person"><b>{{ rq.nameOf(r.employeeId, r.employeeName) }}</b><br /><small class="muted">{{ attNoteText(r) }}</small></td>
              <td data-label="Day">{{ whenText(r.day) }}</td><td data-label="What happened">{{ r.reason }}</td><td data-label="Fix">{{ attFixText(r) }}</td>
              <td data-label="Status"><span class="pill" :class="THEME[r.status]">{{ LABEL[r.status] }}</span></td>
              <td data-label="Actions" class="kt-act">
                <span v-if="r.status === 'waiting' && !session.isQa.value && actor.isOm.value && r.employeeUsername !== actor.u.value" class="krow">
                  <button class="btn pri sm" type="button" data-act="approve" @click="open(r, 'approve')">Approve</button>
                  <button class="btn out sm" type="button" data-act="reject" @click="open(r, 'reject')">Reject</button>
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="muted" style="font-size: 12px">{{ waiting.length }} waiting.</p>
    </template>

    <Dialog v-if="dec" :title="`${dec.action === 'approve' ? 'Approve' : 'Reject'} request from ${rq.nameOf(dec.row.employeeId, dec.row.employeeName)}?`" @close="dec = null">
      <div class="kform" style="grid-template-columns: 1fr"><div class="kf"><label for="ar-dn">Note (optional)</label><textarea id="ar-dn" v-model="note" class="inp ta" rows="2" maxlength="300" /></div></div>
      <div v-if="derr" class="se-err" role="alert" data-testid="decision-error">{{ derr }}</div>
      <template #footer>
        <button class="btn out" type="button" data-close @click="dec = null">Back</button>
        <button class="btn pri" type="button" :disabled="busy" data-testid="decision-ok" @click="decide">{{ dec.action === 'approve' ? 'Approve' : 'Reject' }}</button>
      </template>
    </Dialog>
  </div>
</template>
