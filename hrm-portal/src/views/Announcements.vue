<script setup lang="ts">
// Announcements (mock screens-g). Everyone reads the feed; owners and Mustafa post, edit, pin, expire and repost; owners and managers see how many have read.
// A worker writes exactly one thing here: their own "Got it" marker. Needs the `announcements` flag AND the proposed rules
// (rules/announcements.rules.txt); until then this says so and reads and writes nothing.
import { computed, onMounted, ref } from 'vue'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PAvatar from '@/components/PAvatar.vue'
import { useAnnouncementsStore } from '@/stores/announcements'
import { useFeature, useToast } from '@/composables'
import { BODY_MAX, TITLE_MAX, WHO_POSTS, audienceKind, audienceOptions, audienceSize, isExpired, whenText as occ, type Announcement } from '@/logic/announcements'
import { addDays } from '@/logic/leave'
import { whenText, stamp } from '@/logic/dates'

const a = useAnnouncementsStore()
const toast = useToast()
const on = useFeature('announcements')
const tab = ref<'active' | 'expired'>('active')
const list = computed(() => (tab.value === 'expired' ? a.expired : a.active))
const form = ref<{ id?: string; title: string; body: string; audience: string; expiresOn: string; pinned: boolean; important: boolean } | null>(null)
const err = ref('')
const busy = ref(false)

onMounted(() => {
  if (on.value) void a.load()
})
const pct = (n: Announcement) => {
  const total = audienceSize(n.audience, a.staff)
  return total ? Math.min(100, Math.round((a.seen(n._id) / total) * 100)) : 0
}
function openNew() {
  form.value = { title: '', body: '', audience: 'Everyone', expiresOn: addDays(a.today, 14), pinned: false, important: false }
  err.value = ''
}
function openEdit(n: Announcement) {
  form.value = { id: n._id, title: n.title, body: n.body, audience: n.audience, expiresOn: n.expiresOn, pinned: n.pinned, important: n.important }
  err.value = ''
}
async function save() {
  if (!form.value) return
  busy.value = true
  const r = await a.post(form.value, form.value.id)
  busy.value = false
  if (r.ok) {
    form.value = null
    toast(r.message)
  } else err.value = r.message
}
async function act(id: string | undefined, how: 'pin' | 'expire' | 'repost') {
  if (!id) return
  toast((await a.change(id, how)).message)
}
async function gotIt(id: string | undefined) {
  if (id) toast((await a.markRead(id)).message)
}
</script>

