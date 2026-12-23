<script setup lang="ts">
// Advances. A worker asks HR for an advance (a reason and an optional wish: HR decides the amount and the months) and sees where each request stands.
// Owners and managers get the approval queue (components/AdvancesStaff.vue). Mockup: hrm/worker-request-only/index.html (approved 23 Dec 2026).
// Worker words: "HR", never a person's name, never a limit.
import { computed, onMounted, ref } from 'vue'
import AdvancesStaff from '@/components/AdvancesStaff.vue'
import { useRequestsStore } from '@/stores/requests'
import { useSession } from '@/auth/session'
import LoaderLogo from '@/components/LoaderLogo.vue'
import { useFeature } from '@/composables'
import { REASON_MAX, REPLY_TIME, advanceCardView } from '@/logic/workerRequests'

const rq = useRequestsStore()
const session = useSession()
const selfOn = useFeature('selfService')
const worker = computed(() => session.role.value === 'worker')
const f = ref({ wish: '', reason: '' })
const bad = ref<{ reason: string; wish: string }>({ reason: '', wish: '' })
const msg = ref('')
const sentNote = ref(false)
const busy = ref(false)
const justSent = ref('')
const cards = computed(() => rq.adv.map((a) => ({ a, v: advanceCardView(a, a._id === justSent.value) })))
const waiting = computed(() => rq.adv.some((a) => a.status === 'pending'))

onMounted(() => {
  if (worker.value) void rq.loadAdv(selfOn.value) // owners and managers have the approval queue, which loads itself
})
async function send() {
  if (busy.value) return
  msg.value = ''
  bad.value = { reason: '', wish: '' }
  sentNote.value = false
  busy.value = true
  const r = await rq.sendAdvance({ reason: f.value.reason, wish: f.value.wish }, selfOn.value)
  busy.value = false
  if (r.ok) {
    sentNote.value = true
    justSent.value = r.id || ''
    f.value = { wish: '', reason: '' }
  } else if (r.field) bad.value[r.field] = r.message
  else msg.value = r.message
}
</script>

<template>
  <div class="pgw" data-testid="advances">
    <template v-if="worker">
      <div class="wq-two">
        <div class="wq-form">
          <div v-if="sentNote" class="wq-toast" role="status" data-testid="adv-sent">Request sent to HR. You will see the answer here.</div>
          <div class="kcard">
            <div class="kch"><b>Ask HR for an advance</b></div>
            <div class="kcb">
              <ol class="wq-how">
                <li><i>1</i><span>Tell HR why you need it.</span></li>
                <li><i>2</i><span><b>HR decides the amount</b> and how it is taken back from your pay.</span></li>
                <li><i>3</i><span>You will see the answer here. HR usually replies within {{ REPLY_TIME }}.</span></li>
              </ol>
              <form class="wq-form" style="margin-top: 14px" novalidate @submit.prevent="send">
                <div class="kf">
                  <label for="adv-why">Why do you need it?</label>
                  <textarea id="adv-why" v-model="f.reason" class="inp ta" :class="{ bad: !!bad.reason }" rows="3" :maxlength="REASON_MAX" placeholder="A short reason, at least 5 characters" :aria-invalid="!!bad.reason" />
                  <span v-if="bad.reason" class="wq-hint bad" data-testid="adv-reason-err">{{ bad.reason }}</span>
                </div>
                <div class="kf">
                  <label for="adv-amt">Amount you have in mind<span class="opt">optional</span></label>
                  <div class="wq-pre"><span>Rs</span><input id="adv-amt" v-model="f.wish" class="inp" :class="{ bad: !!bad.wish }" inputmode="numeric" autocomplete="off" placeholder="For example 5,000" :aria-invalid="!!bad.wish" /></div>
                  <span v-if="bad.wish" class="wq-hint bad" data-testid="adv-wish-err">{{ bad.wish }}</span>
                  <span v-else class="wq-hint">This is only a wish. HR may approve a different amount.</span>
                </div>
                <div v-if="msg" class="wq-warn" role="alert" data-testid="adv-msg"><b>Not sent.</b> {{ msg }}</div>
                <div v-if="waiting" class="wq-rule" data-testid="adv-already">You already have a request with HR. You can send another one, but HR will see both.</div>
                <button class="btn pri wq-full" type="submit" :disabled="busy" data-testid="adv-send">Send request to HR</button>
                <span class="wq-hint">Sending a request does not approve it. The amount and the repayment are set by HR.</span>
              </form>
            </div>
          </div>
        </div>
        <div class="wq-list">
          <h3>My requests</h3>
          <LoaderLogo v-if="rq.advStatus === 'loading' || rq.advStatus === 'idle'" label="Loading" data-testid="adv-loading" />
          <div v-else-if="rq.advStatus === 'denied' || rq.advStatus === 'error'" class="wq-empty" data-testid="adv-denied"><b>Your requests cannot be shown right now</b>Try again in a moment. If it keeps happening, tell HR.</div>
          <template v-else>
            <article v-for="c in cards" :key="c.a._id" class="wq-card" :data-adv="c.a._id">
              <div class="hd"><span class="big">{{ c.v.big }}</span><span class="sp" /><span class="wq-pill" :class="c.v.tone" data-testid="adv-status">{{ c.v.pill }}</span></div>
              <p>{{ c.a.reason }}</p>
              <div v-for="(r, i) in c.v.rows" :key="i" class="kv"><span>{{ r[0] }}</span><span>{{ r[1] }}</span></div>
              <div v-if="c.v.takenText" class="kv nb"><span>Taken from your pay</span><b>{{ c.v.takenText }}</b></div>
              <div v-if="c.v.note" class="note"><small>Note from HR</small>{{ c.v.note }}</div>
            </article>
            <div v-if="!cards.length" class="wq-empty" data-testid="adv-empty"><b>Nothing sent yet</b>When you send a request, you will see where it stands here.</div>
          </template>
        </div>
      </div>
    </template>
    <AdvancesStaff v-else />
  </div>
</template>
