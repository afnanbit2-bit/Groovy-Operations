<script setup lang="ts">
// Modal or right-hand drawer, from the mock's kit.modal / kit.drawer: scrim, header with a close button, body, optional footer.
// Esc (focus not in a type-ahead) and a click on the scrim close it. Focus moves into the dialog and returns to what had it.
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from './Icon.vue'

const props = defineProps<{ title: string; drawer?: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const root = ref<HTMLElement | null>(null)
let prev: Element | null = null

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    // While focus is in a type-ahead (role=combobox) Escape belongs to it, never to the dialog: the first one closes its list, the next clears its text.
    // The dialog closes by its own Close / Done button, or by Escape when focus is anywhere else in it.
    const t = e.target as HTMLElement | null
    if (t?.getAttribute?.('role') === 'combobox') return
    e.stopPropagation()
    emit('close')
  }
}
onMounted(async () => {
  prev = document.activeElement
  document.addEventListener('keydown', onKey, true)
  await nextTick()
  const f = root.value?.querySelector<HTMLElement>('input:not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([data-close]):not([disabled])')
  f?.focus()
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey, true)
  if (prev instanceof HTMLElement) prev.focus()
})
</script>

<template>
  <Teleport to="body">
    <div :class="props.drawer ? 'dscrim' : 'mscrim'" data-testid="dialog-scrim" @mousedown.self="emit('close')">
      <aside v-if="props.drawer" ref="root" class="sdrawer" role="dialog" aria-modal="true" :aria-label="title" data-testid="dialog">
        <div class="mh"><b>{{ title }}</b><button class="ib" type="button" data-close aria-label="Close" @click="emit('close')"><Icon name="x" :size="16" /></button></div>
        <div class="mb" style="flex: 1"><slot /></div>
      </aside>
      <div v-else ref="root" class="modal" role="dialog" aria-modal="true" :aria-label="title" data-testid="dialog">
        <div class="mh"><b>{{ title }}</b><button class="ib" type="button" data-close aria-label="Close" @click="emit('close')"><Icon name="x" :size="16" /></button></div>
        <div class="mb"><slot /></div>
        <div v-if="$slots.footer" class="mf"><slot name="footer" /></div>
      </div>
    </div>
  </Teleport>
</template>
