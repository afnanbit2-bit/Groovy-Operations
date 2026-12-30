<script setup lang="ts">
// Hiring request detail (approved mock, frames 3 and 5): the request, "Where it is posted" with one row per channel, then the plain text ad to copy. Owners change status and channels
// (VITE_RECRUITMENT_WRITE on); managers read and can copy the ad. Everything shown comes from the store, so a change appears here and in the list at once.
// A request that is not approved yet (new ones need a yes from both owners) shows an Approval card instead; its status, channels and ad text stay locked until the second yes.
import { computed, onBeforeUnmount, ref } from 'vue'
import ChannelDialog from './ChannelDialog.vue'
import Icon from './Icon.vue'
import { useRecruitmentStore } from '@/stores/recruitment'
import { useToast } from '@/composables'
import * as R from '@/logic/recruitment'
import { fmtDate } from '@/logic/format'

const props = defineProps<{ id: string }>()
const emit = defineEmits<{ (e: 'back'): void; (e: 'edit', o: R.OpeningDoc): void; (e: 'refile', o: R.OpeningDoc): void }>()
const rs = useRecruitmentStore()
const toast = useToast()
const o = computed(() => rs.openingOf(props.id))
const canChange = computed(() => rs.isOwner && rs.writeOn)
const saving = computed(() => rs.pendingIds.has(props.id))
const candidates = computed(() => rs.cands.filter((c) => c.opening === props.id).length)
const rows = computed(() => (o.value ? R.channelsOf(o.value) : []))
const moves = computed(() => (o.value ? R.STATUS_MOVES[o.value.status] || [] : []))
const moveLabel = (to: string) => (o.value?.status === 'Draft' && to === 'Open' ? 'Mark open' : o.value?.status === 'Filled' && to === 'Open' ? 'Reopen' : to)

// ---- approval
const approved = computed(() => !!o.value && R.isApproved(o.value))
const pending = computed(() => !!o.value && R.isPending(o.value))
const head = computed(() => (o.value ? R.headPill(o.value) : { t: '', c: '' }))
const legacyDraft = computed(() => !!o.value && R.isLegacy(o.value) && o.value.status === 'Draft')
const canAnswer = computed(() => pending.value && rs.isOwner && rs.writeOn && !!rs.mySlot)
const isFiler = computed(() => !!o.value && o.value.createdBy === rs.me)
const canEditRequest = computed(() => pending.value && rs.writeOn && (isFiler.value || rs.isOwner))
const canRefile = computed(() => rs.isStaff && rs.writeOn)
const apprCard = computed(() => (o.value ? R.apprPill(o.value) || { t: 'Approved', c: 'green' } : { t: '', c: '' }))
const answerOf = (login: string) => R.apprOf(o.value!)[login]
const rowState = (login: string): R.Pill => {
  const a = answerOf(login)
  return a?.v === 'yes' ? { t: 'Yes', c: 'green' } : a?.v === 'no' ? { t: 'No', c: 'red' } : { t: 'Waiting', c: 'gray' }
}
function rowText(login: string): string {
  const a = answerOf(login)
  if (a?.v === 'yes') return `Said yes, ${R.stampText(Date.parse(a.at), false)}`
  if (a?.v === 'no') return `Declined, ${R.stampText(Date.parse(a.at), false)}. "${a.reason || ''}"`
  return pending.value && login === rs.mySlot ? 'Your decision' : 'Not answered yet'
}
const histLines = computed(() => (o.value?.apprHist || []).map((h) => `${R.stampText(h.at, false)}, ${h.t}`))
const declining = ref(false)
const reason = ref('')
const reasonErr = ref('')
const withdrawing = ref(false)
const working = ref(false)
async function approve() {
  if (!o.value) return
  working.value = true
  toast((await rs.approve(props.id, o.value.rev)).message)
  working.value = false
}
async function decline() {
  if (!o.value) return
  if (!reason.value.trim()) return void (reasonErr.value = 'Write the reason for declining.')
  if (reason.value.trim().length > R.LIMITS.reason) return void (reasonErr.value = `Keep the reason under ${R.LIMITS.reason} characters.`)
  working.value = true
  const r = await rs.decline(props.id, o.value.rev, reason.value)
  working.value = false
  toast(r.message)
  if (r.ok) {
    declining.value = false
    reason.value = ''
  }
}
async function withdraw() {
  if (!o.value) return
  working.value = true
  const r = await rs.withdraw(props.id, o.value.rev)
  working.value = false
  withdrawing.value = false
  toast(r.message)
}

