<script setup lang="ts">
// Schedule interview (mock: openSchedule). One dialog for the Candidates and Interviews screens. Booking moves an Applied or Screening candidate on to Interview.
import { computed, ref } from 'vue'
import Dialog from './Dialog.vue'
import { useRecruitmentStore } from '@/stores/recruitment'
import { useToast } from '@/composables'
import * as R from '@/logic/recruitment'

const props = defineProps<{ candId?: string }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'done'): void }>()
const rs = useRecruitmentStore()
const toast = useToast()
const active = computed(() => rs.cands.filter(R.isActive))
const opTitle = (id: string) => rs.openingOf(id)?.desig || rs.openingOf(id)?.title || 'Opening'
const cand = ref(props.candId && active.value.some((c) => c._id === props.candId) ? props.candId : active.value[0]?._id || '')
const round = ref<string>(R.ROUNDS[0])
const mode = ref<string>(R.MODES[0])
const who = ref(rs.seniors[0] || '')
const date = ref(R.addDays(rs.today, 1))
const time = ref('11:00')
const err = ref('')
const busy = ref(false)
async function save() {
  busy.value = true
  const r = await rs.schedule({ applicant: cand.value, round: round.value, mode: mode.value, interviewer: who.value, date: date.value, time: time.value })
  busy.value = false
  if (r.ok) {
    toast(r.message)
    emit('done')
  } else err.value = r.message
}
</script>

<template>
  <Dialog title="Schedule interview" @close="emit('close')">
    <div v-if="!active.length" class="emp"><b>No active candidates to interview.</b><p>Add a candidate in the Candidate book first.</p></div>
    <div v-else class="kform" data-testid="schedule-form">
      <div class="kf rc-full"><label for="sa-sc">Candidate</label><select id="sa-sc" v-model="cand" class="inp"><option v-for="c in active" :key="c._id" :value="c._id">{{ c.fullName }} ({{ opTitle(c.opening) }})</option></select></div>
      <div class="kf"><label for="sa-sr">Round</label><select id="sa-sr" v-model="round" class="inp"><option v-for="x in R.ROUNDS" :key="x">{{ x }}</option></select></div>
      <div class="kf"><label for="sa-sm">Mode</label><select id="sa-sm" v-model="mode" class="inp"><option v-for="x in R.MODES" :key="x">{{ x }}</option></select></div>
      <div class="kf rc-full"><label for="sa-sw">Interviewer</label>
        <select v-if="rs.seniors.length" id="sa-sw" v-model="who" class="inp"><option v-for="x in rs.seniors" :key="x">{{ x }}</option></select>
        <input v-else id="sa-sw" v-model="who" class="inp" type="text" maxlength="80" /></div>
      <div class="kf"><label for="sa-sd">Date</label><input id="sa-sd" v-model="date" class="inp" type="date" :min="rs.today" /></div>
      <div class="kf"><label for="sa-stm">Time</label><input id="sa-stm" v-model="time" class="inp" type="time" /></div>
    </div>
    <div v-if="err" class="se-err" role="alert" data-testid="schedule-error">{{ err }}</div>
    <template #footer><button class="btn out" type="button" data-close @click="emit('close')">Cancel</button><button v-if="active.length" class="btn pri" type="button" :disabled="busy" data-testid="schedule-save" @click="save">Book interview</button></template>
  </Dialog>
</template>
