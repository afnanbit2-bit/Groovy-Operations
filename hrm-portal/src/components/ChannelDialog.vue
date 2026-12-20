<script setup lang="ts">
// Add channel / Edit channel (approved mock, frame 4). Choosing Other reveals a name field. Saves through the store, which re-reads the request and refuses a stale screen.
import { computed, reactive, ref } from 'vue'
import Dialog from './Dialog.vue'
import { useRecruitmentStore } from '@/stores/recruitment'
import { useToast } from '@/composables'
import * as R from '@/logic/recruitment'

const props = defineProps<{ id: string; index: number | null; seenRev: number }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const rs = useRecruitmentStore()
const toast = useToast()
const cur = props.index === null ? null : R.channelsOf(rs.openingOf(props.id)!)[props.index] ?? null
const f = reactive<R.ChannelInput>(cur ? R.channelInputOf(cur) : R.newChannelInput(rs.today))
const err = ref<R.Errors>({})
const busy = ref(false)
const title = computed(() => (cur ? 'Edit channel' : 'Add channel'))
const clear = (k: string) => delete err.value[k]

async function save() {
  const e = R.validateChannel(f)
  if (Object.keys(e).length) {
    err.value = e
    return
  }
  busy.value = true
  const r = cur && props.index !== null ? await rs.editChannel(props.id, props.index, f, props.seenRev) : await rs.addChannel(props.id, f, props.seenRev)
  busy.value = false
  toast(r.message)
  // after a conflict the request has been reloaded behind this dialog: close it so the owner looks at what is there now and does it again on purpose
  if (r.ok || r.conflict) emit('close')
  else err.value = { _form: r.message }
}
</script>

<template>
  <Dialog :title="title" @close="emit('close')">
    <form class="kform" novalidate data-testid="channel-form" @submit.prevent="save">
      <div class="kf rc-full"><label for="ch-kind">Channel*</label><select id="ch-kind" v-model="f.channel" class="inp" data-testid="ch-kind" @change="clear('channel')"><option v-for="k in R.CHANNEL_KINDS" :key="k" :value="k">{{ k }}</option></select></div>
      <div v-if="f.channel === 'Other'" class="kf rc-full"><label for="ch-name">Name of the place*</label><input id="ch-name" v-model="f.name" class="inp" type="text" maxlength="60" placeholder="For example, WhatsApp broadcast, college notice board" data-testid="ch-name" :class="{ bad: err.name }" @input="clear('name')" /><span v-if="err.name" class="rc-err" role="alert">{{ err.name }}</span></div>
      <div class="kf"><label for="ch-date">Posted on</label><input id="ch-date" v-model="f.postedOn" class="inp" type="date" data-testid="ch-date" :class="{ bad: err.postedOn }" @input="clear('postedOn')" /><span v-if="err.postedOn" class="rc-err" role="alert">{{ err.postedOn }}</span></div>
      <div class="kf"><label for="ch-resp">Responses so far</label><input id="ch-resp" v-model="f.responses" class="inp" type="number" min="0" step="1" inputmode="numeric" data-testid="ch-resp" :class="{ bad: err.responses }" @input="clear('responses')" /><span v-if="err.responses" class="rc-err" role="alert">{{ err.responses }}</span></div>
      <div class="kf rc-full"><label for="ch-status">Status</label><select id="ch-status" v-model="f.status" class="inp" data-testid="ch-status" @change="clear('postedOn')"><option v-for="s in R.CHANNEL_STATUSES" :key="s" :value="s">{{ s }}</option></select></div>
      <div class="kf rc-full"><label for="ch-link">Link</label><input id="ch-link" v-model="f.link" class="inp" type="url" inputmode="url" placeholder="Paste the address of the post" data-testid="ch-link" :class="{ bad: err.link }" @input="clear('link')" /><span v-if="err.link" class="rc-err" role="alert">{{ err.link }}</span><span v-else class="hnt">Optional. Leave blank for a notice or a message with no web address.</span></div>
      <div class="kf rc-full"><label for="ch-note">Note</label><textarea id="ch-note" v-model="f.note" class="inp ta" rows="2" maxlength="200" placeholder="Optional" data-testid="ch-note" @input="clear('note')" /><span v-if="err.note" class="rc-err" role="alert">{{ err.note }}</span></div>
      <div v-if="err._form" class="se-err rc-full" role="alert" data-testid="ch-error">{{ err._form }}</div>
      <button type="submit" hidden />
    </form>
    <template #footer>
      <button class="btn out" type="button" @click="emit('close')">Cancel</button>
      <button class="btn pri" type="button" data-testid="ch-save" :disabled="busy" @click="save">{{ cur ? 'Save channel' : 'Add channel' }}</button>
    </template>
  </Dialog>
</template>