async function onStatus(e: Event) {
  const sel = e.target as HTMLSelectElement
  const to = sel.value as R.OpeningStatus
  if (!o.value || to === o.value.status) return
  const r = await rs.moveOpening(props.id, to)
  toast(r.message)
  sel.value = o.value.status // the select always shows what the request is now
}

// ---- channels
const dlg = ref<{ index: number | null; seenRev: number } | null>(null)
const confirm = ref<number | null>(null)
const busy = ref(false)
const addDisabled = computed(() => !o.value || o.value.status === 'Draft' || rows.value.length >= R.LIMITS.channels || saving.value)
function openAdd() {
  if (!o.value) return
  if (rows.value.length >= R.LIMITS.channels) return void toast(`A request can list up to ${R.LIMITS.channels} channels. Remove one first.`)
  dlg.value = { index: null, seenRev: o.value.rev }
}
function openEdit(i: number) {
  if (o.value) dlg.value = { index: i, seenRev: o.value.rev }
}
async function remove(i: number) {
  if (!o.value) return
  busy.value = true
  const r = await rs.removeChannel(props.id, i, o.value.rev)
  busy.value = false
  confirm.value = null
  toast(r.message)
}
const isLink = (l: string) => /^https?:\/\//i.test(l)
const shown = (l: string) => l.replace(/^https?:\/\/(www\.)?/i, '')