<template>
  <div class="pgw ag-pg" data-testid="announcements">
    <NeedsRules v-if="!on" title="Announcements are not switched on yet" text="Announcements are stored in new collections (announcements and announcement_reads) whose rules still have to be published. Until then nothing is read or posted." flag="VITE_ANNOUNCEMENTS" />
    <div v-else-if="a.status === 'loading' || a.status === 'idle'" class="muted">Loading announcements.</div>
    <NeedsRules v-else-if="a.status === 'denied'" title="Announcements are not switched on on the server yet" text="The server refused the read: the announcements rules are not published (or this login is not allowed). Nothing was loaded or saved." flag="VITE_ANNOUNCEMENTS" />
    <div v-else-if="a.status === 'error'" class="bn red" role="alert"><span>Could not load announcements. Check your connection and try again.</span></div>
    <template v-else>
      <div class="bn blue" role="status"><span>{{ WHO_POSTS }}</span></div>
      <div class="ag-top">
        <button v-if="a.canPost" class="btn pri" type="button" data-testid="ann-new" @click="openNew">New announcement</button>
        <span v-else class="ag-meta">{{ a.poster ? 'Notices from the office. You can read them and see who has read; only the owners and Mustafa post.' : 'Notices from the office. Important ones also show at the top of Home until you tap Got it.' }}</span>
        <span class="sp" />
      </div>
      <div v-if="a.poster" class="krow" role="tablist" aria-label="Announcement views">
        <button class="chp" :class="{ on: tab === 'active' }" type="button" role="tab" :aria-selected="tab === 'active'" data-tab="active" @click="tab = 'active'">Active <i style="font-style: normal; opacity: 0.7">{{ a.active.length }}</i></button>
        <button class="chp" :class="{ on: tab === 'expired' }" type="button" role="tab" :aria-selected="tab === 'expired'" data-tab="expired" @click="tab = 'expired'">Expired <i style="font-style: normal; opacity: 0.7">{{ a.expired.length }}</i></button>
      </div>
      <div class="ag-two">
        <div class="ag-col">
          <div class="kcard"><div class="kch"><b>{{ tab === 'expired' ? 'Expired notices' : 'Notices' }}</b></div><div class="kcb">
            <div v-if="list.length" class="ag-feed" data-testid="ann-feed">
              <article v-for="n in list" :key="n._id" class="ag-item" :class="{ imp: n.important && !isExpired(n, a.today), pin: n.pinned && !n.important && !isExpired(n, a.today), old: isExpired(n, a.today) }" :data-nid="n._id">
                <div class="ag-h"><b>{{ n.title }}</b>
                  <span v-if="n.pinned" class="pill violet">Pinned</span><span v-if="n.important" class="pill red">Important</span>
                  <span class="pill blue">{{ audienceKind(n.audience, a.departments) }}</span><span v-if="isExpired(n, a.today)" class="pill gray">Expired</span>
                </div>
                <p class="ag-b">{{ n.body }}</p>
                <div class="ag-meta">Posted by {{ n.postedByName }}, {{ stamp(n.createdAt) }}. {{ isExpired(n, a.today) ? 'Expired' : 'Expires' }} {{ whenText(n.expiresOn) }}.</div>
                <div v-if="!a.poster" class="ag-seen">
                  <span v-if="a.hasRead(n._id)" class="pill green" data-testid="read-yes">You have read this</span>
                  <template v-else><span class="pill amber">Not read yet</span><button class="btn out sm" type="button" data-testid="got-it" @click="gotIt(n._id)">Got it</button></template>
                </div>
                <div v-else class="ag-seen"><div class="prog"><i :style="{ width: pct(n) + '%' }" /></div><span>{{ a.seen(n._id) }} of {{ audienceSize(n.audience, a.staff) }} seen</span></div>
                <div v-if="a.canPost" class="ag-act">
                  <button v-if="isExpired(n, a.today)" class="btn out sm" type="button" data-act="repost" @click="act(n._id, 'repost')">Repost for 14 days</button>
                  <template v-else>
                    <button class="btn out sm" type="button" data-act="edit" @click="openEdit(n)">Edit</button>
                    <button class="btn out sm" type="button" data-act="pin" @click="act(n._id, 'pin')">{{ n.pinned ? 'Unpin' : 'Pin' }}</button>
                    <button class="btn out sm" type="button" data-act="expire" @click="act(n._id, 'expire')">Expire now</button>
                  </template>
                </div>
              </article>
            </div>
            <div v-else class="emp"><b>{{ tab === 'expired' ? 'Nothing has expired' : 'No notices right now' }}</b><p>{{ a.canPost ? 'Use New announcement to post one.' : a.poster ? 'Nothing is posted right now.' : 'New notices from the office will show here.' }}</p></div>
          </div></div>
        </div>
        <div class="ag-col">
          <div class="kcard"><div class="kch"><b>Birthdays</b><span class="pill gray">Auto</span></div><div class="kcb">
            <div v-for="b in a.birthdays" :key="b.name" class="ag-rec"><PAvatar :name="b.name" :size="32" /><div class="w"><b>{{ b.name }}</b><small>{{ b.department }}</small></div><span class="pill" :class="occ(b.iso, a.today) === 'Today' ? 'green' : 'gray'">{{ occ(b.iso, a.today) }}</span></div>
            <div v-if="!a.birthdays.length" class="ag-hint" data-testid="no-birthdays">No birth dates are stored yet, so there are no birthdays to show.</div>
          </div></div>
          <div class="kcard"><div class="kch"><b>Work anniversaries</b><span class="pill gray">Auto</span></div><div class="kcb">
            <div v-for="b in a.anniversaries" :key="b.name" class="ag-rec"><PAvatar :name="b.name" :size="32" /><div class="w"><b>{{ b.name }}</b><small>{{ b.department }}, {{ b.years }} {{ b.years === 1 ? 'year' : 'years' }} with us</small></div><span class="pill" :class="occ(b.iso, a.today) === 'Today' ? 'green' : 'gray'">{{ occ(b.iso, a.today) }}</span></div>
            <div v-if="!a.anniversaries.length" class="ag-hint">{{ a.poster ? 'No anniversaries to show.' : 'Anniversaries are shown to owners and managers.' }}</div>
          </div></div>
        </div>
      </div>
    </template>

    <Dialog v-if="form" :title="form.id ? 'Edit announcement' : 'New announcement'" @close="form = null">
      <div class="kform" style="grid-template-columns: 1fr" data-testid="ann-form">
        <div class="kf"><label for="an-t">Title</label><input id="an-t" v-model="form.title" class="inp" type="text" :maxlength="TITLE_MAX" /></div>
        <div class="kf"><label for="an-b">Message</label><textarea id="an-b" v-model="form.body" class="inp ta" rows="4" :maxlength="BODY_MAX" /></div>
        <div class="kf"><label for="an-a">Who is it for</label><select id="an-a" v-model="form.audience" class="inp"><option v-for="o in audienceOptions(a.departments)" :key="o.value" :value="o.value">{{ o.label }}</option></select></div>
        <div class="kf"><label for="an-e">Expires on</label><input id="an-e" v-model="form.expiresOn" class="inp" type="date" :min="a.today" /></div>
        <label class="krow" style="gap: 8px; font-size: 13px"><input v-model="form.pinned" type="checkbox" /> Pin to the top of Home</label>
        <label class="krow" style="gap: 8px; font-size: 13px"><input v-model="form.important" type="checkbox" /> Important (shows as a banner until each person taps Got it)</label>
      </div>
      <div v-if="err" class="se-err" role="alert" data-testid="ann-error">{{ err }}</div>
      <template #footer>
        <button class="btn out" type="button" data-close @click="form = null">Cancel</button>
        <button class="btn pri" type="button" :disabled="busy" data-testid="ann-save" @click="save">{{ form.id ? 'Save' : 'Post' }}</button>
      </template>
    </Dialog>
  </div>
</template>
