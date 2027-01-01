<script setup lang="ts">
// Exits, tab "Roles and login" (flag 'Roles:leaver'): one host element for the kit screen Leaver, the same screen and the same logic
// (js/roles-join-leave.js) as the Leaver tab of the main app's Roles page.
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { kit } from '@/lib/kit'
import type { ExitRow } from '@/stores/exits'
import { hexitStatusLabel } from '@/logic/exits'

const props = defineProps<{ rows: ExitRow[] }>()
const emit = defineEmits<{ (e: 'close-exit', id: string): void }>()
const host = ref<HTMLElement | null>(null)
const failed = ref(false)

function paint() {
  const k = kit()
  if (host.value && !failed.value) void k.kitMount?.(host.value, 'Leaver', { vm: k.rjlLeaverBody!(), actions: k.rjlLeaverActions!() }, () => (failed.value = true), 'Roles:leaver')
}
onMounted(() => {
  kit().rjlSetHost?.({
    exits: async () => props.rows.filter((r) => r.status !== 'void').map((r) => ({ employeeId: r.employeeId, name: r.employeeName, status: r.status, statusLabel: hexitStatusLabel(r.status) })),
    close: (id) => emit('close-exit', id),
    paint,
  })
  void kit().rjlLoad?.(true)
})
onBeforeUnmount(() => {
  if (host.value) kit().kitUnmount?.(host.value)
})
</script>

<template>
  <div v-if="failed" class="bn amber" role="status" data-testid="leaver-failed"><span>This part could not be opened. Closing an exit works as before. Check the connection and open the tab again.</span></div>
  <div v-else ref="host" style="background: transparent" data-testid="leaver-host" />
</template>
