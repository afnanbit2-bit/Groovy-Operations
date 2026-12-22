<script setup lang="ts">
// A person's name that opens the Reports attendance report for them (/reports?r=att&range=...&pid=<employee id>), for people who may open Reports.
// `month` (YYYY-MM) is the month on screen: this month opens This month, last month opens Last month, any older month opens a Custom range of that month (Karachi dates).
// A worker (or anyone Reports is not open to) gets the plain bold name, no link.
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useSession } from '@/auth/session'
import { findItem, itemAllowed } from '@/nav'
import { useAttendanceStore } from '@/stores/attendance'
import { monthRangeLink, personReportLocation } from '@/logic/reports'

const props = defineProps<{ id: string; name: string; month?: string }>()
const router = useRouter()
const session = useSession()
const att = useAttendanceStore()
const can = computed(() => { const it = findItem('reports'); return !!it && itemAllowed(it, session.role.value) })
function open() { void router.push(personReportLocation(props.id, props.month ? monthRangeLink(props.month, att.today) : 'this')) }
</script>

<template>
  <button v-if="can" type="button" class="sb-nl" data-testid="person-link" :title="'Open ' + name + ' in Reports'" @click="open"><b>{{ name }}</b></button>
  <b v-else>{{ name }}</b>
</template>