// ---- ad text
const withSalary = ref(false)
const ad = computed(() => (o.value ? R.adText(o.value, withSalary.value) : ''))
const copied = ref<'' | 'yes' | 'no'>('')
let timer: ReturnType<typeof setTimeout> | undefined
async function copy() {
  let ok = false
  try {
    await navigator.clipboard.writeText(ad.value)
    ok = true
  } catch {
    ok = legacyCopy(ad.value)
  }
  copied.value = ok ? 'yes' : 'no'
  clearTimeout(timer)
  timer = setTimeout(() => (copied.value = ''), ok ? 1600 : 6000)
}
/** For a browser or a page without the clipboard API: select a hidden box and use the old copy command. */
function legacyCopy(text: string): boolean {
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
    document.body.appendChild(ta)
    ta.select()
    const done = document.execCommand('copy')
    ta.remove()
    return done
  } catch {
    return false
  }
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="pgw" data-testid="hr-detail">
    <div v-if="!o" class="muted" data-testid="hr-missing">That hiring request is not here. <button class="btn out sm" type="button" @click="emit('back')">Back to hiring requests</button></div>
    <template v-else>
      <div class="hr-dhead">
        <button class="btn out sm" type="button" data-testid="hr-back" @click="emit('back')"><Icon name="back" :size="13" />Back</button>
        <h2 data-testid="hr-title">{{ o.title }}</h2>
        <span class="pill" :class="head.c" data-testid="hr-status">{{ head.t }}</span>
        <span class="rc-sp" />
        <select v-if="!approved" class="inp" style="width: auto" aria-label="Status" data-testid="hr-move" disabled><option>Status: {{ head.t }}</option></select>
        <select v-else-if="canChange && moves.length" :value="o.status" class="inp" style="width: auto" aria-label="Status" data-testid="hr-move" :disabled="saving" @change="onStatus">
          <option :value="o.status">Status: {{ o.status }}</option>
          <option v-for="m in moves" :key="m" :value="m">{{ moveLabel(m) }}</option>
        </select>
        <button v-if="canChange && legacyDraft" class="btn out sm" type="button" data-testid="edit-draft" @click="emit('edit', o)">Edit draft</button>
      </div>
      <div v-if="legacyDraft" class="note-box" data-testid="hr-draft-note">This request is a draft. {{ R.openBlocker(o) || 'It is ready: mark it open to start tracking where it is posted.' }}</div>
      <div class="kcard"><div class="kcb"><div class="hr-kv" data-testid="hr-facts">
        <div><small>Department</small><span>{{ o.dept || 'Not set' }}</span></div>
        <div><small>Openings</small><span>{{ o.vacancies }}</span></div>
        <div><small>Grade / level</small><span>{{ R.gradeOf(o) || 'Not set' }}</span></div>
        <div><small>Experience</small><span>{{ R.expText(o.expMin, o.expMax) }}</span></div>
        <div class="w2"><small>Skills wanted</small><span>{{ R.skillsOf(o).join(', ') || 'None listed' }}</span></div>
        <div><small>Salary range <span class="hr-int"><Icon name="lock" :size="11" />Internal</span></small><span>{{ R.salaryShort(o.salaryMin, o.salaryMax) }}</span></div>
        <div><small>Needed by</small><span>{{ R.neededOf(o) ? fmtDate(R.neededOf(o)) : 'Not set' }}</span></div>
        <div class="w4"><small>Notes</small><span>{{ R.notesOf(o) || 'None' }}</span></div>
      </div></div></div>

      <div v-if="!R.isLegacy(o)" class="kcard" data-testid="hr-approval">
        <div class="kch"><b>Approval</b><span class="pill" :class="apprCard.c" data-testid="hr-appr-pill">{{ apprCard.t }}</span></div>
        <div class="kcb">
          <div v-for="l in R.APPR_LOGINS" :key="l" class="hr-ap" :data-appr="l">
            <div><b>{{ R.ownerNameOf(l) }} (owner)</b><small :data-testid="'appr-text-' + l">{{ rowText(l) }}</small></div>
            <div class="hr-apr">
              <span class="pill" :class="rowState(l).c" :data-testid="'appr-state-' + l">{{ rowState(l).t }}</span>
              <template v-if="canAnswer && l === rs.mySlot && !declining">
                <button v-if="answerOf(l)?.v !== 'yes'" class="btn pri sm" type="button" data-testid="appr-yes" :disabled="working || saving" @click="approve">Approve</button>
                <button class="btn out sm" type="button" data-testid="appr-no" :disabled="working || saving" @click="declining = true">Decline</button>
              </template>
            </div>
          </div>
          <div v-if="declining && canAnswer" class="hr-apx">
            <input v-model="reason" class="inp" type="text" maxlength="200" placeholder="Why are you declining? (required)" aria-label="Reason for declining" data-testid="appr-reason" style="flex: 1; min-width: 200px" @input="reasonErr = ''" />
            <button class="btn pri sm" type="button" data-testid="appr-no-confirm" :disabled="working" @click="decline">Decline request</button>
            <button class="btn out sm" type="button" @click="declining = false; reason = ''; reasonErr = ''">Cancel</button>
          </div>
          <div v-if="reasonErr" class="rc-err" role="alert" data-testid="appr-reason-err">{{ reasonErr }}</div>
          <div v-if="canAnswer && !declining" class="hr-apn">A reason is required if you decline. The requester sees it.</div>
          <div v-if="o.apprState === 'declined'" class="hr-apn" data-testid="appr-closed">Closed for good. {{ R.declineReason(o) === 'Withdrawn by requester' ? 'Withdrawn by requester. ' : '' }}To try again, file a new request.</div>
          <div v-if="o.apprState === 'declined' && canRefile" class="hr-apx"><button class="btn out sm" type="button" data-testid="refile" @click="emit('refile', o)">File a new request from this one</button></div>
          <div v-if="canEditRequest" class="hr-apx">
            <button class="btn out sm" type="button" data-testid="edit-request" :disabled="working || saving" @click="emit('edit', o)">Edit request</button>
            <template v-if="isFiler && !withdrawing"><button class="btn out sm" type="button" data-testid="withdraw" :disabled="working || saving" @click="withdrawing = true">Withdraw</button></template>
            <span v-if="isFiler && withdrawing" class="hr-confirm"><span>Withdraw this request?</span><button class="btn dng sm" type="button" data-testid="withdraw-yes" :disabled="working" @click="withdraw">Withdraw</button><button class="btn out sm" type="button" @click="withdrawing = false">Keep</button></span>
          </div>
          <div v-if="canEditRequest" class="hr-apn">Changing the role, department, openings, grade, salary or needed-by date clears both yeses.</div>
        </div>
      </div>
      <div v-if="histLines.length" class="kcard" data-testid="hr-history">
        <div class="kch"><b>History</b></div>
        <div class="kcb"><div v-for="(h, i) in histLines" :key="i" class="hr-ap">{{ h }}</div></div>
      </div>

      <div v-if="!approved" class="kcard hr-list" data-testid="hr-channels">
        <div class="kch"><b>Where it is posted</b><span class="pill gray">Locked</span></div>
        <div class="kcb"><div class="hr-empty" style="padding: 0" data-testid="hr-locked">Posting channels unlock when both owners have said yes.</div></div>
      </div>

      <div v-else class="kcard hr-list" data-testid="hr-channels">
        <div class="kch"><b>Where it is posted</b><button v-if="canChange" class="btn pri sm" type="button" data-testid="add-channel" :disabled="addDisabled" @click="openAdd"><Icon name="plus" :size="13" />Add channel</button></div>
        <div v-if="o.status === 'Draft'" class="hr-empty">Mark the request open first. Then add each place you post the ad.</div>
        <div v-else-if="!rows.length" class="hr-empty" data-testid="hr-no-channels">Not posted anywhere yet.{{ canChange ? ' Press Add channel when you post the ad.' : '' }}</div>
        <template v-else>
          <div class="hr-ch-h"><span>Channel</span><span>Posted on</span><span>Link</span><span style="text-align: right">Responses</span><span>Posted by</span><span>Status</span><span v-if="canChange" /></div>
          <div v-for="(c, i) in rows" :key="i" class="hr-ch-r" data-testid="ch-row" :data-ch="c.channel">
            <div class="c-n"><b>{{ c.channel }}</b><span v-if="c.name" class="hr-sub">{{ c.name }}</span><span v-if="c.note" class="hr-sub">{{ c.note }}</span></div>
            <div class="c-d"><span class="hr-lbl">Posted on</span><span v-if="c.status === 'Not posted yet'" class="muted">Not yet</span><template v-else>{{ fmtDate(c.postedOn) }}</template></div>
            <div class="c-l"><span class="hr-lbl">Link</span><a v-if="c.link && isLink(c.link)" class="hr-lnk" :href="c.link" target="_blank" rel="noopener noreferrer">{{ shown(c.link) }}</a><span v-else-if="c.link" class="hr-sub">{{ c.link }}</span><span v-else class="muted">No link</span></div>
            <div class="c-r hr-num"><span class="hr-lbl">Responses</span><span data-testid="ch-resp-n">{{ c.responses }}</span></div>
            <div class="c-b"><span class="hr-lbl">Posted by</span><template v-if="c.postedBy">{{ c.postedBy }}</template><span v-else class="muted">Nobody yet</span></div>
            <div class="c-s"><span class="pill" :class="R.CH_THEME[c.status]">{{ c.status }}</span></div>
            <div v-if="canChange" class="c-a">
              <div v-if="confirm === i" class="hr-confirm"><span>Remove this channel?</span><button class="btn dng sm" type="button" data-testid="ch-remove-yes" :disabled="busy" @click="remove(i)">Remove</button><button class="btn out sm" type="button" @click="confirm = null">Keep</button></div>
              <div v-else class="hr-act"><button class="btn out sm" type="button" :aria-label="'Edit ' + R.channelLabel(c)" data-testid="ch-edit" :disabled="saving" @click="openEdit(i)"><Icon name="pencil" :size="13" /></button><button class="btn out sm" type="button" :aria-label="'Remove ' + R.channelLabel(c)" data-testid="ch-remove" :disabled="saving" @click="confirm = i"><Icon name="x" :size="13" /></button></div>
            </div>
          </div>
          <div class="hr-tot" data-testid="ch-total"><span>{{ R.channelsInUse(o) }} of {{ rows.length }} {{ rows.length === 1 ? 'channel' : 'channels' }} in use</span><span><b>{{ R.totalResponses(o) }}</b> responses so far, {{ candidates }} {{ candidates === 1 ? 'candidate' : 'candidates' }}</span></div>
        </template>
      </div>

      <div v-if="approved" class="kcard" data-testid="hr-ad">
        <div class="kch"><b>Copy ad text</b><span class="pill gray">Plain text</span></div>
        <div class="kcb" style="display: flex; flex-direction: column; gap: 10px">
          <pre class="hr-ad" data-testid="ad-text">{{ ad }}</pre>
          <div class="hr-adbar">
            <button class="btn sm" :class="copied === 'yes' ? 'ok' : 'pri'" type="button" data-testid="copy-ad" @click="copy"><Icon :name="copied === 'yes' ? 'check' : 'copy'" :size="13" />{{ copied === 'yes' ? 'Copied' : 'Copy ad text' }}</button>
            <div class="tg-row"><button type="button" class="tgl" :class="{ on: withSalary }" role="switch" :aria-checked="withSalary" aria-label="Include salary range" data-testid="ad-salary" :disabled="!o.salaryMin && !o.salaryMax" @click="withSalary = !withSalary" /><span>Include salary range</span></div>
          </div>
          <div v-if="copied === 'no'" class="rc-err" role="alert" data-testid="copy-failed">This browser did not allow copying. Select the text above and copy it by hand.</div>
          <div class="hnt">Built from this request. Paste it into LinkedIn, Rozee, groups or WhatsApp, then add your own contact line. Salary stays off unless you switch it on. Notes are never included.</div>
        </div>
      </div>
      <ChannelDialog v-if="dlg" :id="id" :index="dlg.index" :seen-rev="dlg.seenRev" @close="dlg = null" />
    </template>
  </div>
</template>
