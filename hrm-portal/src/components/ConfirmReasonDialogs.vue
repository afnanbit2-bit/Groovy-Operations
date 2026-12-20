<script setup lang="ts">
// Reject (needs a reason) and Regenerate (confirm) dialogs from the mock, and Add Sign-up Request. One small file: three short forms.
import { ref } from 'vue'
import Dialog from './Dialog.vue'
import type { AddRequestInput } from '@/api/signup'

const props = defineProps<{ kind: 'reject' | 'regenerate' | 'add'; name?: string; username?: string; busy?: boolean; error?: string }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'reject', reason: string): void; (e: 'regenerate'): void; (e: 'add', v: AddRequestInput): void }>()

const reason = ref('')
const local = ref('')
const a = ref<AddRequestInput>({ name: '', machineId: '', cnicLast6: '', mobile: '' })

function reject() {
  if (!reason.value.trim()) {
    local.value = 'Write a reason first.'
    return
  }
  emit('reject', reason.value.trim())
}
function add() {
  const v = a.value
  const n = v.name.trim()
  if (!n) return (local.value = 'Enter the full name.')
  if (!/^\d{1,6}$/.test(v.machineId.trim())) return (local.value = 'Machine ID is 1 to 6 digits.')
  if (!/^\d{6}$/.test(v.cnicLast6.trim())) return (local.value = 'CNIC last 6 digits must be exactly 6 digits.')
  if (!v.mobile.trim()) return (local.value = 'Enter a mobile number.')
  local.value = ''
  emit('add', { name: n, machineId: v.machineId.trim(), cnicLast6: v.cnicLast6.trim(), mobile: v.mobile.trim() })
}
</script>

<template>
  <Dialog v-if="props.kind === 'reject'" :title="`Reject ${props.name}?`" @close="emit('close')">
    <div class="kform" style="grid-template-columns: 1fr">
      <div class="kf"><label for="se-rr">Reason</label><textarea id="se-rr" v-model="reason" class="inp ta" rows="3" placeholder="For example, not a current employee" /><span class="hnt">The worker only sees a generic reply, not this reason.</span></div>
    </div>
    <div class="se-err" role="alert">{{ local || props.error }}</div>
    <template #footer>
      <button class="btn out" type="button" data-close @click="emit('close')">Cancel</button>
      <button class="btn dng" type="button" :disabled="props.busy" data-testid="reject-confirm" @click="reject">Reject request</button>
    </template>
  </Dialog>

  <Dialog v-else-if="props.kind === 'regenerate'" :title="`Regenerate code for ${props.name}?`" @close="emit('close')">
    <p class="t2" style="margin: 0; font-size: 13px; line-height: 1.5">A new code is made for {{ props.name }}. The username {{ props.username }} stays the same. The old code stops working at once. The new code is valid 48 hours, works once and locks after 5 wrong tries.</p>
    <div class="se-err" role="alert">{{ props.error }}</div>
    <template #footer>
      <button class="btn out" type="button" data-close @click="emit('close')">Cancel</button>
      <button class="btn dng" type="button" :disabled="props.busy" data-testid="regen-confirm" @click="emit('regenerate')">Regenerate</button>
    </template>
  </Dialog>

  <Dialog v-else title="Add Sign-up Request" @close="emit('close')">
    <div class="kform">
      <div class="kf"><label for="se-an">Full name</label><input id="se-an" v-model="a.name" class="inp kin" type="text" placeholder="As the worker gave it" /></div>
      <div class="kf"><label for="se-am">Machine ID</label><input id="se-am" v-model="a.machineId" class="inp kin" type="text" placeholder="1 to 6 digits, for example 412" /></div>
      <div class="kf"><label for="se-ac">CNIC last 6 digits</label><input id="se-ac" v-model="a.cnicLast6" class="inp kin" type="text" placeholder="6 digits" /></div>
      <div class="kf"><label for="se-ap">Mobile</label><input id="se-ap" v-model="a.mobile" class="inp kin" type="text" placeholder="03xx xxxxxxx" /></div>
    </div>
    <div class="se-err" role="alert" data-testid="add-error">{{ local || props.error }}</div>
    <p class="se-note">The system looks for an active employee record that fits. You decide the rest on the request.</p>
    <template #footer>
      <button class="btn out" type="button" data-close @click="emit('close')">Cancel</button>
      <button class="btn pri" type="button" :disabled="props.busy" data-testid="add-confirm" @click="add">Add request</button>
    </template>
  </Dialog>
</template>
