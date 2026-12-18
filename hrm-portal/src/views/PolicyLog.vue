<script setup lang="ts">
// Policy change log (mock `policy-log`): every change with who made it, when, the old and new value, the reason and how many active people it touched. Owners and managers read it.
import { onMounted } from 'vue'
import NeedsRules from '@/components/NeedsRules.vue'
import { useDefsStore } from '@/stores/policy'
import { fmtDate, fmtTime12 } from '@/logic/format'

const ps = useDefsStore()
onMounted(() => void ps.load())
const show = (v: unknown) => (typeof v === 'string' ? v || '(blank)' : JSON.stringify(v))
const day = (t: number) => new Date(t + 5 * 3600000).toISOString().slice(0, 10)
const time = (t: number) => fmtTime12(new Date(t + 5 * 3600000).toISOString().slice(11, 16))
</script>

<template>
  <div v-if="!ps.isStaff" class="pgw" data-testid="policylog-denied"><NeedsRules title="Owners and managers only." text="The change log is for owners and managers." /></div>
  <div v-else class="pgw" data-testid="policy-log">
    <div><h2 style="margin: 0; font-size: 18px">Recent Policy Changes</h2><span class="muted" style="font-size: 12.5px">Every change is logged with who made it and who it touched.</span></div>
    <div v-if="ps.status === 'idle' || ps.status === 'loading'" class="muted">Loading the log.</div>
    <NeedsRules v-else-if="ps.status === 'denied'" title="This login cannot read the log" text="Nothing was loaded." />
    <div v-else-if="ps.status === 'error'" class="bn red" role="alert"><span>Could not load the log. Check your connection and try again.</span></div>
    <section v-else class="kcard"><div class="kcb">
      <div class="tw"><table class="kt" style="min-width: 640px" data-testid="log-table"><thead><tr><th scope="col">When</th><th scope="col">Policy</th><th scope="col">Change</th><th scope="col">Reason</th><th scope="col">By</th><th scope="col" style="text-align: right">People</th></tr></thead><tbody>
        <tr v-for="l in ps.log" :key="l._id"><td>{{ fmtDate(day(l.changedAt)) }}, {{ time(l.changedAt) }}</td><td>{{ l.policyKey }}</td><td>{{ show(l.oldValue) }} to {{ show(l.newValue) }}</td><td>{{ l.reason }}</td><td>{{ l.changedBy }}</td><td style="text-align: right">{{ l.affectedEmployees }}</td></tr>
        <tr v-if="!ps.log.length"><td colspan="6" class="muted">No changes yet.</td></tr>
      </tbody></table></div>
    </div></section>
  </div>
</template>
