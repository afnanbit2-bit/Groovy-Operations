<script setup lang="ts">
// A person's name that opens the Reports attendance report for them (/reports?r=att&range=this&pid=<employee id>), for people who may open Reports.
// A worker (or anyone Reports is not open to) gets the plain bold name, no link.
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useSession } from '@/auth/session'
import { findItem, itemAllowed } from '@/nav'
import { personReportLocation, type RangeKey } from '@/logic/reports'

const props = withDefaults(defineProps<{ id: string; name: string; range?: RangeKey | null }>(), { range: 'this' })
const router = useRouter()
const session = useSession()
// range null = no report covers that period (an older month): plain name.
const can = computed(() => { if (props.range === null) return false; const it = findItem('reports'); return !!it && itemAllowed(it, session.role.value) })
function open() { void router.push(personReportLocation(props.id, props.range ?? 'this')) }
</script>

<template>
  <button v-if="can" type="button" class="sb-nl" data-testid="person-link" :title="'Open ' + name + ' in Reports'" @click="open"><b>{{ name }}</b></button>
  <b v-else>{{ name }}</b>
</template>
