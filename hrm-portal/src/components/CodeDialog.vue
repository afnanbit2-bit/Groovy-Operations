<script setup lang="ts">
// The activation code dialog (mock: openCode). The code is shown ONCE (the server keeps a hash only). The WhatsApp message goes to
// the number ON FILE on the employee record, never the number typed on the form.
import { computed } from 'vue'
import Dialog from './Dialog.vue'
import { numbersDiffer, waLink, waText } from '@/logic/whatsapp'
import { CODE_VALID_HOURS } from '@/api/signup'

const props = defineProps<{ name: string; username: string; code: string; numberOnFile: string; typedMobile: string }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const text = computed(() => waText(props.name, props.username, props.code))
const link = computed(() => waLink(props.numberOnFile, text.value))
const differs = computed(() => numbersDiffer(props.typedMobile, props.numberOnFile))

async function copy() {
  try {
    await navigator.clipboard?.writeText(text.value)
  } catch {
    /* clipboard blocked: the text is visible on screen */
  }
}
function openWa() {
  if (link.value) window.open(link.value, '_blank', 'noopener,noreferrer')
}
</script>

<template>
  <Dialog :title="`Give this code to ${name}`" @close="emit('close')">
    <div class="se-cd" data-testid="code-dialog">
      <div class="se-un">Username:<span class="se-mono" data-testid="code-user">{{ username }}</span></div>
      <div class="se-code" aria-label="Activation code" data-testid="code-value">{{ code }}</div>
      <span class="pill green">Valid {{ CODE_VALID_HOURS }} hours</span>
      <p class="t2" style="margin: 0; font-size: 13px; max-width: 360px; line-height: 1.5">Hand over the username and the code in person, or send it to the number on file below. {{ name }} sees the username read-only on the activation screen, then chooses a password.</p>
      <div v-if="differs" class="bn amber" role="status"><span>The mobile typed in the form differs from the number on file. The code is only sent to the number on file.</span></div>
      <div class="se-nf"><span>Number on file (from the employee record)</span><b class="se-mono" data-testid="number-on-file">{{ numberOnFile || 'None' }}</b></div>
      <p v-if="!numberOnFile" class="se-note" style="color: var(--a-fg)" data-testid="no-number">No number on file. Hand the code over in person.</p>
      <div v-if="numberOnFile" class="se-wa"><small>WhatsApp message preview (to the number on file)</small>{{ text }}</div>
      <p class="se-note">Works only for this request's account. Locks after 5 wrong tries. Regenerate to issue a new one.</p>
      <p class="se-note">Only a hash of the code is stored, so it cannot be shown again. Use Regenerate if it is lost. The username does not change.</p>
    </div>
    <template #footer>
      <button class="btn out" type="button" data-testid="code-copy" @click="copy">Copy</button>
      <button class="btn pri" type="button" :disabled="!link" data-testid="code-wa" @click="openWa">Open WhatsApp</button>
    </template>
  </Dialog>
</template>
