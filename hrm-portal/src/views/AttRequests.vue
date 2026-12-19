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
import { ATT_FIXES, ATT_NOTE_MAX, ATT_REASONS, attFixText, type AttRequest } from '@/logic/requests'
import { whenText } from '@/logic/dates'
import { todayKarachi } from '@/logic/leave'

const rq = useRequestsStore()
const session = useSession()
const actor = useActor()
const toast = useToast()
const selfOn = useFeature('selfService')
const corrOn = useFeature('correctionsWrite')
const worker = computed(() => session.role.value === 'worker')
const f = ref({ day: '', reason: '', fix: '', time: '', note: '' })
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
    f.value = { day: '', reason: '', fix: '', time: '', note: '' }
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
    <div v-if="rq.attStatus === 'loading' || rq.attStatus === 'idle'" class="muted">Loading requests.</div>
    <NeedsRules v-else-if="rq.attStatus === 'denied'" title="Attendance requests are not switched on yet" text="There is no rule for this collection yet, so the server refuses the read. Until the new rules are published, ask Mustafa or Afnan to correct a day for you." flag="VITE_SELF_SERVICE" />
    <div v-else-if="rq.attStatus === 'error'" class="bn red" role="alert"><span>Could not load requests. Check your connection and try again.</span></div>

    <template v-else-if="worker">
      <p class="sb-sub">Missed a punch or the machine failed? Ask for the day to be fixed. Mustafa or Afnan will answer. For a shift change, ask at the Kiosk.</p>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr)); gap: 24px; align-items: start">
        <div class="kcard">
          <div class="kch"><b>New attendance request</b></div>
          <div class="kcb">
            <div v-if="!selfOn" class="bn blue" role="status" data-testid="self-off" style="margin-bottom: 12px"><span>Sending needs new rules published first. Ask Mustafa or Afnan to correct the day for you.</span></div>
            <form class="kform" style="grid-template-columns: 1fr" @submit.prevent="send">
              <div class="kf"><label for="ar-day">Day</label><input id="ar-day" v-model="f.day" class="inp" type="date" :max="today" /></div>
              <div class="kf"><label for="ar-why">What happened</label><select id="ar-why" v-model="f.reason" class="inp"><option value="">Pick one</option><option v-for="r in ATT_REASONS" :key="r" :value="r">{{ r }}</option></select></div>
              <div class="kf"><label for="ar-fix">What to fix</label><select id="ar-fix" v-model="f.fix" class="inp"><option value="">Pick one</option><option v-for="r in ATT_FIXES" :key="r" :value="r">{{ r }}</option></select></div>
              <div v-if="f.fix && f.fix !== 'Whole day'" class="kf"><label for="ar-time">Time</label><input id="ar-time" v-model="f.time" class="inp" type="time" /></div>
              <div class="kf"><label for="ar-note">Note</label><textarea id="ar-note" v-model="f.note" class="inp ta" rows="3" :maxlength="ATT_NOTE_MAX" placeholder="At least 10 characters" /></div>
              <div v-if="msg" class="sb-errs" role="alert" data-testid="att-msg">{{ msg }}</div>
              <div class="krow"><button class="btn pri" type="submit" :disabled="busy" data-testid="att-send">Send request</button></div>
            </form>
          </div>
        </div>
        <div class="sb-list">
          <h3 style="margin: 4px 0 0; font-size: 14px">Your requests</h3>
          <article v-for="r in mine" :key="r._id" class="sb-req">
            <div class="hd"><b>{{ whenText(r.day) }}</b><span class="pill" :class="THEME[r.status]">{{ LABEL[r.status] }}</span></div>
            <div class="sb-kv"><span>{{ r.reason }}</span><span>{{ attFixText(r) }}</span></div>
            <p>{{ r.note }}</p>
            <div v-if="r.decisionNote" class="hist">{{ r.decidedByName }}: {{ r.decisionNote }}</div>
          </article>
          <div v-if="!mine.length" class="emp"><b>No requests yet</b><p>What you send shows here with its status.</p></div>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="bn blue" role="status" data-testid="att-approve-note"><span>{{ corrOn ? 'Approving makes the correction for that day, with the request as its reason, and then marks the request.' : 'Approving marks the request only: the correction switch is off, so make the correction itself on the Attendance screen.' }}</span></div>
      <div class="tw" data-testid="att-queue">
        <table class="kt" style="min-width: 720px">
          <thead><tr><th scope="col">Person</th><th scope="col">Day</th><th scope="col">What happened</th><th scope="col">Fix</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
          <tbody>
            <tr v-if="!rq.att.length"><td colspan="6" style="height: auto; position: static"><div class="emp"><b>No requests</b><p>When a worker sends one it appears here.</p></div></td></tr>
            <tr v-for="r in rq.att" :key="r._id">
              <td><b>{{ r.employeeName }}</b><br /><small class="muted">{{ r.note }}</small></td>
              <td>{{ whenText(r.day) }}</td><td>{{ r.reason }}</td><td>{{ attFixText(r) }}</td>
              <td><span class="pill" :class="THEME[r.status]">{{ LABEL[r.status] }}</span></td>
              <td>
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

    <Dialog v-if="dec" :title="`${dec.action === 'approve' ? 'Approve' : 'Reject'} request from ${dec.row.employeeName}?`" @close="dec = null">
      <div class="kform" style="grid-template-columns: 1fr"><div class="kf"><label for="ar-dn">Note (optional)</label><textarea id="ar-dn" v-model="note" class="inp ta" rows="2" maxlength="300" /></div></div>
      <div v-if="derr" class="se-err" role="alert" data-testid="decision-error">{{ derr }}</div>
      <template #footer>
        <button class="btn out" type="button" data-close @click="dec = null">Back</button>
        <button class="btn pri" type="button" :disabled="busy" data-testid="decision-ok" @click="decide">{{ dec.action === 'approve' ? 'Approve' : 'Reject' }}</button>
      </template>
    </Dialog>
  </div>
</template>
