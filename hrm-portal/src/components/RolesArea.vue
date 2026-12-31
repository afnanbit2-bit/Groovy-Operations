<script setup lang="ts">
// The roles area of the sign-up approval (flag 'Roles:signup'): one host element for the kit screen RolesSignup. What may be ticked, and why not, is
// decided in js/roles-join-leave.js; here it is only given the chosen record and says what is ticked.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { kit, type RolesArea, type TickedRole } from '@/lib/kit'

const props = defineProps<{ employeeId: string; name: string; canApprove: boolean; hint: string; doneAs: string }>()
const emit = defineEmits<{ (e: 'change', roles: TickedRole[]): void; (e: 'approve'): void }>()
const host = ref<HTMLElement | null>(null)
let area: RolesArea | undefined

const target = () => area?.target(props.employeeId ? { employeeId: props.employeeId, name: props.name } : null)
onMounted(() => {
  area = kit().rjlSignupArea?.(host.value!, { onChange: (l) => emit('change', l), approve: () => emit('approve') })
  target()
  area?.ready(props.canApprove, props.hint)
})
watch(() => props.employeeId, target)
watch(() => [props.canApprove, props.hint] as const, ([yes, why]) => area?.ready(yes, why))
watch(() => props.doneAs, (u) => u && area?.done(u))
onBeforeUnmount(() => area?.stop())
defineExpose({ again: () => area?.again() })
</script>

<template><div ref="host" style="background: transparent" data-testid="roles-host" /></template>
